#!/usr/bin/env bash
# A whole release that nobody gets, tried on clean machines (Linux x64, Docker): the next version is built, signed with a
# key of this run alone, packed and checked (dry-release.ts), and then a person's ways to it are walked:
#   - a first install by npm, pip, pipx, uv, the installer, and the installer on Alpine and on the oldest glibc we name;
#   - the update from the version that is public now, by npm, pip, uv and the installer, with an agent's session open;
#   - what must be refused: a program that was changed after the signature, and this run's key at the public installer.
# It works on a copy of the commit, uploads nothing and reads no secret.
#
#   bash scripts/dry-release.sh
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
port=$((20000 + RANDOM % 20000))
server=""
clean() { [ -z "$server" ] || kill "$server" 2>/dev/null || true; rm -rf "$work"; }
trap clean EXIT

git -C "$root" archive HEAD | tar -x -C "$work"
# The bill of materials names the commit.
git -C "$work" init -q && git -C "$work" fetch -q --depth=1 "file://$root" HEAD && git -C "$work" update-ref HEAD FETCH_HEAD
cd "$work"
bun install --frozen-lockfile >/dev/null
DRY_RELEASE=1 bun run scripts/dry-release.ts build
# What people have today, by the host's own word: on a commit that raises the version its own number is not public yet.
OLD=$(curl -fsS --retry 3 --max-time 30 https://releases.rightnowai.co/rightnow-cli/latest | tr -d '[:space:]')
[[ $OLD =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "the host does not say which version is public today: '${OLD:0:40}'"; exit 1; }
NEW=$(sed -n 's/.*"next":"\([^"]*\)".*/\1/p' tmp-dry-release.json)
bun run scripts/dry-release.ts serve "$port" >"$work/server.log" 2>&1 &
server=$!
at="http://127.0.0.1:$port"
for _ in $(seq 50); do curl -fsS "$at/simple/rightnow-cli/" >/dev/null 2>&1 && break; sleep 0.2; done
chmod -R a+rX "$work"

bad=()
# door <what> <image> <the line that installs> [the line that updates]
door() {
  local what=$1 image=$2 first=$3 update=${4:-} said ended=0
  if [ -n "$update" ]; then
    said=$(docker run --rm --network host -v "$work:/w:ro" -e LINE="$update" "$image" sh -c \
      "($first) >/tmp/first 2>&1 || { tail -8 /tmp/first; echo 'BAD  the public version did not install'; exit 1; }; PATH=\$PATH:/root/.local/bin python3 -I /w/scripts/dry-update.py $OLD $NEW \"\$LINE\"" 2>&1) || ended=$?
  else
    said=$(docker run --rm --network host -v "$work:/w:ro" "$image" sh -c \
      "($first) >/tmp/first 2>&1 || { tail -8 /tmp/first; exit 1; }; PATH=\$PATH:/root/.local/bin rightnow --version" 2>&1) || ended=$?
    [ "$ended" = 0 ] && [ "$(printf '%s\n' "$said" | tail -1)" != "rightnow $NEW" ] && ended=9
  fi
  if [ "$ended" = 0 ]; then echo "ok    $what"; else bad+=("$what"); echo "BAD   $what (ended with $ended)"; fi
  printf '%s\n' "$said" | sed 's/^/        /'
}
# refused <what> <image> <the line that must not install> <a word its answer holds>
refused() {
  local what=$1 image=$2 line=$3 word=$4 said ended=0
  said=$(docker run --rm --network host -v "$work:/w:ro" "$image" sh -c "$line" 2>&1) || ended=$?
  if [ "$ended" != 0 ] && printf '%s' "$said" | grep -qi "$word"; then echo "ok    refused: $what"
  else bad+=("not refused: $what"); echo "BAD   not refused: $what (ended with $ended)"; fi
  printf '%s\n' "$said" | tail -8 | sed 's/^/        /'
}

NODE=node:24-slim PY=python:3.12-slim UV=ghcr.io/astral-sh/uv:python3.12-bookworm-slim
docker build -q -t dry-release-node - >/dev/null <<<"FROM $NODE
RUN apt-get -qq update && apt-get -qq install -y python3 >/dev/null"
docker build -q -t dry-release-sh - >/dev/null <<<"FROM $PY
RUN apt-get -qq update && apt-get -qq install -y curl openssl >/dev/null"
SITE="curl -fsSL https://www.rightnowai.co/cli/install.sh"
MIRROR="RIGHTNOW_INSTALL_BASE_URL=file:///w/dist RIGHTNOW_VERSION=$NEW RIGHTNOW_INSTALL_DIR=/usr/local/bin"

for image in $UV alpine:3.20 ubuntu:20.04 python:3.9-slim-buster rockylinux/rockylinux:8 amazonlinux:2; do docker pull -q "$image" >/dev/null; done

echo "== a first install of $NEW"
door "npm" dry-release-node "npm install -g --registry $at rightnow-cli"
door "pip" $PY "pip install --index-url $at/simple/ rightnow-cli"
door "pipx" $PY "pip install -q pipx && pipx install --pip-args='--extra-index-url $at/simple/' rightnow-cli"   # pipx asks PyPI for pip too
door "uv" $UV "uv tool install --index-url $at/simple/ rightnow-cli"
door "the installer" dry-release-sh "$MIRROR sh /w/scripts/install.sh"
door "the installer on Alpine" alpine:3.20 "apk add --no-cache curl openssl libstdc++ && $MIRROR sh /w/scripts/install.sh"
door "the installer on Ubuntu 20.04 (OpenSSL 1.1.1, checked with ssh-keygen)" ubuntu:20.04 "apt-get -qq update && apt-get -qq install -y curl openssl openssh-client && $MIRROR sh /w/scripts/install.sh"
# Systems whose OpenSSL and ssh-keygen are both too old: the Python that is there already checks the signature.
door "the installer on Rocky Linux 8 (checked with the system's own Python)" rockylinux/rockylinux:8 "$MIRROR sh /w/scripts/install.sh"
door "the installer on Amazon Linux 2 (Python 2.7)" amazonlinux:2 "$MIRROR sh /w/scripts/install.sh"
door "the installer on Debian 10 (Python 3.9)" python:3.9-slim-buster "ln -s /bin/true /usr/bin/ssh-keygen; $MIRROR sh /w/scripts/install.sh"

echo "== from $OLD, public today, to $NEW"
door "npm" dry-release-node "npm install -g rightnow-cli@$OLD" "npm install -g --registry $at rightnow-cli@latest"
door "pip" $PY "pip install rightnow-cli==$OLD" "pip install --upgrade --index-url $at/simple/ rightnow-cli"
door "uv" $UV "uv tool install rightnow-cli==$OLD" "uv tool install --index-url $at/simple/ rightnow-cli@latest"
door "the installer" dry-release-sh "$SITE | RIGHTNOW_VERSION=$OLD RIGHTNOW_INSTALL_DIR=/usr/local/bin sh" "$MIRROR sh /w/scripts/install.sh"

echo "== what must be refused"
mkdir "$work/changed" && cp dist/* "$work/changed/" 2>/dev/null || true
printf 'x' >>"$work/changed/rightnow-linux-x64" && chmod -R a+rX "$work/changed"
refused "a program changed after its signature" dry-release-sh "RIGHTNOW_INSTALL_BASE_URL=file:///w/changed RIGHTNOW_VERSION=$NEW RIGHTNOW_INSTALL_DIR=/usr/local/bin sh /w/scripts/install.sh" "checksum"
refused "Alpine without its C++ library, and the line that helps" alpine:3.20 "apk add -q --no-cache curl openssl && $MIRROR sh /w/scripts/install.sh" "On Alpine, install libstdc++"
refused "Ubuntu 20.04 with OpenSSL 1.1.1 alone and no Python, and the line that helps" ubuntu:20.04 "(apt-get -qq update && apt-get -qq install -y openssl) >/dev/null 2>&1; $MIRROR sh /w/scripts/install.sh" "apt-get install python3"
refused "this run's key, at the public installer" dry-release-sh "$SITE | $MIRROR sh" "signature"

echo
if ((${#bad[@]})); then printf 'BAD: %s\n' "${bad[@]}"; exit 1; fi
echo "ALL GOOD: $NEW is built, packed, installed by every door and updated to from $OLD. Nothing was published."
