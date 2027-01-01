import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { heardOut } from "../core/child.ts";
import { shellQuote } from "../core/output.ts";
import FITS from "./step-fits.py" with { type: "text" };
import { checkEnv, pythonOf } from "./step-check.ts";
import type { StepEngine } from "./step-engine.ts";
import { STEP_CHECK, VERSION } from "./step.ts";

/**
 * What this machine says of a kit that goes into the person's own engine (kit/step-engine.ts): whether the engine that their
 * Python has is one of those it was made for, and whether its kernel is at work in a process now. Both are only read. No
 * engine is imported, started or asked, and nothing of the kit runs.
 */
type Env = Record<string, string | undefined>;

/** `no_engine`: the Python of this shell has none by that name. `not_read`: nobody could look. */
export type FitWord = "fits" | "other_version" | "other_file" | "no_engine" | "not_read";
export interface Fit { word: FitWord; /** The version that was found, or null: none, or one that has not the shape of a version. */ version: string | null }

/** Asked of the person's own Python, by a small program of this CLI's own. */
export async function fitOf(e: Pick<StepEngine, "name" | "versions" | "files">, env: Env, timeoutMs = 20_000): Promise<Fit> {
  const python = pythonOf(env), none: Fit = { word: "not_read", version: null };
  if (!python) return none;
  try {
    const p = Bun.spawn([python, "-I", "-c", FITS], { env: checkEnv(env, ""), stdin: new Blob([JSON.stringify({ name: e.name, files: e.files.map(f => f.path) })]), stdout: "pipe", stderr: "ignore", windowsHide: true, signal: AbortSignal.timeout(timeoutMs) });
    const { text, code } = await heardOut(p), v = code === 0 && text.length < 1 << 16 ? JSON.parse(text) as { version?: unknown; files?: unknown } | null : null;
    if (typeof v !== "object" || v === null) return none;
    if (v.version === null) return { word: "no_engine", version: null };
    const version = typeof v.version === "string" && VERSION.test(v.version) ? v.version : null, sums = Array.isArray(v.files) ? v.files : [];
    if (version === null || !e.versions.includes(version)) return { word: "other_version", version };
    return { word: e.files.every((f, i) => sums[i] === f.sha256) ? "fits" : "other_file", version };
  } catch { return none; }
}
/** Whether it fits, where that is known: the CLI gives the word for no engine that the kernel would leave alone. */
export const refuses = (f: Fit): boolean => f.word === "other_version" || f.word === "other_file";
const madeFor = (e: Pick<StepEngine, "name" | "versions">): string => `${e.name} ${e.versions.join(" or ")}`;
export const fitWords = (e: Pick<StepEngine, "name" | "versions">, f: Fit): string => ({
  fits: `fits the ${e.name} ${f.version} of this Python`,
  other_version: `does not fit: this Python has ${f.version === null ? `another version of ${e.name}` : `${e.name} ${f.version}`}, and the kernel fits exactly ${madeFor(e)}`,
  other_file: `does not fit: a file of this ${e.name} ${f.version} is not the one that the kernel was made for`,
  no_engine: `the python3 of this shell has no ${e.name}. An engine in a container or in another environment was not looked at`,
  not_read: `no Python of this shell could be asked for its ${e.name}. An engine in a container was not looked at`,
}[f.word]);
/** The kit's own look, for inside a container: one word. `<image>` is the person's to fill in. */
export const lookInside = (dir: string): string => `docker run --rm -v ${shellQuote(`${dir}:/rightnow:ro`)} --entrypoint python3 <image> -I /rightnow/${STEP_CHECK} --fits`;

// ---- is the kernel at work?

/** `waiting`: a process was started with the word, and the kernel answered none of its calls yet. `not_known`: this user may not look into a process that could be the engine. */
export type InEngine = "on" | "on_in_part" | "waiting" | "off" | "not_known";
export interface AtWork { in_engine: InEngine; /** The processes that hold the kernel. */ processes: number[]; /** Those that were started with the word and do not hold it. */ waiting: number[]; held_by: number }

type Place = { dev: bigint; ino: bigint };
const placeOf = (path: string): Place | null => { try { const s = statSync(path, { bigint: true }); return { dev: s.dev, ino: s.ino }; } catch { return null; } };
const same = (a: Place | null, b: Place): boolean => a !== null && a.dev === b.dev && a.ino === b.ino;
/** A device as the maps of a process write it. */
const deviceOf = (dev: bigint): string => { const major = ((dev >> 8n) & 0xfffn) | ((dev >> 32n) & ~0xfffn), minor = (dev & 0xffn) | ((dev >> 12n) & ~0xffn); return `${major.toString(16).padStart(2, "0")}:${minor.toString(16).padStart(2, "0")}`; };
const MAPPED = /^[0-9a-f]+-[0-9a-f]+ \S+ [0-9a-f]+ ([0-9a-f]+:[0-9a-f]+) (\d+)\s+(\/.*)$/;
const denied = (e: unknown): boolean => ["EACCES", "EPERM"].includes((e as NodeJS.ErrnoException).code ?? "");

/** Whether that process was started with the kit on its path. That one variable is all that is taken from its surrounding, and none of it is kept. */
function hasWord(at: string, zip: string, place: Place): boolean {
  let b: Buffer;
  try { b = readFileSync(join(at, "environ")); } catch { return false; }
  const key = Buffer.from("PYTHONPATH="), from = b.subarray(0, key.length).equals(key) ? 0 : b.indexOf(Buffer.concat([Buffer.from([0]), key])) + 1;
  const end = b.indexOf(0, from), value = from === 0 && !b.subarray(0, key.length).equals(key) ? "" : b.toString("utf8", from + key.length, end < 0 ? b.length : end);
  b.fill(0);
  // The same file by its place on the disk, as that process sees it: in a container it has another path.
  return value.split(":").some(p => basename(p) === zip && same(placeOf(join(at, "root", p)), place));
}

/** Looked up in the system's own list of processes. A process is told by the place of the kit's files on the disk, so another kit is never taken for this one. */
export function atWork(dir: string, e: Pick<StepEngine, "name" | "zip" | "held_by">, proc = "/proc"): AtWork {
  const zip = placeOf(join(dir, e.zip)), built = join(dir, "step", "built"), out: AtWork = { in_engine: "not_known", processes: [], waiting: [], held_by: e.held_by };
  let files: Place[], pids: string[];
  try {
    files = readdirSync(built).flatMap(n => placeOf(join(built, n)) ?? []);
    pids = readdirSync(proc).filter(n => /^\d+$/.test(n)).sort((x, y) => Number(x) - Number(y));
  } catch { return out; }
  // A system can show each user their own processes alone. Then the first of all is missing, and nobody can say "off".
  let unseen = !pids.includes("1");
  for (const pid of pids) {
    const at = join(proc, pid);
    let maps: string;
    try { maps = readFileSync(join(at, "maps"), "utf8"); } catch (x) { if (denied(x)) unseen ||= couldBe(at, e.name); continue; }
    const holds = maps.split("\n").some(l => {
      const m = MAPPED.exec(l), f = m && files.find(f => f.ino.toString() === m[2]);
      // Some file systems name a device otherwise in that list than to everybody else. Then the file itself is asked.
      return !!f && (m[1] === deviceOf(f.dev) || same(placeOf(join(at, "root", m[3]!)), f));
    });
    if (holds) out.processes.push(Number(pid));
    else if (zip && hasWord(at, basename(e.zip), zip)) out.waiting.push(Number(pid));
  }
  out.in_engine = out.processes.length ? (out.processes.length < e.held_by ? "on_in_part" : "on") : out.waiting.length ? "waiting" : unseen ? "not_known" : "off";
  return out;
}
/** Another user's process that could be this engine: it names it, or it is a Python in a container. Both are for everybody to read. */
function couldBe(at: string, name: string): boolean {
  const read = (n: string): string => { try { return readFileSync(join(at, n), "latin1"); } catch { return ""; } };
  const words = read("cmdline"), first = basename(words.split("\0")[0] ?? "");
  return words.toLowerCase().includes(name.toLowerCase()) || (/^(?:python|pypy)/i.test(first) && /docker|containerd|kubepods|libpod|podman|crio|lxc/.test(read("cgroup")));
}

export const INSIDE_LOOK = 'docker exec <container> sh -c "grep -l step/built/ /proc/[0-9]*/maps"';
const numbers = (p: readonly number[]): string => `process${p.length === 1 ? "" : "es"} ${p.join(", ")}`;
export function atWorkWords(a: AtWork, name: string): string {
  switch (a.in_engine) {
    case "on": return `the kernel is at work in ${numbers(a.processes)}`;
    case "on_in_part": return `the kernel is at work in ${a.processes.length} of ${a.held_by} processes: ${a.processes.join(", ")}`;
    case "waiting": return `${numbers(a.waiting)} ${a.waiting.length === 1 ? "was" : "were"} started with the word, and the kernel has answered no call there yet. The first real request can change that`;
    case "off": return "no process here was started with the word";
    case "not_known": return `this user may not look into every process that could be ${name}. For an engine in a container: ${INSIDE_LOOK}`;
  }
}
