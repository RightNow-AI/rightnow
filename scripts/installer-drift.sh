#!/usr/bin/env bash
# The live installers on www.rightnowai.co must be, byte for byte, the installers of the release the download host
# calls `latest` (scripts/install.sh and scripts/install.ps1 at tag v<latest>). The website's copy alone otherwise
# decides the key and the address every new install trusts (judges' audit #336). Reads only public pages; prints
# names and digests, never a file's content. Exit 0 same or a reported transition, 1 drift, 2 could not check.
set -euo pipefail
export LC_ALL=C
SITE="${RIGHTNOW_SITE:-https://www.rightnowai.co}"
HOST="${RIGHTNOW_RELEASES:-https://releases.rightnowai.co/rightnow-cli}"
cd "$(git rev-parse --show-toplevel)"
latest="$(curl -fsS --retry 3 --max-time 20 "$HOST/latest")" || { echo "could not read $HOST/latest"; exit 2; }
latest="${latest%$'\r'}"
[[ "$latest" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "the download host's latest is not a version"; exit 2; }
git rev-parse -q --verify "refs/tags/v$latest" >/dev/null || { echo "no tag v$latest in this checkout (fetch tags first)"; exit 2; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
drift=()
for f in install.sh install.ps1; do
  git show "refs/tags/v$latest:scripts/$f" > "$tmp/tag-$f" || exit 2
  curl -fsS --retry 3 --max-time 20 -o "$tmp/live-$f" "$SITE/cli/$f" || { echo "could not read $SITE/cli/$f"; exit 2; }
  want="$(sha256sum "$tmp/tag-$f" | cut -c1-16)"; got="$(sha256sum "$tmp/live-$f" | cut -c1-16)"
  if cmp -s "$tmp/tag-$f" "$tmp/live-$f"; then
    echo "same    $f  v$latest  $want"
  else
    echo "DRIFT   $f  live $got  but v$latest's scripts/$f is $want"
    drift+=("$f")
  fi
done
if (( ${#drift[@]} == 0 )); then exit 0; fi

# The host can move before the site's installers. Only the exact files from the immediately preceding
# release qualify, and only for the first two hours. A different byte anywhere is still a failure.
prev="$(git tag --list 'v*' | sort -V | awk -v current="v$latest" '
  /^v[0-9]+\.[0-9]+\.[0-9]+$/ { if ($0 == current) print previous; previous=$0 }
')" || exit 2
[[ -n "$prev" ]] || exit 1
for f in "${drift[@]}"; do
  git show "refs/tags/$prev:scripts/$f" > "$tmp/previous-$f" || exit 1
  cmp -s "$tmp/previous-$f" "$tmp/live-$f" || exit 1
done

headers="$(curl -fsSI --retry 3 --max-time 20 "$HOST/latest?fresh=$RANDOM-$RANDOM")" || { echo "could not check release time"; exit 2; }
# Use one Last-Modified from the final successful response. Reject relative dates and invalid weekdays.
modified="$(printf '%s\n' "$headers" | awk '
  /^HTTP\// { ok=($2 == 200); n=0 }
  tolower($1) == "last-modified:" { sub(/^[^:]*:[ \t]*/, ""); sub(/\r$/, ""); value=$0; n++ }
  END { if (!ok) exit 2; if (n == 1) print value }
')" || { echo "could not check release time"; exit 2; }
[[ -n "$modified" ]] || exit 1
stamp="$(date -u -d "$modified" +%s 2>/dev/null)" || exit 1
[[ "$stamp" =~ ^[0-9]+$ && "$(date -u -d "@$stamp" '+%a, %d %b %Y %T GMT')" == "$modified" ]] || exit 1
now="$(date -u +%s)" || exit 1
[[ "$now" =~ ^[0-9]+$ ]] && (( now >= stamp && now - stamp < 7200 )) || exit 1

status="$(curl -sSI --retry 3 --max-time 20 -o /dev/null -w '%{http_code}' "$HOST/${prev#v}/SHA256SUMS")" || { echo "could not check previous release"; exit 2; }
[[ "$status" == 200 ]] || exit 1
for f in "${drift[@]}"; do
  echo "::warning::IN FLIGHT $f equals $prev while the site moves to v$latest"
done
