#!/usr/bin/env bash
# The live installers on www.rightnowai.co must be, byte for byte, the installers of the release the download host
# calls `latest` (scripts/install.sh and scripts/install.ps1 at tag v<latest>). The website's copy alone otherwise
# decides the key and the address every new install trusts (judges' audit #336). Reads only public pages; prints
# names and digests, never a file's content. Exit 0 same, 1 drift, 2 could not check.
set -euo pipefail
SITE="${RIGHTNOW_SITE:-https://www.rightnowai.co}"
HOST="${RIGHTNOW_RELEASES:-https://releases.rightnowai.co/rightnow-cli}"
cd "$(git rev-parse --show-toplevel)"
latest="$(curl -fsS --retry 3 --max-time 20 "$HOST/latest" | tr -d '[:space:]')" || { echo "could not read $HOST/latest"; exit 2; }
[[ "$latest" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "the download host's latest is not a version"; exit 2; }
git rev-parse -q --verify "refs/tags/v$latest" >/dev/null || { echo "no tag v$latest in this checkout (fetch tags first)"; exit 2; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
drift=0
for f in install.sh install.ps1; do
  git show "v$latest:scripts/$f" > "$tmp/tag-$f"
  curl -fsS --retry 3 --max-time 20 -o "$tmp/live-$f" "$SITE/cli/$f" || { echo "could not read $SITE/cli/$f"; exit 2; }
  want="$(sha256sum "$tmp/tag-$f" | cut -c1-16)"; got="$(sha256sum "$tmp/live-$f" | cut -c1-16)"
  if cmp -s "$tmp/tag-$f" "$tmp/live-$f"; then
    echo "same    $f  v$latest  $want"
  else
    echo "DRIFT   $f  live $got  but v$latest's scripts/$f is $want"; drift=1
  fi
done
exit "$drift"
