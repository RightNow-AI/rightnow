#!/bin/sh
# The stand-in engine (scripts/kind/standin.Dockerfile): it loads for STANDIN_LOAD_S seconds, writes the kit loader's
# lines into $KIT_CACHE/kitops-marker.txt as the real loader does ("kitops <op> ON | ... |
# tp N rank R pid P"), then serves /health.
#   STANDIN=on   the kit's op says ON: ready.
#   STANDIN=off  the loader says OFF: health answers, and the pod must never become ready.
#   STANDIN=bad  the engine ends before it serves: a rollout to it must stop, and the old pods keep serving.
set -eu
port=8000
while [ "$#" -gt 0 ]; do
  if [ "$1" = --port ]; then port=$2; shift; fi
  shift
done
mkdir -p /tmp/www
echo ok > /tmp/www/health
sleep "${STANDIN_LOAD_S:-5}"
marker="$KIT_CACHE/kitops-marker.txt"
echo "kitops loader ON | waiting for the model | tp 1 rank 0 pid $$" >> "$marker"
case "${STANDIN:-on}" in
  on) echo "kitops attn ON | 2 layers | tp 1 rank 0 pid $$" >> "$marker" ;;
  off) echo "kitops loader OFF | this GPU is not the one the kit was made for | tp 1 rank 0 pid $$" >> "$marker" ;;
  *) echo "stand-in: ending before it serves" >&2; exit 1 ;;
esac
exec httpd -f -p "$port" -h /tmp/www
