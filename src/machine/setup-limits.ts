import { availableParallelism, freemem, totalmem } from "node:os";
import { posix } from "node:path";
import { checkedSpace, least, numberRead, type Mount, type Reads } from "./setup-read.ts";

function processors(list: string | undefined | null): Set<number> | null {
  if (!list || !/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(list)) return null;
  const ids = new Set<number>();
  for (const item of list.split(",")) {
    const [a, b = a] = item.split("-").map(Number);
    if (b! < a! || b! > 1_048_575) return null;
    for (let i = a!; i <= b!; i++) ids.add(i);
  }
  return ids;
}

/** A namespace may expose only a subtree. Walk to the mounted root, never past it. */
function groups(text: string, all: Mount[]) {
  const levels = new Map<string, Set<string>>();
  for (const line of text.split("\n")) {
    const match = /^\d+:([^:]*):(\/.*)$/.exec(line);
    if (!match || match[2]!.split("/").includes("..")) continue;
    const path = match[2]!;
    for (const controller of match[1]!.split(",")) {
      if (!["", "cpu", "cpuset", "memory", "pids"].includes(controller)) continue;
      const m = all.find(x => controller ? x.type === "cgroup" && x.super.includes(controller) : x.type === "cgroup2");
      const base = m?.at ?? (controller ? "/sys/fs/cgroup/" + match[1] : "/sys/fs/cgroup");
      const suffix = m && (path === m.root || path.startsWith(m.root + "/")) ? path.slice(m.root.length) : path;
      for (let p = posix.join(base, suffix); ; p = posix.dirname(p)) {
        if (!levels.has(p)) levels.set(p, new Set());
        levels.get(p)!.add(controller);
        if (p === base || p === "/") break;
      }
    }
  }
  return levels;
}

type Limit = number | undefined | null;
const headroom = (max: Limit, used: number | null): Limit => max === undefined ? undefined : max === null || used === null ? null : Math.max(0, max - used);
const cap = (value: string | undefined | null, unlimited = "max"): Limit =>
  value === undefined || value === unlimited ? undefined : numberRead(value);

function cpuLimit(v2: boolean, quota: string | null | undefined, period: string | null | undefined): Limit {
  if (quota === undefined) return period === undefined ? undefined : null;
  if (quota === null) return null;
  const [amount, per, extra] = v2 ? quota.split(/\s+/) : [quota, period];
  if (extra !== undefined) return null;
  const n = cap(amount, v2 ? "max" : "-1"), d = numberRead(per);
  if (n === undefined) return undefined;
  return n !== null && d ? n / d : null;
}

export async function readLimits(files: Reads, all: Mount[], linux: boolean) {
  const read = async (p: string) => linux ? files.optionalText(p) : undefined;
  // On systems without procfs, report the OS readings without inferring an affinity or service limit.
  const native = (get: () => number) => {
    if (linux || files.root) return null;
    try { return get(); } catch { return null; }
  };
  const [status, ram, limits, membership, online] = await Promise.all([
    read("/proc/self/status"), read("/proc/meminfo"), read("/proc/self/limits"), read("/proc/self/cgroup"), read("/sys/devices/system/cpu/online"),
  ]);
  const kb = (text: string | null | undefined, key: string) => {
    const n = numberRead(new RegExp("^" + key + ":\\s*(\\d+) kB", "m").exec(text ?? "")?.[1]);
    return n === null ? null : n * 1024;
  };
  const soft = (key: string) => numberRead(new RegExp("^Max " + key + "\\s+(\\d+)\\s", "m").exec(limits ?? "")?.[1]);
  const addressLimit = limits === undefined ? undefined : cap(/^Max address space\s+(\S+)/m.exec(limits ?? "")?.[1] ?? null, "unlimited");
  const service = { address_space_bytes: addressLimit ?? null, locked_bytes: soft("locked memory"), open_files: soft("open files"),
    processes: soft("processes"), file_bytes: soft("file size"), cpu_seconds: soft("cpu time"), data_bytes: soft("data size") };
  const { total_bytes: total, free_bytes: available } = checkedSpace(kb(ram, "MemTotal") ?? native(totalmem), kb(ram, "MemAvailable") ?? native(freemem));
  const host = processors(online);
  const listed = /^Cpus_allowed_list:[ \t]*(.*)$/m.exec(status ?? "")?.[1], affinity = processors(listed);
  const unreadGroup = membership === null || (membership === undefined && all.some(m => m.type === "cgroup" || m.type === "cgroup2")) ||
    !!membership && membership.split("\n").some(line => !/^\d+:[^:]*:\//.test(line) || line.split("/").includes(".."));
  const levels = await Promise.all([...groups(membership ?? "", all)].map(async ([at, kinds]) => {
    const v2 = kinds.has("");
    const get = (kind: string, file: string, old = file) => v2 || kinds.has(kind) ? read(at + "/" + (v2 ? file : old)) : undefined;
    const [max, used, high, cpus, quota, period, pids, current] = await Promise.all([
      get("memory", "memory.max", "memory.limit_in_bytes"), get("memory", "memory.current", "memory.usage_in_bytes"), get("memory", "memory.high", "memory.soft_limit_in_bytes"),
      get("cpuset", "cpuset.cpus.effective", "cpuset.cpus"), get("cpu", "cpu.max", "cpu.cfs_quota_us"), v2 ? undefined : get("cpu", "", "cpu.cfs_period_us"),
      get("pids", "pids.max"), get("pids", "pids.current"),
    ]);
    // The mounted group itself may be hidden. Missing controller files mean nothing in that case.
    const hidden = [max, used, high, cpus, quota, period, pids, current].every(v => v === undefined) && await files.names(at) === null;
    // A sibling reading proves that the controller exists even if its limit file is missing.
    const memory = max === undefined && (used !== undefined || high !== undefined) ? null : cap(max, v2 ? "max" : "9223372036854771712");
    const tasks = pids === undefined && current !== undefined ? null : cap(pids);
    const set = v2 && (cpus === undefined || cpus === "") ? await get("cpuset", "cpuset.cpus") : cpus;
    return { hidden, memory, high: cap(high, v2 ? "max" : "9223372036854771712"), remaining: headroom(memory, numberRead(used)),
      cpus: set === undefined || set === "" ? undefined : processors(set),
      quota: cpuLimit(v2, quota, period),
      tasks, tasks_left: headroom(tasks, numberRead(current)) };
  }));
  const unknown = unreadGroup || levels.some(l => l.hidden);
  const minimum = (key: "memory" | "high" | "remaining" | "quota" | "tasks" | "tasks_left") =>
    unknown ? null : least(...levels.map(l => l[key]));
  let allowed = affinity && host ? new Set([...affinity].filter(n => host.has(n))) : affinity ?? host;
  for (const { cpus } of levels) if (cpus) allowed = allowed === null ? cpus : new Set([...allowed].filter(n => cpus.has(n)));
  const cpuUnknown = unknown || status === null || (listed !== undefined && !affinity) || levels.some(l => l.cpus === null);
  const quota = minimum("quota"), memory = minimum("memory"), high = minimum("high"), remaining = minimum("remaining");
  const tasks = minimum("tasks"), left = minimum("tasks_left"), address = headroom(addressLimit, kb(status, "VmSize"));
  const cgroup = { levels: membership == null ? null : levels.length, cpu_quota: quota ?? null, memory_bytes: memory ?? null,
    memory_high_bytes: high ?? null, remaining_bytes: remaining ?? null, tasks: tasks ?? null, tasks_left: left ?? null };
  const effective = checkedSpace(least(total ?? undefined, memory, addressLimit) ?? null, least(available ?? undefined, remaining, address) ?? null);
  return {
    incomplete: cpuUnknown || [quota, memory, high, remaining, tasks, left, address].includes(null),
    processors: { online: host?.size ?? null, allowed: cpuUnknown ? null : allowed?.size ?? null,
      effective: cpuUnknown ? null : least(allowed?.size, quota) ?? native(availableParallelism) },
    memory: { total_bytes: total, available_bytes: available, limit_bytes: effective.total_bytes, free_bytes: effective.free_bytes },
    cgroup, service,
  };
}
