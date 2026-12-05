#!/bin/sh
# Fetches a release's SHA256SUMS and SHA256SUMS.sig fresh from the download host and verifies the signature with openssl
# against the release key scripts/install.sh pins (and that key against the fingerprint beside it). With --files it also
# downloads every file SHA256SUMS names and checks each one's sha256. The publish jobs of registries.yml run it before an
# upload, then hand the checked SHA256SUMS to scripts/verify-packages.py.
#
#   sh scripts/registry-check.sh <version> <out-dir> [--files]
#
# Needs curl, openssl 3, sha256sum and base64. Writes only into <out-dir>; exits 1 on anything that does not check.
set -eu

fail() { echo "registry-check: refused: $*" >&2; exit 1; }

V=${1:-}
OUT=${2:-}
printf '%s' "$V" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || fail "the version is not like 2.0.0: '$V'"
# PyPI's rightnow-cli holds an older project's 1.0.0, which an unpinned install would take: the registries start at 2.0.0.
[ "$(printf '%s\n' 2.0.0 "$V" | sort -V | head -n 1)" = 2.0.0 ] || fail "$V is below 2.0.0, the first version the registries take"
[ -n "$OUT" ] || fail "no output folder"
BASE="https://releases.rightnowai.co/rightnow-cli/$V"
INSTALLER="$(dirname "$0")/install.sh"

mkdir -p "$OUT"
get() { curl -fsS --proto '=https' --tlsv1.2 --retry 3 --max-filesize "$2" "$BASE/$1" -o "$OUT/$1" || fail "could not download $BASE/$1"; }
get SHA256SUMS 65536
get SHA256SUMS.sig 4096

# The key the installers pin: one PEM block, held to its fingerprint.
[ "$(grep -c "<<'RIGHTNOW_RELEASE_KEY'" "$INSTALLER")" = 1 ] || fail "install.sh pins no single release key"
sed -n "/<<'RIGHTNOW_RELEASE_KEY'/,/^RIGHTNOW_RELEASE_KEY\$/p" "$INSTALLER" | sed '1d;$d' >"$OUT/release-key.pem"
want_fp=$(sed -n 's/^RELEASE_KEY_FINGERPRINT="\([0-9a-f]\{64\}\)"$/\1/p' "$INSTALLER")
have_fp=$(openssl pkey -pubin -in "$OUT/release-key.pem" -outform DER | tail -c 32 | sha256sum | cut -d' ' -f1)
[ -n "$want_fp" ] && [ "$have_fp" = "$want_fp" ] || fail "the key in install.sh does not match its fingerprint"

# The signature is 64 raw bytes, or their base64.
if [ "$(wc -c <"$OUT/SHA256SUMS.sig")" -eq 64 ]; then cp "$OUT/SHA256SUMS.sig" "$OUT/sig.raw"
else base64 -d <"$OUT/SHA256SUMS.sig" >"$OUT/sig.raw" 2>/dev/null || fail "SHA256SUMS.sig is neither raw nor base64"; fi
[ "$(wc -c <"$OUT/sig.raw")" -eq 64 ] || fail "SHA256SUMS.sig is not one Ed25519 signature"
openssl pkeyutl -verify -pubin -inkey "$OUT/release-key.pem" -rawin -in "$OUT/SHA256SUMS" -sigfile "$OUT/sig.raw" >/dev/null 2>&1 \
  || fail "SHA256SUMS.sig does not verify with the release key install.sh pins"
rm -f "$OUT/sig.raw" "$OUT/release-key.pem"
echo "rightnow $V: SHA256SUMS is signed by release key $want_fp"

if [ "${3:-}" = --files ]; then
  # Every name is a plain file name from the signed list: no path, nothing hidden.
  awk '{ print $2 }' "$OUT/SHA256SUMS" | sed 's/^\*//' | while read -r f; do
    printf '%s' "$f" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]*$' || fail "SHA256SUMS names '$f'"
    get "$f" 536870912
  done
  (cd "$OUT" && sha256sum -c --strict --quiet SHA256SUMS) || fail "a file does not match SHA256SUMS"
  echo "rightnow $V: $(wc -l <"$OUT/SHA256SUMS" | tr -d ' ') files match SHA256SUMS"
fi
