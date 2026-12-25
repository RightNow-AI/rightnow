/**
 * The Bun program each release binary carries, held to its bytes (scripts/bun-runtimes.txt). `bun build --compile` fetches
 * a target's Bun by its version number alone, and our signature would then cover whatever arrived. Here the archive is
 * fetched, its sha256 and its program's are held to the table, and build.ts and scan-build.ts hand that very file to
 * Bun (`--compile-executable-path`). The Bun that runs the build comes from the same table (.github/install-bun.sh).
 *
 * Kept in tmp/bun-runtimes/, and held to the table again each time: a file somebody changed there is never used.
 */
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { TARGETS } from "./targets.ts";

const root = join(import.meta.dir, "..");
const sha = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

export type Runtime = { archive: string; program: string; asset: string };

export function runtimeTable(text: string = readFileSync(join(import.meta.dir, "bun-runtimes.txt"), "utf8")): { version: string; runtimes: Map<string, Runtime> } {
  const version = /^# .*\bBun (\d+\.\d+\.\d+)\.$/m.exec(text)?.[1];
  if (!version) throw new Error("scripts/bun-runtimes.txt names no Bun version");
  const runtimes = new Map<string, Runtime>();
  for (const line of text.split(/\r?\n/)) {
    if (line === "" || line.startsWith("#")) continue;
    const m = /^([0-9a-f]{64}) ([0-9a-f]{64}) (bun-[a-z0-9-]+) ([a-z0-9-]+)$/.exec(line);
    if (!m || runtimes.has(m[4]!)) throw new Error(`scripts/bun-runtimes.txt has a line that does not read: ${line.slice(0, 80)}`);
    runtimes.set(m[4]!, { archive: m[1]!, program: m[2]!, asset: m[3]! });
  }
  const missing = Object.keys(TARGETS).filter((t) => !runtimes.has(t));
  if (missing.length || runtimes.size !== Object.keys(TARGETS).length) throw new Error(`scripts/bun-runtimes.txt does not list exactly the release's targets${missing.length ? `: ${missing.join(", ")} missing` : ""}`);
  return { version, runtimes };
}

/** The one program in a Bun archive: its only entry named bun or bun.exe, read from the zip's central directory. */
export function programOf(zip: Uint8Array, of = "Bun", named = /(^|\/)bun(\.exe)?$/): Buffer {
  const b = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(`the ${of} archive is no zip file`);
  const found: Buffer[] = [];
  for (let at = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10); n > 0; n--) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error(`the ${of} archive's list does not read`);
    const [method, packed, size] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 20), b.readUInt32LE(at + 24)];
    const [name, extra, comment, local] = [b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32), b.readUInt32LE(at + 42)];
    if (named.test(b.toString("utf8", at + 46, at + 46 + name))) {
      const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      const bytes = b.subarray(start, start + packed);
      const program = method === 0 ? Buffer.from(bytes) : method === 8 ? inflateRawSync(bytes, { maxOutputLength: 512 * 1024 * 1024 }) : null;
      if (!program || program.length !== size) throw new Error(`the ${of} archive's program does not unpack`);
      found.push(program);
    }
    at += 46 + name + extra + comment;
  }
  if (found.length !== 1) throw new Error(`the ${of} archive holds ${found.length} programs, not one`);
  return found[0]!;
}

const get = async (url: string): Promise<Uint8Array> => {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${url} answers ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

/** The path of `target`'s Bun program, its bytes the table's. */
export async function runtimePath(target: string, reach: { fetch?: (url: string) => Promise<Uint8Array>; dir?: string; table?: ReturnType<typeof runtimeTable> } = {}): Promise<string> {
  const { version, runtimes } = reach.table ?? runtimeTable();
  const want = runtimes.get(target);
  if (!want) throw new Error(`scripts/bun-runtimes.txt lists no ${target}`);
  const dir = reach.dir ?? join(root, "tmp", "bun-runtimes", version);
  const path = join(dir, target.startsWith("windows") ? `${want.asset}.exe` : want.asset);
  let kept: Buffer | null = null;
  try { kept = readFileSync(path); } catch { /* not fetched yet */ }
  if (kept && sha(kept) === want.program) return path;
  const url = `https://github.com/oven-sh/bun/releases/download/bun-v${version}/${want.asset}.zip`;
  const zip = await (reach.fetch ?? get)(url);
  if (sha(zip) !== want.archive) throw new Error(`${want.asset}.zip is not the archive scripts/bun-runtimes.txt names (sha256 ${sha(zip)}): nothing is built`);
  const program = programOf(zip);
  if (sha(program) !== want.program) throw new Error(`the program in ${want.asset}.zip is not the one scripts/bun-runtimes.txt names: nothing is built`);
  mkdirSync(dir, { recursive: true });
  const part = `${path}.${process.pid}.part`;
  rmSync(part, { force: true });
  writeFileSync(part, program, { mode: 0o755, flag: "wx" });
  chmodSync(part, 0o755);
  renameSync(part, path);
  return path;
}
