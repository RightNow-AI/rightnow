/**
 * `rightnow kit manifest`: one Kubernetes Deployment and one Service that serve a kit on a cluster, printed and never
 * applied. Goal item 5 (12-16): a pod is ready only while the kit is ON, a bad rollout stops by itself and leaves the
 * old pods serving, the way back is one line, and nothing is pulled from the internet at run time.
 *
 * Readiness reads the kit's own word. Each of the kit's loaders writes its lines into the engine's log and appends them
 * to its marker file in the kit's cache folder: serve.sh puts the folder at KIT_CACHE and names the files from it
 * (kitops-marker.txt: `kitops <op> ON|OFF | ... | tp N rank R pid P`; kitgen-marker.txt: `kitgen <op> ON|OFF | ...`).
 * In a pod the log is stdout, which no probe reads, so the probe reads those files, by the engine's own rule:
 *   - a missing or empty file of a loader the kit uses, or any OFF line, means not ready, so a kit that turned itself
 *     off never takes traffic;
 *   - the loader's own ON line only waits for the model, and proves nothing;
 *   - every op the kit's signed manifest names must say ON by its own loader, on every rank its line names, and the
 *     health address must answer.
 * The files are appended and never emptied, so the cache folder lives on the container's own disk (its /tmp): a
 * restarted container starts with none, and an earlier start's ON never speaks for a new one.
 *
 * Not walked on a GPU yet: every manifest says so in its first lines until a walk on a GPU box records it.
 */
import { KIT_LOADERS, type KitOp } from "./uk.ts";
import type { LocalKit } from "./local.ts";

/**
 * The kit's cache folder (KIT_CACHE): the engine's cache and the loaders' marker files. On the container's own /tmp,
 * never a volume (an emptyDir outlives a restart), and never the kit's folder, which is mounted read only.
 */
export const KIT_CACHE_DIR = "/tmp/rightnow-kit-cache";

/** Each loader's marker file in the kit's cache folder, as the kit's serve.sh names it. */
const MARKER_FILE: Readonly<Record<(typeof KIT_LOADERS)[number], string>> = { kitops: "kitops-marker.txt", kitgen: "kitgen-marker.txt" };

/** An engine image by digest only: a registry path, then @sha256 and 64 hex. A tag can move under a running Deployment. */
const IMAGE = /^[a-z0-9][a-z0-9._\-/:]{0,254}@sha256:[0-9a-f]{64}$/;
/** A Kubernetes name: a DNS-1123 label (Deployment, Service, namespace). */
const LABEL = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
/** An op's name as a loader writes it (on.ts SAID). */
const OP = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;

export interface KubeOptions {
  image: string;
  name?: string;
  namespace?: string;
  replicas?: number;
  kitClaim?: string;
  modelClaim?: string;
}

/** The checks a value fails, as the CLI's own words, or null when it reads. */
export function kubeRefusal(o: KubeOptions): string | null {
  if (!IMAGE.test(o.image)) return "--image takes the engine image by digest, as registry/repo@sha256:<64 hex>: a tag can move under a running Deployment.";
  for (const [flag, v] of [["--name", o.name], ["--namespace", o.namespace], ["--kit-claim", o.kitClaim], ["--model-claim", o.modelClaim]] as const) {
    if (v !== undefined && !LABEL.test(v)) return `${flag} takes a Kubernetes name: lowercase letters, digits and dashes, at most 63.`;
  }
  if (o.replicas !== undefined && (!Number.isInteger(o.replicas) || o.replicas < 1 || o.replicas > 64)) return "--replicas takes a whole number from 1 to 64.";
  return null;
}

/**
 * What the marker files must hold, in awk: no OFF line; every op in `want` (ops separated by ";", each op's names as
 * "loader name" separated by "|") ON, on every rank its kitops line names (tp N rank R); with `want` empty (the kit's ops
 * did not read), one op's ON line beside the loader's own. A SERVED line (kitgen's counters) neither proves nor refuses.
 */
const MARKS_AWK = `$3 == "OFF" && $4 == "|" { off = 1 }
$3 == "ON" && $4 == "|" && $2 != "loader" {
  k = $1 " " $2; on[k] = 1; ons++
  if (match($0, / tp [0-9]+ rank [0-9]+/)) { split(substr($0, RSTART + 1, RLENGTH - 1), t, " "); tp[k] = t[2] + 0; rk[k " " t[4]] = 1 }
}
END {
  if (off) exit 1
  if (want == "") exit (ons > 0 ? 0 : 1)
  n = split(want, ops, ";")
  for (i = 1; i <= n; i++) {
    m = split(ops[i], names, "|"); hit = 0
    for (j = 1; j <= m && !hit; j++) if (names[j] in on) {
      hit = 1
      for (r = 0; r < tp[names[j]]; r++) if (!((names[j] " " r) in rk)) hit = 0
    }
    if (!hit) exit 1
  }
}`;

/**
 * The readiness probe as a shell script: the marker files by the engine's rule (MARKS_AWK), then the health address.
 * `ops` from the kit's signed manifest: the files of the loaders they name must be there; null when they do not read,
 * and then the files that are there, at least one.
 */
export function readyProbe(ops: readonly KitOp[] | null, port: number, health: string | null): string {
  const known = ops !== null && ops.length > 0 ? ops : null;
  const want = known === null ? "" : known.map((op) => op.names.filter((n) => OP.test(n)).map((n) => `${op.loader} ${n}`).join("|")).join(";");
  const loaders = known === null ? [...KIT_LOADERS] : [...new Set(known.map((op) => op.loader))];
  const files = loaders.map((l) => `"$c/${MARKER_FILE[l]}"`).join(" ");
  const lines = [
    `c="\${KIT_CACHE:?}"`,
    known === null
      ? `set --; for f in ${files}; do [ -s "$f" ] && set -- "$@" "$f"; done; [ "$#" -gt 0 ] || exit 1`
      : `set -- ${files}; for f in "$@"; do [ -s "$f" ] || exit 1; done`,
    `awk -v want='${want}' '${MARKS_AWK}' "$@" || exit 1`,
  ];
  if (health !== null) {
    const u = `http://127.0.0.1:${port}${health}`;
    lines.push(
      `u=${u}`,
      `if command -v curl >/dev/null 2>&1; then curl -fsS -m 3 -o /dev/null "$u"`,
      `elif command -v wget >/dev/null 2>&1; then wget -q -T 3 -O /dev/null "$u"`,
      `else python3 -c 'import sys, urllib.request; sys.exit(0 if urllib.request.urlopen(sys.argv[1], timeout=3).status == 200 else 1)' "$u"; fi`,
    );
  }
  return `${lines.join("\n")}\n`;
}

type Yaml = string | number | boolean | null | Yaml[] | { [k: string]: Yaml };

/** YAML as a person reads it: two spaces a level, strings quoted as JSON, and a script with lines as a literal block. */
function yaml(v: Yaml, indent = 0): string {
  const pad = " ".repeat(indent);
  if (Array.isArray(v)) {
    return v.map((x) => {
      if (x !== null && typeof x === "object" && !Array.isArray(x)) {
        const [first, ...rest] = yaml(x, indent + 2).split("\n");
        return [`${pad}- ${first!.trimStart()}`, ...rest].join("\n");
      }
      return `${pad}- ${scalar(x, indent + 2)}`;
    }).join("\n");
  }
  if (v !== null && typeof v === "object") {
    return Object.entries(v).map(([k, x]) => {
      if (x !== null && typeof x === "object") {
        if (Array.isArray(x) && x.length === 0) return `${pad}${k}: []`;
        return `${pad}${k}:\n${yaml(x, indent + 2)}`;
      }
      return `${pad}${k}: ${scalar(x, indent + 2)}`;
    }).join("\n");
  }
  return `${pad}${scalar(v, indent)}`;
}

function scalar(v: Yaml, indent: number): string {
  if (typeof v === "string" && v.includes("\n")) return `|\n${v.replace(/\n$/, "").split("\n").map((l) => `${" ".repeat(indent)}${l}`).join("\n")}`;
  return typeof v === "string" ? JSON.stringify(v) : String(v);
}

/** The kit's run id as a Kubernetes name: lowercase, dashes for anything else, at most 63 with its prefix. */
const nameOf = (run: string): string => `rightnow-kit-${run.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`.slice(0, 63).replace(/-+$/, "");

export interface Kube {
  yaml: string;
  name: string;
  namespace: string | null;
  rollback: string;
  probe: string;
}

/** The Deployment and the Service for `kit`, as YAML with its notes as comments first, and the way back as one line. */
export function kubeManifest(kit: LocalKit, o: KubeOptions): Kube {
  const why = kubeRefusal(o);
  if (why !== null) throw new Error(why);
  const order = kit.manifest.order;
  const name = o.name ?? nameOf(kit.manifest.run_id);
  const port = kit.uk.serve.port;
  const health = kit.uk.serve.health;
  const probe = readyProbe(kit.uk.ops, port, health);
  const ns = o.namespace ?? null;
  const meta = (n: string): { [k: string]: Yaml } => ({ name: n, ...(ns ? { namespace: ns } : {}), labels: { "app.kubernetes.io/name": "rightnow-kit", "app.kubernetes.io/instance": name } });
  const gpu = order.gpu_vendor === "amd" ? "amd.com/gpu" : "nvidia.com/gpu";
  // The engine loads the model first: health answering is the start, the kit's word is readiness (startup never waits on it).
  const startup: { [k: string]: Yaml } = health !== null ? { httpGet: { path: health, port } } : { tcpSocket: { port } };
  const deployment: Yaml = {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: meta(name),
    spec: {
      replicas: o.replicas ?? 1,
      // A rollout that is not ready by the kit's own ready time, and some, stops by itself: the old pods keep serving.
      progressDeadlineSeconds: kit.uk.serve.ready_s + 300,
      minReadySeconds: 10,
      strategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } },
      selector: { matchLabels: { "app.kubernetes.io/instance": name } },
      template: {
        metadata: { labels: { "app.kubernetes.io/name": "rightnow-kit", "app.kubernetes.io/instance": name } },
        spec: {
          containers: [{
            name: "engine",
            image: o.image,
            imagePullPolicy: "IfNotPresent",
            workingDir: "/kit",
            // The kit's cache folder is made first: a loader whose folder is missing writes no marker, and stays not ready.
            command: ["sh", "-c", 'mkdir -p "$KIT_CACHE" && exec sh serve.sh "$@"', "serve", "--host", "0.0.0.0", "--port", String(port)],
            env: [
              { name: "MODEL", value: "/model" },
              { name: "RIGHTNOW_KIT_DIR", value: "/kit" },
              { name: "RIGHTNOW_RUN_ID", value: kit.manifest.run_id },
              { name: "RIGHTNOW_KIT_ID", value: kit.manifest.kit_id },
              { name: "RIGHTNOW_STEP", value: "serve" },
              { name: "KIT_CACHE", value: KIT_CACHE_DIR },
              // The marker files where the kit's serve.sh names them from KIT_CACHE; set here too for a serve.sh that does not.
              { name: "KITOPS_MARKER", value: `${KIT_CACHE_DIR}/${MARKER_FILE.kitops}` },
              { name: "KITGEN_MARKER", value: `${KIT_CACHE_DIR}/${MARKER_FILE.kitgen}` },
              // No internet at run time: the weights come from the model volume, never from the Hugging Face Hub.
              { name: "HF_HUB_OFFLINE", value: "1" },
            ],
            ports: [{ name: "http", containerPort: port }],
            resources: { limits: { [gpu]: order.gpu_count } },
            startupProbe: { ...startup, periodSeconds: 10, failureThreshold: Math.ceil(kit.uk.serve.ready_s / 10) + 1 },
            readinessProbe: { exec: { command: ["sh", "-c", probe] }, periodSeconds: 10, timeoutSeconds: 5, failureThreshold: 3 },
            volumeMounts: [{ name: "kit", mountPath: "/kit", readOnly: true }, { name: "model", mountPath: "/model", readOnly: true }],
          }],
          volumes: [
            { name: "kit", persistentVolumeClaim: { claimName: o.kitClaim ?? "rightnow-kit", readOnly: true } },
            { name: "model", persistentVolumeClaim: { claimName: o.modelClaim ?? "rightnow-model", readOnly: true } },
          ],
        },
      },
    },
  };
  const service: Yaml = {
    apiVersion: "v1",
    kind: "Service",
    metadata: meta(name),
    spec: { selector: { "app.kubernetes.io/instance": name }, ports: [{ name: "http", port, targetPort: "http" }] },
  };
  // With two pods or more, a node drained for maintenance takes one at a time: the next waits until its replacement is ready.
  const replicas = o.replicas ?? 1;
  const budget: Yaml | null = replicas >= 2 ? {
    apiVersion: "policy/v1",
    kind: "PodDisruptionBudget",
    metadata: meta(name),
    spec: { maxUnavailable: 1, selector: { matchLabels: { "app.kubernetes.io/instance": name } } },
  } : null;
  const rollback = `kubectl rollout undo deployment/${name}${ns ? ` -n ${ns}` : ""}`;
  const notes = [
    `# rightnow kit manifest for run ${kit.manifest.run_id}: ${order.gpu_count}x ${order.gpu_name}, ${order.engine} ${order.engine_version}.`,
    "# Not walked on a GPU yet: try it on one node before your traffic.",
    "# Before the kit folder goes into its volume: rightnow kit check <kit folder>",
    "# A pod is ready only while the kit is ON and its engine answers; a kit that turned itself off serves no traffic.",
    `# The way back: ${rollback}`,
    ...(budget === null ? ["# One pod: a node drained for maintenance takes it down. Run two (--replicas 2) to serve through a drain."] : []),
  ];
  const docs = [deployment, service, ...(budget !== null ? [budget] : [])].map((d) => yaml(d));
  return { yaml: `${notes.join("\n")}\n${docs.join("\n---\n")}\n`, name, namespace: ns, rollback, probe };
}
