import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, openSync, readSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { Command, Param } from "../commands.ts";
import { hfLine } from "../core/packages.ts";
import { isRunPart, only, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { HF_FROM } from "../hf-line.ts";
import { homeFolder, outFile, pathArg, positional } from "../core/files.ts";
import { fitHint, fmt, shellQuote, type Io, type Result } from "../core/output.ts";
import { downloadCommand, PACK_WORKSPACE_PARAMS } from "../core/read-workspace.ts";
import { marks, rows } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { engineInstall, installableImage } from "./engine.ts";
import { homeText } from "./home.ts";
import { NOT_ASKED } from "./delivery.ts";
import { KIT_KEYS } from "./keys.ts";
import { openAnyKit, type LocalKit, type StepKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { NOTICES, programUrl, signedProgram, type NoProgram, type Program, type ProgramOptions } from "./pack-program.ts";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./pull.ts";
import { neededWords, PACKAGES } from "./step-check.ts";
import { modelLine, ownModel } from "./step-model.ts";
import { getSecond } from "./step-second.ts";
import { writeAll } from "./tar.ts";
import { BACK } from "./way-back.ts";

/**
 * `rightnow kit pack`: one file that carries a kit to a computer without internet. In it: the kit exactly as RightNow
 * signed it, this rightnow's own program for that computer, held to the release's signature, and one page that says what
 * else to bring and the one line that unpacks and checks it there. The run permissions come from the signed list and never
 * from this computer, so a kit that was pulled on Windows arrives whole. Nothing else of this computer goes in: no
 * sign-in, no key, no name, no time. The check there is the same as here and needs no network.
 */
const PAGE = "READ-ME-FIRST.txt", BLOCK = 512, CHUNK = 1 << 20;
type Env = Record<string, string | undefined>;
type Kit = LocalKit | StepKit;
export interface PackDeps { keys?: Readonly<Record<string, string>>; program?: Partial<ProgramOptions>; env?: Env; /** The kit of a run, for this command alone: `kit pull` into the folder that deploy uses. */ pull?(id: string, dir: string, io: Io): Promise<Result> }
export interface Bring { what: "engine" | "model" | "second_model" | "packages" | "libraries" | "program"; name: string; version?: string; revision?: string; line?: string; note?: string }

// ---- the file

/** One header of a plain tar, for a file or a folder of this user's alone. Owner 0 and no name: whoever unpacks it owns it. A name too long for the header goes before it, as every tar reads it. */
function header(name: string, bytes: number, mode: number, mtime: number, type = "0"): Buffer {
  const h = Buffer.alloc(BLOCK), put = (s: string, at: number, len: number) => h.write(s.slice(0, len), at, "latin1"), octal = (n: number, len: number) => `${n.toString(8).padStart(len - 1, "0")}\0`;
  const long = type !== "L" && Buffer.byteLength(name) > 100, before = long ? [header("././@LongLink", name.length + 1, 0, 0, "L"), padded(Buffer.from(`${name}\0`))] : [];
  put(name, 0, 100); put(octal(mode, 8), 100, 8); put(octal(0, 8), 108, 8); put(octal(0, 8), 116, 8); put(octal(bytes, 12), 124, 12); put(octal(mtime, 12), 136, 12);
  put(" ".repeat(8), 148, 8); put(type, 156, 1); put("ustar\0" + "00", 257, 8);
  put(`${h.reduce((n, b) => n + b, 0).toString(8).padStart(6, "0")}\0 `, 148, 8);
  return Buffer.concat([...before, h]);
}
const padded = (b: Buffer): Buffer => Buffer.concat([b, Buffer.alloc((BLOCK - (b.length % BLOCK)) % BLOCK)]);

/** One thing of the archive: bytes that are here, or a file of the kit that is held to its signed list once more as it is read. */
type Entry = { name: string; mode: number } & ({ bytes: Buffer } | { from: string; size: number; sha256: string });
const changed = (): CliError => new CliError("kit_changed", "A file of the kit changed while it was packed.", "refused", "Nothing was packed. Run rightnow kit check on the kit folder.");

function writeTar(to: string, folders: string[], entries: Entry[], mtime: number, signal?: AbortSignal): { bytes: number; sha256: string } {
  const out = openSync(to, "wx", 0o600), hash = createHash("sha256");
  let bytes = 0;
  const put = (b: Uint8Array): void => { hash.update(b); writeAll(out, b); bytes += b.length; };
  try {
    for (const f of folders) put(header(`${f}/`, 0, 0o700, mtime, "5"));
    for (const e of entries) {
      if (signal?.aborted) throw new CliError("call_cancelled", "Stopped before the file was whole.", "stopped", "Nothing was packed.", { retry: false });
      if ("bytes" in e) { put(header(e.name, e.bytes.length, e.mode, mtime)); put(padded(e.bytes)); continue; }
      put(header(e.name, e.size, e.mode, mtime));
      const fd = openSync(e.from, "r"), own = createHash("sha256"), part = Buffer.alloc(CHUNK);
      let left = e.size;
      try {
        while (left > 0) { const n = readSync(fd, part, 0, Math.min(left, CHUNK), null); if (n === 0) throw changed(); own.update(part.subarray(0, n)); put(part.subarray(0, n)); left -= n; }
      } finally { closeSync(fd); }
      if (own.digest("hex") !== e.sha256) throw changed();
      put(Buffer.alloc((BLOCK - (e.size % BLOCK)) % BLOCK));
    }
    put(Buffer.alloc(BLOCK * 2));
    fsyncSync(out);
  } finally { closeSync(out); }
  return { bytes, sha256: hash.digest("hex") };
}

// ---- what else that computer needs

const CPU: Readonly<Record<string, string>> = { x86_64: "x64", amd64: "x64", aarch64: "arm64", arm64: "arm64" };
/** The computer that a kit is for, as a release names it. A kit of the older form runs on Linux and does not say on which processor: `arch` does. */
export function targetOf(kit: Kit, arch: string | undefined): string {
  if (!("step" in kit)) return `linux-${arch ?? "x64"}`;
  const all = kit.step.systems.filter(x => CPU[x.arch]), fits = all.filter(x => arch === undefined || CPU[x.arch] === arch), s = fits.find(x => x.os === "linux") ?? fits[0];
  if (arch !== undefined && all.length > 0 && !s) throw usage(`This kit does not run on ${arch}: it is for ${[...new Set(all.map(x => CPU[x.arch]))].join(" and ")}.`, "Nothing was packed. Leave --arch out.");
  return s ? `${s.os === "macos" ? "darwin" : s.os}-${CPU[s.arch]}` : `linux-${arch ?? "x64"}`;
}

const pullImage = (image: string): Pick<Bring, "line" | "note"> => ({ line: `docker pull ${image}`, note: "Then docker save puts it into a file, and docker load reads that there." });
/** The engine's own wheels, brought as files: a line that installs would do so on this computer. */
const wheels = (o: { engine: string; engine_version: string }, line: string): Pick<Bring, "line" | "note"> => ({ line: `${line.replace(/^pip install /, "python3 -m pip download ")} -d ENGINE`,
  note: `Run it with internet, on the same system and the same Python version as there. There, install ${o.engine}==${o.engine_version} by pip with --no-index --find-links ENGINE.` });
const HF = (repo: string, revision: string | null, to: string): string => `${hfLine(repo, revision)} --local-dir ${to}`;
const OWN: Bring = { what: "model", name: "your own model", note: "The folder of your own model, in the version that the run was given." };
/** What is not in the file, as the kit names it: the engine or the library at its version, the model at its revision, and the packages beside it. `list`: where the kit's list of packages lies for whoever reads this. */
export function bringOf(kit: Kit, list: string): Bring[] {
  const o = kit.manifest.order;
  if (!("step" in kit)) {
    const m = kit.uk.model, get = engineInstall(kit.manifest.order as LocalKit["manifest"]["order"], kit.engine)?.[0];
    return [{ what: "engine", name: o.engine, version: o.engine_version, ...(get?.startsWith("docker pull ") ? pullImage(get.slice(12)) : get && wheels(o, get)) },
      ...(kit.uk.private_model ? [OWN] : m ? [{ what: "model" as const, name: m.repo, ...(m.revision && { revision: m.revision }), line: HF(m.repo, m.revision ?? null, "MODEL_DIR"), note: HF_FROM }] : [])];
  }
  const s = kit.step, listed = kit.manifest.files.some(f => f.path === PACKAGES);
  return [
    { what: "engine", name: s.runtime.name, version: s.runtime.version, ...(installableImage(s.runtime.image) && pullImage(s.runtime.image)) },
    ...(listed ? [{ what: "packages" as const, name: PACKAGES, line: `python3 -m pip download --no-deps --require-hashes --only-binary :all: -d PACKAGES -r ${list}`, note: "Run it with internet, on the same system and the same Python version as there, and outside the kit's folder. There, add --no-index --find-links PACKAGES to the pip line of kit check." }]
      : s.runtime.packages.length > 0 ? [{ what: "packages" as const, name: neededWords(kit) }] : []),
    ownModel(s.model) ? OWN : { what: "model", name: s.model.repo, revision: s.model.revision, line: `${modelLine(s.model)} --local-dir MODEL_DIR`, note: HF_FROM },
    ...(s.second ? [{ what: "second_model" as const, name: s.second.repo, revision: s.second.revision, line: getSecond(s.second), note: `For the check there, given once with --second.${ownModel(s.model) ? ` ${HF_FROM}` : ""}` }] : []),
    ...(s.needs.length > 0 ? [{ what: "libraries" as const, name: s.needs.join(", ") }] : []),
  ];
}
const WHAT: Record<Bring["what"], string> = { engine: "engine", model: "model", second_model: "second model", packages: "packages", libraries: "libraries", program: "rightnow" };
const bringRows = (all: Bring[]): [string, string][] => all.flatMap(b => [[WHAT[b.what], [b.name, b.version, b.revision && `at ${b.revision}`].filter(Boolean).join(" ")] as [string, string], ...(b.line ? [["", b.line] as [string, string]] : []), ...(b.note ? fitHint(b.note, 62).split("\n").map((l): [string, string] => ["", l]) : [])]);

const NO: Record<NoProgram, string> = {
  not_reached: "It could not be fetched from here.", not_released: "No release holds this version for that computer.",
  not_as_signed: "What came was not as RightNow signed it, so it was left out.", too_slow: "It did not arrive in time.",
};
/** The program that is not in the file, and how it is brought. */
const programBring = (target: string, why: NoProgram): Bring => ({ what: "program", name: `the rightnow program for ${target}`, ...(why === "not_released" ? { note: `${NO[why]} Bring another version that runs there.` }
  : { version: VERSION, line: programUrl(`rightnow-${target}${target.startsWith("windows") ? ".exe" : ""}`), note: `${NO[why]} Run the same command where that address can be reached, and it is in the file.` }) });

/** The page in the file, for whoever stands at that computer. */
function page(kit: Kit, target: string, program: Program | null, there: There, bring: Bring[]): string {
  const m = kit.manifest, o = m.order;
  return ["A RightNow kit for a computer without internet", `Kit ${m.kit_id} of run ${m.run_id}`, `Made for ${o.gpu_count}x ${o.gpu_name} with ${o.engine} ${o.engine_version}`, "",
    // The program that checks the kit came in the same file. So the file itself is held first, to a number that came another way.
    "1. Before anything in this file runs there, compare the file's sha256 with the", "   number that was shown when it was packed. Bring that number by another way,", "   for this page came in the same file:", `   ${there.sha256_line}`,
    "   Go on only when both are the same.", "",
    "2. Only then unpack it there and check it. This needs no network and no sign-in:", `   ${there.unpack_line}`,
    "   It holds every file to RightNow's signature. Go on only when it says so.", "",
    "3. Bring these too. They are not in this file:", ...rows(bringRows(bring)).map(l => `   ${l}`), "",
    ...(there.then_line ? ["4. Then, with the GPUs free for the check:", `   ${there.then_line}`, "   It names each next step, and it starts no server by itself.", ""] : []),
    !("step" in kit) || kit.step.serve ? BACK.server : kit.step.engine ? BACK.engine : BACK.call, "",
    ...(program ? [`The rightnow program beside this page is version ${VERSION} for ${target}.`, `Its sha256 stands in SHA256SUMS beside ${program.name}.`, "SHA256SUMS.sig is RightNow's signature on that list."] : []),
    ...(m.files.some(f => f.path === "README.md") ? ["The page of the kit itself is README.md in its folder."] : [])].join("\n").trimEnd() + "\n";
}

interface There { sha256_line: string; unpack_line: string; then_line: string | null }
function thereLines(kit: Kit, top: string, tar: string, target: string, program: boolean): There {
  const windows = target.startsWith("windows"), own = program ? (windows ? `.\\${top}\\rightnow.exe` : `./${top}/rightnow`) : "rightnow", at = windows ? `.\\${top}` : `./${top}`;
  return { sha256_line: windows ? `certutil -hashfile ${tar} SHA256` : `${target.startsWith("darwin") ? "shasum -a 256" : "sha256sum"} ${tar}`, unpack_line: `tar -xf ${tar} ${windows ? ";" : "&&"} ${own} kit check ${at}`, then_line: target.startsWith("linux") ? `${own} deploy ${kit.manifest.run_id} --dir ${at} --model MODEL_DIR --no-send` : null };
}

// ---- the command

/** The file's name as the shell there takes it: tar reads a lone dash as its input, and what stands before a colon as another computer. */
const tarWord = (tar: string): string => shellQuote(/^-|:/.test(tar) ? `./${tar}` : tar);

/** A folder is packed as it lies here, and RightNow is not asked about it. A run's kit is pulled again first. */
const isFolder = (named: string): boolean => existsSync(resolve(pathArg(named))) || !ID.test(named);
/** The kit that was named: a folder as every kit command takes it, or the kit of a run, which is downloaded first. */
async function kitOf(named: string, io: Io, d: PackDeps): Promise<Kit> {
  const keys = d.keys ?? KIT_KEYS;
  if (isFolder(named)) return (o => o.step ?? o.kit)(await openAnyKit(named, keys));
  const pulled = (await (d.pull ?? (await import("./deploy.ts")).pullWithCommand)(named, join(homeFolder(), "rightnow", named), io)).data as { kit_dir?: unknown };
  if (typeof pulled.kit_dir !== "string") throw new CliError("kit_not_found", "The kit of that run is not on this computer.", "not_found", "Nothing was packed.");
  return (o => o.step ?? o.kit)(await openAnyKit(pulled.kit_dir, keys));
}

export async function packKit(o: { named: string; out?: string; arch?: string; io: Io }, d: PackDeps = {}): Promise<Result> {
  const began = Date.now(), { io } = o, local = isFolder(o.named), kit = await kitOf(o.named, io, d), m = kit.manifest, top = `rightnow-kit-${m.kit_id.replace(/^kit_/, "").slice(0, 8)}`;
  // The folder that a host started its server in is no place to put a file by chance, so over MCP it lies beside the kit.
  const out = outFile(pathArg(o.out ?? (io.entry === "mcp" ? join(dirname(kit.dir), `${top}.tar`) : `${top}.tar`))), tar = basename(out), taken = () => new CliError("exists", `${tar} already exists.`, "refused", "Nothing was packed. Name another file with --out, or move that one away.");
  if (existsSync(out)) throw taken();
  const target = targetOf(kit, o.arch);
  if (!io.json) io.err(`Fetching the rightnow program for ${target}, about 85 MB, held to its signature.`);
  // Over MCP a call ends by itself after some seconds: then the kit is packed without the program, and that is said.
  const got = await signedProgram(target, { signal: io.signal, withinMs: Math.max(1_000, ((io.waitCapS ?? 910) - 10) * 1000 - (Date.now() - began)), ...d.program }), program = typeof got === "string" ? null : got;
  const there = thereLines(kit, top, tarWord(tar), target, program !== null), folder = `${top}/kit-${m.kit_id}`;
  const bringTo = (list: string) => [...(typeof got === "string" ? [programBring(target, got)] : []), ...bringOf(kit, list)], bring = bringTo(shellQuote(join(kit.dir, PACKAGES)));
  // The page is read elsewhere, so no place of this computer stands in it.
  const folders = new Set([top, folder]), mtime = Math.floor(Date.parse(m.created_utc) / 1000) || 0, text = (s: string) => Buffer.from(s, "utf8");
  for (const f of m.files) for (let i = f.path.indexOf("/"); i !== -1; i = f.path.indexOf("/", i + 1)) folders.add(`${folder}/${f.path.slice(0, i)}`);
  // The two files that hold the signature are read as they were when the kit was opened, or the kit there would not open.
  const signed = [MANIFEST_FILE, SIGNATURE_FILE].map((name): Entry => ({ name: `${folder}/${name}`, mode: 0o600, bytes: readWhole(join(kit.dir, name)) }));
  if (createHash("sha256").update((signed[0] as { bytes: Buffer }).bytes).digest("hex") !== kit.manifest_sha256) throw changed();
  const entries: Entry[] = [
    { name: `${top}/${PAGE}`, mode: 0o600, bytes: text(page(kit, target, program, there, bringTo(`./${folder}/${PACKAGES}`))) },
    ...(program ? [{ name: `${top}/rightnow${target.startsWith("windows") ? ".exe" : ""}`, mode: 0o700, bytes: program.bytes }, { name: `${top}/SHA256SUMS`, mode: 0o600, bytes: program.sums }, { name: `${top}/SHA256SUMS.sig`, mode: 0o600, bytes: program.signature }, { name: `${top}/${NOTICES}`, mode: 0o600, bytes: program.notices }] : []),
    { name: `${top}/rightnow-kit.json`, mode: 0o600, bytes: text(homeText(m.run_id, `kit-${m.kit_id}`, m.created_utc)) },
    ...signed, ...m.files.map((f): Entry => ({ name: `${folder}/${f.path}`, mode: f.executable ? 0o700 : 0o600, from: join(kit.dir, f.path), size: f.bytes, sha256: f.sha256 })),
  ];
  const part = join(resolve(out, ".."), `.${tar}.${process.pid}.part`);
  let made: { bytes: number; sha256: string };
  try {
    rmSync(part, { force: true });
    made = writeTar(part, [...folders], entries, mtime, io.signal);
    if (existsSync(out)) throw taken();
    renameSync(part, out);
  } finally { rmSync(part, { force: true }); }
  return {
    command: "kit pack",
    data: { out, bytes: made.bytes, sha256: made.sha256, kit_dir: kit.dir, run_id: m.run_id, kit_id: m.kit_id, files: m.files.length, for: target, program: program ? { included: true, version: VERSION } : { included: false, version: VERSION, why: got }, bring, ...there,
      next_step: `Carry ${tar} to the computer with the GPUs, and its sha256 ${made.sha256} by another way. There run ${there.sha256_line} first and compare the two. Only when both are the same: ${there.unpack_line}`, ...(local && { not_asked: NOT_ASKED }) },
    text: [`${marks().done} Packed: ${out} (${size(made.bytes)})`,
      ...rows([["in it", `the kit, all ${fmt(m.files.length)} files as RightNow signed them`], ["", program ? `rightnow ${VERSION} for ${target}, held to its release's signature` : `not the rightnow program for ${target}: see below`], ["", `${PAGE}, which says all of this`], ["sha256", made.sha256]]),
      "Your sign-in, your keys and the name of this computer are not in it.",
      ...(local ? [NOT_ASKED] : []),
      "On the computer with the GPUs, first compare the file's sha256 with the one above.", "Bring that number by another way, and go on only when both are the same:", `  ${there.sha256_line}`,
      "Only then this unpacks and checks it, with no network:", `  ${there.unpack_line}`,
      "Bring these too. They are not in the file:", ...rows(bringRows(bring))].join("\n"),
  };
}
const size = (n: number): string => n < 1e6 ? `${fmt(Math.ceil(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`;
function readWhole(path: string): Buffer {
  const fd = openSync(path, "r"), parts: Buffer[] = [];
  try { for (;;) { const b = Buffer.alloc(CHUNK), n = readSync(fd, b, 0, CHUNK, null); if (n === 0) return Buffer.concat(parts); parts.push(b.subarray(0, n)); } } finally { closeSync(fd); }
}

const ARCH = ["x64", "arm64"] as const;
const OUT: Param = { name: "out", type: "string", description: "Output file, default rightnow-kit-ID.tar here. Never replaces an existing file." };
export function kitPackCommand(d: PackDeps = {}): Command {
  return {
    words: ["kit", "pack"],
    summary: "Pack a signed kit for offline use. A run ID downloads the kit first. The archive includes instructions to unpack, check and bring the engine and model. It preserves run permissions even on Windows. No sign-in, key or computer name goes in. Fetch the CLI from releases.rightnowai.co and verify its signature. If unavailable, pack without it and explain how to bring it.",
    params: [
      { name: "kit", type: "string", positional: true, required: true, description: "The run id, or the kit folder or kit home that rightnow kit pull made." },
      OUT,
      { name: "arch", type: "string", enum: [...ARCH], description: "The processor of that computer, where the kit does not name it (default x64)." },
      ...PACK_WORKSPACE_PARAMS!,
    ],
    readOnly: false,
    run: downloadCommand(async (p: Parsed, io: Io): Promise<Result> => {
      only(p, ["out", "arch", "workspace", "workspace-id"]);
      const arch = str(p, "arch");
      if (arch !== undefined && !(ARCH as readonly string[]).includes(arch)) throw usage("--arch takes x64 or arm64.");
      const typed = positional(p, 2, "run id or kit folder");
      // A folder of that name is the folder.
      const named = isRunPart(typed) && !existsSync(resolve(pathArg(typed))) ? await (await import("../remote.ts")).wholeRunId(typed, io, true) : typed;
      return packKit({ named, out: str(p, "out"), arch, io }, d);
    }, 2),
  };
}
