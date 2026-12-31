/**
 * `rightnow kit manifest`: one Kubernetes Deployment and one Service that serve a kit on a cluster, printed and never
 * applied. Optimized pods need reports from active workers. The rollout requests no unavailable replicas.
 * Undo targets a recorded Deployment revision. Kubernetes must still retain that revision.
 *
 * Stock needs a healthy engine. Optimized pods also need the signed operations' markers from
 * the current launch, including complete rank reports. Keep the cache off persistent volumes.
 *
 * Not walked on a GPU yet: every manifest says so in its first lines until a walk on a GPU box records it.
 */
import { createHash } from "node:crypto";
import { CliError } from "../core/errors.ts";
import { nextLine, nextStep } from "../core/output.ts";
import { KIT_LOADERS, type KitOp } from "./uk.ts";
import { programLimitS, type LocalKit } from "./local.ts";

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
/**
 * Where the signed rightnow CLI is inside the image an optimized kit's pod runs: an absolute path of plain names (no
 * name starts with a dot, so never `..`). It is only ever the program the pod starts, never a word a shell reads.
 */
const CLI_PATH = /^\/(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,127}\/){0,15}[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
/** The CLI's path in the image when --cli names none: where its installer puts it. */
export const POD_CLI = "/usr/local/bin/rightnow";
/**
 * An optimized kit's pod folder: made by the pod in its own /tmp, private to its user, and holding the checked copy of
 * the kit it verifies and serves, the CLI's home and caches, and the verify's work. In the container's writable layer,
 * so a restart starts from nothing: a fresh copy and a fresh verify.
 */
export const POD_DIR = "/tmp/rightnow";
/** The copy's cache folder: where the kit's serve.sh puts its engine cache and the loaders' markers when no KIT_CACHE reaches it. */
export const POD_CACHE = `${POD_DIR}/kit/cache`;
/** Seconds for the copy of the checked kit before its verify starts, added to the startup budget. */
const COPY_S = 300;

export interface KubeOptions {
  image: string;
  name?: string;
  namespace?: string;
  replicas?: number;
  kitClaim?: string;
  modelClaim?: string;
  /** An optimized kit's pod: the signed rightnow CLI's path inside the image (POD_CLI by default). */
  cli?: string;
}

/** The checks a value fails, as the CLI's own words, or null when it reads. */
export function kubeRefusal(o: KubeOptions): string | null {
  if (!IMAGE.test(o.image)) return "Select the engine image by digest with --image registry/repo@sha256:DIGEST. Replace DIGEST with 64 lowercase hexadecimal digits. A tag can move under a running Deployment.";
  for (const [flag, v] of [["--name", o.name], ["--namespace", o.namespace], ["--kit-claim", o.kitClaim], ["--model-claim", o.modelClaim]] as const) {
    if (v !== undefined && !LABEL.test(v)) return `${flag} takes a Kubernetes name: lowercase letters, digits and dashes, at most 63.`;
  }
  if (o.replicas !== undefined && (!Number.isInteger(o.replicas) || o.replicas < 1 || o.replicas > 64)) return "--replicas takes a whole number from 1 to 64.";
  if (o.cli !== undefined && !CLI_PATH.test(o.cli)) return `--cli takes the absolute path of the signed rightnow CLI inside the image, such as ${POD_CLI}.`;
  return null;
}

/** Count a signed operation only in its own file. An alias can cover ranks of one
 * operation, never two. The marker, not the requested GPU count, names its ranks. */
const MARKS_AWK = `function refuse() { bad=1; exit 1 }
BEGIN {
  n=split(want, ops, ";")
  for (i=1; i<=n; i++) {
    m=split(ops[i], names, /[|]/)
    for (j=1; j<=m; j++) {
      k=names[j]
      # Test membership before assignment. Some awk implementations create the destination first.
      if (!(k in owner)) owner[k]=i
      else if (owner[k]!=i) owner[k]=0
    }
  }
}
{
  if ($1 != (FILENAME ~ /kitops-marker[.]txt$/ ? "kitops" : "kitgen") || $0 ~ /OFF[[:space:]]*[|]/) refuse()
  if ($1=="kitgen" && $3=="SERVED") next
  if ($3!="ON" || $4!="|") refuse()
  # Refuse joined announcements. The last suffix cannot prove the first op.
  for (i=5; i<NF; i++) {
    if ($i=="ON" && $(i+1)=="|") refuse()
    if ($i=="|" && $(i+1)=="tp" && ($1!="kitops" || i!=NF-6)) refuse()
    if ($i=="|" && $(i+1)=="pid" && ($1!="kitgen" || i!=NF-5)) refuse()
  }
  if ($1=="kitops") {
    if (NF<11 || $(NF-6)!="|" || $(NF-5)!="tp" || $(NF-3)!="rank" || $(NF-1)!="pid") refuse()
    pid=$NF
  } else {
    if (NF<10 || $(NF-5)!="|" || $(NF-4)!="pid" || $(NF-2)!="|" || $(NF-1)!="at" || $NF !~ /^[0-9]+([.][0-9]+)?$/) refuse()
    pid=$(NF-3)
  }
  if (pid !~ /^[1-9][0-9]*$/ || pid+0>2147483647) refuse()
  if ($2=="loader") {
    if (($1,pid) in used) refuse()
    next
  }
  op=owner[$1 " " $2]
  if (!op) next
  used[$1,pid]=1
  if ($1=="kitops") {
    width=$(NF-4); rank=$(NF-2)
    if (width !~ /^[1-9][0-9]*$/ || rank !~ /^(0|[1-9][0-9]*)$/ || rank+0>=width+0) refuse()
    if ((tp && tp!=width) || (rank in worker && worker[rank]!=pid)) refuse()
    tp=width
    worker[rank]=pid
    if (!seen[op,rank]++) count[op]++
  } else {
    if (!generated[pid]++) generatedWorker[++total]=pid
    if (!seen[op,pid]++) count[op]++
  }
}
END {
  if (bad || !n) exit 1
  for (i=1; i<=n; i++) if (!count[i] || count[i]!=(ops[i] ~ /^kitops / ? tp : total)) exit 1
  # Compare ranks in order and generated workers by first observation.
  for (r=0; r<tp; r++) print worker[r] ":rank" r
  for (r=1; r<=total; r++) print generatedWorker[r] ":generated"
}`;

// Match a version field without a literal slash in an awk regex (BusyBox and BWK).
// Allow interim responses, but require exactly one final response for a direct 200.
const STATUS_AWK = `$1 ~ "^HTTP/" {
  if ($1 !~ "^HTTP/[0-9]+([.][0-9]+)?$" || seen || $2 !~ /^[0-9][0-9][0-9]$/) bad=1
  if ($2 !~ /^1/) { seen=1; code=$2 }
}
END { exit (bad || code!="200") }`;

// Check the actual options without a URL. Some small images provide only BusyBox wget,
// which can follow redirects and cannot enforce this direct readiness check.
const WGET = "wget --no-proxy --max-redirect=0 -S -T 3 -t 1";
const HTTP_CLIENTS = "HTTP readiness needs curl, python3 or GNU Wget with awk.";

/** Stock requires a healthy server. An optimized kit also needs current worker evidence. */
export function readyProbe(ops: readonly KitOp[] | null, port: number, health: string | null, optimized = true): string {
  const lines: string[] = [];
  if (optimized) {
    if (!ops?.length || ops.some((op) => !KIT_LOADERS.includes(op.loader) || !op.names.length || !op.names.every(n => OP.test(n)))) return "exit 1\n";
    const want = ops.map((op) => op.names.map((n) => `${op.loader} ${n}`).join("|")).join(";");
    const files = [...new Set(ops.map(op => op.loader))].map((l) => `"$c/${MARKER_FILE[l]}"`).join(" ");
    lines.push(
      `c="\${KIT_CACHE:?}"`,
      `set -- ${files}`,
      `read_workers() {`,
      `  for f in "$@"; do [ -f "$f" ] && [ -s "$f" ] || return 1; done`,
      `  awk -v want='${want}' '${MARKS_AWK}' "$@"`,
      `}`,
      `workers=$(read_workers "$@") || exit 1`,
    );
  }
  if (health === null) {
    lines.push(`python3 -I -c 'import socket; socket.create_connection(("127.0.0.1", ${port}), timeout=3).close()' || exit 1`);
  } else {
    lines.push(
      `u=http://127.0.0.1:${port}${health}`,
      `if command -v curl >/dev/null 2>&1; then`,
      `  code=$(curl -q --noproxy '*' -sS -m 3 -o /dev/null -w '%{http_code}' "$u") && [ "$code" = 200 ]`,
      `elif command -v python3 >/dev/null 2>&1; then`,
      `  python3 -I -c 'import http.client,sys; c=http.client.HTTPConnection("127.0.0.1",${port},timeout=3); c.request("GET","${health}"); sys.exit(c.getresponse().status!=200)'`,
      `elif command -v awk >/dev/null 2>&1 && ${WGET} --version >/dev/null 2>&1; then`,
      `  headers=$(${WGET} -O /dev/null "$u" 2>&1) &&`,
      `    printf '%s\\n' "$headers" | awk '${STATUS_AWK}'`,
      `else`,
      `  echo '${HTTP_CLIENTS}' >&2`,
      `  exit 1`,
      `fi || exit 1`,
    );
  }
  if (optimized) {
    // A restart or an OFF record can arrive while health is in flight.
    // A new counter alone must not invalidate a stable set of workers.
    lines.push(
      `current=$(read_workers "$@") || exit 1`,
      `[ "$current" = "$workers" ] || exit 1`,
      `for worker in $current; do kill -0 "\${worker%%:*}" 2>/dev/null || exit 1; done`,
    );
  }
  return `${lines.join("\n")}\n`;
}

type Yaml = string | number | boolean | null | Yaml[] | { [k: string]: Yaml };

/** The kit's signed files' size in GiB, rounded up to a tenth: what an optimized pod copies into its own /tmp. */
const gib = (kit: LocalKit): string => (Math.ceil(kit.manifest.files.reduce((n, f) => n + f.bytes, 0) / 2 ** 30 * 10) / 10).toFixed(1);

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

/**
 * Bind the pod to the local signature check. A manifest can list 100,000
 * paths, so send two fixed digests instead of a shell argument per file.
 * The signed path alphabet contains neither tabs nor newlines. Match the
 * pod's bytewise ordering, including names such as ops.a and ops/a.
 *
 * An optimized kit's pod then serves only after the kit's own verify passed in that pod, on its GPUs: the files are copied, as they are read for the check, into a folder the pod makes private in its own
 * /tmp (POD_DIR); the image's rightnow CLI verifies that copy on the model volume, and only on a pass starts it with
 * `kit serve --run`, which checks the copy's signature and the kit's own verify on that folder again (ownVerify).
 */
function checkedStart(kit: LocalKit, cli: string): string {
  const files = kit.manifest.files;
  if (!/^[0-9a-f]{64}$/.test(kit.manifest_sha256) || !files.some(f => f.path === "serve.sh")) {
    throw new CliError("kit_manifest_invalid", "The signed file list could not identify the kit to start.", "refused",
      "Check the original kit folder with rightnow kit check before generating a manifest.");
  }
  const inventory = createHash("sha256");
  let bytes = 0n;
  for (const f of [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
    inventory.update(`${f.path}\t${f.bytes}\t${f.sha256}\n`, "ascii");
    bytes += BigInt(f.bytes);
  }
  // No verification code or expected hash comes from the volume. Isolated Python uses
  // only the image's standard library. The same process replaces itself
  // with the kit's command. Keep the claim immutable throughout the run.
  const optimized = kit.uk.optimized;
  const markers = optimized ? '("KITOPS_MARKER", "KITGEN_MARKER")' : '()';
  const check = String.raw`import hashlib, os, re, stat, sys

COPY = ${optimized ? "True" : "False"}

def require(ok):
    if not ok:
        raise ValueError()

def digest(path, info, out=None):
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    h = hashlib.sha256()
    size = 0
    with os.fdopen(os.open(path, flags), "rb") as f:
        opened = os.fstat(f.fileno())
        require(os.path.samestat(info, opened) and opened.st_nlink == 1 and stat.S_ISREG(opened.st_mode))
        for block in iter(lambda: f.read(1048576), b""):
            size += len(block)
            require(size <= info.st_size)
            h.update(block)
            if out is not None:
                out.write(block)
    require(size == info.st_size)
    return h.hexdigest()

def copy_of(path, info):
    # The copy is made of the very bytes the check reads, into a file this process creates (never one already there).
    if not COPY:
        return None
    mode = 0o700 if info.st_mode & 0o111 else 0o600
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    return os.fdopen(os.open(os.path.join(kitcopy, path), flags, mode), "wb")

def checked(path, info):
    out = copy_of(path, info)
    try:
        return digest(path, info, out)
    finally:
        if out is not None:
            out.close()

def private_above(d):
    # Every folder above the pod's own: a real folder, root's or this user's, written by no other account unless sticky.
    while True:
        st = os.lstat(d)
        require(stat.S_ISDIR(st.st_mode) and st.st_uid in (0, os.getuid()))
        require(st.st_mode & stat.S_ISVTX or not st.st_mode & 0o022)
        if os.path.dirname(d) == d:
            return
        d = os.path.dirname(d)

base = kitcopy = None
if COPY:
    try:
        require(os.getuid() != 0)
        base = os.environ["RIGHTNOW_POD_DIR"]
        require(os.path.isabs(base))
        private_above(os.path.dirname(base))
        # Made, never adopted: one already there (a link, another user's, a restart's leftover) stops the pod.
        os.mkdir(base, 0o700)
        kitcopy = os.path.join(base, "kit")
        os.mkdir(kitcopy, 0o700)
        st = os.lstat(base)
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == os.getuid() and not st.st_mode & 0o077)
    except (KeyError, OSError, ValueError):
        sys.exit("Kit not started (kit_work_unsafe). The pod needs a non-root user and a private folder of its own in /tmp: "
                 "a writable /tmp that is root-owned and sticky, with no earlier rightnow folder in it. A read-only root filesystem cannot hold it.")

rows = []
meta = set()
remaining = ${bytes}
def visit(prefix):
    global remaining
    first = len(rows)
    with os.scandir(prefix or ".") as entries:
        for entry in entries:
            path = prefix + entry.name
            require(re.fullmatch(r"[A-Za-z0-9._/-]{1,240}", path))
            info = os.lstat(path)
            if stat.S_ISDIR(info.st_mode):
                if COPY:
                    os.mkdir(os.path.join(kitcopy, path), 0o700)
                visit(path + "/")
                continue
            require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
            if path in (".rightnow-manifest.json", ".rightnow-signature.json", ".rightnow-engine.json"):
                meta.add(path)
                require(info.st_size <= 67108864)
                if path == ".rightnow-manifest.json":
                    require(checked(path, info) == "${kit.manifest_sha256}")
                elif COPY:
                    checked(path, info)
                continue
            remaining -= info.st_size
            require(remaining >= 0 and len(rows) < ${files.length})
            rows.append((path + "\t" + str(info.st_size) + "\t" + checked(path, info) + "\n").encode("ascii"))
    require(len(rows) > first)

try:
    visit("")
    require({".rightnow-manifest.json", ".rightnow-signature.json"} <= meta)
    require(remaining == 0 and len(rows) == ${files.length})
    h = hashlib.sha256()
    for row in sorted(rows):
        h.update(row)
    require(h.hexdigest() == "${inventory.digest("hex")}")
except (OSError, ValueError):
    sys.exit("Kit not started. Check the read-only kit volume against the original signed folder.")
`;
  if (!optimized) {
    return check + String.raw`
try:
    os.makedirs(os.environ["KIT_CACHE"], exist_ok=True)
    require(not any(os.path.lexists(os.environ[k]) for k in ${markers}))
    os.execvp("sh", ["sh", "./serve.sh", *sys.argv[1:]])
except (KeyError, OSError, ValueError):
    sys.exit("Kit not started. Check the shell and the private cache for this container.")
`;
  }
  return check + String.raw`
import signal, subprocess, time

CLI = "${cli}"
try:
    model = os.environ["MODEL"]
    require(not any(os.path.lexists(os.environ[k]) for k in ${markers}))
    # One environment for the verify and the server: the same devices, read once. The CLI's home, temporary files and
    # caches are this pod's own folders, never the image's or a volume's.
    env = dict(os.environ)
    for name, sub in (("HOME", "home"), ("TMPDIR", "tmp"), ("XDG_CACHE_HOME", "cache"), ("XDG_RUNTIME_DIR", "run")):
        os.mkdir(os.path.join(base, sub), 0o700)
        env[name] = os.path.join(base, sub)
except (KeyError, OSError, ValueError):
    sys.exit("Kit not started (kit_work_unsafe). This container could not make its private folders in /tmp.")

sys.stderr.write("rightnow: verifying kit ${kit.manifest_sha256} on this pod's GPUs before it serves; "
                 "the server is not up until the verify ends.\n")
stopped = []
started = time.monotonic()
try:
    child = subprocess.Popen([CLI, "kit", "verify", kitcopy, "--model", model, "--no-send"], env=env, stdin=subprocess.DEVNULL)
except OSError:
    sys.exit("Kit not started. The image holds no rightnow CLI at " + CLI + " that this user can run.")

def forward(sig, frame):
    # The first process of a container ignores a signal it does not handle: pass a stop on to the verify.
    stopped.append(sig)
    try:
        child.send_signal(sig)
    except OSError:
        pass

signal.signal(signal.SIGTERM, forward)
signal.signal(signal.SIGINT, forward)
code = child.wait()
sys.stderr.write("rightnow: the verify of kit ${kit.manifest_sha256} ended after %d s with exit %d.\n" % (round(time.monotonic() - started), code))
if stopped:
    sys.exit("Kit not started: the pod was stopped during the kit's verify.")
if code != 0:
    sys.exit("Kit not started: the kit's verify did not pass on this pod's GPUs (its words are above). Nothing serves from this pod.")
try:
    # The startup probe's mark: the server's own process starts now, never a program of the verify.
    open(os.path.join(base, "serving"), "x").close()
    os.execve(CLI, [CLI, "kit", "serve", kitcopy, "--model", model, "--run", "--", *sys.argv[1:]], env)
except OSError:
    sys.exit("Kit not started. The image holds no rightnow CLI at " + CLI + " that this user can run.")
`;
}

/** The Deployment and the Service for `kit`, as YAML with its notes as comments first, and the way back as one line. */
export function kubeManifest(kit: LocalKit, o: KubeOptions): Kube {
  // A private kit's serve.sh listens on 127.0.0.1 alone and takes no --host: no pod could reach it, so none is printed.
  if (kit.uk.private_model) {
    const serve = nextStep(["kit", "serve"], { name: "dir", value: kit.dir }, { model: "MODEL_DIR" });
    throw new CliError("kit_local_only", "A private kit serves only on its own machine, so kit manifest prints nothing for it.", "refused",
      `Nothing was printed or applied. Its engine listens on 127.0.0.1 only. Once the kit passes verification on the Linux machine with the GPUs, serve it there with\n${nextLine(serve)}`,
      { data: { run_id: kit.manifest.run_id } });
  }
  const why = kubeRefusal(o);
  if (why !== null) throw new Error(why);
  const order = kit.manifest.order;
  const name = o.name ?? nameOf(kit.manifest.run_id);
  const port = kit.uk.serve.port;
  const health = kit.uk.serve.health;
  const probe = readyProbe(kit.uk.ops, port, health, kit.uk.optimized);
  const ns = o.namespace ?? null;
  const meta = (n: string): { [k: string]: Yaml } => ({ name: n, ...(ns ? { namespace: ns } : {}), labels: { "app.kubernetes.io/name": "rightnow-kit", "app.kubernetes.io/instance": name } });
  // Resource names belong to the device plugins. Never request a different kind of device by default.
  const resources: Record<typeof order.gpu_vendor, string> = { amd: "amd.com/gpu", nvidia: "nvidia.com/gpu" };
  if (!Object.hasOwn(resources, order.gpu_vendor)) {
    throw new CliError("kit_manifest_invalid", "This CLI cannot map the kit's GPU to a Kubernetes resource.", "refused",
      "No manifest was generated. Check the kit with an updated CLI.");
  }
  const gpu = resources[order.gpu_vendor];
  const optimized = kit.uk.optimized;
  // The engine loads the model first: health answering is the start, the kit's word is readiness (startup never waits on it).
  // An optimized pod verifies the kit first: its start is the server's own process (the mark the pod writes as it
  // starts it) answering health, never a program of the verify, and its budget holds the copy and the verify's limit.
  const startup: { [k: string]: Yaml } = !optimized
    ? health !== null ? { httpGet: { path: health, port } } : { tcpSocket: { port } }
    : { exec: { command: ["sh", "-c", `[ -f "\${RIGHTNOW_POD_DIR:?}/serving" ] || exit 1\n${readyProbe(null, port, health, false)}`] } };
  const verifyS = optimized ? COPY_S + (programLimitS(kit, "verify") ?? 0) : 0;
  const command = checkedStart(kit, o.cli ?? POD_CLI);
  const deployment: Yaml = {
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: meta(name),
    spec: {
      replicas: o.replicas ?? 1,
      // Kubernetes reports a stalled rollout at the deadline. It does not undo the update.
      progressDeadlineSeconds: Math.ceil(kit.uk.serve.ready_s + verifyS) + 300,
      minReadySeconds: 10,
      strategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } },
      selector: { matchLabels: { "app.kubernetes.io/instance": name } },
      template: {
        metadata: {
          labels: { "app.kubernetes.io/name": "rightnow-kit", "app.kubernetes.io/instance": name },
          annotations: {
            "rightnowai.co/kit-id": kit.manifest.kit_id,
            "rightnowai.co/kit-manifest-sha256": kit.manifest_sha256,
            ...(kit.uk.model?.revision ? { "rightnowai.co/model-revision": kit.uk.model.revision } : {}),
          },
        },
        spec: {
          // Neither serving path needs the cluster API or extra privileges.
          automountServiceAccountToken: false,
          securityContext: { runAsNonRoot: true, seccompProfile: { type: "RuntimeDefault" } },
          containers: [{
            name: "engine",
            image: o.image,
            imagePullPolicy: "IfNotPresent",
            workingDir: "/kit",
            command: ["python3", "-I", "-S", "-B", "-c", command, "--host", "0.0.0.0", "--port", String(port)],
            env: [
              { name: "MODEL", value: "/model" },
              { name: "RIGHTNOW_KIT_DIR", value: optimized ? `${POD_DIR}/kit` : "/kit" },
              { name: "RIGHTNOW_RUN_ID", value: kit.manifest.run_id },
              { name: "RIGHTNOW_KIT_ID", value: kit.manifest.kit_id },
              { name: "RIGHTNOW_STEP", value: "serve" },
              ...(optimized ? [{ name: "RIGHTNOW_POD_DIR", value: POD_DIR }] : []),
              // An optimized kit's serve.sh, started by the CLI from the pod's copy, keeps its cache in the copy (cache/).
              { name: "KIT_CACHE", value: optimized ? POD_CACHE : KIT_CACHE_DIR },
              // The marker files where the kit's serve.sh names them from KIT_CACHE; set here too for a serve.sh that does not.
              { name: "KITOPS_MARKER", value: `${optimized ? POD_CACHE : KIT_CACHE_DIR}/${MARKER_FILE.kitops}` },
              { name: "KITGEN_MARKER", value: `${optimized ? POD_CACHE : KIT_CACHE_DIR}/${MARKER_FILE.kitgen}` },
              // No internet at run time: the weights come from the model volume, never from the Hugging Face Hub.
              { name: "HF_HUB_OFFLINE", value: "1" },
            ],
            ports: [{ name: "http", containerPort: port }],
            securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } },
            resources: { limits: { [gpu]: order.gpu_count } },
            startupProbe: { ...startup, periodSeconds: 10, failureThreshold: Math.ceil((kit.uk.serve.ready_s + verifyS) / 10) + 1 },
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
  // A manifest is rendered offline. Only the operator knows the saved deployment revision.
  const scope = ns ?? '"${RIGHTNOW_NAMESPACE:?Set RIGHTNOW_NAMESPACE to the original namespace}"';
  const rollback = `(case "\${RIGHTNOW_PREVIOUS_REVISION-}" in ""|0*|*[!0-9]*) echo "Set RIGHTNOW_PREVIOUS_REVISION to the recorded positive revision." >&2; exit 1;; esac; kubectl rollout undo deployment/${name} -n ${scope} --to-revision="$RIGHTNOW_PREVIOUS_REVISION")`;
  const notes = [
    `# rightnow kit manifest for run ${kit.manifest.run_id}: ${order.gpu_count}x ${order.gpu_name}, ${order.engine} ${order.engine_version}.`,
    "# Not walked on a GPU yet: try it on one node before your traffic.",
    "# Before the kit folder goes into its volume: rightnow kit check KIT_DIR",
    "# Mount a clean, immutable copy with the signed files, .rightnow-manifest.json and .rightnow-signature.json.",
    "# Only .rightnow-engine.json is optional. Keep links, saved reports and extra files off this volume.",
    "# Each pod checks the mounted kit against the local signed list before starting. This check excludes the model volume.",
    "# Use an image with a numeric non-root user ID. That user needs read access to both volumes and a writable /tmp.",
    ...(optimized ? [
      `# The image must hold the signed rightnow CLI at ${o.cli ?? POD_CLI} (installed with its signature check).`,
      `# Each pod copies the checked kit into its own /tmp and runs the kit's verify on its own GPUs before it serves.`,
      "# The server is not up until that verify passes, and a restart verifies again. The pod's log says how long the verify took.",
      "# A pod serves only with the kit on. If its verify does not pass, as on another engine build, it serves nothing, not even stock, and its log says why.",
      "# On one machine it is different: after an engine upgrade, rightnow kit serve --run serves stock there, at stock's speed.",
      "# During an update the running pods serve until a new one is ready. A first start has none, and this Service reaches these pods alone: keep what serves now until then.",
      `# Each pod needs a writable /tmp of its own (no read-only root filesystem) with room for the kit's ${gib(kit)} GiB and the engine's caches.`,
    ] : []),
    optimized ? "# The engine image needs python3, sh and awk." : "# The engine image needs python3 and sh.",
    health === null ? "# TCP readiness needs python3." : "# " + HTTP_CLIENTS + " BusyBox wget alone is insufficient.",
    kit.uk.optimized
      ? kit.uk.ops?.length ? "# A pod needs a healthy engine and every signed operation active."
        : "# Readiness stays off. This CLI could not read the signed operations for the optimized kit."
      : "# A stock pod needs only a healthy engine for readiness.",
    "# Readiness does not confirm the measured gain or that every request used the kit.",
    "# The Service does not limit who reaches the engine. Allow only your trusted clients, with a NetworkPolicy.",
    "# Nothing was applied. A stalled rollout does not roll back automatically.",
    "# Before updating, record the working Deployment revision and save the manifest.",
    "# Keep the old kit and model on unchanged claims. Use new claims for changed files.",
    "# Undo restores the pod template. It cannot restore volume contents or the Service.",
    "# Confirm the original cluster, namespace, kit, model and image before restoring.",
    "# Confirm that Kubernetes still retains that revision. Set RIGHTNOW_PREVIOUS_REVISION to its number.",
    ...(ns ? [] : ["# Set RIGHTNOW_NAMESPACE to the original namespace."]),
    `# Restore the recorded revision with ${rollback}`,
    ...(budget === null ? ["# One pod: a node drained for maintenance takes it down. Run two (--replicas 2) to serve through a drain."] : []),
  ];
  const docs = [deployment, service, ...(budget !== null ? [budget] : [])].map((d) => yaml(d));
  return { yaml: `${notes.join("\n")}\n${docs.join("\n---\n")}\n`, name, namespace: ns, rollback, probe };
}
