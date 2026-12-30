import { constants } from "node:fs";
import { open, readFile, readdir, readlink, realpath } from "node:fs/promises";
import { homedir, hostname, userInfo } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { homeNames } from "../core/files.ts";

/** Bus keys join two local observations. They are never part of setup, even in JSON. */
export const busKey = (s: string) => s.toLowerCase().replace(/^0+(?=[0-9a-f]{4}:)/, "");

/** Account names that thousands of computers have. They name nobody, and one of them would hide half of the text. */
const EVERYBODY = new Set(["root", "admin", "administrator", "user", "ubuntu", "linux", "windows", "home", "localhost", "gpu", "dev", "test"]);
/** The names of this person and this computer, in lower case. */
export function namesHere(env: Record<string, string | undefined> = process.env): string[] {
  const said = (read: () => string | undefined): string => { try { return read() ?? ""; } catch { return ""; } };
  return [said(() => userInfo().username), said(hostname), env.USER, env.USERNAME, env.LOGNAME, env.HOSTNAME, env.COMPUTERNAME, said(() => basename(homedir())), ...homeNames(env).map(h => basename(h))]
    .flatMap(n => [n ?? "", (n ?? "").split(".")[0]!]).map(n => n.trim().toLowerCase()).filter(n => n.length > 2 && !EVERYBODY.has(n));
}
/** Keep addresses, identifiers and local account names out of device names that may leave this computer. */
export function checkedName(name: string | null, names: readonly string[]): string | null {
  if (!name || !/^[A-Za-z0-9][A-Za-z0-9 .()+-]{0,63}$/.test(name)) return null;
  if (/^unknown$|(?<!\d)\.|\.(?!\d)|\d+\.\d+\.\d+|\d{8}|[a-f\d]{12}|\buser(?:name)?[ -]|\bserial\b/i.test(name)) return null;
  return names.some(n => name.toLowerCase().includes(n)) ? null : name;
}

/** Every question shares one deadline. Late replies cannot change the answer or start another read. */
export class Reads {
  private readonly until: number;
  private readonly timer: ReturnType<typeof setTimeout>;
  private readonly waiting = new Set<() => void>();
  late = false;
  constructor(readonly root: string, ms: number) {
    this.until = performance.now() + ms;
    this.timer = setTimeout(() => this.stop(), ms);
  }

  stop() {
    clearTimeout(this.timer);
    for (const end of this.waiting) end();
  }

  async get<T>(read: () => Promise<T>): Promise<T | null> {
    if (this.late || performance.now() >= this.until) { this.late = true; return null; }
    return new Promise<T | null>(done => {
      const finish = (value: T | null) => { if (this.waiting.delete(end)) done(value); };
      const end = () => { this.late = true; finish(null); };
      this.waiting.add(end);
      try { read().then(finish, () => finish(null)); } catch { finish(null); }
    });
  }

  // A Linux fixture on Windows cannot use ':' in a PCI address or a block device's name.
  path(p: string): string { return this.root ? join(this.root, process.platform === "win32" ? p.replaceAll(":", "%3A") : p) : p; }
  text(p: string) { return this.get(async () => (await readFile(this.path(p), "utf8")).trim()); }
  /** Only a missing interface is absent. A denied, failed or timed out read stays unknown. */
  optionalText(p: string) {
    return this.get(async () => {
      try { return (await readFile(this.path(p), "utf8")).trim(); }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    });
  }
  names(p: string) {
    return this.get(async () => {
      const list = (await readdir(this.path(p))).sort();
      return this.root && process.platform === "win32" ? list.map(n => n.replaceAll("%3A", ":")) : list;
    });
  }
  link(p: string) { return this.get(() => readlink(this.path(p))); }
  real(p: string) {
    return this.get(async () => {
      const at = await realpath(this.path(p));
      if (!this.root) return at;
      const part = relative(this.root, at);
      return part.startsWith("..") ? null : "/" + part.split(sep).join("/");
    });
  }

  /** access(2) alone misses the device cgroup. Open only the device the kernel named. No ioctl or write. */
  reachable(node: string) {
    return this.get(async () => {
      try {
        const fd = await open(this.path("/dev/" + node), constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW | constants.O_NOCTTY);
        try {
          const st = await fd.stat();
          return st.isCharacterDevice() || (!!this.root && st.isFile());
        } finally { await fd.close(); }
      } catch (e) {
        return ["EACCES", "EPERM", "ENOENT", "ENODEV", "ENXIO"].includes((e as NodeJS.ErrnoException).code ?? "") ? false : null;
      }
    });
  }
}

export const numberRead = (s: string | null | undefined) => s && /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : null;
export const amount = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0;

/** Compare the readings in their original units. Never make a contradiction look like a full or empty device. */
export function checkedSpace(total: number | null, free: number | null) {
  const total_bytes = amount(total) ? total : null, free_bytes = amount(free) ? free : null;
  return total_bytes !== null && free_bytes !== null && free_bytes > total_bytes
    ? { total_bytes: null, free_bytes: null } : { total_bytes, free_bytes };
}

export function diskSpace(s: { bsize: number; blocks?: number; bavail: number }) {
  if (!amount(s.bsize) || !s.bsize) return checkedSpace(null, null);
  const total = s.blocks !== undefined && amount(s.blocks) ? s.blocks * s.bsize : null;
  return checkedSpace(total, amount(s.bavail) ? s.bavail * s.bsize : null);
}

const quarter = 256 * 2 ** 20;
export const memoryBytes = (n: number | null) => amount(n) ? Math.floor(n / quarter) * quarter : null;
export const diskGiB = (n: number | null) => amount(n) ? Math.floor(n / 2 ** 30) : null;
export const neededGiB = (n: number | null) => amount(n) ? Math.ceil(n / 2 ** 30) : null;

/** undefined means no limit of this kind, null means a limit could not be read. */
export const least = (...values: (number | null | undefined)[]) => {
  if (values.includes(null)) return null;
  const known = values.filter(n => typeof n === "number");
  return known.length ? Math.min(...known) : undefined;
};

export interface Mount {
  at: string; root: string; device: string; type: string; options: string[]; super: string[];
}

/** Keep kernel mount IDs, addresses, mount roots and server names out of the returned inventory. */
export function mounts(text: string | null): Mount[] {
  const plain = (s: string) => s.replace(/\\([0-7]{3})/g, (_, n: string) => String.fromCharCode(parseInt(n, 8)));
  return (text ?? "").split("\n").flatMap(line => {
    const f = line.split(" "), i = f.indexOf("-", 6);
    if (i < 0 || !f[i + 3] || !f[4]?.startsWith("/") || !/^\d+:\d+$/.test(f[2]!)) return [];
    return [{ at: plain(f[4]), root: plain(f[3]!), device: f[2]!, type: f[i + 1]!, options: f[5]!.split(","), super: f[i + 3]!.split(",") }];
  });
}
