#!/usr/bin/env bash
# The kit on Kubernetes, with no GPU (goal item 5): the manifest `rightnow kit manifest` prints, run on a kind cluster
# against a stand-in engine (scripts/kind/). It is run by .github/workflows/kit-k8s.yml, which makes the cluster and
# deletes it. kubectl is the one inside the cluster's own control-plane node: nothing else is downloaded.
#   1. the kit ON: ready, and its Service answers;
#   2. the kit OFF: health answers, and the pod never becomes ready;
#   3. a rolling update to an engine that never serves: it stops, and the old pods keep serving;
#   4. the way back: rollout undo;
#   5. a node drained in the middle: the Service keeps answering;
#   6. no internet: egress denied, the pods restart and become ready from what the cluster holds.
set -euo pipefail
: "${CLUSTER:?}" "${BIN:?}"
CP="$CLUSTER-control-plane"
k() { docker exec -i "$CP" kubectl "$@"; }
say() { echo "== $*"; }
fail() { echo "::error::kit-k8s: $*"; k get pods -o wide || true; exit 1; }
manifest() { bun scripts/kind/kit-k8s-manifest.ts "$@"; }
ready_of() { local r; r=$(k get deploy "$1" -o jsonpath='{.status.readyReplicas}'); echo "${r:-0}"; }
# From a client pod on the control-plane node, which no drain of a worker touches.
answers() { k exec client -- wget -q -T 2 -O - "http://$1:8000/health" 2>/dev/null | grep -q ok; }

say "the stand-in engine, loaded into every node; the kit and model folders on every node"
docker build -q -t kit-standin:1 -f scripts/kind/standin.Dockerfile . >/dev/null
"$BIN/kind" load docker-image kit-standin:1 --name "$CLUSTER"
for node in $("$BIN/kind" get nodes --name "$CLUSTER"); do
  docker exec "$node" sh -c 'mkdir -p /srv/rightnow-kit /srv/rightnow-model && printf "exec sh /standin/serve.sh \"\$@\"\n" > /srv/rightnow-kit/serve.sh'
done
k run client --image=kit-standin:1 --image-pull-policy=IfNotPresent --restart=Never \
  --overrides='{"spec":{"tolerations":[{"operator":"Exists"}],"nodeSelector":{"node-role.kubernetes.io/control-plane":""}}}' \
  --command -- sleep 3600 >/dev/null
k wait --for=condition=Ready pod/client --timeout=120s >/dev/null

say "1. the kit ON: the Deployment becomes ready and its Service answers"
manifest kit-on on 2 | k apply -f - >/dev/null
k rollout status deploy/kit-on --timeout=180s || fail "a kit that is ON never became ready"
answers kit-on || fail "the Service of a ready kit did not answer"

say "2. the kit OFF: health answers, and the pod never becomes ready"
manifest kit-off off 1 | k apply -f - >/dev/null
sleep 60
started=$(k get pods -l app.kubernetes.io/instance=kit-off -o jsonpath='{.items[0].status.containerStatuses[0].started}')
ready=$(k get pods -l app.kubernetes.io/instance=kit-off -o jsonpath='{.items[0].status.containerStatuses[0].ready}')
[ "$started" = true ] || fail "the OFF case proves nothing: its engine never answered health"
[ "$ready" = false ] || fail "a pod whose kit is OFF became ready"
[ "$(ready_of kit-off)" = 0 ] || fail "a Deployment whose kit is OFF counts a ready pod"
k delete deploy/kit-off svc/kit-off >/dev/null

say "3. a rolling update to an engine that never serves: it stops, and the old pods keep serving"
k set env deploy/kit-on STANDIN=bad >/dev/null
if k rollout status deploy/kit-on --timeout=90s; then fail "a rollout to an engine that never serves finished"; fi
[ "$(ready_of kit-on)" -ge 2 ] || fail "a bad rollout took an old pod down"
answers kit-on || fail "the Service stopped answering during a bad rollout"

say "4. the way back: rollout undo"
k rollout undo deploy/kit-on >/dev/null
k rollout status deploy/kit-on --timeout=180s || fail "the way back did not come back"
answers kit-on || fail "the Service did not answer after the way back"

say "5. a node drained in the middle: the Service keeps answering"
node=$(k get pods -l app.kubernetes.io/instance=kit-on -o jsonpath='{.items[0].spec.nodeName}')
( k drain "$node" --ignore-daemonsets --delete-emptydir-data --timeout=240s >/dev/null 2>&1 || true ) &
drain=$!
misses=0
for _ in $(seq 1 60); do answers kit-on || misses=$((misses + 1)); sleep 1; done
wait "$drain" || true
k rollout status deploy/kit-on --timeout=180s || fail "the Deployment did not come back after the drain"
echo "missed answers during the drain: $misses of 60"
[ "$misses" -le 2 ] || fail "the Service missed $misses answers while a node was drained"
k uncordon "$node" >/dev/null

say "6. no internet: egress denied, the pods restart and become ready from what the cluster holds"
k apply -f - >/dev/null <<'POLICY'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: rightnow-kit-no-egress
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: rightnow-kit
  policyTypes: [Egress]
  egress: []
POLICY
k rollout restart deploy/kit-on >/dev/null
k rollout status deploy/kit-on --timeout=180s || fail "with no egress the kit never became ready"
if k exec deploy/kit-on -- wget -q -T 3 -O /dev/null https://example.com/ 2>/dev/null; then fail "egress was not denied, so this case proves nothing"; fi
answers kit-on || fail "the Service did not answer with no egress"

say "all six cases passed"
