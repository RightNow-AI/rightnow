#!/bin/sh
# One container leg of smoke-release.yml (Alpine, and the CUDA base image a GPU box starts from; x64 and arm64), run as
#   docker run --rm -e V -e FROM -e WANT -e PYPI -e BUSYBOX -v "$PWD:/w:ro" <image> sh /w/scripts/smoke-container.sh
# with the checkout at /w. FROM=packed: the installer is /w/scripts/install.sh and pip installs the packed wheels in
# /w/dist/pypi; FROM=published: the website's installer and PyPI. The release files come from the download host.
# WANT is the release platform the installer must pick; BUSYBOX=true keeps BusyBox wget as the only download tool.
set -eu

: "${V:?}" "${FROM:?}" "${WANT:?}"
SITE=https://www.rightnowai.co/cli/install.sh
fail() { echo "smoke (container $WANT, $FROM): $*" >&2; exit 1; }
printf '%s' "$V" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || fail "V is not a version"
fetch() { if command -v curl >/dev/null; then curl -fsSL "$1"; else wget -qO- "$1"; fi; }
installer() { if [ "$FROM" = packed ]; then cat /w/scripts/install.sh; else fetch "$SITE"; fi; }
retry() {
  end=$(($(date +%s) + 300))
  until "$@"; do
    [ "$(date +%s)" -lt "$end" ] || return 1
    echo "not there yet; again in 15 s"
    sleep 15
  done
}

echo "== a download tool, as the image's own package manager gives it (no openssl yet)"
if command -v apk >/dev/null; then
  [ "${BUSYBOX:-false}" = true ] || apk add --no-cache curl >/dev/null
else
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends curl ca-certificates >/dev/null
fi

echo "== without an Ed25519 openssl the installer refuses and installs nothing"
if command -v openssl >/dev/null && openssl version | grep -q '^OpenSSL 3'; then
  echo "this image already has $(openssl version)"
else
  installer >/tmp/install.sh
  code=0
  sh /tmp/install.sh --version "$V" --install-dir /tmp/rn-refused >/tmp/refused.log 2>&1 || code=$?
  cat /tmp/refused.log
  # BusyBox wget alone refuses before any download; curl or GNU wget downloads, then cannot check the signature.
  { [ "$code" -ne 0 ] && [ ! -e /tmp/rn-refused/rightnow ] && grep -q "^rightnow install: " /tmp/refused.log; } || fail "it did not refuse"
fi

if command -v apk >/dev/null; then
  echo "== on bare Alpine (no C++ runtime) the installer refuses a binary that cannot start, and names the fix"
  apk add --no-cache openssl >/dev/null
  installer >/tmp/install.sh
  code=0
  sh /tmp/install.sh --version "$V" --install-dir /tmp/rn-norun >/tmp/norun.log 2>&1 || code=$?
  grep -v "^Error relocating" /tmp/norun.log || true
  { [ "$code" -ne 0 ] && [ ! -e /tmp/rn-norun/rightnow ] && grep -q "On Alpine, install libstdc++" /tmp/norun.log; } || fail "it did not refuse with the fix"
fi

echo "== install as a person does (piped into sh)"
if command -v apk >/dev/null; then apk add --no-cache openssl libstdc++ >/dev/null
else DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends openssl >/dev/null; fi
installer | sh -s -- --version "$V" --install-dir /tmp/rn-bin | tee /tmp/install.log
grep -q "Signature verified" /tmp/install.log || fail "the installer did not verify the signature"
grep -qx "Downloading rightnow-$WANT" /tmp/install.log || fail "the installer did not pick rightnow-$WANT"
# This commit's installer ends with the MCP entry, naming the binary by its full path (the website's copy may be older).
if [ "$FROM" = packed ]; then
  grep -qxF '  {"mcpServers":{"rightnow":{"command":"/tmp/rn-bin/rightnow","args":["mcp"]}}}' /tmp/install.log || fail "the installer did not print the MCP entry"
fi
got=$(/tmp/rn-bin/rightnow --version) || fail "the binary did not start"
echo "$got"
[ "$got" = "rightnow $V" ] || fail "it says '$got'"
/tmp/rn-bin/rightnow doctor --json >/tmp/doctor.json 2>&1 || true
head -c 400 /tmp/doctor.json
echo

if [ "${PYPI:-false}" = true ]; then
  echo "== pip, in a venv"
  if command -v apk >/dev/null; then apk add --no-cache python3 py3-pip >/dev/null
  else DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends python3 python3-venv >/dev/null; fi
  # A Python without ensurepip makes the venv without pip and lends it the image's own pip.
  python3 -m venv /tmp/venv 2>/dev/null || python3 -m venv --without-pip --system-site-packages /tmp/venv
  if [ "$FROM" = packed ]; then
    /tmp/venv/bin/python -m pip install -q --disable-pip-version-check --no-index --find-links /w/dist/pypi "rightnow-cli==$V"
  else
    retry /tmp/venv/bin/python -m pip install -q --disable-pip-version-check --no-cache-dir "rightnow-cli==$V" || fail "pip did not install it within 5 minutes"
  fi
  got=$(/tmp/venv/bin/rightnow --version) || fail "pip's binary did not start"
  echo "$got"
  [ "$got" = "rightnow $V" ] || fail "pip's binary says '$got'"
  want=$(fetch "https://releases.rightnowai.co/rightnow-cli/$V/SHA256SUMS" | awk -v f="rightnow-$WANT" '$2 == f || $2 == "*" f { print $1 }')
  have=$(sha256sum /tmp/venv/bin/rightnow | cut -d' ' -f1)
  echo "pip's binary $have, signed $want"
  { [ -n "$want" ] && [ "$have" = "$want" ]; } || fail "pip's binary is not the signed release's"
fi
echo "smoke (container $WANT, $FROM): rightnow $V passed"
