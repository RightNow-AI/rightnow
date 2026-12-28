/**
 * What a framework's publisher really gave out, for the list of builds that a run can be compiled for (src/own/runtimes.json).
 * One wheel at a time is fetched, held to the sha256 of the publisher's own index, and each compiled library in it to the
 * wheel's own list. Of that list the digest is written that src/own/publisher.ts compares a computer with. No digest here
 * is typed by hand.
 *
 *   bun --no-env-file scripts/publisher-builds.ts --index https://PLACE/PACKAGE/ --id PACKAGE --build VERSION [--system TAG]
 *   bun --no-env-file scripts/publisher-builds.ts            every wheel of the list, read again
 *
 * The first one finds the wheels of a build on the publisher's index page and lays them beside it in the list. One page can
 * hold several builds under one number, a build for each system: --system takes those alone whose name has that system's
 * word where a wheel's name says its system, like macosx. The second
 * one ends with an error where a digest of the list is not what its wheel has.
 */
import { createHash } from "node:crypto";
import { closeSync, createReadStream, fstatSync, mkdirSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { createInflateRaw, inflateRawSync } from "node:zlib";
import { fetchFile, placeOf } from "../src/own/fetch.ts";
import { librariesOf, librariesSha, LIBRARY } from "../src/own/publisher.ts";
import { runtimeRowsOf, type RuntimeRow, type Wheel } from "../src/own/runtime.ts";

const root = join(import.meta.dir, ".."), LIST = join(root, "src/own/runtimes.json");

interface Entry { name: string; stored: boolean; packed: number; bytes: number; at: number }
/** The names in a wheel, from the list at its end. A wheel over 4 GB has another form and is refused. */
function entriesOf(fd: number): readonly Entry[] {
  const size = fstatSync(fd).size, tail = Buffer.alloc(Math.min(size, 65_557));
  readSync(fd, tail, 0, tail.length, size - tail.length);
  let end = tail.length - 22;
  while (end >= 0 && tail.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("this wheel has no list at its end");
  const count = tail.readUInt16LE(end + 10), list = Buffer.alloc(tail.readUInt32LE(end + 12)), out: Entry[] = [];
  readSync(fd, list, 0, list.length, tail.readUInt32LE(end + 16));
  for (let i = 0, at = 0; i < count; i++) {
    if (list.readUInt32LE(at) !== 0x02014b50) throw new Error("the list of this wheel does not read");
    const method = list.readUInt16LE(at + 10), names = list.readUInt16LE(at + 28), next = at + 46 + names + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
    const one = { name: list.toString("utf8", at + 46, at + 46 + names), stored: method === 0, packed: list.readUInt32LE(at + 20), bytes: list.readUInt32LE(at + 24), at: list.readUInt32LE(at + 42) };
    if ((method !== 0 && method !== 8) || [one.packed, one.bytes, one.at].includes(0xffff_ffff)) throw new Error(`${one.name} is packed in a way that this script does not read`);
    out.push(one);
    at = next;
  }
  return out;
}
const startOf = (fd: number, e: Entry): number => {
  const head = Buffer.alloc(30);
  readSync(fd, head, 0, 30, e.at);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error(`${e.name} is not where the list says`);
  return e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
};
const textOf = (fd: number, e: Entry): string => {
  const b = Buffer.alloc(e.packed);
  readSync(fd, b, 0, b.length, startOf(fd, e));
  return (e.stored ? b : inflateRawSync(b)).toString("utf8");
};

/** The digest of the compiled libraries that this wheel gives out, each of them read whole and held to the wheel's own list. */
export async function librariesIn(wheel: string, id: string, build: string): Promise<string> {
  const fd = openSync(wheel, "r");
  try {
    const entries = entriesOf(fd), own = id.replaceAll("-", "_"), records = entries.filter(e => /^[^/]+\.dist-info\/RECORD$/.test(e.name)), version = entries.find(e => e.name === `${own}/version.py`);
    const said = version && /^__version__[^=\n]*= *(['"])([^'"\n]+)\1 *$/m.exec(textOf(fd, version))?.[2];
    if (said !== build) throw new Error(`this wheel says ${said ?? "no version"} and not ${build}`);
    const libraries = records.length === 1 ? librariesOf(textOf(fd, records[0]!)) : null, packed = entries.filter(e => LIBRARY.test(e.name));
    if (!libraries?.length) throw new Error("the list of this wheel names no compiled library, or one without a sha256");
    if (packed.map(e => e.name).sort().join("\n") !== libraries.map(l => l.path).sort().join("\n")) throw new Error("this wheel holds other libraries than its own list names");
    for (const e of packed) {
      const sum = createHash("sha256"), from = startOf(fd, e), part = createReadStream(wheel, { start: from, end: from + e.packed - 1 });
      await (e.stored ? pipeline(part, sum) : pipeline(part, createInflateRaw(), sum));
      if (sum.digest("hex") !== libraries.find(l => l.path === e.name)!.sha256) throw new Error(`${e.name} is not what the list of its own wheel says`);
    }
    return librariesSha(libraries);
  } finally { closeSync(fd); }
}

const wheelName = (url: string): string => decodeURIComponent(basename(new URL(url).pathname));
const onSystem = (name: string, system: string): boolean => name.split("-").at(-1)!.startsWith(system);

/** The wheels of one build on the publisher's index page, each with the sha256 that stands there. */
export function wheelsOn(page: string, index: string, id: string, build: string, system = ""): readonly Omit<Wheel, "libraries">[] {
  const out: Omit<Wheel, "libraries">[] = [], start = `${id.replaceAll("-", "_")}-${build}-`;
  for (const m of page.matchAll(/href="([^"#]+)#sha256=([0-9a-f]{64})"/g)) {
    const url = new URL(m[1]!, index).href, name = wheelName(url);
    if (name.startsWith(start) && name.endsWith(".whl") && onSystem(name, system)) out.push({ build, url, sha256: m[2]! });
  }
  return out.sort((a, b) => a.url < b.url ? -1 : 1);
}
/** Replace exactly the part of the list requested from the index, even when several systems share a build. */
export function replaceWheels(kept: readonly Wheel[], fresh: readonly Wheel[], build: string, system = ""): Wheel[] {
  return [...kept.filter(w => w.build !== build || !onSystem(wheelName(w.url), system)), ...fresh];
}
/** The list as it lies in the repository: one line for each wheel. */
export const listText = (list: readonly RuntimeRow[]): string => `[\n${list.map(l => l.off ? `  ${JSON.stringify(l)}` :
  `  { "id": ${JSON.stringify(l.id)}, "builds": ${JSON.stringify(l.builds)}${l.makers ? `, "makers": ${JSON.stringify(l.makers)}` : ""}${l.wheels ? `, "wheels": [\n${l.wheels.map(w => `    ${JSON.stringify(w)}`).join(",\n")}\n  ]` : ""} }`).join(",\n")}\n]\n`;

async function read(w: Omit<Wheel, "libraries">, id: string): Promise<Wheel> {
  const own = join(root, "tmp/publisher-builds", w.sha256.slice(0, 16)), to = join(own, "one.whl");
  rmSync(own, { recursive: true, force: true });
  mkdirSync(own, { recursive: true });
  try {
    if (placeOf(w.url) === null) throw new Error(`${w.url} is no place that rightnow fetches from`);
    const head = await fetch(w.url, { method: "HEAD", signal: AbortSignal.timeout(60_000) }), bytes = Number(head.headers.get("content-length"));
    if (!head.ok || !Number.isSafeInteger(bytes) || bytes < 1) throw new Error(`${w.url} answered ${head.status} and no size`);
    await fetchFile({ url: w.url, bytes, sha256: w.sha256 }, to);
    return { build: w.build, url: w.url, sha256: w.sha256, libraries: await librariesIn(to, id, w.build) };
  } finally { rmSync(own, { recursive: true, force: true }); }
}

if (import.meta.main) {
  const { index, id, build, system } = parseArgs({ options: { index: { type: "string" }, id: { type: "string" }, build: { type: "string" }, system: { type: "string" } } }).values;
  const list = JSON.parse(readFileSync(LIST, "utf8")) as RuntimeRow[], named = [index, id, build].filter(v => v !== undefined).length;
  if ((named !== 0 && named !== 3) || (system !== undefined && named === 0)) throw new Error("--index, --id and --build go together");
  const one = list.find(l => !l.off && l.id === id);
  if (index !== undefined && (!one || !one.builds.includes(build!))) throw new Error(`${id} ${build} is not on the list. A new build goes onto RightNow's one public list first, then onto this one.`);
  const page = index === undefined ? "" : await (await fetch(index, { signal: AbortSignal.timeout(60_000) })).text(), found = index === undefined ? [] : wheelsOn(page, index, id!, build!, system);
  if (index !== undefined && found.length === 0) throw new Error(`${index} names no wheel of ${id} ${build}`);
  const other: string[] = [], next: RuntimeRow[] = [];
  for (const l of list) {
    if (l.off) { next.push(l); continue; }
    const kept = l.wheels ?? [], fresh: Wheel[] = [];
    for (const w of index === undefined ? kept : l === one ? found : []) {
      const now = await read(w, l.id), was = kept.find(k => k.url === w.url);
      if (index === undefined && was!.libraries !== now.libraries) other.push(now.url);
      console.log(`${now.libraries.slice(0, 16)} ${decodeURIComponent(basename(now.url))}`);
      fresh.push(now);
    }
    const wheels = index === undefined ? fresh : l === one ? replaceWheels(kept, fresh, build!, system) : kept;
    next.push({ id: l.id, builds: l.builds, ...(l.makers && { makers: l.makers }), ...(wheels.length > 0 && { wheels }) });
  }
  if (other.length > 0) { console.error(`Other libraries than the list says:\n${other.join("\n")}`); process.exit(1); }
  if (JSON.stringify(runtimeRowsOf(next)) !== JSON.stringify(next)) throw new Error("the list would not be in its form");
  if (index !== undefined) writeFileSync(LIST, listText(next));
}
