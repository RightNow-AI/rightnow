#!/usr/bin/env bash
# One leg of smoke-release.yml on a runner (Linux, macOS, or Windows in Git Bash): install one version of the rightnow
# CLI the way a person does and read what arrives. Every leg must print `rightnow $V`, and the binary npm or pip puts on
# the machine must be the signed release's own bytes.
#
#   V=2.0.0 FROM=packed PLATFORM=linux-x64 DIST=dist bash scripts/smoke-legs.sh installer|npm|pip|pipx|uv
#
# FROM=packed: the installer is this commit's scripts/install.sh, and npm and pip install the packed tarballs and wheels
# in $DIST, offline; the release files themselves come from the download host. FROM=published: the installer comes from
# the website, and npm and pip install from their registries, retried for up to 5 minutes while those catch up.
# GLIBC_IMAGE (installer leg, Linux x64): an image of the oldest glibc the wheel tag names, where the binary must start.
# FROM=published also installs with no version, as the docs print it: PyPI's rightnow-cli holds an older project's 1.0.0,
# so a plain pip, pipx or uv install must resolve $V too, or a person gets the old editor while the pinned legs pass.
set -euo pipefail

leg=${1:?a leg: installer, npm, pip, pipx or uv}
: "${V:?}" "${FROM:?}" "${PLATFORM:?}"
printf '%s' "$V" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "V is not a version: $V" >&2; exit 2; }
case "$FROM" in packed | published) ;; *) echo "FROM is packed or published, not $FROM" >&2; exit 2 ;; esac
DIST=$(cd "${DIST:-dist}" 2>/dev/null && pwd || echo "${DIST:-dist}")
# A path inside an option string (pipx --pip-args) is not translated by Git Bash on Windows: give it the native form.
NATIVE_DIST=$DIST
if command -v cygpath >/dev/null; then NATIVE_DIST=$(cygpath -m "$DIST"); fi
T="${RUNNER_TEMP:-$(mktemp -d)}/smoke-$leg"
rm -rf "$T"
mkdir -p "$T"
SITE=https://www.rightnowai.co/cli/install.sh
EXE=""
case "$PLATFORM" in windows-*) EXE=.exe ;; esac

fail() { echo "smoke ($leg, $FROM): $*" >&2; exit 1; }
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
signed() { curl -fsS "https://releases.rightnowai.co/rightnow-cli/$V/SHA256SUMS" | awk -v f="rightnow-$PLATFORM$EXE" '$2 == f || $2 == "*" f { print $1 }'; }
retry() {
  local end=$(($(date +%s) + 300))
  until "$@"; do
    [ "$(date +%s)" -lt "$end" ] || return 1
    echo "not there yet; again in 15 s"
    sleep 15
  done
}
runs() {
  local got
  got=$("$@" --version) || fail "$* did not start"
  echo "$got"
  [ "$got" = "rightnow $V" ] || fail "$* says '$got', not 'rightnow $V'"
}
own() {
  local file=$1 want have
  if command -v cygpath >/dev/null; then file=$(cygpath -u "$file"); fi
  want=$(signed)
  have=$(sha "$file")
  echo "binary $have, signed $want"
  [ -n "$want" ] && [ "$have" = "$want" ] || fail "$file is not the signed release's binary"
}
python_cmd() { if python3 -c 'import venv' >/dev/null 2>&1; then echo python3; else echo python; fi; }
venv_bin() { case "$PLATFORM" in windows-*) echo "$1/Scripts" ;; *) echo "$1/bin" ;; esac; }

case "$leg" in
installer)
  # The binary carries the Bun runtime, which reads BUN_OPTIONS and BUN_BE_BUN before rightnow starts, and no compile
  # flag turns them off: this commit's installer checks the new binary without them and names them (the website's copy
  # may be older).
  if [ "$FROM" = packed ]; then cat scripts/install.sh | BUN_OPTIONS="--preload ./absent-preload.ts" BUN_BE_BUN=1 sh -s -- --version "$V" --install-dir "$T/bin"
  else curl -fsSL "$SITE" | sh -s -- --version "$V" --install-dir "$T/bin"; fi | tee "$T/install.log"
  grep -q "Signature verified" "$T/install.log" || fail "the installer did not verify the signature"
  if [ "$FROM" = packed ]; then
    # It ends here only when the new binary itself answered this version, whatever the two variables say.
    grep -qxF "RightNow CLI $V" "$T/install.log" || fail "the installer did not name $V"
    grep -qF "BUN_OPTIONS and BUN_BE_BUN are set in this shell" "$T/install.log" || fail "the installer did not name BUN_OPTIONS and BUN_BE_BUN"
  fi
  grep -q "Downloading rightnow-$PLATFORM$EXE" "$T/install.log" || fail "the installer did not pick rightnow-$PLATFORM$EXE"
  # This commit's installer names the binary by its full path (the website's copy may be older).
  if [ "$FROM" = packed ]; then
    grep -qE "Installed   /.*/rightnow$EXE\$" "$T/install.log" || fail "the installer did not print the full path of the binary"
  fi
  runs "$T/bin/rightnow$EXE"
  "$T/bin/rightnow$EXE" doctor --json >"$T/doctor.json" 2>&1 || true
  head -c 400 "$T/doctor.json"
  echo
  if [ -n "${GLIBC_IMAGE:-}" ]; then
    echo "== the binary on the oldest glibc its wheel tag names"
    # Whole into a variable first: a reader that closes the pipe early makes this fail by chance.
    ldd_said=$(docker run --rm --network none "$GLIBC_IMAGE" ldd --version) || fail "that image did not say its glibc"
    printf '%s\n' "${ldd_said%%$'\n'*}"
    got=$(docker run --rm --network none -v "$T/bin:/b:ro" "$GLIBC_IMAGE" /b/rightnow --version) || fail "the binary did not start on that glibc"
    echo "$got"
    [ "$got" = "rightnow $V" ] || fail "on that glibc it says '$got'"
  fi
  ;;
npm)
  export NPM_CONFIG_USERCONFIG="$T/npmrc" NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
  : >"$NPM_CONFIG_USERCONFIG"
  if [ "$FROM" = packed ]; then
    # Both tarballs in one command: the platform package answers the command's optional dependency, with no registry.
    npm install --global --offline --prefix "$T/npm" "$DIST/npm/rightnowai-cli-$V.tgz" "$DIST/npm/rightnowai-cli-$PLATFORM-$V.tgz"
  else
    retry npm install --global --prefer-online --prefix "$T/npm" "@rightnowai/cli@$V" || fail "npm did not install @rightnowai/cli@$V within 5 minutes"
  fi
  case "$PLATFORM" in windows-*) runs "$T/npm/rightnow" ;; *) runs "$T/npm/bin/rightnow" ;; esac
  # The launcher starts the binary without the variables Bun reads before rightnow starts: with a stray preload and
  # BUN_BE_BUN set, it is still rightnow $V.
  case "$PLATFORM" in windows-*) npm_cmd="$T/npm/rightnow" ;; *) npm_cmd="$T/npm/bin/rightnow" ;; esac
  got=$(BUN_OPTIONS="--preload ./absent-preload.ts" BUN_BE_BUN=1 "$npm_cmd" --version) || fail "npm's rightnow did not start with BUN_OPTIONS and BUN_BE_BUN set"
  [ "$got" = "rightnow $V" ] || fail "with BUN_OPTIONS and BUN_BE_BUN set, npm's rightnow says '$got', not 'rightnow $V'"
  root=$(npm root --global --prefix "$T/npm")
  plat=$(cd "$root/@rightnowai/cli" && node -p "require('path').join(require('path').dirname(require.resolve('@rightnowai/cli-$PLATFORM/package.json')), 'bin', 'rightnow$EXE')")
  own "$plat"

  # rightnow-cli, the name the install lines print: its bin starts @rightnowai/cli's launcher, found as its dependency.
  if [ "$FROM" = packed ]; then
    echo "== rightnow-cli from its tarball, its dependency met by the command's tarball, offline"
    mkdir -p "$T/plain"
    (cd "$T/plain" && echo '{"name":"smoke","version":"0.0.0","private":true}' >package.json &&
      npm install --offline "$DIST/npm/rightnowai-cli-$PLATFORM-$V.tgz" "$DIST/npm/rightnowai-cli-$V.tgz" "$DIST/npm/rightnow-cli-$V.tgz")
    proot="$T/plain/node_modules"
    runs node "$proot/rightnow-cli/bin/rightnow.js"
  else
    echo "== npm i -g rightnow-cli@$V, and a plain npm i -g rightnow-cli, must give $V"
    retry npm install --global --prefer-online --prefix "$T/npm-plain" "rightnow-cli@$V" || fail "npm did not install rightnow-cli@$V within 5 minutes"
    case "$PLATFORM" in windows-*) runs "$T/npm-plain/rightnow" ;; *) runs "$T/npm-plain/bin/rightnow" ;; esac
    plain_npm() {
      npm install --global --prefer-online --prefix "$T/npm-plain2" rightnow-cli >/dev/null &&
        [ "$(cd "$(npm root --global --prefix "$T/npm-plain2")/rightnow-cli" && node -p "require('./package.json').version")" = "$V" ]
    }
    retry plain_npm || fail "a plain npm i -g rightnow-cli does not give $V within 5 minutes"
    case "$PLATFORM" in windows-*) runs "$T/npm-plain2/rightnow" ;; *) runs "$T/npm-plain2/bin/rightnow" ;; esac
    proot=$(npm root --global --prefix "$T/npm-plain2")
    # The pinned install too: the command package its bin finds is this version, never a hoisted or older one.
    dep=$(cd "$(npm root --global --prefix "$T/npm-plain")/rightnow-cli/bin" && node -p "require(require.resolve('@rightnowai/cli/package.json')).version")
    [ "$dep" = "$V" ] || fail "rightnow-cli@$V's bin finds @rightnowai/cli $dep, not $V"
  fi
  # From the bin's own folder, as its require resolves: the command package it starts is exactly this version.
  dep=$(cd "$proot/rightnow-cli/bin" && node -p "require(require.resolve('@rightnowai/cli/package.json')).version")
  [ "$dep" = "$V" ] || fail "rightnow-cli's bin finds @rightnowai/cli $dep, not $V"
  echo "rightnow-cli's bin starts @rightnowai/cli $dep"
  plat=$(cd "$proot/rightnow-cli" && node -p "const p=require('path'); p.join(p.dirname(require.resolve('@rightnowai/cli-$PLATFORM/package.json', { paths: [p.dirname(require.resolve('@rightnowai/cli/package.json'))] })), 'bin', 'rightnow$EXE')")
  own "$plat"
  ;;
pip)
  "$(python_cmd)" -m venv "$T/venv"
  vb=$(venv_bin "$T/venv")
  if [ "$FROM" = packed ]; then
    "$vb/python" -m pip install -q --disable-pip-version-check --no-index --find-links "$DIST/pypi" "rightnow-cli==$V"
  else
    retry "$vb/python" -m pip install -q --disable-pip-version-check --no-cache-dir "rightnow-cli==$V" || fail "pip did not install rightnow-cli==$V within 5 minutes"
  fi
  runs "$vb/rightnow$EXE"
  own "$vb/rightnow$EXE"
  if [ "$FROM" = published ]; then
    echo "== a plain \`pip install rightnow-cli\` must resolve $V"
    "$(python_cmd)" -m venv "$T/venv-plain"
    pb=$(venv_bin "$T/venv-plain")
    # The installed version is read from pip, so an old wheel's command is never started.
    plain_pip() {
      "$pb/python" -m pip install -q --disable-pip-version-check --no-cache-dir --upgrade rightnow-cli &&
        [ "$("$pb/python" -m pip show rightnow-cli 2>/dev/null | tr -d '\r' | sed -n 's/^Version: //p')" = "$V" ]
    }
    retry plain_pip || fail "a plain pip install of rightnow-cli does not give $V within 5 minutes"
    runs "$pb/rightnow$EXE"
    own "$pb/rightnow$EXE"
  fi
  ;;
pipx | uv)
  # The tool itself is pinned and installed into a venv of its own; its homes and caches stay under $T.
  "$(python_cmd)" -m venv "$T/tools"
  tb=$(venv_bin "$T/tools")
  "$tb/python" -m pip install -q --disable-pip-version-check "pipx==${PIPX_VERSION:?}" "uv==${UV_VERSION:?}"
  export PIPX_HOME="$T/pipx-home" PIPX_BIN_DIR="$T/pipx-bin" UV_TOOL_DIR="$T/uv-tools" UV_TOOL_BIN_DIR="$T/uv-bin" UV_CACHE_DIR="$T/uv-cache"
  if [ "$leg" = pipx ]; then
    if [ "$FROM" = packed ]; then
      "$tb/pipx" install --pip-args="--no-index --find-links $NATIVE_DIST/pypi" "rightnow-cli==$V"
      "$tb/pipx" run --pip-args="--no-index --find-links $NATIVE_DIST/pypi" --spec "rightnow-cli==$V" rightnow --version
    else
      retry "$tb/pipx" install "rightnow-cli==$V" || fail "pipx did not install rightnow-cli==$V within 5 minutes"
      "$tb/pipx" run --spec "rightnow-cli==$V" rightnow --version
    fi
    runs "$PIPX_BIN_DIR/rightnow$EXE"
    own "$PIPX_BIN_DIR/rightnow$EXE"
    if [ "$FROM" = published ]; then
      echo "== a plain \`pipx install rightnow-cli\` must resolve $V"
      plain_pipx() {
        "$tb/pipx" install --force --pip-args=--no-cache-dir rightnow-cli >/dev/null &&
          [ "$("$tb/pipx" list --short 2>/dev/null | tr -d '\r' | awk '$1 == "rightnow-cli" { print $2 }')" = "$V" ]
      }
      retry plain_pipx || fail "a plain pipx install of rightnow-cli does not give $V within 5 minutes"
      runs "$PIPX_BIN_DIR/rightnow$EXE"
      own "$PIPX_BIN_DIR/rightnow$EXE"
    fi
  else
    if [ "$FROM" = packed ]; then
      "$tb/uv" tool install --no-index --find-links "$DIST/pypi" "rightnow-cli==$V"
      "$tb/uvx" --no-index --find-links "$DIST/pypi" --from "rightnow-cli==$V" rightnow --version
    else
      retry "$tb/uv" tool install --refresh "rightnow-cli==$V" || fail "uv did not install rightnow-cli==$V within 5 minutes"
      "$tb/uvx" --from "rightnow-cli==$V" rightnow --version
    fi
    runs "$UV_TOOL_BIN_DIR/rightnow$EXE"
    own "$UV_TOOL_BIN_DIR/rightnow$EXE"
    if [ "$FROM" = published ]; then
      echo "== a plain \`uv tool install rightnow-cli\` must resolve $V"
      plain_uv() {
        "$tb/uv" tool install --force --refresh rightnow-cli >/dev/null &&
          [ "$("$tb/uv" tool list 2>/dev/null | tr -d '\r' | awk '$1 == "rightnow-cli" { print $2 }')" = "v$V" ]
      }
      retry plain_uv || fail "a plain uv tool install of rightnow-cli does not give $V within 5 minutes"
      runs "$UV_TOOL_BIN_DIR/rightnow$EXE"
      own "$UV_TOOL_BIN_DIR/rightnow$EXE"
    fi
  fi
  ;;
*) fail "no leg named $leg" ;;
esac
echo "smoke ($leg, $FROM): rightnow $V on $PLATFORM is the signed release's own"
