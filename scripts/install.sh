#!/bin/sh
#
# RightNow CLI installer for Linux, macOS and Windows. On Windows it runs in
# Git Bash (it comes with Git for Windows), MSYS2 or Cygwin, which bring the
# sh, curl, sha256sum and openssl it checks the download with. In plain
# PowerShell use scripts/install.ps1 instead:
#   irm https://www.rightnowai.co/cli/install.ps1 | iex
#
#   curl -fsSL https://www.rightnowai.co/cli/install.sh | sh
#
# Installs the standalone `rightnow` binary, which needs no Node and no Python
# runtime on the host. The binary is verified against the release's SHA256SUMS
# file, and SHA256SUMS is itself checked against an Ed25519 signature made by a
# key pinned inside this script, before anything is written into place.
#
# The installer checks the release signature with openssl (OpenSSL 3.0 or newer),
# ssh-keygen (OpenSSH 8.2 or newer) or Python 2.6 or newer, in that order.
# The check fails closed. If no checker works, the signature is missing or the
# pinned key cannot be written, the install stops and says how to fix it.
# Every mirror, even file:///, requires the pinned signature and
# checksum. Only an official download can use RIGHTNOW_ALLOW_UNSIGNED=1 when
# verification is unavailable. It prints a warning and checks the checksum.
# What is never skipped: a signature that fails. It ends the install.
# While this installer carries no pinned release key at all (see below), it
# installs nothing, and that is not skippable by any flag or mirror.
# A remote BusyBox wget download always requires a verified signature, because
# its redirects cannot be restricted to HTTPS.
#
# The installer edits a shell profile only after your y. If the install directory
# is not on PATH it prints the line that adds it and where that line goes. At a
# terminal it then asks, and writes that very line at the end of that file. Enter
# is a no. A script, CI and a coding agent are not asked, and nothing is written.
#
# OPTIONS. Most options are an environment variable and a flag. Use the flags
# when the script is piped, since a pipe has no place to put an assignment:
#
#   curl -fsSL <url> | sh -s -- --version 2.6.50 --install-dir /usr/local/bin
#   curl -fsSL <url> | sh -s -- --connect -- --hours 4
#
#   RIGHTNOW_VERSION       --version       Pin a release, "2.6.50" or "v2.6.50".
#                                          Default: the newest release, which
#                                          must meet MIN_RELEASE. A pin below
#                                          that minimum also requires
#                                          RIGHTNOW_ALLOW_OLD=1.
#   RIGHTNOW_INSTALL_DIR   --install-dir   Default: $HOME/.local/bin. Where another
#                                          program has the name there, it stays
#                                          and this one goes into
#                                          $HOME/.local/share/rightnow-cli/bin.
#   RIGHTNOW_INSTALL_BASE_URL --base-url   Take the artifacts from this
#                                          directory URL instead of a release.
#                                          HTTPS or an explicit file:/// mirror.
#                                          Skips the latest lookup only.
#                                          To replace a different binary,
#                                          also pin the exact release.
#   RIGHTNOW_TARGET        --target        Force the build to fetch, for example
#                                          "linux-x64". Default: detected from
#                                          uname. The build must run here for
#                                          the local --version check.
#   RIGHTNOW_LOGIN=1       --login         Sign in right afterwards, with the
#                                          program that this run installed, by
#                                          its full path. Not after a failure.
#
# RIGHTNOW_ALLOW_UNSIGNED=1 applies only to the default release source.
# An explicit base URL always selects a mirror. With no pinned key in this
# installer every source is refused.
#
# THE RELEASE LAYOUT THIS EXPECTS. Files live under
# https://releases.rightnowai.co/rightnow-cli/<version>/ (no leading "v" in <version>) as
# flat names, with no directory components:
#
#   rightnow-linux-x64           rightnow-darwin-x64
#   rightnow-linux-x64-musl      rightnow-darwin-arm64
#   rightnow-linux-arm64         rightnow-windows-x64.exe
#   rightnow-linux-arm64-musl    SHA256SUMS
#                                SHA256SUMS.sig
#                                SHA256SUMS.sshsig
#                                THIRD-PARTY-NOTICES.txt
#
# and each program once more as <name>.gz: gzip of
# exactly the program. It is taken only from the default release source, only
# when SHA256SUMS lists it and its signature held, and what it opens to is held
# to the program's own line. Everything else gets the program whole.
#
# SHA256SUMS is coreutils format: one "<64 lowercase hex>  <artifact>" line per
# artifact. If a build is missing from a release, the machine that needs it
# gets a refusal naming the exact file, which is the correct outcome. Installing
# a glibc build on a musl host would produce a loader error nobody can read.
#
# SHA256SUMS.sshsig is the same key's signature over the same file in ssh's own
# form. It is read only where no openssl can do the check, by the ssh-keygen a
# stock Mac has. Where neither can check it, Python checks SHA256SUMS.sig.
#
# WHAT THE SIGNATURE PROVES, stated plainly, because a security claim that
# oversells itself is worse than none at all.
#
# SHA256SUMS.sig is an Ed25519 signature over SHA256SUMS. The public half of
# that key is pinned in this file as a literal and is never downloaded, so the
# chain a good signature establishes is: this script trusts one key, that key
# signed this SHA256SUMS, and this SHA256SUMS names the hash of the binary now
# on disk.
#
# It proves the file came out of the RightNow release pipeline. It does NOT
# prove the pipeline was not subverted. The signing key is held by security,
# so whoever can steal the release token or edit the release workflow can also
# reach the key. What this defends against is a release asset altered after
# publication, and a hostile mirror or CDN serving something other than what
# was published. Those are real attacks and this closes them. It is not the
# same thing as the download being tamper proof, and this installer does not
# claim that.

# Everything below is one function, and the last line of this file calls it. A
# shell runs a script from a pipe as its lines arrive, so a download that broke
# off would otherwise run as far as it came. This way it runs nothing: what is
# missing always holds the end of the last line. That line stands in braces, so
# even a part of it is no command, and no line end follows it.
main() {
set -eu

# pipefail is not in POSIX sh. dash does not have it, bash, ksh, zsh and
# busybox ash do. Turn it on where it exists rather than demanding a shell.
# An `if` condition is exempt from `set -e`, which a bare `&&` is not.
# shellcheck disable=SC3040
if (set -o pipefail 2>/dev/null); then set -o pipefail; fi

DOWNLOAD_BASE_DEFAULT="https://releases.rightnowai.co/rightnow-cli"
# What a person behind a company proxy can do about a download that did not arrive.
BLOCKED_HINT="Official installs use releases.rightnowai.co and www.rightnowai.co over HTTPS on port 443. Kit downloads use kits.rightnowai.co and storage.googleapis.com."
OTHER_WAY_HINT="For other install options, see https://www.rightnowai.co/docs/optimizations/cli"

# The minimum version for official releases and mirrors. The `latest` file is not
# signed, and every older release still verifies, so without this floor
# whoever can rewrite it could hand out an old release. This file is served
# by the website, not the release bucket, and the release upload refuses a
# release whose installers name another floor. RIGHTNOW_ALLOW_OLD=1 applies
# only to an explicit --version or RIGHTNOW_VERSION, never to `latest`.
MIN_RELEASE="2.6.50"
# The free space an install takes, in MB, for the one sentence that says a disk
# is full. The release names no sizes, so the estimate allows 88 MB for the
# largest build plus a little room to grow.
NEEDED_MB=95
# The same with the packed program lying beside the opened one for a moment.
PACKED_NEEDED_MB=140
BINARY_NAME="rightnow"
NOTICES_NAME="THIRD-PARTY-NOTICES.txt"

# Every build the release publishes. A target that is not on this list is
# refused before anything is downloaded.
SUPPORTED_TARGETS="linux-x64 linux-x64-musl linux-arm64 linux-arm64-musl darwin-x64 darwin-arm64 windows-x64"

tmp_dir=""
# What the server answered last where that was no file, such as 403 (download).
server_answer=""
# Empty until the signature check was readied (prepare_signature_check).
signature_checker=""
download_headers=""
install_clock=""
staged_path=""
previous_path=""
older_kept=""
move_failed=no
packed_path=""
staged_notices_path=""
staged_dir=""
notices_backup_path=""
notices_destination=""
notices_replaced=no
keep_notices_backup=no
# Which openssl performs the signature check. Resolved for real below, because
# the one on PATH is not always one that can do the job. Defaulted here so no
# path can reach it unset.
openssl_bin="openssl"

# ---------------------------------------------------------------- output ---

say() {
	printf '%s\n' "$*"
}

# For the screen only. The added newline lets awk show even a final newline
# in the argument. Read bytes so printable UTF-8 passes through unchanged.
show_connect_arg() {
	printf " '"
	printf '%s\n' "$1" | LC_ALL=C awk '
		function high(b, n) { for (n = 128; n < 192; n++) if (sprintf("%c", n) == b) return n; return 0 }
		BEGIN { for (i = 1; i < 160; i++) bytes = bytes sprintf("%c", i) }
		NR > 1 { printf "\\x0A" }
		{
			for (i = 1; i <= length($0); i++) {
				c = substr($0, i, 1)
				if (c == "\047") printf "\047\\\047\047"
				else if (c == "\\") printf "\\\\"
				else if (c ~ /[\001-\037\177]/) printf "\\x%02X", index(bytes, c)
				# Signs that hide or turn text: U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069.
				else if (c == "\342" && substr($0, i+1, 2) ~ /^(\200[\213-\217\252-\256]|\201[\246-\251])$/) {
					printf "\\xE2\\x%02X\\x%02X", high(substr($0, i+1, 1)), high(substr($0, i+2, 1))
					i += 2
				}
				else if (c == "\302" && substr($0, i+1, 1) ~ /[\200-\237]/)
					printf "\\x%02X", index(bytes, substr($0, ++i, 1))
				else printf "%s", c
			}
		}'
	printf "'"
}

# Colour, and lines that go when their work is done, only on a terminal that
# can: a file or a pipe gets plain whole lines. This file stays ASCII, so the
# check mark is written by its bytes, and only where the locale is UTF-8.
live=no
green=""
dim=""
plain=""
if [ -t 1 ] && [ "${TERM:-dumb}" != dumb ]; then
	live=yes
	if [ -z "${NO_COLOR:-}" ]; then
		green="$(printf '\033[32m')"
		dim="$(printf '\033[2m')"
		plain="$(printf '\033[0m')"
	fi
fi
mark="+"
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
*[Uu][Tt][Ff]-8* | *[Uu][Tt][Ff]8*) mark="$(printf '\342\234\223')" ;;
esac
# How many lines stand on the screen only while the program downloads.
waiting=0
# The end says that the signature was checked only where this start checked it.
signature_checked=no

say_dim() {
	say "${dim}$*${plain}"
}

# Takes away what stood only for the download.
settle() {
	while [ "$live" = yes ] && [ "$waiting" -gt 0 ]; do
		printf '\033[1A\r\033[2K'
		waiting=$((waiting - 1))
	done
	waiting=0
}

say_done() {
	settle
	say "  ${green}${mark}${plain} $*"
}

# First argument is the failure. Every argument after it is an indented line of
# context under it. Always the last thing this script does.
die() {
	printf 'rightnow install: %s\n' "$1" >&2
	shift
	for die_line in "$@"; do
		printf '  %s\n' "$die_line" >&2
	done
	exit 1
}

have() {
	command -v "$1" >/dev/null 2>&1
}

# True when $1 is a launcher of an older, unrelated program also named rightnow
# (the Python package rightnow-cli 1.x): the bash wrapper its installer wrote
# into ~/.local/bin (`source <venv>/bin/activate`, then `exec rightnow "$@"`),
# or a pip launcher of its module rightnow_cli. Only a small plain file is read;
# a link, a folder or a binary is never one.
is_older_rightnow() {
	[ ! -L "$1" ] && [ -f "$1" ] || return 1
	older_size="$(wc -c <"$1" 2>/dev/null | tr -d ' ')" || return 1
	[ -n "$older_size" ] && [ "$older_size" -le 4096 ] || return 1
	grep -q 'rightnow_cli' "$1" 2>/dev/null && return 0
	head -n 1 "$1" | grep -q '^#!/bin/bash' &&
		grep -q '/bin/activate"$' "$1" &&
		grep -q '^exec rightnow "\$@"$' "$1"
}

# True when the file $1 holds two texts that every build of this CLI carries: the
# name of its trace format and the address of its API. No program is run to find
# out what it is, and the notices beside it prove nothing: they can be left over.
holds_our_texts() {
	[ -f "$1" ] && LC_ALL=C grep -aFq 'rightnow-trace.v1' <"$1" 2>/dev/null &&
		LC_ALL=C grep -aFq 'rightnowai.co/api/cli/v1' <"$1" 2>/dev/null
}

# True when the name $1 can be taken: it is free, this CLI stands there, or the
# old Python launcher, which is set aside. A link is never taken.
may_take() {
	[ -e "$1" ] || [ -L "$1" ] || return 0
	[ ! -L "$1" ] || return 1
	if holds_our_texts "$1"; then return 0; fi
	[ -z "$exe_suffix" ] && is_older_rightnow "$1"
}

stop_install_clock() {
	[ -n "$install_clock" ] || return 0
	kill "$install_clock" 2>/dev/null || :
	wait "$install_clock" 2>/dev/null || :
	install_clock=""
}

cleanup() {
	trap '' INT TERM HUP
	set +e
	stop_install_clock
	# Restore the program before a failed removal can leave its name empty.
	if [ -n "$previous_path" ] && [ -e "$previous_path" ] && [ ! -e "$destination" ]; then
		mv -f "$previous_path" "$destination" 2>/dev/null ||
			printf 'rightnow install: there is no rightnow now. The older one is kept at %s\n' "$previous_path" >&2
	fi
	if [ -n "$older_kept" ] && [ -e "$older_kept" ] && [ ! -e "$destination" ]; then
		mv "$older_kept" "$destination" 2>/dev/null ||
			printf 'rightnow install: the older program named rightnow is kept at %s\n' "$older_kept" >&2
	fi
	# The binary rename is the commit point. Until its staged copy disappears,
	# restore attribution too, including a notices rename that failed midway.
	# A scanner can take that copy away as well, so a move that failed says so itself.
	if [ "$notices_replaced" = yes ] && { [ "$move_failed" = yes ] || { [ -n "$staged_path" ] && [ -e "$staged_path" ]; }; }; then
		if [ -n "$notices_backup_path" ] && { [ -e "$notices_backup_path" ] || [ -L "$notices_backup_path" ]; }; then
			if ! mv -f "$notices_backup_path" "$notices_destination"; then
				printf 'rightnow install: could not restore previous notices. They remain at %s\n' "$notices_backup_path" >&2
				keep_notices_backup=yes
			fi
		elif [ -e "$notices_destination" ] || [ -L "$notices_destination" ]; then
			rm -f "$notices_destination" || printf 'rightnow install: could not remove notices at %s\n' "$notices_destination" >&2
		fi
	fi
	if [ -n "$download_headers" ]; then rm -f "$download_headers"; fi
	if [ -n "$staged_notices_path" ] && [ -e "$staged_notices_path" ]; then
		rm -f "$staged_notices_path"
	fi
	if [ "$keep_notices_backup" = no ] && [ -n "$notices_backup_path" ] && { [ -e "$notices_backup_path" ] || [ -L "$notices_backup_path" ]; }; then
		rm -f "$notices_backup_path"
	fi
	if [ -n "$tmp_dir" ] && [ -d "$tmp_dir" ]; then
		rm -rf "$tmp_dir"
	fi
	# A half-written binary in the install directory is worse than no binary,
	# and it is a dotfile the user did not ask for. It never survives us.
	if [ -n "$staged_path" ] && [ -e "$staged_path" ]; then
		rm -f "$staged_path"
	fi
	if [ -n "$packed_path" ]; then rm -f "$packed_path"; fi
	if [ -n "$staged_dir" ] && [ -d "$staged_dir" ]; then
		rm -f "$staged_dir/$BINARY_NAME$exe_suffix.install"
		rmdir "$staged_dir" 2>/dev/null ||
			printf 'rightnow install: could not remove the staging folder %s\n' "$staged_dir" >&2
	fi
}

trap 'cleanup' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

usage() {
	cat <<'USAGE'
Installs the rightnow CLI.

  --version VALUE       Release to install, "2.6.50" or "v2.6.50". Default: newest.
  --install-dir PATH    Where to put the binary. Default: $HOME/.local/bin, or
                        $HOME/.local/share/rightnow-cli/bin where another
                        program named rightnow is in the first.
  --base-url URL        HTTPS directory URL or an explicit file:/// mirror.
  --target NAME         Build to fetch, such as linux-x64. Default: detected.
                        It must run on this machine for the --version check.
  --login               Then sign in, with the program just installed. A person
                        presses Authorize in the browser.
  --connect             Then run rightnow connect. It asks before lending.
                        Put its arguments after --, as in --connect -- --hours 4.
  -h, --help            This text.

On Windows, run it in Git Bash (it comes with Git for Windows), MSYS2 or Cygwin,
or in PowerShell: irm https://www.rightnowai.co/cli/install.ps1 | iex

Use outbound HTTPS on port 443. The installer comes from www.rightnowai.co
and downloads the program from releases.rightnowai.co. Sign-in and API
requests use www.rightnowai.co. Kit downloads use kits.rightnowai.co and storage.googleapis.com.
Allow only the hosts you need. Never share a signed download link.

The same values are read from RIGHTNOW_VERSION, RIGHTNOW_INSTALL_DIR,
RIGHTNOW_INSTALL_BASE_URL and RIGHTNOW_TARGET, and --login from RIGHTNOW_LOGIN=1.

The newest official release must meet the minimum version. A mirror must
meet that minimum too. A prerelease of that minimum from a mirror counts as
older. For an older release, pin it with --version or RIGHTNOW_VERSION and set
RIGHTNOW_ALLOW_OLD=1. Signature checks still apply.

All mirrors, including file:/// folders, require a signed SHA256SUMS and a
matching checksum. To replace a different binary from a mirror, choose the
exact release with --version or RIGHTNOW_VERSION. A clean install or an
identical reinstall needs no pin.

The installer checks the release signature with openssl (OpenSSL 3.0 or newer),
ssh-keygen (OpenSSH 8.2 or newer) or Python 2.6 or newer, in that order.
By default, if no checker works, the install stops before downloading anything.
RIGHTNOW_ALLOW_UNSIGNED=1 applies only to the default release source.
With no pinned release key this installer installs nothing.
USAGE
}

# ----------------------------------------------------------- the options ---

# Shift only this function's arguments. The installer keeps the original "$@" for exec.
check_connect_args() {
	connect_options='--hours --until --between --weekend --model --fetch-model --revision --disk-gb --gpus --ask-each'
	seen=''
	while [ "$#" -gt 0 ]; do
		option=${1%%=*}
		allowed=no
		for candidate in $connect_options; do
			if [ "$option" = "$candidate" ]; then allowed=yes; break; fi
		done
		if [ "$allowed" = no ]; then
			case "$option" in
			--stop | --go | --not-now | --remove-python | --force | --agreed | --status | --watch | --show)
				die "$option can't be handed on here. Run rightnow connect $option yourself."
				;;
			esac
			die "--connect takes only: $(printf '%s' "$connect_options" | sed 's/ /, /g')."
		fi
		case " $seen " in
		*" $option "*) die "Give $option only once." ;;
		esac
		seen="$seen $option"
		if [ "$option" = --ask-each ]; then
			[ "$1" = "$option" ] || die "$option takes no value."
			shift
			continue
		fi
		case "$1" in
		*=*) value=${1#*=} ;;
		*)
			shift
			[ "$#" -gt 0 ] || die "$option needs a value."
			case "$1" in --*) die "$option needs a value." ;; esac
			value=$1
			;;
		esac
		[ -n "$value" ] || die "$option needs a value."
		# Ignore surrounding whitespace only when checking for a pasted answer.
		reply=${value#"${value%%[![:space:]]*}"}
		reply=${reply%"${reply##*[![:space:]]}"}
		case "$reply" in
		[Yy] | [Yy][Ee][Ss]) die "$option can't take an answer here." ;;
		esac
		shift
	done
}

version_req="${RIGHTNOW_VERSION:-}"
install_dir="${RIGHTNOW_INSTALL_DIR:-}"
base_url="${RIGHTNOW_INSTALL_BASE_URL:-}"
forced_target="${RIGHTNOW_TARGET:-}"
# Read once, compared against the literal 1 and nothing else. A hatch that
# opens for "0", "false" or an empty accident is not a deliberate act.
allow_unsigned="${RIGHTNOW_ALLOW_UNSIGNED:-}"

# Compared against the literal 1 as well: nobody is sent to a sign-in by accident.
sign_in=no
connect_after=no
if [ "${RIGHTNOW_LOGIN:-}" = 1 ]; then sign_in=yes; fi

# Flags win over the environment: they are the more recent, more deliberate
# statement of intent, and on a piped install they are the only one available.
while [ "$#" -gt 0 ]; do
	case "$1" in
	--version)
		[ "$#" -ge 2 ] && [ "$2" != -- ] || die "--version needs a value, for example --version 2.6.50."
		version_req="$2"
		shift
		;;
	--version=*) version_req="${1#--version=}" ;;
	--install-dir)
		[ "$#" -ge 2 ] && [ "$2" != -- ] || die "--install-dir needs a path."
		install_dir="$2"
		shift
		;;
	--install-dir=*) install_dir="${1#--install-dir=}" ;;
	--base-url)
		[ "$#" -ge 2 ] && [ "$2" != -- ] || die "--base-url needs a URL."
		base_url="$2"
		shift
		;;
	--base-url=*) base_url="${1#--base-url=}" ;;
	--target)
		[ "$#" -ge 2 ] && [ "$2" != -- ] || die "--target needs a value, for example linux-x64."
		forced_target="$2"
		shift
		;;
	--target=*) forced_target="${1#--target=}" ;;
	--login) sign_in=yes ;;
	--connect) connect_after=yes ;;
	--)
		[ "$connect_after" = yes ] || die "Use -- only after --connect."
		shift
		check_connect_args "$@"
		break
		;;
	-h | --help)
		usage
		exit 0
		;;
	*)
		die "unknown option: ${1%%=*}" "Run with --help to see what this accepts."
		;;
	esac
	shift
done

if [ -n "$base_url" ] && [ "$allow_unsigned" = 1 ]; then
	die "Mirrors require a verified release signature." \
		"Unset RIGHTNOW_ALLOW_UNSIGNED and use a signed release."
fi

dir_named=yes
if [ -z "$install_dir" ]; then
	if [ -z "${HOME:-}" ]; then
		die "HOME is not set, so there is no default install directory." \
			"Pass one: --install-dir /usr/local/bin"
	fi
	dir_named=no
	install_dir="$HOME/.local/bin"
fi

# ------------------------------------------------------- what machine is this

needs_libstdcxx=no
if [ -n "$forced_target" ]; then
	target="$forced_target"
	target_supported=no
	for candidate in $SUPPORTED_TARGETS; do
		if [ "$candidate" = "$target" ]; then target_supported=yes; fi
	done
	if [ "$target_supported" != yes ]; then
		die "unknown target: $target" \
			"Builds that exist: $SUPPORTED_TARGETS"
	fi
else
	uname_s="$(uname -s 2>/dev/null || echo unknown)"
	uname_m="$(uname -m 2>/dev/null || echo unknown)"

	case "$uname_s" in
	Linux) target_os=linux ;;
	Darwin) target_os=darwin ;;
	MINGW* | MSYS* | CYGWIN*) target_os=windows ;;
	Windows_NT)
		die "this shell reports Windows_NT and lacks the tools this installer checks the download with." \
			"In PowerShell run: irm https://www.rightnowai.co/cli/install.ps1 | iex" \
			"or in Git Bash (it comes with Git for Windows): curl -fsSL https://www.rightnowai.co/cli/install.sh | sh"
		;;
	*)
		die "unsupported operating system: uname -s reported '$uname_s'." \
			"There are builds for Linux and macOS only." \
			"If that report is wrong, force it: --target linux-x64"
		;;
	esac

	case "$uname_m" in
	x86_64 | amd64 | x64) target_arch=x64 ;;
	aarch64 | arm64) target_arch=arm64 ;;
	*)
		die "unsupported CPU architecture: uname -m reported '$uname_m'." \
			"There are builds for x86_64 and arm64 only."
		;;
	esac

	# A shell running under Rosetta on an Apple-silicon Mac reports x86_64;
	# the native build is the right one there.
	if [ "$target_os" = darwin ] && [ "$target_arch" = x64 ] &&
		[ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
		target_arch=arm64
	fi

	# There is one Windows build, for x64. Windows 11 on Arm runs it under its
	# x64 emulation, and the run check below proves it starts before it is used.
	if [ "$target_os" = windows ]; then
		target_arch=x64
	fi

	# musl is a different C library, not a different flavour of the same one.
	# A glibc binary on Alpine dies with a loader error that reads like a
	# corrupt download, so detect it here and ask for the right file.
	target_libc=""
	libc_known=no
	if [ "$target_os" = linux ]; then
		if have ldd; then
			# No pipeline: musl's ldd exits non-zero even when it answers,
			# and under pipefail that would swallow the detection.
			ldd_report="$( (ldd --version) 2>&1 || true)"
			case "$ldd_report" in
			*musl*) target_libc="-musl" ;;
			# A glibc system may also carry musl's loader (Debian's musl
			# package, for static builds): when ldd names glibc, it is glibc.
			*GLIBC* | *"GNU libc"* | *"GNU C Library"*) libc_known=yes ;;
			esac
		fi
		if [ -z "$target_libc" ] && [ "$libc_known" != yes ]; then
			for loader in /lib/ld-musl-*.so.1; do
				if [ -e "$loader" ]; then target_libc="-musl"; fi
				break
			done
		fi
	fi

	# The musl build links against libstdc++ and libgcc, which a bare Alpine
	# does not carry. Without them the binary installs perfectly and then dies
	# on first run with a wall of "Error relocating ... symbol not found" and
	# exit 127, which reads like a corrupt download and is not. Say so now,
	# while the reader is still looking at this terminal, rather than letting
	# them discover it later. This is a note, not a refusal: the file may
	# already be present under a name we did not look for, and being wrong
	# here must not stop an install that would have worked.
	if [ "$target_libc" = "-musl" ]; then
		if ! ls /usr/lib/libstdc++.so.* >/dev/null 2>&1; then
			needs_libstdcxx=yes
		fi
	fi

	target="${target_os}-${target_arch}${target_libc}"
fi

# Windows runs a program by its .exe name: the release file and the installed
# one both carry it.
exe_suffix=""
case "$target" in windows-*) exe_suffix=".exe" ;; esac
artifact="${BINARY_NAME}-${target}${exe_suffix}"

# ---------------------------------------------------------------- the tools

# The one line that installs a package here, from the package manager this
# machine has. Nothing when none of them is known.
package_line() {
	as_root="sudo "
	if [ "$(id -u 2>/dev/null || echo 1)" = 0 ]; then as_root=""; fi
	if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
		printf 'brew install %s' "$1"
	elif have dnf; then
		printf '%sdnf install %s' "$as_root" "$1"
	elif have microdnf; then
		printf '%smicrodnf install %s' "$as_root" "$1"
	elif have yum; then
		printf '%syum install %s' "$as_root" "$1"
	elif have apt-get; then
		printf '%sapt-get install %s' "$as_root" "$1"
	elif have apk; then
		printf '%sapk add %s' "$as_root" "$1"
	elif have zypper; then
		printf '%szypper install %s' "$as_root" "$1"
	elif have pacman; then
		printf '%spacman -S %s' "$as_root" "$1"
	fi
}

# Everything that could refuse is checked before a single byte is transferred.
# Discovering there is no way to verify a checksum after pulling down a hundred
# megabytes would be an insult.
download_tool=""
if have curl; then
	download_tool=curl
elif have wget; then
	if wget --no-config --version >/dev/null 2>&1; then
		download_tool=wget
	else
		case "$(wget --help 2>&1 || true)" in
		*BusyBox*) download_tool=wget-busybox ;;
		esac
	fi
fi
if [ -z "$download_tool" ]; then
	case "$base_url" in
	file:///*) download_tool=local ;;
	*)
		curl_line="$(package_line curl)"
		if [ -n "$curl_line" ]; then curl_line="Install it with: ${curl_line}"; else curl_line="Install it with the package manager of this system."; fi
		die "curl is required. Nothing has been installed." "$curl_line" "Then run the line again." ;;
	esac
fi

if have sha256sum; then
	sha_tool=sha256sum
elif have shasum; then
	sha_tool=shasum
elif have openssl; then
	sha_tool=openssl
else
	die "no way to verify a checksum: none of sha256sum, shasum or openssl is installed." \
		"Refusing to install bytes that cannot be checked against the published hash." \
		"Install coreutils (sha256sum) or openssl, then run this again."
fi

sha256_of() {
	case "$sha_tool" in
	# From stdin, so no file name is printed: a backslash or newline in the
	# path would make these tools escape their output line.
	sha256sum) sha256sum <"$1" | awk '{print $1}' ;;
	shasum) shasum -a 256 <"$1" | awk '{print $1}' ;;
	openssl) openssl dgst -sha256 <"$1" | awk '{print $NF}' ;;
	esac
}

# Return nothing only when the exact filename is absent. Duplicate, malformed,
# or hashless entries remain errors rather than becoming optional downloads.
manifest_checksum() {
	awk -v want="$1" '
		{
			sub(/\r$/, "")
			listed = 0
			for (field = 1; field <= NF; field++) {
				if ($field == want || $field == "*" want) listed = 1
			}
			if (listed) {
				count++
				hash = $1
				if (NF != 2 || ($2 != want && $2 != "*" want)) malformed = 1
			}
		}
		END {
			if (count == 0) exit
			if (count > 1) print "duplicate"
			else if (malformed) print "invalid"
			else print hash
		}' "$2"
}

# ------------------------------------------------------------ the transfers

# $1 url, $2 destination, $3 "quiet" or "progress". A hundred megabytes with no
# progress bar looks like a hang, so the binary gets one and the small files
# do not.
require_https_url() {
	case "$1" in
	https://*) ;;
	*) die "Downloads require an HTTPS URL." ;;
	esac
	download_authority="${1#https://}"
	download_authority="${download_authority%%[/?#]*}"
	case "$download_authority" in
	"" | *@* | *\\*) die "Downloads require an HTTPS URL without user information." ;;
	esac
	case "$1" in
	*[![:graph:]]*) die "Download URLs must not contain whitespace or control characters." ;;
	esac
}

# Only the explicitly selected mirror can authorize a local transfer. No
# response header may switch a remote download to a file or network share.
local_mirror_path() {
	case "$1" in file:///*) local_path="${1#file://}" ;; *) return 1 ;; esac
	case "$local_path" in
	//* | *'?'* | *'#'* | *'\\'*) return 1 ;;
	esac
	# Match control bytes, not locale-dependent printable characters. Local
	# filename bytes, including UTF-8 under LC_ALL=C, must survive unchanged.
	[ "$local_path" = "$(printf '%s' "$local_path" | LC_ALL=C tr -d '\001-\037\177')" ] || return 1
	# Decode URI bytes without interpreting escapes as shell source.
	local_encoded="$local_path"
	local_path=""
	while [ -n "$local_encoded" ]; do
		case "$local_encoded" in
		%*)
			local_hex=$(printf '%.2s' "${local_encoded#%}")
			case "$local_hex" in [0-9A-Fa-f][0-9A-Fa-f]) ;; *) return 1 ;; esac
			case "$local_hex" in 0? | 1? | 7[fF] | 5[cC]) return 1 ;; esac
			local_oct=$(printf '%03o' "0x$local_hex")
			local_path="$local_path$(printf "\\$local_oct")"
			local_encoded="${local_encoded#???}"
			;;
		*)
			local_char="${local_encoded%"${local_encoded#?}"}"
			local_path="$local_path$local_char"
			local_encoded="${local_encoded#?}"
			;;
		esac
	done
	case "$local_path" in //*) return 1 ;; esac
}

# GNU Wget's https-only option applies to recursive links. max-redirect=0
# refuses before requesting the next URL, so this loop validates every hop.
# See GNU wget's doc/wget.texi and src/retr.c for the semantics relied on here.
# BusyBox lacks those controls and keeps its native redirects. Remote downloads
# therefore require a verified release signature before their bytes are used.
wget_https() {
	wget_url="$1"
	wget_destination="$2"
	wget_redirects=0
	wget_code=""
	download_headers=$(mktemp "${TMPDIR:-/tmp}/rightnow-headers.XXXXXX") || return 1
	while :; do
		require_https_url "$wget_url"
		wget_status=0
		if [ "$download_tool" = wget-busybox ]; then
			wget -S -T 60 -O "$wget_destination" "$wget_url" 2>"$download_headers" || wget_status=$?
		else
			wget --no-config --server-response --max-redirect=0 --https-only \
				--timeout=60 --tries=1 --output-document="$wget_destination" "$wget_url" 2>"$download_headers" || wget_status=$?
		fi
		wget_code=$(awk '/^  HTTP\/[0-9.]+ [0-9][0-9][0-9]/ { code=substr($2, 1, 3) } END { print code }' "$download_headers")
		case "$wget_code" in
		301 | 302 | 303 | 307 | 308)
			[ "$wget_redirects" -lt 5 ] || break
			wget_location=$(awk '/^  HTTP\// { location="" } /^[ \t]+[Ll][Oo][Cc][Aa][Tt][Ii][Oo][Nn]:/ { sub(/^[ \t]+[^:]+:[ \t]*/, ""); sub(/\r$/, ""); sub(/ \[following\]$/, ""); location=$0 } END { print location }' "$download_headers")
			[ -n "$wget_location" ] || break
			wget_origin="${wget_url#https://}"
			wget_origin="https://${wget_origin%%[/?#]*}"
			case "$wget_location" in
			https://*) wget_url="$wget_location" ;;
			//*) wget_url="https:$wget_location" ;;
			/*) wget_url="$wget_origin$wget_location" ;;
			\?*) wget_url="${wget_url%%[?#]*}$wget_location" ;;
			\#*) wget_url="${wget_url%%#*}$wget_location" ;;
			*:*) break ;;
			*) wget_url="${wget_url%%[?#]*}"; wget_url="${wget_url%/*}/$wget_location" ;;
			esac
			wget_redirects=$((wget_redirects + 1))
			;;
		200)
			if [ "$wget_status" -eq 0 ]; then
				rm -f "$download_headers"; download_headers=""
				wget_final_url="$wget_url"
				return 0
			fi
			break ;;
		*) break ;;
		esac
	done
	# GNU wget ends with 3 when it cannot write. BusyBox has one number for
	# every failure and names this one on a line of its own (a header of the
	# server starts with two spaces, so it can never pass for that line).
	if [ "$wget_status" -ne 0 ] && [ "$download_tool" = wget-busybox ] &&
		grep -Eqi '^wget: .*(short write|write error|no space left|quota)' "$download_headers"; then
		wget_status=3
	fi
	rm -f "$download_headers"; download_headers=""
	wget_broke=no
	if [ "$wget_code" = 200 ] && [ -s "$wget_destination" ]; then wget_broke=yes; fi
	if [ "$wget_destination" != /dev/null ]; then rm -f "$wget_destination"; fi
	case "$wget_code" in 404 | 410) return 22 ;; esac
	if [ "$wget_status" -eq 3 ]; then return 23; fi
	if [ "$wget_broke" = yes ]; then return 18; fi
	if [ "$wget_code" != 200 ]; then server_answer="$wget_code"; fi
	return 1
}

# The free space, in whole MB, of the disk that folder $1 lies on. Nothing where
# df is missing or answers in another shape. The column before the percentage,
# because the name of a disk may hold spaces.
free_mb() {
	LC_ALL=C df -Pk "$1" 2>/dev/null |
		awk 'NR > 1 { for (i = 2; i <= NF; i++) if ($i ~ /^[0-9]+%$/) { if ($(i - 1) ~ /^[0-9]+$/) printf "%d", $(i - 1) / 1024; exit } }' || true
}

# Whether the server has no file at $1: 404 or 410. curl keeps the number to
# itself with --fail and its output is the file, so one small request without a
# body asks again, only after a refusal. Leaves any other number in server_answer.
file_is_missing() {
	case "$1" in file:///*) return 0 ;; esac
	case "$download_tool" in wget | wget-busybox) return 0 ;; esac
	server_answer="$(curl --disable --silent --head --location \
		--proto '=https' --proto-redir '=https' --max-redirs 5 \
		--connect-timeout 20 --max-time 20 --output /dev/null --write-out '%{http_code}' "$1" 2>/dev/null)" || true
	case "$server_answer" in
	404 | 410) return 0 ;;
	[45][0-9][0-9]) ;;
	*) server_answer="" ;;
	esac
	return 1
}

# Ends the install with the reason a transfer gave, where a person can act on it:
# $1 what download returned, $2 the folder it wrote into, $3 the MB needed there,
# $4 what to do beside freeing space. Returns for every other status.
die_for_transfer() {
	case "$1" in
	18) die "The download broke off. Run the line again." "Nothing has been installed." "$OTHER_WAY_HINT" ;;
	23)
		space="$(free_mb "$2")"
		if [ -n "$space" ] && [ "$space" -lt "$3" ]; then
			die "not enough free space in $2" \
				"It has ${space} MB free and RightNow needs $3 MB there. Nothing has been installed." \
				"Free some space, or $4. Then run the line again."
		fi
		die "could not write to $2" \
			"RightNow needs $3 MB there. A full disk or a limit on your account stops it. Nothing has been installed." \
			"Free some space, or $4. Then run the line again." ;;
	esac
}

# Returns 0, or why there is no file: 22 the server refused or has none, 23 it
# could not be written, 18 the line broke off or stood still after its first
# bytes, anything else no answer. A half file never stays.
download() {
	# curl draws its own line at a terminal. A pipe can otherwise hear nothing
	# for minutes. The signed list names no size, so report actual bytes only.
	if [ "$connect_after" != yes ] || [ "$3" != progress ] || { [ "$live" = yes ] && [ -t 2 ]; }; then
		download_file "$@"
		return $?
	fi
	case "$1" in file:///*) download_file "$@"; return $? ;; esac
	(
		trap - EXIT INT TERM HUP
		while sleep 8 >/dev/null 2>&1 && kill -0 "$$" 2>/dev/null && [ -d "$staged_dir" ]; do
			size=0
			if [ -f "$2" ]; then size="$(wc -c <"$2" | tr -d ' ')" || size=0; fi
			printf '  Downloading rightnow, %s bytes so far.\n' "$size" >&2
		done
	) </dev/null &
	install_clock=$!
	if download_file "$@"; then transfer_status=0; else transfer_status=$?; fi
	stop_install_clock
	return "$transfer_status"
}

download_file() {
	server_answer=""
	case "$1" in
	file:///*)
		[ -n "$base_url" ] && [ "${1%/*}" = "${base_url%/}" ] && local_mirror_path "$1" || die "Downloads require HTTPS or an explicit local file mirror."
		[ -e "$local_path" ] || return 22
		if cp "$local_path" "$2" 2>/dev/null; then return 0; fi
		rm -f "$2"
		if [ -f "$local_path" ] && [ -r "$local_path" ]; then return 23; fi
		return 1 ;;
	esac
	require_https_url "$1"
	case "$download_tool" in wget | wget-busybox) wget_https "$1" "$2"; return $? ;; esac
	# The binary (progress) has no total time cap: on a slow link it may take
	# longer than any fixed limit, and --speed-limit already ends a stalled
	# transfer. The small files keep a cap.
	# curl draws its bar only where a person watches, never into a log.
	if [ "$3" = progress ]; then
		download_display=--silent
		if [ "$live" = yes ] && [ -t 2 ]; then
			download_display=--progress-bar
			waiting=$((waiting + 1))
		fi
		download_cap=0
	else
		download_display=--silent
		download_cap=120
	fi
	# --disable must be first: a user's curlrc must not enable insecure TLS or
	# add output files. Restrict both the initial URL and every redirect.
	# The shell opens the output file, not curl: a curl installed as a snap
	# cannot write under /tmp or a hidden directory in HOME.
	# What curl says goes into curl_said. Where it draws its bar it writes to the
	# screen by itself, so there it is told to keep its error line.
	curl_errors=1 curl_tells=--show-error
	if [ "$download_display" != --silent ]; then curl_errors=4 curl_tells=--no-show-error; fi
	if { curl_said="$(curl --disable --fail "$curl_tells" --location \
		--proto '=https' --proto-redir '=https' --max-redirs 5 \
		--connect-timeout 20 --max-time "$download_cap" --speed-limit 1024 --speed-time 60 \
		--max-filesize 536870912 \
		"$download_display" "$1" 2>&"$curl_errors" >"$2")"; } 4>&2; then
		# A small file waits in curl's buffer until its end, and a curl whose
		# last write finds a full disk can still say 0. An empty file on a full
		# disk is that, never what the server sent.
		if [ -s "$2" ] || [ "$(free_mb "${2%/*}")" != 0 ]; then return 0; fi
		download_status=23
	else
		download_status=$?
		# curl puts words of the server into some of its lines: the text of a
		# refusal, the name in a certificate, a redirect's protocol, an encoding,
		# a chunk's size, a header of HTTP/2. Those stay out. They can hold a
		# line break, so nothing after such a line is told.
		if [ -n "$curl_said" ]; then
			printf '%s\n' "$curl_said" | LC_ALL=C sed -e 's/\(returned error: [0-9][0-9][0-9]\).*/\1/' \
				-e "s/ subject name ['(].*/ is for another name/" \
				-e 's/Protocol ".*" /The protocol asked for is /' \
				-e 's/\(Transfer-Encoding\) (.*/\1 is not what was asked for/' \
				-e 's/\(chunk size\): .*/\1/' -e 's/, name: \[.*//' -e 't cut' -e b -e ':cut' -e q | LC_ALL=C tr -cd '\012\040-\176' >&2
		fi
		# 22 is a refusal, 23 a write that failed, 63 a file over the limit.
		case "$download_status" in
		22 | 23 | 63) ;;
		*) if [ -s "$2" ]; then download_status=18; fi ;;
		esac
	fi
	rm -f "$2"
	return "$download_status"
}

# Resolve the newest release from the download base. The address
# ${DOWNLOAD_BASE_DEFAULT}/latest serves a plain text body of one line: the
# version, like "0.1.0", with no leading "v". It is fetched with the same
# downloader helpers every file transfer uses, so HTTPS-only rules and the
# redirect handling apply here too, and the answer is held to a strict
# version shape before it is trusted for anything else.
# True when release $1 is older than release $2, by major, minor and patch (a
# -suffix is ignored).
version_below() {
	awk -v a="$1" -v b="$2" 'BEGIN { sub(/-.*/, "", a); sub(/-.*/, "", b); split(a, x, "."); split(b, y, "."); for (i = 1; i <= 3; i++) { if (x[i] + 0 < y[i] + 0) exit 0; if (x[i] + 0 > y[i] + 0) exit 1 } exit 1 }'
}

resolve_latest_tag() {
	# This runs before the working temp directory exists, so it makes its own.
	latest_file="$(mktemp "${TMPDIR:-/tmp}/rightnow-latest.XXXXXX")" || return 1
	if download "${DOWNLOAD_BASE_DEFAULT}/latest" "$latest_file" quiet; then
		:
	else
		latest_status=$?
		rm -f "$latest_file"
		return "$latest_status"
	fi
	latest_version="$(tr -d '\000-\040\177' <"$latest_file")"
	rm -f "$latest_file"
	if [ -z "$latest_version" ]; then
		return 1
	fi
	# One line, one version. Anything that is not exactly this shape ends the
	# lookup rather than becoming a download address.
	case "$(printf '%s' "$latest_version" | LC_ALL=C grep -Ec '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]{1,20})?$' || true)" in
	1) ;;
	*) return 1 ;;
	esac
	printf '%s\n' "$latest_version"
}

# Mirror pins and the staged binary use the same bounded decimal spelling.
# Refuse newlines before grep, which would otherwise accept one matching line.
valid_mirror_version() {
	case "$1" in "" | *[!0-9A-Za-z.-]*) return 1 ;; esac
	printf '%s\n' "$1" | LC_ALL=C grep -Eq '^(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){2}(-[0-9A-Za-z.]{1,20})?$'
}

# A prerelease of the stable floor is older than the floor. An exception
# requires both a matching explicit selection and the old-version opt-in.
require_mirror_floor() {
	case "$1" in
	"$MIN_RELEASE"-*) ;;
	*) version_below "$1" "$MIN_RELEASE" || return 0 ;;
	esac
	if [ "$1" != "$version_pin" ] || [ "${RIGHTNOW_ALLOW_OLD:-}" != 1 ]; then
		die "$1 is older than $MIN_RELEASE, the oldest this installer takes." \
			"Nothing has been replaced. Choose a current release or see --help for older versions."
	fi
}

# ------------------------------------------------------ the release signature

# The public half of the release signing key, pinned here as a literal.
#
# It is deliberately not downloaded. A key fetched from the same host as the
# artifact proves nothing, because whoever is in a position to replace one is
# in a position to replace the other, and would simply serve a matching pair.
# Pinning it means the only way to change which key this installer trusts is
# to change this installer.
#
# The fingerprint is sha256 over the raw 32 byte public key, which is the last
# 32 bytes of the SPKI DER. It is published alongside the release so the value
# below can be compared against a copy that did not arrive with this file.
#
# The key below is the RightNow CLI release key (Ed25519, held in RightNow's
# secret store, pinned here when the key was made). If
# RELEASE_KEY_FINGERPRINT is ever empty, prepare_signature_check refuses every
# install, and that refusal is not skippable by RIGHTNOW_ALLOW_UNSIGNED or by a
# --base-url mirror.
RELEASE_KEY_FINGERPRINT="234718cf3920ba73985a1f747e8929f08e88a95aa0af581843d3ef93009eb41f"

# The same key in ssh's form, for ssh-keygen. The tests, the signing step and the
# upload each hold it to the key below.
RELEASE_KEY_SSH="AAAAC3NzaC1lZDI1NTE5AAAAIKHqC8wvH7P22+RI183nuw4HP5wvmIMXNJ52qbHMIH8o"
SSH_NAMESPACE="rightnow-release"

write_release_key() {
	cat >"$1" <<'RIGHTNOW_RELEASE_KEY'
-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAoeoLzC8fs/bb5EjXzee7Dgc/nC+Ygxc0nnapscwgfyg=
-----END PUBLIC KEY-----
RIGHTNOW_RELEASE_KEY
}

# Can the openssl at $1 actually do Ed25519? Answered with a self contained
# round trip, not by parsing a version banner: make a throwaway key, sign a few
# bytes, verify them. It touches no network and costs milliseconds.
#
# The probe exists because a non-zero exit from openssl has two opposite
# meanings and no way to tell them apart from the exit code alone. macOS ships
# LibreSSL as /usr/bin/openssl, and LibreSSL's pkeyutl has no -rawin, so the
# real verification would fail there with a usage error rather than a
# cryptographic one. Treating that as an attack would refuse the install on
# every stock Mac, which is a self inflicted outage rather than security. Only
# a failure that happens AFTER this round trip has succeeded is evidence about
# the file we downloaded.
openssl_can_verify_ed25519() {
	probe_openssl="$1"
	probe_dir="${tmp_dir}/sigprobe"
	# Each candidate is judged on what it writes itself, never on a file the
	# previous candidate left behind.
	rm -rf "$probe_dir" >/dev/null 2>&1 || true
	mkdir -p "$probe_dir" || return 1
	printf 'rightnow' >"${probe_dir}/msg" || return 1
	"$probe_openssl" genpkey -algorithm ed25519 -out "${probe_dir}/probe.pem" >/dev/null 2>&1 || return 1
	"$probe_openssl" pkey -in "${probe_dir}/probe.pem" -pubout -out "${probe_dir}/probe.pub" >/dev/null 2>&1 || return 1
	"$probe_openssl" pkeyutl -sign -inkey "${probe_dir}/probe.pem" -rawin \
		-in "${probe_dir}/msg" -out "${probe_dir}/msg.sig" >/dev/null 2>&1 || return 1
	"$probe_openssl" pkeyutl -verify -pubin -inkey "${probe_dir}/probe.pub" -rawin \
		-in "${probe_dir}/msg" -sigfile "${probe_dir}/msg.sig" >/dev/null 2>&1 || return 1
	# The pinned key has to load in this openssl too, or the real verify would
	# fail for a reason that has nothing to do with the signature.
	"$probe_openssl" pkey -pubin -in "$release_key_path" -noout >/dev/null 2>&1 || return 1
	return 0
}

# The openssl that can do the job is not always the one on PATH, and on macOS
# it usually is not: /usr/bin/openssl is LibreSSL, so the probe above fails and
# the signature would go unchecked on a stock Mac. Homebrew's openssl@3 is a
# real OpenSSL and is frequently already installed; it is kept off PATH by
# design so it does not shadow the system one. So look where it actually lives,
# and run the SAME round trip against each candidate rather than assuming a
# path implies a capability. First one that passes wins.
#
# Sets openssl_bin and returns 0, or returns 1 having set openssl_seen to the
# first candidate that existed, for a message that can name what it tried.
resolve_openssl_for_ed25519() {
	openssl_bin=""
	openssl_seen=""

	for candidate in openssl \
		/opt/homebrew/opt/openssl@3/bin/openssl \
		/usr/local/opt/openssl@3/bin/openssl; do
		have "$candidate" || continue
		if [ -z "$openssl_seen" ]; then openssl_seen="$candidate"; fi
		if openssl_can_verify_ed25519 "$candidate"; then
			openssl_bin="$candidate"
			return 0
		fi
	done

	# Asked last, and only when it is needed, because it shells out to brew.
	# The two paths above are where brew puts openssl@3 on Apple silicon and on
	# Intel, so this only earns its keep on a non-default prefix.
	if have brew; then
		brew_prefix="$( (brew --prefix openssl@3) 2>/dev/null || true)"
		if [ -n "$brew_prefix" ] && have "${brew_prefix}/bin/openssl"; then
			if [ -z "$openssl_seen" ]; then openssl_seen="${brew_prefix}/bin/openssl"; fi
			if openssl_can_verify_ed25519 "${brew_prefix}/bin/openssl"; then
				openssl_bin="${brew_prefix}/bin/openssl"
				return 0
			fi
		fi
	fi

	return 1
}

# $1 the file, $2 its ssh signature, $3 the file that names the one trusted key.
ssh_signature_holds() {
	ssh-keygen -Y verify -f "$3" -I release -n "$SSH_NAMESPACE" -s "$2" <"$1" >/dev/null 2>&1
}

# $1 where to write it, $2 the key's base64. One key, for this one use.
write_ssh_signers() {
	printf 'release namespaces="%s" ssh-ed25519 %s\n' "$SSH_NAMESPACE" "$2" >"$1"
}

# Can the ssh-keygen here check an Ed25519 signature? Every macOS the CLI runs on
# has one that can (OpenSSH 8.2 or newer). Judged like openssl above: a throwaway
# key signs a few bytes, the check must hold for them and must fail for others.
ssh_keygen_can_verify() {
	have ssh-keygen || return 1
	probe_dir="${tmp_dir}/sshprobe"
	rm -rf "$probe_dir" >/dev/null 2>&1 || true
	mkdir -p "$probe_dir" || return 1
	printf 'rightnow' >"${probe_dir}/msg" || return 1
	printf 'changed' >"${probe_dir}/other" || return 1
	ssh-keygen -q -t ed25519 -N '' -C probe -f "${probe_dir}/key" </dev/null >/dev/null 2>&1 || return 1
	ssh-keygen -q -Y sign -f "${probe_dir}/key" -n "$SSH_NAMESPACE" "${probe_dir}/msg" </dev/null >/dev/null 2>&1 || return 1
	probe_key="$(awk '{print $2; exit}' "${probe_dir}/key.pub" 2>/dev/null)" || return 1
	[ -n "$probe_key" ] || return 1
	write_ssh_signers "${probe_dir}/signers" "$probe_key" || return 1
	ssh_signature_holds "${probe_dir}/msg" "${probe_dir}/msg.sig" "${probe_dir}/signers" || return 1
	if ssh_signature_holds "${probe_dir}/other" "${probe_dir}/msg.sig" "${probe_dir}/signers"; then return 1; fi
	return 0
}

# Older servers can have neither of the checks above, but still have the
# Python their package manager uses. Run only the code on stdin. Even before
# Python had isolated mode, an empty working directory, no site files and a
# clean environment keep local modules out of the check.
run_python() (
	unset CDPATH
	cd -P "$tmp_dir/python" || exit 1
	exec env -i PATH="$PATH" "$python_bin" -E -s -S "$@"
)

# Ed25519 verification only, RFC 8032 section 5.1.7. The probe checks the same
# code against section 7.1, tests 1 to 3, and changes to each input. Everything
# here is public. Extended coordinates keep inversions out of the scalar loops.
python_verifier() {
	# All files are in tmp_dir, one level up even with a relative TMPDIR.
	case "$1" in
	probe) python_word=ready ;;
	decode) python_word=decoded ;;
	verify) python_word=verified ;;
	*) return 1 ;;
	esac
	if [ "$#" -eq 3 ]; then set -- "$1" "../${2##*/}" "../${3##*/}"; fi
	python_reply="$tmp_dir/python-reply"
	run_python ${python_isolated:+"$python_isolated"} - "../${release_key_path##*/}" "$@" >"$python_reply" 2>/dev/null <<'RIGHTNOW_ED25519' || return $?
import sys
from binascii import a2b_base64, b2a_base64, hexlify, unhexlify
from hashlib import sha512

# A failed flag check must never put a newer Python into a less isolated mode.
if not getattr(sys.flags, 'isolated', True):
    sys.exit(1)

P = 2**255 - 19
L = 2**252 + 27742317777372353535851937790883648493
D = -121665 * pow(121666, P - 2, P) % P
SQRT_M1 = pow(2, (P - 1) // 4, P)

def little(data):
    return int(hexlify(data[::-1]), 16)

def point(data):
    if len(data) != 32:
        return None
    n = little(data)
    sign, y = n >> 255, n & (2**255 - 1)
    if y >= P:
        return None
    yy = y * y % P
    xx = (yy - 1) * pow(D * yy + 1, P - 2, P) % P
    x = pow(xx, (P + 3) // 8, P)
    if x * x % P != xx:
        x = x * SQRT_M1 % P
    if x * x % P != xx or (x == 0 and sign):
        return None
    if (x & 1) != sign:
        x = P - x
    return x, y, 1, x * y % P

B = point(unhexlify(b'58' + b'66' * 31))  # y = 4/5, even x

def add(p, q):
    x1, y1, z1, t1 = p
    x2, y2, z2, t2 = q
    a = (y1 - x1) * (y2 - x2) % P
    b = (y1 + x1) * (y2 + x2) % P
    c = 2 * D * t1 * t2 % P
    d = 2 * z1 * z2 % P
    e, f, g, h = b - a, d - c, d + c, b + a
    return e * f % P, g * h % P, f * g % P, e * h % P

def multiply(n, p):
    result = (0, 1, 1, 0)
    while n:
        if n & 1:
            result = add(result, p)
        p = add(p, p)
        n >>= 1
    return result

def verify(key, sig, message):
    if len(sig) != 64:
        return False
    s = little(sig[32:])
    if s >= L:
        return False
    a, r = point(key), point(sig[:32])
    if a is None or r is None:
        return False
    digest = sha512(sig[:32] + key)
    for block in message:
        digest.update(block)
    k = little(digest.digest()) % L
    # [S]B = R + [k]A, without multiplying either side by the cofactor.
    left = multiply(s, B)
    right = add(r, multiply(k, a))
    return ((left[0] * right[2] - right[0] * left[2]) % P == 0 and
            (left[1] * right[2] - right[1] * left[2]) % P == 0)

def flip(data, index):
    # TEST 1 has no message bit, so give it a single set bit.
    changed = bytearray(data or b'\x00')
    changed[index] ^= 1
    return bytes(changed)

def encode32(n):
    return unhexlify(('%064x' % n).encode('ascii'))[::-1]

def probe():
    # Noncanonical y and a sign bit on x = 0 must both fail to decode.
    if point(encode32(P)) is not None or point(encode32(2**255 + 1)) is not None:
        sys.exit(1)
    vectors = (
        (b'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a', b'',
         b'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155'
         b'5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b'),
        (b'3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c', b'72',
         b'92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da'
         b'085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00'),
        (b'fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025', b'af82',
         b'6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac'
         b'18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a'))
    for public, message, signature in vectors:
        key, msg, sig = map(unhexlify, (public, message, signature))
        large_s = encode32(little(sig[32:]) + L)
        if (not verify(key, sig, [msg]) or verify(key, sig, [flip(msg, 0)]) or
                verify(key, flip(sig, 0), [msg]) or verify(key, flip(sig, 32), [msg]) or
                verify(flip(key, 0), sig, [msg]) or verify(key, sig[:32] + large_s, [msg])):
            sys.exit(1)

def decode64(text):
    raw = a2b_base64(text)
    if b2a_base64(raw).strip() != text:
        sys.exit(1)
    return raw

key_path, action = sys.argv[1:3]
if action == 'decode':
    with open(sys.argv[3], 'rb') as source:
        raw = decode64(source.read(89))
    if len(raw) != 64:
        sys.exit(1)
    try:
        with open(sys.argv[4], 'wb') as dest:
            dest.write(raw)
    except IOError:
        sys.exit(23)
    sys.stdout.write('decoded')
else:
    with open(key_path, 'rb') as source:
        der = decode64(b''.join(source.read().splitlines()[1:-1]))
    if len(der) != 44:
        sys.exit(1)
    public = der[-32:]
    if action == 'probe':
        if point(public) is None:
            sys.exit(1)
        probe()
        sys.stdout.write('ready')
    elif action == 'verify':
        with open(sys.argv[4], 'rb') as source:
            sig = source.read(65)
        with open(sys.argv[3], 'rb') as sums:
            if not verify(public, sig, iter(lambda: sums.read(65536), b'')):
                sys.exit(1)
        sys.stdout.write('verified')
RIGHTNOW_ED25519
	# Shell variables can lose trailing newlines and NUL bytes. Check both
	# the byte count and the word, and only after a successful exit.
	[ "$(wc -c <"$python_reply")" -eq "${#python_word}" ] && [ "$(cat "$python_reply")" = "$python_word" ]
}

# Never on a Mac: its /usr/bin/python3 may be a stand-in that opens a window of
# Apple's on the screen, and every Mac has an ssh-keygen that can do the check.
# The two in /usr/bin are the system's own, where a version manager's stand-in
# comes first on PATH and does not run in a clean environment.
python_can_verify() {
	if [ "$(uname -s 2>/dev/null)" = Darwin ]; then return 1; fi
	mkdir "$tmp_dir/python" || return 1
	for python_bin in python3 python python2 /usr/bin/python3 /usr/bin/python /usr/libexec/platform-python; do
		have "$python_bin" || continue
		# -I first appeared in Python 3.4. The other flags apply to all.
		python_isolated=""
		if run_python -I -c 'pass' </dev/null >/dev/null 2>&1; then python_isolated=-I; fi
		if python_verifier probe; then return 0; fi
	done
	return 1
}

# $1 the signature as downloaded, $2 where to leave exactly 64 raw bytes.
#
# An Ed25519 signature is 64 bytes. Releases publish it either as those raw
# bytes or as their base64 text, and both are accepted here rather than
# hardcoding one: guessing wrong would turn every honest release into a hard
# refusal. Whatever arrives is normalised to raw bytes before it reaches
# openssl or Python. Anything of neither shape is reported as malformed. If the
# release job ever adopts a third encoding, this function is the one place
# that has to learn about it.
# Returns 23, like download, where only the writing failed.
normalize_signature() {
	sig_bytes="$(wc -c <"$1" 2>/dev/null | tr -d '\000-\040')"
	case "$sig_bytes" in
	'' | *[!0-9]*) return 1 ;;
	esac

	if [ "$sig_bytes" -eq 64 ]; then
		cat "$1" >"$2" || return 23
		return 0
	fi

	# base64 of 64 bytes is 88 characters, plus whatever line wrapping and
	# trailing newline the writer chose. Every byte at or below 0x20 goes
	# first, so a wrapped file, a single line file and a CRLF file all decode
	# identically. Raw signature bytes are never fed through this path, so
	# stripping them cannot corrupt a signature that was already raw.
	tr -d '\000-\040' <"$1" >"${2}.b64" 2>/dev/null || return 23
	if [ "$signature_checker" = python ]; then
		python_verifier decode "${2}.b64" "$2" || return $?
	else
		sig_bytes="$("$openssl_bin" base64 -d -A -in "${2}.b64" 2>/dev/null | wc -c | tr -d '\000-\040')" || return 1
		[ "$sig_bytes" = 64 ] || return 1
		"$openssl_bin" base64 -d -A -in "${2}.b64" -out "$2" >/dev/null 2>&1 || return 23
	fi

	sig_bytes="$(wc -c <"$2" 2>/dev/null | tr -d '\000-\040')"
	[ "$sig_bytes" = 64 ] || return 23
	return 0
}

# $1 the SHA256SUMS file to authenticate. Called BEFORE SHA256SUMS is trusted
# to say anything about the binary, because that is the order the chain runs
# in: the signature authenticates the manifest, the manifest authenticates the
# bytes.
#
# A bad signature is an attack and ends the install. So is an absent one, when
# the artifacts came from a release: see the refusal below for why those are
# the same finding and not two different ones.
#
# A remote downloader with unchecked redirects needs a verified signature.
refuse_unverified_download() {
	case "$source_base" in file:///*) return 0 ;; esac
	case "$download_tool" in curl | wget) return 0 ;; esac
	die "Install curl or openssl to verify this download."
}

# Only the default release source may use the explicit exception.
signature_skip_allowed() {
	[ "$source_is_release" = yes ] && [ "$allow_unsigned" = 1 ]
}

say_signature_skipped() {
	settle
	say "Note: $1 and RIGHTNOW_ALLOW_UNSIGNED=1 is set, so the release signature was NOT checked. The sha256 checksum still runs."
}

# Only advice, never a substitute for the probe. Ask the same manager as
# package_line, from its local index only. An old or unknown candidate means
# the useful line is the one for python3. A package epoch is no part of 3.0.
offers_openssl_3() (
	export LC_ALL=C
	unset PYTHONPATH PYTHONHOME PYTHONSTARTUP
	if have dnf; then
		info="$(dnf --cacheonly -q info openssl)" || exit 1
	elif have microdnf; then
		info="$(microdnf --cacheonly repoquery --queryformat 'Version : %{version}' openssl)" || exit 1
	elif have yum; then
		info="$(yum -C -q info openssl)" || exit 1
	elif have apt-get; then
		info="$(apt-cache policy openssl)" || exit 1
	elif have apk; then
		info="$(apk --no-network policy openssl)" || exit 1
	elif have zypper; then
		info="$(zypper --no-refresh info openssl)" || exit 1
	elif have pacman; then
		info="$(pacman -Si openssl)" || exit 1
	else
		exit 1
	fi
	printf '%s\n' "$info" | awk '
		$1 == "Candidate:" || $1 == "Version:" { v = $2 }
		$1 == "Version" && $2 == ":" { v = $3 }
		NF == 1 && $1 ~ /^[0-9]+\.[0-9]+.*:$/ { v = $1 }
		v != "" {
			sub(/^[0-9]+:/, "", v)
			if (v !~ /^[0-9]+\.[0-9]+/ || v + 0 < 3) exit 1
			found = 1
			v = ""
		}
		END { if (!found) exit 1 }'
)

# Ready the key and a checker BEFORE anything is downloaded. The first checker
# that proves itself decides the signature. Never try another after a refusal.
# Only signature_skip_allowed permits no checker and a signature_skip_note.
prepare_signature_check() {
	if [ -n "$signature_checker" ]; then return 0; fi
	if [ -z "$tmp_dir" ]; then
		tmp_dir="$(mktemp -d 2>/dev/null || mktemp -d -t rightnow)" ||
			die "could not create a temporary directory."
	fi
	signature_checker=no
	signature_skip_note=""
	# No pinned key, no install: not skippable by RIGHTNOW_ALLOW_UNSIGNED and not
	# bypassed by a mirror, because both would otherwise turn "cannot verify"
	# into "will not verify", which is the exact handover this file refuses.
	if [ -z "$RELEASE_KEY_FINGERPRINT" ]; then
		die "this installer has no release key yet, so it installs nothing" \
			"The RightNow CLI release signing key does not exist yet. When it does," \
			"a new installer pinned to it will be published."
	fi

	release_key_path="${tmp_dir}/rightnow-release-key.pem"
	if ! write_release_key "$release_key_path"; then
		if ! signature_skip_allowed; then
			die "The release key could not be written to a temporary file in ${tmp_dir}, so the signature cannot be checked. Nothing has been installed." \
				"Free some disk space, or point TMPDIR at a writable directory, then run this again."
		fi
		refuse_unverified_download
		signature_skip_note="the pinned public key could not be written to a temporary file"
		return 0
	fi

	if ! resolve_openssl_for_ed25519; then
		release_signers_path="${tmp_dir}/rightnow-release-signers"
		if ssh_keygen_can_verify && write_ssh_signers "$release_signers_path" "$RELEASE_KEY_SSH"; then
			signature_checker=ssh
			return 0
		fi
		if python_can_verify; then
			signature_checker=python
			return 0
		fi
		# All three prove themselves on small files, which a full disk does not take.
		if [ "$(free_mb "$tmp_dir")" = 0 ]; then die_for_transfer 23 "${tmp_dir%/*}" 1 "point TMPDIR at another folder"; fi
		openssl_version=""
		if [ -z "$openssl_seen" ]; then
			openssl_state="openssl is not installed"
		else
			openssl_version="$("$openssl_seen" version 2>/dev/null || echo unknown)"
			openssl_state="no openssl here can verify Ed25519 (${openssl_seen} is ${openssl_version})"
		fi
		# BusyBox cannot restrict redirects, even on an official download.
		if ! signature_skip_allowed || [ "$download_tool" = wget-busybox ]; then
			install_line=""
			case "$openssl_version" in
			"" | LibreSSL\ *)
				if [ "$(uname -s 2>/dev/null)" = Darwin ]; then
					install_line="$(package_line openssl@3)"
				elif [ -z "$openssl_seen" ] && offers_openssl_3 2>/dev/null; then
					install_line="$(package_line openssl)"
				fi
				;;
			esac
			if [ -n "$install_line" ]; then
				die "The release signature cannot be checked here: ${openssl_state}. Nothing has been installed." \
					"Install OpenSSL 3.0 or newer, then run this again:" \
					"" \
					"  ${install_line}" \
					"" \
					"Every download is checked against the RightNow release key first." \
					"$OTHER_WAY_HINT"
			fi
			install_line="$(package_line python3)"
			if [ -n "$install_line" ]; then
				set -- "Python 3 can check it. Install it, then run this again:" "" "  ${install_line}" ""
			else
				set -- "Install Python 3 (python3) with this system's package manager, then run this again."
			fi
			die "The release signature cannot be checked here: ${openssl_state}. Nothing has been installed." \
				"$@" \
				"For npm, use Node.js 18 or newer. For pip, use Python 3.8 or newer." \
				"$OTHER_WAY_HINT"
		fi
		refuse_unverified_download
		signature_skip_note="$openssl_state"
		return 0
	fi
	signature_checker=yes
}

die_bad_signature() {
	die "SIGNATURE VERIFICATION FAILED on SHA256SUMS. Nothing has been installed." \
		"SHA256SUMS was not signed by the RightNow release key" \
		"${RELEASE_KEY_FINGERPRINT}" \
		"which is pinned inside this installer." \
		"" \
		"This is not a damaged download. A damaged file fails the checksum," \
		"it does not carry a signature that verifies against the wrong key." \
		"Someone has changed what ${source_label} is serving, or something" \
		"between you and it is rewriting the response." \
		"Do not run these bytes. Report it to security@rightnowai.co."
}

verify_release_signature() {
	sums_file="$1"
	signature_name=SHA256SUMS.sig
	if [ "$signature_checker" = ssh ]; then signature_name=SHA256SUMS.sshsig; fi
	sig_file="${tmp_dir}/${signature_name}"

	if download "${source_base}/${signature_name}" "$sig_file" quiet; then
		:
	else
		signature_download_status=$?
		die_for_transfer "$signature_download_status" "${tmp_dir%/*}" 1 "point TMPDIR at another folder"
		if [ "$signature_download_status" -ne 22 ]; then
			die "The release signature download did not complete." "Nothing has been installed. Run the line again."
		fi
		# On a real release this is fatal. An attacker who can serve a swapped
		# binary can also delete the signature that would expose it, so
		# accepting the absence would hand away the whole defence to whoever
		# asks for it: the check this file documents would be worth exactly
		# nothing against the attacker it is aimed at. A missing signature and
		# a wrong one are the same event with a different verb, so they get the
		# same answer.
		#
		# A mirror must supply the signature even when it is a local folder.
		if ! signature_skip_allowed; then
			die "${signature_name} could not be downloaded from ${source_label}. Nothing has been installed." \
				"Every RightNow release publishes an Ed25519 signature over SHA256SUMS," \
				"so a release without one is a refusal here, not a note." \
				"" \
				"A dropped connection looks the same from here as a deleted file, so try" \
				"again before reading anything into it. If it keeps happening, take it" \
				"seriously: whoever can serve you a swapped binary can also remove the" \
				"signature that would have exposed it. A check that goes away on request" \
				"is not a check, which is why this one does not." \
				"" \
				"Do not run these bytes. Report it to security@rightnowai.co."
		fi
		refuse_unverified_download
		say_signature_skipped "${signature_name} could not be downloaded"
		return 0
	fi

	# prepare_signature_check ran before the download and either readied the
	# key and a checker, or found that this source may go unchecked.
	if [ "$signature_checker" = no ]; then
		say_signature_skipped "$signature_skip_note"
		return 0
	fi

	# ssh-keygen fails here only after its own round trip held, like openssl below.
	if [ "$signature_checker" = ssh ]; then
		ssh_signature_holds "$sums_file" "$sig_file" "$release_signers_path" || die_bad_signature
		say_done "Signature verified"
		signature_checked=yes
		return 0
	fi

	sig_raw="${tmp_dir}/SHA256SUMS.sig.raw"
	if normalize_signature "$sig_file" "$sig_raw"; then :; else
		die_for_transfer "$?" "${tmp_dir%/*}" 1 "point TMPDIR at another folder"
		die "SHA256SUMS.sig is not an Ed25519 signature. Nothing has been installed." \
			"It is neither 64 raw bytes nor the base64 form of them." \
			"A signature file that is not a signature is not a formatting quirk," \
			"it means the published file was replaced. Do not use this download."
	fi

	if [ "$signature_checker" = python ]; then
		python_verifier verify "$sums_file" "$sig_raw" || die_bad_signature
	elif ! "$openssl_bin" pkeyutl -verify -pubin -inkey "$release_key_path" \
		-rawin -in "$sums_file" -sigfile "$sig_raw" >/dev/null 2>&1; then
		die_bad_signature
	fi

	say_done "Signature verified"
	signature_checked=yes
}

# ------------------------------------------------------------- where from ---

if [ -n "$base_url" ]; then
	version_pin="${version_req#v}"
	if [ -n "$version_req" ]; then
		valid_mirror_version "$version_pin" || die "The requested release is not a version." "Pin one like: --version 2.6.50"
		require_mirror_floor "$version_pin"
	fi
	case "$base_url" in
	file:///*) local_mirror_path "$base_url" && [ -d "$local_path" ] || die "Downloads require HTTPS or an existing local file mirror." ;;
	*) require_https_url "$base_url" ;;
	esac
	source_base="${base_url%/}"
	source_label="$source_base"
	named_version="$version_pin"
	# The mirror supplies no trusted version metadata. Verify the staged
	# binary's own version after its signature and checksums pass.
	source_is_release=no
else
	if [ -n "$version_req" ]; then
		# The artifact directory carries the bare version, with no leading "v".
		# Accept the "v0.1.0" spelling people pass out of habit and strip one.
		case "$version_req" in
		v[0-9]*) release_version="${version_req#v}" ;;
		*) release_version="$version_req" ;;
		esac
		# A pinned version becomes part of the download address, so it is held
		# to the same strict shape as a looked-up one.
		case "$(printf '%s' "$release_version" | LC_ALL=C grep -Ec '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]{1,20})?$' || true)" in
		1) ;;
		*) die "'$version_req' is not a version." "Pin one like: --version 2.6.50" ;;
		esac
		# An old release can carry what a later one fixed: below the floor only
		# on purpose.
		if version_below "$release_version" "$MIN_RELEASE" && [ "${RIGHTNOW_ALLOW_OLD:-}" != 1 ]; then
			die "${release_version} is older than ${MIN_RELEASE}, the oldest this installer takes. Nothing has been installed." \
				"Install the newest release instead: leave out --version and RIGHTNOW_VERSION."
		fi
		release_tag="$release_version"
	else
		# A missing package is said first: before a lookup, a plan or a folder.
		source_base="$DOWNLOAD_BASE_DEFAULT"
		source_is_release=yes
		prepare_signature_check
		if release_tag="$(resolve_latest_tag)"; then :; else
			latest_failed=$?
			release_tag=""
			die_for_transfer "$latest_failed" "${TMPDIR:-/tmp}" 1 "point TMPDIR at another folder"
		fi
		if [ -z "$release_tag" ]; then
			die "could not work out the newest release. Nothing has been installed." \
				"Check the network, then run this again. $BLOCKED_HINT" "$OTHER_WAY_HINT"
		fi
		if version_below "${release_tag#v}" "$MIN_RELEASE"; then
			die "the newest release is named as ${release_tag#v}, older than ${MIN_RELEASE}, the oldest this installer takes." \
				"Nothing has been installed. Run this again in a few minutes, or pin a release with --version."
		fi
	fi
	# No leading "v": the directory under the download base is the version.
	release_version="${release_tag#v}"
	source_base="${DOWNLOAD_BASE_DEFAULT}/${release_version}"
	source_label="RightNow CLI ${release_version}"
	named_version="$release_version"
	source_is_release=yes
fi

# ------------------------------------------------------------- the first line

# Make a relative --install-dir absolute before anything is announced, so a
# refusal names the same place the closing lines do. This touches nothing on
# disk: the directory does not have to exist yet to be named properly.
# A quoted or `--install-dir=~/bin` reaches here with its tilde unexpanded.
case "$install_dir" in
"~") install_dir="${HOME:?HOME is not set}" ;;
"~/"*) install_dir="${HOME:?HOME is not set}/${install_dir#\~/}" ;;
esac
case "$install_dir" in
/* | [A-Za-z]:[\\/]*) ;;
*) install_dir="$(pwd)/${install_dir#./}" ;;
esac

destination="${install_dir}/${BINARY_NAME}${exe_suffix}"

# Nobody named a folder. Where another program has the name in the usual one, it
# stays as it is and this one goes into a folder of its own. A later run finds it
# there and updates it, also once the usual name is free.
left_alone=""
if [ "$dir_named" = no ] && { [ -L "$destination" ] || ! holds_our_texts "$destination"; }; then
	own_dir="${HOME}/.local/share/rightnow-cli/bin"
	own_destination="${own_dir}/${BINARY_NAME}${exe_suffix}"
	may_take "$destination" || left_alone="$destination"
	if [ -n "$left_alone" ] || { [ ! -L "$own_destination" ] && holds_our_texts "$own_destination"; }; then
		install_dir="$own_dir"
		destination="$own_destination"
	fi
fi

say ""
say "RightNow CLI${named_version:+ ${named_version}}"
if [ "$source_is_release" = no ]; then say_dim "  From ${source_label}"; fi
if [ "$needs_libstdcxx" = yes ]; then
	say "  This looks like a musl system without libstdc++, which rightnow needs to start."
	say "  If it does not start, run: apk add --no-cache libstdc++"
fi
say ""

# ---------------------------------------------------------------- do it -----

mkdir -p "$install_dir" || die "could not create $install_dir" \
	"Pick somewhere you can write: --install-dir \$HOME/bin"

# Resolve to an absolute path so every message names one real place, including
# when --install-dir was relative. Without the guard, a directory that exists
# but cannot be entered would end the script with no explanation at all.
# Resolved into a second name first: a failed command substitution still
# assigns, so writing it back into install_dir would empty the very value the
# error message needs to name.
install_dir_abs="$(cd "$install_dir" && pwd)" ||
	die "created ${install_dir} but cannot enter it." \
		"Check the permissions on it, or pick somewhere else: --install-dir \$HOME/bin"
install_dir="$install_dir_abs"
destination="${install_dir}/${BINARY_NAME}${exe_suffix}"
if [ -d "$destination" ]; then
	die "${destination} is a directory." \
		"Nothing has been installed. Move it aside or pick another --install-dir."
fi

# Can this host check the release signature? Answered before any download, and
# before the lookup where the newest release was asked for. Makes tmp_dir.
prepare_signature_check

# An install that was killed outright (kill -9, a machine that went down) leaves
# its staging folder behind, with up to 140 MB in it. Takes away only a folder this
# script made: the exact name that mktemp gives below, a real folder and no link,
# of this user, older than a day. A download still running is never that old: at
# the lowest speed that download lets pass it takes less than a day. +1 is more
# than one day on a Mac and two days elsewhere, +0 on a Mac would take a folder
# made a minute ago. A folder that holds anything an install does not write stays
# as it is, and nothing is ever removed as a tree. Nothing here stops an install.
remove_left_overs() {
	for left_over in "${install_dir}/.${BINARY_NAME}.download."??????; do
		case "${left_over#"${install_dir}/.${BINARY_NAME}.download."}" in *[!0-9A-Za-z]*) continue ;; esac
		[ ! -L "$left_over" ] && [ -d "$left_over" ] || continue
		[ -n "$(find "$left_over" -prune -type d -user "$(id -u)" -mtime +1 -print 2>/dev/null || true)" ] || continue
		[ -z "$(find "$left_over" ! -path "$left_over" ! -name "$BINARY_NAME" ! -name "${BINARY_NAME}.exe" ! -name "${BINARY_NAME}.gz" ! -name "$NOTICES_NAME" -print 2>&1 || echo unknown)" ] || continue
		rm -f "${left_over:?}/${BINARY_NAME:?}" "${left_over:?}/${BINARY_NAME:?}.exe" "${left_over:?}/${BINARY_NAME:?}.gz" "${left_over:?}/${NOTICES_NAME:?}" 2>/dev/null || true
		rmdir "${left_over:?}" 2>/dev/null || true
	done
}

# The binary is staged inside the install directory, not in the temp
# directory. That keeps the final step a rename on one filesystem, which is
# atomic: nobody ever sees a half-written rightnow, and an upgrade cannot
# leave the old one destroyed and the new one incomplete.
remove_left_overs
staged_dir="$(mktemp -d "${install_dir}/.${BINARY_NAME}.download.XXXXXX")" ||
	{
		if [ "$(free_mb "$install_dir")" = 0 ]; then die_for_transfer 23 "$install_dir" "$NEEDED_MB" "pick another folder with --install-dir"; fi
		die "could not create a staging folder in ${install_dir}."
	}
staged_path="${staged_dir}/${BINARY_NAME}${exe_suffix}"
( set -C; : >"$staged_path" ) || die "could not create ${staged_path}."

# The head of Alpine takes one byte at a time, so dd holds the limit where it
# knows the switch. An older Mac's does not, and there head is quick.
at_most_512_mb() {
	if [ "$(printf rightnow | dd bs=1048576 count=512 iflag=fullblock 2>/dev/null || true)" = rightnow ]; then
		dd bs=1048576 count=512 iflag=fullblock
	else
		head -c 536870912
	fi
}

# A release also serves its programs packed, as gzip of exactly the program, and
# SHA256SUMS lists both. Packed, less than half has to arrive. That road is taken
# only for an official release, where gzip works here and both fit on the disk.
# Everywhere else, and for a mirror, the program arrives whole as it always did.
can_open_packed() {
	[ "$source_is_release" = yes ] || return 1
	# A person's GZIP variable holds switches for gzip, and none belongs here.
	[ "$( (unset GZIP; printf rightnow | gzip -c | gzip -dc | at_most_512_mb) 2>/dev/null || true)" = rightnow ] || return 1
	room_mb="$(free_mb "$install_dir")"
	[ "${room_mb:-0}" -ge "$PACKED_NEEDED_MB" ]
}

# The one line of the download. It names the build, so a log says which one this machine got.
if [ "$connect_after" = yes ]; then
	say_dim "  Downloading ${artifact}, 0 s so far."
else
	say_dim "  Downloading ${artifact}"
fi
waiting=1

# The signed list comes first here: nothing packed is opened before the release
# key's signature held and the packed bytes are the ones that the list names.
# Where the list does not arrive, the road below asks again and gives the reason.
list_checked=no
packed_sha=""
if can_open_packed && download "${source_base}/SHA256SUMS" "${tmp_dir}/SHA256SUMS" quiet 2>/dev/null; then
	verify_release_signature "${tmp_dir}/SHA256SUMS"
	list_checked=yes
	# On a terminal that answer took the line of the download away, and the download only starts now.
	if [ "$live" = yes ]; then
		say_dim "  Downloading ${artifact}"
		waiting=1
	fi
	if [ "$signature_checked" = yes ]; then packed_sha="$(manifest_checksum "${artifact}.gz" "${tmp_dir}/SHA256SUMS" | tr 'ABCDEF' 'abcdef')"; fi
	case "$packed_sha" in *[!0-9a-f]*) packed_sha="" ;; esac
	if [ "${#packed_sha}" -ne 64 ]; then packed_sha=""; fi
fi

opened=no
if [ -n "$packed_sha" ]; then
	packed_path="${staged_dir}/${BINARY_NAME}.gz"
	( set -C; : >"$packed_path" ) || die "could not create ${packed_path}."
	if download "${source_base}/${artifact}.gz" "$packed_path" progress; then
		actual_sha="$(sha256_of "$packed_path" | tr 'ABCDEF' 'abcdef')"
		if [ "$actual_sha" != "$packed_sha" ]; then
			die "checksum mismatch on ${artifact}.gz. Nothing has been installed." \
				"expected  ${packed_sha}" \
				"got       ${actual_sha}" \
				"The download is damaged or it is not the file the release published." \
				"Try again, and if it happens twice do not use the file."
		fi
		# No more than download lets through comes out, whatever the file says
		# of itself. What came out is held to the program's own hash below.
		if (unset GZIP; gzip -dc <"$packed_path" | at_most_512_mb) >"$staged_path" 2>/dev/null && [ -s "$staged_path" ]; then opened=yes; fi
	else
		transfer=$?
		if [ "$transfer" -eq 18 ]; then die_for_transfer "$transfer" "$install_dir" "$PACKED_NEEDED_MB" "pick another folder with --install-dir"; fi
	fi
	rm -f "$packed_path"
	packed_path=""
fi

# Whole: what every mirror and every machine without gzip gets, and what is left
# where the packed form did not come or did not open.
if [ "$opened" = no ]; then
	if download "${source_base}/${artifact}" "$staged_path" progress; then :; else
		transfer=$?
		die_for_transfer "$transfer" "$install_dir" "$NEEDED_MB" "pick another folder with --install-dir"
		if [ "$transfer" -eq 22 ] && file_is_missing "${source_base}/${artifact}"; then
			if [ -n "$version_req" ]; then other_version="Check the version, or leave it out for the newest one. "; else other_version=""; fi
			die "this release has no build for ${target}." \
				"There is no file at ${source_base}/${artifact}" \
				"${other_version}Nothing has been installed." "$OTHER_WAY_HINT"
		fi
		die "could not download ${artifact}" \
			"from ${source_base}/${artifact}" \
			"${server_answer:+The server answered ${server_answer}. }Nothing has been installed." \
			"$BLOCKED_HINT" "$OTHER_WAY_HINT"
	fi
fi

if [ "$list_checked" = no ]; then
	if download "${source_base}/SHA256SUMS" "${tmp_dir}/SHA256SUMS" quiet; then :; else
		die_for_transfer "$?" "${tmp_dir%/*}" 1 "point TMPDIR at another folder"
		die "could not download SHA256SUMS from ${source_base}/SHA256SUMS" \
			"Without it the binary cannot be verified, so nothing has been installed."
	fi

	# Authenticate the manifest before reading a single hash out of it. Nothing
	# below this line is trustworthy on its own: SHA256SUMS arrives from the same
	# place as the binary, so an attacker able to swap the binary can swap its
	# recorded hash to match. The signature is what makes the checksum mean
	# something, which is why it is checked first.
	verify_release_signature "${tmp_dir}/SHA256SUMS"
fi

# GNU writes "<hash>  <name>", and in binary mode "<hash> *<name>". Match both,
# and match only the exact artifact name so that "rightnow-linux-x64" can never
# be satisfied by the line for "rightnow-linux-x64-musl".
expected_sha="$(manifest_checksum "$artifact" "${tmp_dir}/SHA256SUMS")"

if [ "$expected_sha" = duplicate ]; then
	die "SHA256SUMS contains a duplicate entry for ${artifact}." "Nothing has been installed."
fi

if [ -z "$expected_sha" ]; then
	die "SHA256SUMS has no line for ${artifact}." \
		"Nothing has been installed. This release is incomplete for ${target}."
fi
if [ "${#expected_sha}" -ne 64 ]; then
	die "the SHA256SUMS entry for ${artifact} is not a sha256 hash." \
		"Nothing has been installed."
fi
case "$expected_sha" in
*[!0-9a-fA-F]*)
	die "the SHA256SUMS entry for ${artifact} is not a sha256 hash." \
		"Nothing has been installed."
	;;
esac

# Both sides are folded to lowercase before they are compared, because some
# tools emit uppercase hex. Only the hex letters are folded: a locale-wide
# A-Z fold is a wider promise than a hash needs.
actual_sha="$(sha256_of "$staged_path" | tr 'ABCDEF' 'abcdef')"
expected_sha="$(printf '%s' "$expected_sha" | tr 'ABCDEF' 'abcdef')"

if [ "$actual_sha" != "$expected_sha" ]; then
	die "checksum mismatch on ${artifact}. Nothing has been installed." \
		"expected  ${expected_sha}" \
		"got       ${actual_sha}" \
		"The download is damaged or it is not the file the release published." \
		"Try again, and if it happens twice do not use the file."
fi

# Older releases did not list notices. Once listed, they must be downloaded
# and verified before the binary is executed or either installed file changes.
notices_expected_sha="$(manifest_checksum "$NOTICES_NAME" "${tmp_dir}/SHA256SUMS")"
if [ "$notices_expected_sha" = duplicate ]; then
	die "SHA256SUMS contains a duplicate entry for ${NOTICES_NAME}." "Nothing has been installed."
fi
if [ -n "$notices_expected_sha" ]; then
	if [ "${#notices_expected_sha}" -ne 64 ]; then
		die "SHA256SUMS must contain exactly one valid sha256 hash for ${NOTICES_NAME}." "Nothing has been installed."
	fi
	case "$notices_expected_sha" in
	*[!0-9a-fA-F]*)
		die "SHA256SUMS must contain exactly one valid sha256 hash for ${NOTICES_NAME}." "Nothing has been installed."
		;;
	esac
	staged_notices_path="${staged_dir}/${NOTICES_NAME}"
	( set -C; : >"$staged_notices_path" ) || die "could not create ${staged_notices_path}."
	if download "${source_base}/${NOTICES_NAME}" "$staged_notices_path" quiet; then :; else
		die_for_transfer "$?" "$install_dir" 1 "pick another folder with --install-dir"
		die "could not download ${NOTICES_NAME} listed in SHA256SUMS." \
			"Nothing has been installed. This release is incomplete."
	fi
	notices_actual_sha="$(sha256_of "$staged_notices_path" | tr 'ABCDEF' 'abcdef')"
	notices_expected_sha="$(printf '%s' "$notices_expected_sha" | tr 'ABCDEF' 'abcdef')"
	if [ "$notices_actual_sha" != "$notices_expected_sha" ]; then
		die "checksum mismatch on ${NOTICES_NAME}. Nothing has been installed." \
			"expected  ${notices_expected_sha}" \
			"got       ${notices_actual_sha}" \
			"Try again, and if it happens twice do not use the file."
	fi
	chmod 644 "$staged_notices_path" || die "could not make ${NOTICES_NAME} readable."
fi

chmod 755 "$staged_path" || die "could not make ${artifact} executable."

# Run the staged copy before it takes the real name. If it cannot run here it
# will not run once renamed, and an upgrade that swapped a working binary for
# a broken one would be the worst outcome this script could produce.
#
# stdin comes from /dev/null on purpose. Under `curl | sh` the shell is
# reading this script from stdin, so a child that read stdin would eat the
# rest of the installer.
#
# It runs without BUN_OPTIONS and BUN_BE_BUN, in its own subshell: the binary
# carries the Bun runtime, which reads them before rightnow starts, and no
# build flag turns them off. A stray preload in BUN_OPTIONS would stop it, and
# BUN_BE_BUN would make it answer as Bun. The report below names them.
version_report="${tmp_dir}/version"
version_error="${tmp_dir}/version-error"
if ! (
	unset BUN_OPTIONS BUN_BE_BUN
	# Keep the default release's combined output. A mirror must report its
	# version on stdout alone, even if it exits successfully.
	if [ "$source_is_release" = no ]; then exec 2>"$version_error"; fi
	unset RIGHTNOW_INSTALL_COPY
	if [ "$source_is_release" = yes ] && [ "$signature_checked" = yes ] && [ -z "$version_req" ]; then
		export RIGHTNOW_INSTALL_COPY="$target:$expected_sha"
	fi
	"$staged_path" --version </dev/null
) >"$version_report" 2>&1; then
	installed_version="$(cat "$version_report"; if [ -f "$version_error" ]; then cat "$version_error"; fi)"
	case "$installed_version" in
	*GLIBC_*|*GLIBCXX_*|*built\ for\ macOS*|*requires\ macOS*|*Symbol\ not\ found*|*Error\ relocating*)
		boot_hint="This system is too old or lacks required runtime libraries. GNU Linux needs glibc 2.25 or newer; macOS needs 13.0 or newer. On Alpine, install libstdc++."
		;;
	*Permission\ denied*|*Operation\ not\ permitted*)
		boot_hint="If ${install_dir} is mounted noexec, install somewhere else: --install-dir \$HOME/bin"
		;;
	*)
		boot_hint="Check that the selected target matches this machine and its OS and runtime requirements."
		;;
	esac
	die "the downloaded binary passed its checksum but will not run here." \
		"${installed_version}" \
		"Nothing has been replaced. ${boot_hint}"
fi

if [ "$source_is_release" = yes ]; then
	installed_version="$(cat "$version_report")"
	if [ "$installed_version" != "rightnow ${release_version}" ]; then
		die "this release serves ${installed_version}, not rightnow ${release_version}." \
			"Nothing has been replaced."
	fi
else
	# Read exactly one line, allowing LF, CRLF or no terminator. The byte count
	# catches extra lines or NULs that a shell variable cannot represent.
	installed_version=""
	if IFS= read -r installed_version <"$version_report"; then
		version_bytes=$((${#installed_version} + 1))
		installed_version="${installed_version%"$(printf '\r')"}"
	else
		version_bytes=${#installed_version}
	fi
	staged_version="${installed_version#rightnow }"
	if [ ! -f "$version_error" ] || [ -s "$version_error" ] ||
		[ "$(wc -c <"$version_report")" -ne "$version_bytes" ] ||
		[ "$installed_version" != "rightnow $staged_version" ] || ! valid_mirror_version "$staged_version"; then
		die "The downloaded program did not report a valid RightNow version." "Nothing has been replaced."
	fi
	if [ -n "$version_pin" ] && [ "$staged_version" != "$version_pin" ]; then
		die "this release serves ${installed_version}, not rightnow ${version_pin}." \
			"Nothing has been replaced."
	fi
	require_mirror_floor "$staged_version"

	# Never run the existing file to learn its version. With a mirror, only
	# identical bytes are safe to reinstall without an exact version selection.
	# Refuse special files and links before reading them or replacing notices.
	if [ -L "$destination" ] || { [ -e "$destination" ] && [ ! -f "$destination" ]; }; then
		die "The install destination must be a regular file or absent." "Nothing has been replaced."
	fi
	if [ -z "$version_pin" ] && [ -f "$destination" ] && ! cmp -s "$destination" "$staged_path"; then
		die "Replacing a different binary from a mirror requires an exact version." \
			"Choose the release with --version or RIGHTNOW_VERSION. Nothing has been replaced."
	fi
fi

# A program that is not this CLI is never moved and never overwritten, whatever
# version was asked for. Only a folder that somebody named ends here.
if ! may_take "$destination" && { [ -L "$destination" ] || [ ! -f "$destination" ] || ! cmp -s "$destination" "$staged_path"; }; then
	die "The program at ${destination} could not be identified as RightNow, so it stays." \
		"Nothing has been replaced. Choose another folder with --install-dir."
fi

# Prefer our existing notices, then the first unused name. A shared bin
# directory can already have another program's notices.
replaced=""
our_notices=no
for name in "$NOTICES_NAME" "rightnow-$NOTICES_NAME"; do
	candidate="${install_dir}/${name}"
	[ ! -L "$candidate" ] || continue
	if [ ! -e "$candidate" ]; then
		[ -n "$notices_destination" ] || notices_destination="$candidate"
		continue
	fi
	[ -f "$candidate" ] || continue
	title_version="$(LC_ALL=C awk '
		{ sub(/\r$/, "") }
		NR == 1 { if ($0 !~ /^rightnow [0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.+-]+)?: third-party notices$/) exit; v=$2; sub(/:$/, "", v) }
		NR == 2 && length($0) > 0 { exit }
		NR == 3 { if (index($0, "The rightnow binary has no runtime dependencies of its own.") == 1) print v; exit }
	' "$candidate" 2>/dev/null || true)"
	[ -n "$title_version" ] || continue
	our_notices=yes
	notices_destination="$candidate"
	if [ -f "$destination" ] && valid_mirror_version "$title_version"; then replaced="$title_version"; fi
	break
done

if [ -f "$install_dir/.rightnow-install.json" ]; then
	for held in "$install_dir"/.rightnow-renew/run-* "$install_dir"/.rightnow-renew/start-*; do
		[ ! -e "$held" ] || die "Updates are paused until the run ends and its kit is here."
	done
fi
if [ -n "$staged_notices_path" ]; then
	[ -n "$notices_destination" ] || die "Both notices files belong to other programs." "Choose another install folder."
	if [ -e "$notices_destination" ] || [ -L "$notices_destination" ]; then
		[ "$our_notices" = yes ] && [ -f "$notices_destination" ] && [ ! -L "$notices_destination" ] || die "The notices file changed. Nothing has been replaced."
		notices_backup_path="${install_dir}/.${notices_destination##*/}.previous.$$"
		cp -p -P "$notices_destination" "$notices_backup_path" || die "could not preserve ${notices_destination}." \
			"Nothing has been replaced."
	fi
	notices_replaced=yes
	mv -f "$staged_notices_path" "$notices_destination" || die "could not put ${NOTICES_NAME} into ${install_dir}." \
		"The previous binary remains installed."
	staged_notices_path=""
fi

# On Windows a virus scanner can hold a file that was just written for a moment,
# and then nobody can move it. Five seconds are enough for that.
move_into_place() {
	if [ -n "$exe_suffix" ]; then
		for again in 1 2 3 4 5; do
			if mv -f "$1" "$2" 2>/dev/null; then return 0; fi
			sleep 1
		done
	fi
	mv -f "$1" "$2"
}

# Windows will not overwrite a program that is running (a coding agent's
# `rightnow mcp`), but it lets one be renamed: the old one steps aside first,
# and comes back if the new one cannot take its name.
if [ -n "$exe_suffix" ] && [ -e "$destination" ]; then
	previous_path="${install_dir}/.${BINARY_NAME}.previous.$$${exe_suffix}"
	move_into_place "$destination" "$previous_path" || die \
		"could not move ${destination} aside." \
		"Nothing has been replaced. Stop any rightnow that is running (an agent's MCP server), then run this again."
fi
# An older, unrelated rightnow (the Python package rightnow-cli 1.x) put its
# launcher at this same path, ~/.local/bin/rightnow. It is set aside beside it,
# never deleted, so whoever still uses that program keeps it.
if [ -z "$exe_suffix" ] && is_older_rightnow "$destination"; then
	older_kept="${destination}.older"
	if [ -e "$older_kept" ]; then older_kept="${destination}.older.$$"; fi
	mv "$destination" "$older_kept" || die \
		"could not move ${destination} aside: it is the launcher of an older program named rightnow." \
		"Nothing has been replaced."
fi
if ! move_into_place "$staged_path" "$destination"; then
	move_failed=yes
	kept_path="${previous_path:-$older_kept}"
	# Another install at the same moment can have put one there: then nothing is missing.
	if [ -n "$kept_path" ] && ! move_into_place "$kept_path" "$destination" 2>/dev/null && [ ! -e "$destination" ]; then
		previous_path="" older_kept=""
		die "could not move the new binary into ${destination}." \
			"The older rightnow could not go back there either, so there is no rightnow now. Run the same line again." \
			"The older one is kept at ${kept_path}."
	fi
	die "could not move the new binary into ${destination}." \
		"Nothing has been replaced. Run the same line again."
fi
renewal=no
if [ "$source_is_release" = yes ] && [ "$signature_checked" = yes ] && [ -z "$version_req" ] &&
	[ -f "$staged_path.install" ] && [ ! -L "$staged_path.install" ] && [ ! -d "$install_dir/.rightnow-install.json" ]; then
	if mv -f "$staged_path.install" "$install_dir/.rightnow-install.json"; then renewal=yes; fi
fi
staged_path=""
notices_replaced=no
# What an earlier update set aside goes now, if it has stopped. Not before the
# new one has its place: until then an older copy can be the only one left.
# That of an install at work at this moment is its way back, so it stays.
if [ -n "$exe_suffix" ]; then
	for older_path in "${install_dir}/.${BINARY_NAME}.previous."[0-9]*"${exe_suffix}"; do
		older_number="${older_path#"${install_dir}/.${BINARY_NAME}.previous."}"
		older_number="${older_number%"$exe_suffix"}"
		case "$older_number" in *[!0-9]*) continue ;; esac
		if kill -0 "$older_number" 2>/dev/null; then continue; fi
		[ "$older_path" = "$previous_path" ] || rm -f "$older_path" 2>/dev/null || true
	done
fi
still_running=""
if [ -n "$previous_path" ] && ! rm -f "$previous_path" 2>/dev/null; then
	still_running="The previous ${BINARY_NAME}${exe_suffix} is still running. It stays at ${previous_path}. Delete it once it stops, or the next update does."
fi

# ------------------------------------------------------------------- report

# A good run says what was checked, where the program is and what to type next.
# Every other line below is said only where it applies.
new_version="${installed_version#rightnow }"
# A mirror with no version named says its version only now.
if [ -n "$named_version" ]; then
	say_done "Installed   ${destination}"
else
	say_done "Installed ${new_version}   ${destination}"
fi
if [ -n "$replaced" ] && [ "$replaced" != "$new_version" ] && [ -z "$older_kept" ]; then
	if version_below "$new_version" "$replaced"; then
		say_dim "    Replaced ${replaced}"
	else
		say_dim "    Updated from ${replaced}"
	fi
fi
if [ -n "$still_running" ]; then
	say ""
	say "$still_running"
fi
if [ -n "$older_kept" ]; then
	say ""
	say "The old Python package rightnow-cli 1.x was set aside, unchanged:  ${older_kept}"
fi

# Another rightnow earlier on PATH would run in place of this one when a person
# types the name. It is never touched. The end names it, with the line that puts
# this one first.
other_first=no
other="$left_alone"
first_on_path="$(command -v "${BINARY_NAME}${exe_suffix}" 2>/dev/null || command -v "$BINARY_NAME" 2>/dev/null || true)"
if [ -n "$first_on_path" ] && [ -e "$first_on_path" ] && ! [ "$first_on_path" -ef "$destination" ]; then
	first_dir="$(cd -P "$(dirname "$first_on_path")" 2>/dev/null && pwd)"
	install_dir_real="$(cd -P "$install_dir" 2>/dev/null && pwd)"
	if [ -n "$first_dir" ] && [ "$first_dir" != "$install_dir_real" ]; then
		other_first=yes
		if [ -z "$other" ]; then other="$first_on_path"
		elif ! [ "$first_on_path" -ef "$other" ]; then other="${other}, ${first_on_path}"; fi
	fi
fi
other_is="Another program named ${BINARY_NAME}"
if is_older_rightnow "$other"; then other_is="The old Python package rightnow-cli 1.x"
elif holds_our_texts "$other"; then other_is="Another copy of RightNow"; fi

shell_name="$(basename "${SHELL:-sh}")"
quoted_install_dir="$(printf '%s' "$install_dir" | sed "s/'/'\\\\''/g")"
quoted_destination="$(printf '%s' "$destination" | sed "s/'/'\\\\''/g")"
if [ "$shell_name" = fish ]; then
	# Fish single quotes escape both backslashes and apostrophes.
	quoted_install_dir="$(printf '%s' "$install_dir" | sed "s/\\\\/\\\\\\\\/g; s/'/\\\\'/g")"
	quoted_destination="$(printf '%s' "$destination" | sed "s/\\\\/\\\\\\\\/g; s/'/\\\\'/g")"
fi

# Only the Windows PATH and setup lines are for PowerShell. Double the
# original mark for ASCII apostrophes and U+2018 through U+201B in UTF-8.
powershell_path() {
	printf '%s\n' "$1" | LC_ALL=C awk '{ gsub(/\047|\342\200[\230-\233]/, "&&"); print }'
}

on_path=yes
case ":${PATH:-}:" in
*":${install_dir}:"*) ;;
*) on_path=no ;;
esac
# A link on the PATH that leads to this copy does as well.
if [ -n "$first_on_path" ] && [ "$first_on_path" -ef "$destination" ]; then on_path=yes; fi
tell_other=no
if [ "$other_first" = yes ] || { [ -n "$left_alone" ] && [ "$on_path" = no ]; }; then tell_other=yes; fi
if [ "$on_path" = no ] && [ "$tell_other" = no ] && [ -n "$exe_suffix" ]; then
	# The Windows user PATH reaches Git Bash, cmd and PowerShell alike.
	windows_dir="$(cygpath -w "$install_dir" 2>/dev/null || printf '%s' "$install_dir")"
	quoted_windows_dir="$(powershell_path "$windows_dir")"
	say ""
	say "${install_dir} is not on your PATH. Run this line in PowerShell, then open a new terminal:"
	say "  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ';${quoted_windows_dir}', 'User')"
fi

# Bun reads these before rightnow starts, and this shell still has them: the
# check above ran without them, the lines below would not. Named, never their
# value.
bun_set=""
if [ -n "${BUN_OPTIONS:-}" ]; then bun_set="BUN_OPTIONS"; fi
# Bun reads an empty BUN_BE_BUN, 0, false, no and off (in any case) as off.
case "$(printf '%s' "${BUN_BE_BUN:-}" | tr 'A-Z' 'a-z')" in
"" | 0 | false | no | off) ;;
*) bun_set="${bun_set:+${bun_set} }BUN_BE_BUN" ;;
esac
if [ -n "$bun_set" ]; then
	case "$bun_set" in
	*" "*) bun_is="BUN_OPTIONS and BUN_BE_BUN are" bun_it="them" ;;
	*) bun_is="${bun_set} is" bun_it="it" ;;
	esac
	bun_unset="unset ${bun_set}"
	if [ "$shell_name" = fish ]; then bun_unset="set -e ${bun_set}"; fi
	say ""
	say "${bun_is} set in this shell. rightnow is built with Bun, which reads ${bun_it} first, so it may not start."
	say "Unset ${bun_it}: ${bun_unset}"
fi

# The folder under the home, where its name means nothing to any shell. The home
# itself is then never spelled out: $HOME and ~ stand for it, whatever it holds.
home="${HOME:-}"
home="${home%/}"
case "$home" in
/?*) ;;
*) home="" ;;
esac
under_home=""
if [ -n "$home" ]; then
	case "$install_dir" in
	"$home"/*) under_home="${install_dir#"$home"/}" ;;
	esac
	case "$under_home" in
	*[!A-Za-z0-9/._-]*) under_home="" ;;
	esac
fi

# The name where typing it runs this copy, else the full path, in quotes where
# a shell needs them.
run="'${quoted_destination}'"
case "$destination" in
*[!A-Za-z0-9/._-]*) ;;
*) run="$destination" ;;
esac
if [ -n "$under_home" ]; then run="~/${under_home}/${BINARY_NAME}${exe_suffix}"; fi
if [ "$on_path" = yes ] && [ "$other_first" = no ]; then run="$BINARY_NAME"; fi

# Claude Code reads the skill setup agent writes, in CLAUDE_CONFIG_DIR when it
# is a full path, else in ~/.claude. Where an older rightnow wrote it (its stamp
# line names the version), the line says so. A link or a file of the person's
# own is left to setup agent, which keeps it.
claude_dir="${HOME:-}/.claude"
case "${CLAUDE_CONFIG_DIR:-}" in
/* | [A-Za-z]:[\\/]*) claude_dir="$CLAUDE_CONFIG_DIR" ;;
esac
skill_dir="${claude_dir}/skills/rightnow"
skill_file="${skill_dir}/SKILL.md"
skill_say=""
if [ ! -L "$skill_dir" ] && [ ! -L "$skill_file" ] && [ -f "$skill_file" ]; then
	skill_from="$(sed -n 's/^<!-- written by rightnow setup agent \([0-9]\{1,6\}\.[0-9]\{1,6\}\.[0-9]\{1,6\}\)[ -].*-->.*$/\1/p' "$skill_file" 2>/dev/null | head -n 1)"
	this_version="$(printf '%s\n' "$installed_version" | sed -n 's/^rightnow \([0-9]\{1,6\}\.[0-9]\{1,6\}\.[0-9]\{1,6\}\).*$/\1/p' | head -n 1)"
	if [ -n "$skill_from" ] && [ -n "$this_version" ] && version_below "$skill_from" "$this_version"; then
		skill_say="The RightNow skill for Claude Code is from rightnow ${skill_from}. To bring it to ${this_version}"
	fi
fi
agent_run="$run"
agent_where=""
if [ -n "$exe_suffix" ]; then
	# Git Bash's own window gives a Windows program no terminal, and setup agent
	# writes only from one: the line is PowerShell's.
	agent_run="& '$(powershell_path "$(cygpath -w "$destination" 2>/dev/null || printf '%s' "$destination")")'"
	agent_where=", in PowerShell"
fi
if [ -n "$skill_say" ]; then
	say ""
	say "${skill_say}${agent_where}: ${agent_run} setup agent"
fi

# ---------------------------------------------------------------- the end ---

# Whether a person sits here who can answer: a terminal, and no mark of a coding
# agent, an editor or CI. The marks are those of src/core/agent.ts. Whether one
# is set is all that is asked, never what it holds.
person_here() {
	[ "$live" = yes ] && [ -t 2 ] || return 1
	if [ ! -t 0 ]; then
		# Behind `curl ... | sh` the script itself comes through stdin, so the
		# terminal is asked by its own name. A file that is run with another
		# stdin is a script's call.
		case "${0##*/}" in
		sh | bash | dash | ash | ksh | zsh) ;;
		*) return 1 ;;
		esac
		(: </dev/tty) 2>/dev/null || return 1
	fi
	[ -z "${AI_AGENT+x}${CLAUDECODE+x}${CLINE_ACTIVE+x}${CODEX_SANDBOX+x}${CODEX_SANDBOX_NETWORK_DISABLED+x}${CODEX_THREAD_ID+x}${COPILOT_AGENT_SESSION_ID+x}${COPILOT_CLI+x}${CURSOR_AGENT+x}${CURSOR_TRACE_ID+x}${GEMINI_CLI+x}${GOOSE_TERMINAL+x}${OPENCODE+x}${VSCODE_PID+x}" ] || return 1
	[ "${TERM_PROGRAM:-}" != vscode ] || return 1
	case "${CI:-}" in
	"" | 0 | [Ff][Aa][Ll][Ss][Ee]) ;;
	*) return 1 ;;
	esac
	case " ${GITHUB_ACTIONS:-} ${GITLAB_CI:-} ${BUILDKITE:-} " in
	*" true "*) return 1 ;;
	esac
}

# Only y and yes are a yes. Enter, the end of the input and any other word are a
# no. The answer is compared and never used for anything else.
ask_to_write() {
	printf 'Write it? [y/N] '
	answer=""
	if [ -t 0 ]; then
		IFS= read -r answer || { answer=""; say ""; }
	else
		IFS= read -r answer </dev/tty || { answer=""; say ""; }
	fi
	case "$answer" in
	[Yy] | [Yy][Ee][Ss]) return 0 ;;
	esac
	return 1
}

# A file that this user owns, and no link: a link leads to a file that somebody
# keeps elsewhere, and under sudo the home can be another user's. A file that is
# not there yet is made only in a home that this user owns.
profile_is_ours() {
	[ ! -L "$1" ] || return 1
	if [ -e "$1" ]; then
		[ -f "$1" ] && [ -r "$1" ] && [ -w "$1" ] || return 1
		[ -n "$(find "$1" -prune -type f -user "$(id -u)" -print 2>/dev/null || true)" ]
	else
		[ -d "$home" ] && [ -w "$home" ] || return 1
		[ -n "$(find "$home/." -prune -type d -user "$(id -u)" -print 2>/dev/null || true)" ]
	fi
}

# The line at the end of the file, on a line of its own. It is true only when it
# can be read there afterwards.
write_path_line() {
	profile_is_ours "$1" || return 1
	before=""
	if [ -s "$1" ] && [ -n "$(tail -c 1 "$1" 2>/dev/null)" ]; then before="$new_line"; fi
	{ printf '%s%s\n' "$before" "$path_line" >>"$1"; } 2>/dev/null || return 1
	grep -qxF -e "$path_line" "$1" 2>/dev/null
}

new_line="
"
signature_say=""
if [ "$signature_checked" = yes ]; then signature_say=" Its signature was checked."; fi
say ""
say "${green}${mark}${plain} RightNow ${new_version} is installed.${signature_say}"

# A name with a colon cannot stand on a PATH, and one with a control character
# cannot be shown as it is: such a folder gets no line, only its full path.
path_line=""
case "$install_dir" in
*:*) ;;
*)
	if [ "$(printf '%s.' "$install_dir" | LC_ALL=C tr -d '\001-\037\177')" = "${install_dir}." ]; then
		path_line="export PATH='${quoted_install_dir}':\"\$PATH\""
	fi
	;;
esac

name_in_new=no
if [ "$tell_other" = yes ] || { [ "$on_path" = no ] && [ -z "$exe_suffix" ] && [ -n "$path_line" ]; }; then
	# The file each shell reads when a terminal opens, and the line for it. Only
	# where both are sure is the file written: bash, and zsh in its usual place.
	quoted_line="$path_line"
	if [ -n "$under_home" ] && [ -n "$path_line" ]; then path_line="export PATH=\"\$HOME/${under_home}:\$PATH\""; fi
	profile_hint="~/.profile"
	profile_file=""
	back_again="  Back again: delete that line."
	case "$shell_name" in
	bash)
		profile_name=".bashrc"
		if [ "${target%%-*}" = darwin ]; then
			# On a Mac bash reads only the first of these. A new one in front of
			# the person's own would switch that one off.
			profile_name=".bash_profile"
			for each_name in .bash_profile .bash_login .profile; do
				if [ -e "${home}/${each_name}" ] || [ -L "${home}/${each_name}" ]; then
					profile_name="$each_name"
					break
				fi
			done
		fi
		profile_hint="~/${profile_name}"
		profile_file="${home}/${profile_name}"
		;;
	zsh)
		profile_hint="~/.zshrc"
		profile_file="${home}/.zshrc"
		if [ -n "${ZDOTDIR:-}" ] && [ "${ZDOTDIR%/}" != "$home" ]; then
			profile_hint="\$ZDOTDIR/.zshrc"
			profile_file=""
		fi
		;;
	fish)
		# fish keeps the folder on its own, so deleting the line is no way back.
		# Between its single quotes a backslash and a quote each take a backslash.
		profile_hint="~/.config/fish/config.fish"
		if [ -n "$path_line" ]; then
			path_line="fish_add_path '$(printf '%s' "$install_dir" | sed -e 's/[\\'"'"']/\\&/g')'"
			if [ "$tell_other" = yes ]; then path_line="fish_add_path --move ${path_line#fish_add_path }"; fi
		fi
		back_again=""
		;;
	esac
	if [ -z "$home" ] || [ -z "$path_line" ] || [ -n "$exe_suffix" ]; then profile_file=""; fi
	line_there=no
	if [ -n "$profile_file" ] && [ -f "$profile_file" ] && grep -qxF -e "$path_line" -e "$quoted_line" "$profile_file" 2>/dev/null; then line_there=yes; fi
	if [ "$line_there" = yes ] && [ "$on_path" = no ]; then
		name_in_new=yes
	else
		ask=no
		if [ "$connect_after" = no ] && [ "$line_there" = no ] && [ -n "$profile_file" ] && person_here && profile_is_ours "$profile_file"; then ask=yes; fi
		say ""
		if [ "$tell_other" = yes ]; then
			say "  ${other_is} was left alone:  ${other}"
			say "  RightNow is at:  ${destination}"
			# fish keeps the folder for its new terminals by itself.
			also=" and add it to ${profile_hint}"
			if [ "$shell_name" = fish ]; then also=""; fi
			if [ -n "$path_line" ]; then say "  To type only ${BINARY_NAME}, run this here${also}:  ${path_line}"; fi
			if [ "$ask" = no ]; then back_again=""; fi
		else
			say "  To type only ${BINARY_NAME} in every new terminal, this line goes into ${profile_hint}:"
			say "  ${path_line}"
		fi
		if [ -n "$back_again" ]; then say "$back_again"; fi
		if [ "$ask" = yes ] && ask_to_write; then
			if write_path_line "$profile_file"; then
				name_in_new=yes
			else
				say "  It could not be written into ${profile_hint}."
			fi
		fi
	fi
fi

if [ "$renewal" = yes ]; then say "  RightNow updates itself after at least 24 hours. To turn it off, run rightnow upgrade --auto off."; fi

# Start the very file that was checked and placed
# above, by its full path, so another program of that name on PATH never runs in
# its place. Its own end is this script's end. Connect handles sign-in itself.
if [ "$connect_after" = yes ]; then
	say ""
	if ! person_here; then
		say "  Nothing was offered. To connect, run this in your own terminal:"
		say "  ${run} connect"
		exit 0
	fi
	printf '  Running  %s connect' "$run"
	for connect_arg in "$@"; do show_connect_arg "$connect_arg"; done
	printf '\n'
	cleanup
	trap - EXIT INT TERM HUP
	unset BUN_OPTIONS BUN_BE_BUN RIGHTNOW_INSTALL_COPY
	exec "$destination" connect "$@" </dev/tty
fi
if [ "$sign_in" = yes ]; then
	say ""
	say "  Signing in:  ${run} login"
	cleanup
	trap - EXIT INT TERM HUP
	unset BUN_OPTIONS BUN_BE_BUN RIGHTNOW_INSTALL_COPY
	if person_here; then exec "$destination" login </dev/tty; fi
	exec "$destination" login </dev/null
fi

say ""
say "  Next, type:  ${run}"
if [ "$name_in_new" = yes ]; then say "  In a new terminal, ${BINARY_NAME} is enough."; fi
}
{ main "$@"; }