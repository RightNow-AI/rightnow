import { constants } from "node:fs";
import { access, realpath, stat, statfs } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { amount, diskSpace, type Mount, type Reads } from "./setup-read.ts";
import type { ModelRead } from "./setup-model.ts";

const NETWORK = /^(?:nfs4?|cifs|smb[23]?|ceph|lustre|gpfs|beegfs|afs|fuse\.sshfs|sshfs|glusterfs|fuse\.glusterfs)$/;
const LOCAL = /^(?:ext[234]|xfs|btrfs|zfs|tmpfs|ramfs|vfat|exfat|ntfs3?|f2fs|iso9660|udf)$/;
export type Room = (folder: string) => Promise<{ bsize: number; blocks?: number; bavail: number }>;
export type Places = { home: string; hub: string; cache: string; work: string; kit: string };
type Role = keyof Places | "model";
interface Volume {
  id: number; roles: Role[]; total_bytes: number | null; free_bytes: number | null; read_only: boolean | null; read_only_for: Role[];
  network: boolean | null; removable: boolean | null; container_layer: boolean | null;
  model_bytes: number | null; missing_bytes: number | null; short_bytes: number | null;
  short_at_least_bytes?: number;
  copy_bytes: number | null; short_with_copy_bytes: number | null;
}

const mountAt = (path: string, all: Mount[]) => all.reduce<Mount | null>((best, m) =>
  (path === m.at || path.startsWith(m.at === "/" ? "/" : m.at + "/")) && m.at.length >= (best?.at.length ?? 0) ? m : best, null);

async function removable(f: Reads, mount: Mount | null) {
  if (!mount || NETWORK.test(mount.type)) return null;
  const path = "/sys/dev/block/" + mount.device;
  let value = await f.text(path + "/removable");
  if (value === null) {
    const real = await f.real(path);
    if (real && await f.text(path + "/partition")) value = await f.text(dirname(real) + "/removable");
  }
  return value === "1" ? true : value === "0" ? false : null;
}

export async function readVolumes(f: Reads, all: Mount[], places: Places, read: Promise<ModelRead | null>, space: Room = statfs, /** The Windows drive that holds these disks, where no model was read with it. null: it was not read. */ drive?: Promise<number | null>) {
  const virtual = (p: string) => f.root ? "/" + relative(f.root, p).split(sep).join("/") : p;
  const rooms = new Map<string, Promise<ReturnType<typeof diskSpace> | null>>();
  const room = (path: string, key: string, m: Mount | null) => {
    if (m && (NETWORK.test(m.type) || m.type === "autofs")) return null;
    if (!rooms.has(key)) rooms.set(key, f.get(async () => diskSpace(await space(path))));
    return rooms.get(key)!;
  };
  const locate = async (original: string, exact: boolean) => {
    let path = resolve(original);
    // The nearest existing parent holds a future folder. An unreadable folder is not a missing one.
    for (;;) {
      const m = mountAt(virtual(path), all);
      if (m && (NETWORK.test(m.type) || m.type === "autofs")) return { path, key: m.device, m };
      try {
        const real = await realpath(path), on = mountAt(virtual(real), all);
        return { path: real, key: on?.device ?? "dev" + (await stat(real)).dev, m: on };
      } catch (e) {
        if (exact || (e as NodeJS.ErrnoException).code !== "ENOENT" || dirname(path) === path || f.late) return null;
        path = dirname(path);
      }
    }
  };
  const locateOne = async (role: Role, path: string, bytes?: number) => {
    const at = await f.get(() => locate(path, role === "kit" || role === "model"));
    if (at) room(at.path, at.key, at.m);
    const writable = role === "kit" && at && !(at.m && (NETWORK.test(at.m.type) || at.m.type === "autofs"))
      ? await f.get(() => access(at.path, constants.W_OK | constants.X_OK).then(() => true, () => false)) : null;
    return { role, bytes, at, writable };
  };
  const roles = Object.keys(places) as (keyof Places)[];
  const paths = roles.map(role => locateOne(role, places[role]));
  const model = await read;
  if (model?.hub && model.hub !== places.hub) paths[roles.indexOf("hub")] = locateOne("hub", model.hub);
  if (model?.snapshot) {
    const sizes = new Map<string, number>(), seen = new Set<string>();
    for (const entry of model.files) {
      if (seen.has(entry.identity)) continue;
      seen.add(entry.identity);
      const dir = dirname(entry.real);
      sizes.set(dir, (sizes.get(dir) ?? 0) + entry.bytes);
    }
    if (!sizes.size && !model.facts.partial) sizes.set(model.snapshot, 0);
    for (const [path, bytes] of sizes) paths.push(locateOne("model", path, bytes));
  }
  const found = await Promise.all(paths);
  const groups = new Map<string, Volume>(), volumes: Volume[] = [];
  const jobs: Promise<void>[] = [];
  function add(key: string, m: Mount | null, path: string | null, role?: Role, bytes?: number) {
    const ro = !m ? null : m.options.includes("ro") || m.super.includes("ro") ? true : m.options.includes("rw") ? false : null;
    let v = groups.get(key);
    if (!v) {
      v = { id: volumes.length + 1, roles: [], total_bytes: null, free_bytes: null, read_only: ro, read_only_for: [],
        removable: null, network: !m ? null : NETWORK.test(m.type) ? true : LOCAL.test(m.type) ? false : null,
        container_layer: !m ? null : m.type === "overlay" && m.at === "/", model_bytes: null, missing_bytes: null,
        short_bytes: null, copy_bytes: null, short_with_copy_bytes: null };
      groups.set(key, v);
      volumes.push(v);
      const volume = v;
      jobs.push((async () => { volume.removable = await removable(f, m); })());
      if (path) jobs.push((async () => { Object.assign(volume, await room(path, key, m)); })());
    }
    if (ro !== v.read_only) v.read_only = null;
    if (role && !v.roles.includes(role)) v.roles.push(role);
    if (role && ro && !v.read_only_for.includes(role)) v.read_only_for.push(role);
    if (bytes !== undefined) v.model_bytes = (v.model_bytes ?? 0) + bytes;
  }
  for (const { at, role, bytes, writable } of found) {
    const key = at?.key ?? "unknown" + role;
    add(key, at?.m ?? null, at?.path ?? null, role, bytes);
    const v = groups.get(key)!;
    if (writable === false && !v.read_only_for.includes(role)) v.read_only_for.push(role);
  }
  // Include other mounted disks once, without traversing them or disclosing mount points.
  for (const m of all) if (!groups.has(m.device) && (NETWORK.test(m.type) || !m.device.startsWith("0:") || m.type === "zfs" || m.type === "btrfs"))
    add(m.device, m, f.path(m.at));
  await Promise.all(jobs);
  // As in readyFor, the Windows disk also has to hold a file on the Linux virtual disk.
  const host = model ? model.windows : await drive;
  if (host !== undefined) for (const v of volumes) {
    if (!v.network && v.free_bytes !== null) v.free_bytes = amount(host) ? Math.min(v.free_bytes, host) : null;
  }
  const of = (role: Role) => volumes.find(v => v.roles.includes(role));
  const hub = of("hub")!, work = of("work")!;
  const short = (v: Volume, n: number | null) => n === null || v.free_bytes === null ? null : Math.max(0, n - v.free_bytes);
  if (model) {
    hub.missing_bytes = model.facts.missing_bytes;
    hub.short_bytes = short(hub, hub.missing_bytes);
    const minimum = short(hub, model.facts.missing_at_least_bytes);
    if (hub.short_bytes === null && minimum) hub.short_at_least_bytes = minimum;
    // Hard links are possible, never promised. Give the full-copy case separately, counting shared free space once.
    const missing = model.facts.missing_bytes;
    if (model.facts.bytes !== null && missing !== null && !model.weights.incomplete) {
      const copy = model.facts.bytes + missing;
      const needed = copy + (hub === work ? missing : 0);
      if (Number.isSafeInteger(copy)) work.copy_bytes = copy;
      if (Number.isSafeInteger(needed)) work.short_with_copy_bytes = short(work, needed);
    }
  }
  const kit = of("kit")!, kitWritable = !kit.read_only_for.includes("kit") && found.find(p => p.role === "kit")!.writable;
  return { volumes, disk: { cache: hub.free_bytes, home: of("home")!.free_bytes, kit: kit.free_bytes, kitWritable },
    model_and_work_share: !model?.snapshot || model.facts.partial || found.some(p => (p.role === "model" || p.role === "work") && !p.at) ? null
      : work.roles.includes("model") && volumes.filter(v => v.roles.includes("model")).length === 1 };
}
