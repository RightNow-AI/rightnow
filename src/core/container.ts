import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";

/** A cgroup line of a container's runtime. */
const CONTAINER_CGROUP = /docker|containerd|kubepods|libpod|crio|lxc/;

function readOr(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** The machine's own facts say this process runs inside a container. */
export function containerFacts(read: (path: string) => string = readOr, exists: (path: string) => boolean = existsSync): boolean {
  if (exists("/.dockerenv") || exists("/run/.containerenv")) return true;
  if (CONTAINER_CGROUP.test(read("/proc/1/cgroup"))) return true;
  // mountinfo: "<id> <parent> <dev> <root> <mount point> <options> ... - <fs type> <source> <super options>"
  return read("/proc/self/mountinfo").split("\n").some((l) => {
    const f = l.split(" ");
    const sep = f.indexOf("-");
    return f[4] === "/" && sep > 0 && f[sep + 1] === "overlay";
  });
}

/** How the facts below are read. A file that cannot be read is empty, and what is not known is never taken for a yes. */
export interface Sees { read(path: string): string; exists(path: string): boolean; link(path: string): string; /** What lies in a folder. Left out or unreadable: nothing is known of it. */ names?(path: string): readonly string[] }
const HERE: Sees = { read: readOr, exists: existsSync, link: path => { try { return readlinkSync(path); } catch { return ""; } }, names: path => { try { return readdirSync(path); } catch { return []; } } };
type Env = Readonly<Record<string, string | undefined>>;

interface Mount { id: string; /** Which folder of its file system it shows. */ root: string; at: string; type: string }
const plain = (path: string): string => path.replace(/\\([0-7]{3})/g, (_, n: string) => String.fromCharCode(parseInt(n, 8)));
function mounts(text: string): Mount[] {
  return text.split("\n").flatMap(l => {
    const f = l.split(" "), sep = f.indexOf("-", 6);
    return sep > 0 && f[4]?.startsWith("/") ? [{ id: f[0]!, root: plain(f[3]!), at: plain(f[4]), type: f[sep + 1] ?? "" }] : [];
  });
}

/** What a container holds of the machine under it, read and never tried. The first that is so is named. `machine`: it is no container, although it looks like one: this is the machine's own first file system. */
export interface Boundary { machine?: true; holds: "rights" | "engine" | "processes" | "unread" | null; pod: boolean; /** Bytes: where this container may use less memory than the machine has. */ memory?: { limit: number; /** Null: nobody could read it. */ machine: number | null }; /** No file here says whether this container has a memory limit. */ memory_unread?: true }
/** The capabilities that reach the whole machine and not this container alone, by their numbers in Linux. */
const MACHINE_WIDE = [2, 16, 17, 21, 32, 33, 38, 39];
/** The number that Linux itself gives to the machine's own list of processes. */
const FIRST_PROCESSES = "pid:[4026531836]";
/** Where the engines of containers and of virtual machines listen, below /run or /var. Data: another one is one more row. */
const ENGINES = ["docker.sock", "containerd/containerd.sock", "k3s/containerd/containerd.sock", "podman/podman.sock", "crio/crio.sock", "cri-dockerd.sock", "buildkit/buildkitd.sock",
  "lib/lxd/unix.socket", "snap/lxd/common/lxd/unix.socket", "incus/unix.socket", "lib/incus/unix.socket", "libvirt/libvirt-sock", "libvirt/virtqemud-sock"];
/** Their own names alone: the folder of an engine can be shown here under any other name. */
const LISTENERS = [...new Set(ENGINES.map(e => e.split("/").at(-1)!))];
const ENGINE = new RegExp(`/(?:${LISTENERS.map(e => e.replace(".", "\\.")).join("|")})$`);
/** So many users' own folders below /run are looked into. A machine that names more of them is not read to its end. */
const USERS_MOST = 256;
/** Nothing is looked for on these: a look there can wait for another computer, or holds no such file. */
const NOT_LOOKED = /^(?:nfs4?|cifs|smb3?|ceph|lustre|gpfs|beegfs|afs|autofs|fuse(?:\..*)?|proc|sysfs|cgroup2?|devpts|mqueue)$/;
export function boundaryOf(env: Env = process.env, s: Sees = HERE): Boundary {
  const text = s.read("/proc/self/mountinfo"), all = mounts(text), list = s.link("/proc/self/ns/pid"), processes = list === FIRST_PROCESSES || s.read("/proc/2/comm").trim() === "kthreadd";
  const pod = !!env.KUBERNETES_SERVICE_HOST || s.exists("/run/secrets/kubernetes.io") || s.exists("/var/run/secrets/kubernetes.io") ||
    /kubepods|\/kubelet\/|kubernetes\.io/.test(`${text}\n${s.read("/proc/self/cgroup")}\n${s.read("/proc/1/cgroup")}`) || /^# Kubernetes/m.test(s.read("/etc/hosts"));
  // The first process of the machine's own list is the machine's, and it stands on the very same root as this one.
  const top = (m: readonly Mount[]): string | undefined => m.filter(x => x.at === "/").at(-1)?.id, root = top(all);
  if (list === FIRST_PROCESSES && root !== undefined && root === top(mounts(s.read("/proc/1/mountinfo")))) return { machine: true, holds: null, pod };
  const may = /^CapBnd:\s*([0-9a-f]{1,16})\s*$/im.exec(s.read("/proc/self/status"))?.[1], users = s.read("/proc/self/uid_map").split("\n").map(l => l.trim().split(/\s+/)).filter(f => f.length === 3);
  // Where the container's users are others on the machine, its rights end at the container.
  const reaches = users.length === 0 || users.some(f => f[1] === "0"), wide = may !== undefined && reaches && MACHINE_WIDE.some(n => (BigInt(`0x${may}`) >> BigInt(n) & 1n) === 1n);
  const at = (e: string | undefined): boolean => !!e && (/^(?:tcp|https?|ssh):/i.test(e) || (/^unix:/i.test(e) && s.exists(e.replace(/^unix:(?:\/\/)?/i, ""))));
  const near = [...new Set(["/run", "/var/run", "/var", ...(env.XDG_RUNTIME_DIR?.startsWith("/") ? [env.XDG_RUNTIME_DIR] : []), ...all.filter(m => !NOT_LOOKED.test(m.type)).flatMap(m => { const p = m.at === "/" ? "" : m.at; return [p, `${p}/run`, `${p}/var`]; })])];
  // An ordinary user's own engine listens in that user's folder below /run.
  const users_of = (p: string): string[] => (s.names?.(`${p}/user`) ?? []).filter(n => /^\d{1,10}$/.test(n)).slice(0, USERS_MOST).map(n => `${p}/user/${n}`), places = [...new Set(near.flatMap(p => [p, ...users_of(p)]))];
  const engine = at(env.DOCKER_HOST) || at(env.CONTAINER_HOST) || all.some(m => ENGINE.test(m.root) || ENGINE.test(m.at)) || places.some(p => [...ENGINES, ...LISTENERS].some(e => s.exists(`${p}/${e}`)));
  const limit = shareOf(s.read).memory, unread = limit === null && !memorySaid(s.read), kb = /^MemTotal:\s*(\d{1,15}) kB$/m.exec(s.read("/proc/meminfo"))?.[1], machine = kb === undefined ? null : Number(kb) * 1024;
  return { ...(limit !== null && (machine === null || limit < machine) && { memory: { limit, machine } }), ...(unread && { memory_unread: true as const }), holds: wide ? "rights" : engine ? "engine" : processes ? "processes" : may === undefined || list === "" || root === undefined ? "unread" : null, pod };
}

/** Whether a folder, by its real path, lies on a volume or a folder of the machine, which a restart of this container leaves alone. Its own layer, memory and a pod's empty folder go with it. */
export function outlivesRestart(folder: string, read: Sees["read"] = readOr): boolean {
  let on: Mount | null = null;
  for (const m of mounts(read("/proc/self/mountinfo"))) if ((folder === m.at || folder.startsWith(m.at === "/" ? "/" : `${m.at}/`)) && m.at.length >= (on?.at.length ?? 0)) on = m;
  return on !== null && on.at !== "/" && !/^(?:overlay|aufs|tmpfs|ramfs|devtmpfs)$/.test(on.type) && !on.root.includes("kubernetes.io~empty-dir");
}

/** What this container itself may use, where that is less than the machine has: memory in bytes, all of it and what is free of it, and whole processor cores. Null: no limit was read. */
export interface Share { memory: number | null; free: number | null; cores: number | null }
const TOP = "/sys/fs/cgroup";
/** The group of this container for one kind of limit, "" for the newer form of Linux, and every group above it. */
function levelsOf(read: Sees["read"]): (kind: string) => string[] {
  const groups = read("/proc/self/cgroup").split("\n").flatMap(l => { const m = /^\d+:([^:]*):(\/.*)$/.exec(l); return m ? [{ of: m[1]!.split(","), path: m[2]! }] : []; });
  // A limit of a group above counts as well. Inside a container its own group mostly stands at the top.
  return kind => { const parts = (groups.find(g => kind === "" ? g.of.join() === "" : g.of.includes(kind))?.path ?? "/").split("/").filter(p => p && p !== ".."); return ["", ...parts.map((_, i) => `/${parts.slice(0, i + 1).join("/")}`)]; };
}
/** Whether any file here says which memory limit there is, or that there is none. Where none does, nobody knows. */
function memorySaid(read: Sees["read"]): boolean {
  const levels = levelsOf(read);
  return [...levels("").map(p => `${TOP}${p}/memory.max`), ...levels("memory").map(p => `${TOP}/memory${p}/memory.limit_in_bytes`)].some(file => /^(?:max|\d{1,19})$/.test(read(file).trim()));
}
export function shareOf(read: Sees["read"] = readOr): Share {
  const levels = levelsOf(read);
  const count = (text: string | undefined): number | null => { const n = /^\d{1,19}$/.test(text?.trim() ?? "") ? Number(text) : null; return n !== null && n < 2 ** 60 ? n : null; };
  const least = (all: readonly (number | null)[]): number | null => all.reduce((a, b) => a === null ? b : b === null ? a : Math.min(a, b), null);
  const memory: (number | null)[] = [], free: (number | null)[] = [], cores: (number | null)[] = [];
  const adds = (most: string, now: string, stat: string, idle: string): void => {
    const all = count(read(most)), used = count(read(now)), back = count(new RegExp(`^${idle} (\\d+)$`, "m").exec(read(stat))?.[1]) ?? 0;
    memory.push(all);
    // What only waits to be read again is given back as soon as somebody needs it.
    if (all !== null && used !== null) free.push(Math.max(0, all - Math.max(0, used - back)));
  };
  const share = (quota: number | null, period: number | null): void => { if (quota !== null && period) cores.push(Math.max(1, Math.floor(quota / period))); };
  for (const p of levels("")) {
    adds(`${TOP}${p}/memory.max`, `${TOP}${p}/memory.current`, `${TOP}${p}/memory.stat`, "inactive_file");
    const [quota, period] = read(`${TOP}${p}/cpu.max`).trim().split(" ");
    share(count(quota), count(period));
  }
  for (const p of levels("memory")) adds(`${TOP}/memory${p}/memory.limit_in_bytes`, `${TOP}/memory${p}/memory.usage_in_bytes`, `${TOP}/memory${p}/memory.stat`, "total_inactive_file");
  for (const p of levels("cpu")) for (const c of ["cpu", "cpu,cpuacct"]) share(count(read(`${TOP}/${c}${p}/cpu.cfs_quota_us`)), count(read(`${TOP}/${c}${p}/cpu.cfs_period_us`)));
  return { memory: least(memory), free: least(free), cores: least(cores) };
}
