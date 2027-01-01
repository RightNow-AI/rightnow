import { readFileSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import LACKS from "./step-lacks.py" with { type: "text" };
import { heardOut } from "../core/child.ts";
import { shellQuote } from "../core/output.ts";
import { programOf } from "../own/road.ts";
import type { StepKit } from "./local.ts";
import { checkEnv, inNewEnv, intoActive, neededWords, kitPython, NO_ENSUREPIP, packageLines, PACKAGES, pipInstall, pythonOf, type StepAnswer } from "./step-check.ts";

/**
 * What the person's Python lacks for a kit, and the one line that mends it. A kit's check that ends at a missing package
 * can say no more than that it failed, and the name stands in its log alone. A log is text from outside, so no name is
 * ever taken from there. It comes from two places: from the check's own answer, in a closed form, and where that names
 * none, from this look. It holds the kit's signed list, and what the packages on it require by their papers, beside what
 * the same Python has by its papers. Nothing is imported, no line of the kit runs, and nothing found here is ever sent.
 */
type Env = Record<string, string | undefined>;
type Marks = Record<string, string>;
export interface Papers { marks: Marks; /** The plain names of what lies in the user's own folder alone. A kit's programs have a home of their own, so for them it is not there. */ user_only?: string[]; /** Null: this Python has none by that name. `needs`: a requirement as it is written, and whether it is there. */ found: Record<string, { version: string | null; needs: [string, boolean][] } | null> }
/**
 * `needed_by`: a package of the kit's list that asks for it, where the papers show one. `imported`: only the check's own
 * answer names it. What a program imports often has another name than the package that brings it, and the index can hold a
 * stranger's package under it, so it stands in no line for an install.
 */
export interface Lacked { name: string; needed_by: string | null; imported?: true }
/** `says`: what is missing and the step that mends it. `install`: its lines, for a program. `imported`: those of `missing` that are no package's name. `framework`: another one than the kit's stands there. `here` is its version, null where its papers have none in the form of one. */
export interface Mend { missing: string[]; imported: string[]; install: string[]; says: string; framework?: { name: string; needed: string; here: string | null } }

const MOST = 8, plain = (name: string): string => name.replace(/[-_.]+/g, "-").toLowerCase();

// ---- whether a requirement counts on this Python

const TOKEN = /\s*(?:(\(|\)|===|==|!=|<=|>=|~=|<|>)|"([^"]*)"|'([^']*)'|(not\s+in|[a-z_][a-z_.]*))/y;
type Token = { op: string } | { text: string } | { word: string };
const NUMBERS = /^\d+(?:\.\d+)*$/;
const order = (a: string, b: string): number => { const [x, y] = [a, b].map(v => v.split(".").map(Number)) as [number[], number[]]; for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d !== 0) return d; } return 0; };
function compared(name: string, a: string, op: string, b: string): boolean | null {
  // No extra was asked for, so none of a list is meant.
  if (name === "extra" && / ?in$/.test(op)) return op === "not in";
  if (op === "in") return b.includes(a);
  if (op === "not in") return !b.includes(a);
  if (/version/.test(name)) {
    if (!NUMBERS.test(a) || !NUMBERS.test(b)) return null;
    const d = order(a, b);
    return op === "==" ? d === 0 : op === "!=" ? d !== 0 : op === "<" ? d < 0 : op === "<=" ? d <= 0 : op === ">" ? d > 0 : op === ">=" ? d >= 0 : null;
  }
  return op === "==" ? a === b : op === "!=" ? a !== b : null;
}
/** A marker as the packaging papers write it, on this Python, with no extra asked for. Null: it says something that is not read here. */
export function counts(marker: string, marks: Marks): boolean | null {
  const all: Token[] = [];
  for (TOKEN.lastIndex = 0; marker.slice(TOKEN.lastIndex).trim() !== "";) {
    const m = TOKEN.exec(marker);
    if (m === null || all.length > 200) return null;
    all.push(m[1] !== undefined ? { op: m[1] } : m[4] !== undefined ? (/^(?:in|and|or|not\s+in)$/.test(m[4]) ? { op: m[4].replace(/\s+/g, " ") } : { word: m[4] }) : { text: m[2] ?? m[3] ?? "" });
  }
  let at = 0;
  const op = (...of: string[]): string | null => { const t = all[at]; if (t === undefined || !("op" in t) || !of.includes(t.op)) return null; at++; return t.op; };
  const value = (): { name: string; is: string | null } => {
    const t = all[at++];
    if (t === undefined || "op" in t) throw new Error("not a value");
    return "text" in t ? { name: "", is: t.text } : { name: t.word, is: t.word === "extra" ? "" : marks[t.word] ?? null };
  };
  const one = (): boolean | null => {
    if (op("(")) { const v = either(); if (!op(")")) throw new Error("not closed"); return v; }
    const a = value(), by = op("==", "!=", "<", "<=", ">", ">=", "~=", "===", "in", "not in"), b = value();
    if (by === null) throw new Error("no comparison");
    return a.is === null || b.is === null ? null : compared(a.name || b.name, a.is, by, b.is);
  };
  const both = (): boolean | null => { let v = one(); while (op("and")) { const w = one(); v = v === false || w === false ? false : v === null || w === null ? null : true; } return v; };
  const either = (): boolean | null => { let v = both(); while (op("or")) { const w = both(); v = v === true || w === true ? true : v === null || w === null ? null : false; } return v; };
  try { const v = either(); return at === all.length ? v : null; } catch { return null; }
}
const NEED = /^\s*([A-Za-z0-9][A-Za-z0-9._-]{0,63})(?![A-Za-z0-9._-])([^;]*)(?:;(.*))?$/;
/**
 * The name of a requirement that counts here, or null. One that points at an address of its own is none of ours to name:
 * a package of that name on the index can be another one.
 */
export function needOf(line: string, marks: Marks): string | null {
  const m = line.length > 1000 ? null : NEED.exec(line);
  return m === null || m[2]!.includes("@") || (m[3] !== undefined && counts(m[3], marks) !== true) ? null : m[1]!;
}

// ---- what is there

/** The names on the kit's own list, the framework first: what its manifest names, and what its signed package list holds. */
export function listedNames(kit: Pick<StepKit, "dir" | "step" | "manifest">): string[] {
  const { runtime } = kit.step, names = [runtime.name, ...runtime.packages.map(p => p.name)];
  if (kit.manifest.files.some(f => f.path === PACKAGES)) try {
    for (const l of readFileSync(join(kit.dir, PACKAGES), "utf8").split("\n")) { const m = /^([A-Za-z0-9][A-Za-z0-9._-]{0,63})\s*==/.exec(l); if (m) names.push(m[1]!); }
  } catch { /* Then what the manifest names is the list. */ }
  return [...new Map(names.reverse().map(n => [plain(n), n])).values()].reverse().slice(0, 1000);
}
/** What the Python that runs the check says of these packages, or null where nobody could look. */
export async function papersOf(names: string[], env: Env, places: string[] = [], timeoutMs = 20_000, python = pythonOf(env)): Promise<Papers | null> {
  if (python === null) return null;
  try {
    const p = Bun.spawn([python, "-I", "-B", "-c", LACKS], { env: checkEnv(env, ""), stdin: new Blob([JSON.stringify({ names, places })]), stdout: "pipe", stderr: "ignore", windowsHide: true, signal: AbortSignal.timeout(timeoutMs) });
    const { text, code } = await heardOut(p), v = code === 0 && text.length < 1 << 23 ? JSON.parse(text) as Partial<Papers> | null : null;
    if (!v?.found || !v.marks || names.some(n => !Object.hasOwn(v.found!, n))) return null;
    return { marks: v.marks, found: v.found, ...(Array.isArray(v.user_only) && { user_only: v.user_only.filter(n => typeof n === "string") }) };
  } catch { return null; }
}
/** What the packages on the kit's list ask for by their papers, there or not, and never cut. The framework's own askings come last. */
const askedOf = (listed: string[], papers: Papers): { name: string; by: string; there: boolean }[] => [...listed.slice(1), ...listed.slice(0, 1)]
  .flatMap(by => (papers.found[by]?.needs ?? []).flatMap(([line, there]) => { const name = needOf(line, papers.marks); return name === null ? [] : [{ name, by, there }]; }));
/** What is missing: of the kit's own list, and what a package on that list asks for. */
export function lackedOf(listed: string[], papers: Papers): Lacked[] {
  const out = new Map<string, Lacked>(), own = new Set(listed.map(plain));
  for (const name of listed) if (papers.found[name] === null) out.set(plain(name), { name, needed_by: null });
  for (const { name, by, there } of askedOf(listed, papers)) if (!there && !own.has(plain(name)) && !out.has(plain(name))) out.set(plain(name), { name, needed_by: by });
  return [...out.values()].slice(0, MOST);
}

/** What the kit needs and what lies in the user's own folder alone. */
export function inUserOnly(listed: string[], papers: Papers | null): Lacked[] {
  if (papers === null) return [];
  const only = new Set(papers.user_only ?? []), out = new Map<string, Lacked>();
  for (const l of [...listed.map(name => ({ name, needed_by: null })), ...askedOf(listed, papers).map(({ name, by }) => ({ name, needed_by: by }))]) if (only.has(plain(l.name)) && !out.has(plain(l.name))) out.set(plain(l.name), l);
  return [...out.values()];
}

// ---- how it is said

/** The version as pip takes it: what stands after a plus names one build, and no index holds it. */
const PUBLIC = /^[0-9][0-9A-Za-z.]{0,39}(?=\+|$)/;
const listWords = (names: string[]): string => names.join(", ").replace(/, (?=[^,]*$)/, " and ");
const lackWords = (all: Lacked[]): string => all.length === 1 ? `${all[0]!.name}${all[0]!.needed_by === null ? "" : `, which ${all[0]!.needed_by} needs`}`
  : listWords(all.map(l => `${l.name}${l.needed_by === null ? "" : ` (${l.needed_by} needs it)`}`));
/** The step for what only the check names. It never calls such a name a package's. `alone`: the sentence before names nothing else. */
const importWords = (names: string[], alone: boolean): string => names.length === 1
  ? `${alone ? "That" : names[0]} is the name the check imports, and its package can have another name.\nInstall the package that provides it there`
  : `${alone ? "Those" : listWords(names)} are names the check imports, and their packages can have other names.\nInstall the packages that provide them there`;
const userWords = (all: Lacked[]): string => `${listWords([...all.slice(0, MOST).map(l => l.name), ...(all.length > MOST ? [`${all.length - MOST} more`] : [])])} ${all.length === 1 ? "lies" : "lie"} only in your own user folder,\nwhere a kit's programs do not look.`;
/**
 * Of a package that the kit's own list does not name: its line builds nothing from source, as the kit's own lines
 * (kit/step-check.ts, packageLines), and says that no digest of the kit's stands against what comes.
 */
const BUILT_ONLY = "--only-binary :all:", NOT_BUILT = "Nothing is built from source, since that would run a package's own code.\n";
/**
 * The framework itself, by the kit's own papers alone: its name, its version, and the index that this version's ending
 * names. A build for one CUDA stands under that very word, and the default index has none by it. Only an ending of that
 * form says where its build lies, so for every other one there is no line. That index is the only one the line asks, so
 * no stranger's package under the same name can come instead.
 */
const FRAME_BUILD = /^[0-9][0-9A-Za-z.]{0,39}\+(cu[0-9]{2,4})$/;
export const frameLine = (runtime: { name: string; version: string }, python: string): string | null => {
  const build = FRAME_BUILD.exec(runtime.version)?.[1];
  return build === undefined ? null : `${pipInstall(python)} ${BUILT_ONLY} ${runtime.name}==${runtime.version} --index-url https://download.pytorch.org/whl/${build}`;
};
/** The lines for a Python that lacks the framework: that first, then what else is missing in the same place. Null: the kit's papers do not say where all of it lies. */
function frameLines(kit: StepKit, known: Lacked[], listed: Set<string>, imported: string[], env: Env, mend: (install: string[], says: string) => Mend): Mend | null {
  const { runtime } = kit.step, frame = plain(runtime.name), others = known.some(l => plain(l.name) !== frame && listed.has(plain(l.name))), p = others ? packageLines(kit, env) : null;
  if (frameLine(runtime, "python3") === null || (others && p === null)) return null;
  // In an active environment they go into that one. packageLines has its one line for it, and three around it for a new one.
  const active = intoActive(env), beside = known.filter(l => !listed.has(plain(l.name))).map(l => l.name);
  const all = (python: string): string[] => [frameLine(runtime, python)!, ...(p ? [p.lines[active ? 0 : 1]!] : []), ...(beside.length > 0 ? [`${pipInstall(python)} ${BUILT_ONLY} ${runtime.name}==${PUBLIC.exec(runtime.version)![0]} ${beside.join(" ")}`] : [])];
  const install = active ? all("python3") : inNewEnv(env, python => all(python).join("\n")).flatMap(l => l.split("\n"));
  const it = imported.length > 0 ? listWords(known.map(l => l.name)) : known.length === 1 ? "it" : "them", bare = [runtime.name, ...beside];
  return mend(install, `\n${!active ? `These lines install ${it} in an environment of its own,\nand leave your Python as it is:` : `${install.length === 1 ? "This line adds" : "These lines add"} ${it} to the Python environment\nthat is active in this shell:`}\n${install.map(l => `  ${l}`).join("\n")}\n`
    + `${NOT_BUILT}The kit's list does not name ${listWords(bare)},\nso no digest is checked for ${bare.length === 1 ? "it" : "them"}.\n${imported.length === 0 ? "" : `${importWords(imported, false)} too.\n`}Then run the same check again${active ? "." : ` in that shell.\n${NO_ENSUREPIP}`}`);
}
/**
 * Whether the framework here is another one than the kit names. `version`: what stands before the plus differs, and a
 * kit's check ends there before it looks at anything else. `build`: only what stands behind it does. A build of the
 * default index has nothing there, whatever it was made for, so without one on both sides nobody knows.
 */
function otherFrame(kit: StepKit, papers: Papers | null): "version" | "build" | null {
  const { name, version } = kit.step.runtime, here = papers?.found[name]?.version ?? null;
  if (kit.step.engine || here === null || here === version) return null;
  const [a, b] = [here.split("+"), version.split("+")];
  return a[0] !== b[0] ? "version" : a.length > 1 && b.length > 1 ? "build" : null;
}
/** A version as a sentence of ours may hold it. The papers of a package are text from outside. */
const SHOWN = /^[0-9][0-9A-Za-z.]{0,39}(?:\+[0-9A-Za-z.]{1,20})?$/;
/**
 * Where another framework stands there, it goes first: whatever else is missing, the check would end at it again. Its
 * lines lead to an environment of its own in every case, also where one is active, since the person's own programs work
 * with what they have. From inside an active one the new one sees nothing of it, and a package that was built for the
 * other framework does not fit this one. So the lines name all that the kit's list asks for, there or not, and pip
 * leaves what fits.
 */
function frameMend(kit: StepKit, papers: Papers, listed: string[], missing: Lacked[], env: Env): Mend {
  const { runtime } = kit.step, found = papers.found[runtime.name]!.version ?? "", here = SHOWN.test(found) ? found : null, own = new Set(listed.map(plain)), frame = plain(runtime.name);
  const others = missing.filter(l => plain(l.name) !== frame && plain(l.needed_by ?? "") !== frame), imported = others.filter(l => l.imported).map(l => l.name);
  const alone: Env = { ...env, VIRTUAL_ENV: undefined, CONDA_PREFIX: undefined }, p = packageLines(kit, alone), beside = [...new Map(askedOf(listed, papers).filter(l => plain(l.by) !== frame && !own.has(plain(l.name))).map(l => [plain(l.name), l.name])).values()];
  const install = frameLine(runtime, "python3") === null || (p === null && runtime.packages.length > 0) ? [] : inNewEnv(alone, python => [frameLine(runtime, python)!, ...(p ? [p.lines[1]!] : []), ...(beside.length > 0 ? [`${pipInstall(python)} ${BUILT_ONLY} ${runtime.name}==${PUBLIC.exec(runtime.version)![0]} ${beside.join(" ")}`] : [])].join("\n")).flatMap(l => l.split("\n"));
  const bare = [runtime.name, ...beside], too = imported.length === 0 ? "" : `${importWords(imported, false)} too.\n`;
  return { missing: others.map(l => l.name), imported, install, framework: { name: runtime.name, needed: runtime.version, here },
    says: `The kit needs ${runtime.name} ${runtime.version}.\nThe Python here has ${here === null ? `another version of ${runtime.name}` : `${runtime.name} ${here}`}.${others.length > 0 ? `\nIt also lacks ${lackWords(others)}.` : ""}\n${install.length === 0
      ? `The kit's papers do not say where that build of ${runtime.name} lies.\n${too}Make a Python environment that has ${neededWords(kit)}, and activate it.\nThen run the same check again.`
      : `These lines get the right one in an environment of its own,\nand leave your Python as it is:\n${install.map(l => `  ${l}`).join("\n")}\n${NOT_BUILT}The kit's list does not name ${listWords(bare)},\nso no digest is checked for ${bare.length === 1 ? "it" : "them"}.\n${too}Then run the same check again in that shell.\n${NO_ENSUREPIP}`}` };
}
/** One sentence and one step, whoever found the names. `version`: the framework's own here, or null where it was not read. `user`: they are in the user's own folder, and nowhere else. */
export function mendWords(kit: StepKit, all: Lacked[], version: string | null, env: Env, user = false): Mend {
  const listed = new Set(listedNames(kit).map(plain)), { runtime } = kit.step, head = user ? userWords(all) : `The Python here lacks ${lackWords(all)}.`, known = all.filter(l => !l.imported);
  const imported = all.filter(l => l.imported).map(l => l.name), mend = (install: string[], says: string): Mend => ({ missing: all.map(l => l.name), imported, install, says: `${head}${says}` });
  if (known.some(l => plain(l.name) === plain(runtime.name))) return frameLines(kit, known, listed, imported, env, mend) ?? mend([], user ? `\nMake a Python environment that has ${neededWords(kit)}, and activate it. Then run the same check again.` : ` Activate the Python environment that has ${neededWords(kit)}, or install ${runtime.name} ${runtime.version} in this one. Then run the same check again.`);
  const own = known.some(l => listed.has(plain(l.name))), rest = known.filter(l => !listed.has(plain(l.name))).map(l => l.name), p = own ? packageLines(kit, env) : null;
  const pinned = PUBLIC.exec(version ?? "")?.[0], one = (python: string): string => `${pipInstall(python)} ${BUILT_ONLY} ${runtime.name}==${pinned} ${rest.join(" ")}`, line = (python: string): string[] => rest.length > 0 && pinned ? [one(python)] : [];
  const kept = `without changing its ${runtime.name}, then run the same check again.`, too = imported.length === 0 ? "" : `${importWords(imported, false)} too.\n`;
  // What is on the kit's list comes with the version and the digests that stand there.
  if (own && p === null) return mend([], ` Activate the Python environment that has ${neededWords(kit)}, then run the same check again.`);
  if (p !== null) {
    // Where the lines above made an environment and switched to it, its Python is the one that counts from there on.
    const last = line("python3"), install = [...p.lines, ...last];
    return mend(install, ` ${p.say}\n${install.map(l => `  ${l}`).join("\n")}\n${last.length > 0 ? `${NOT_BUILT}The last line checks no digest, since the kit's list does not name ${rest.length === 1 ? "it" : "them"}.\n` : ""}${too}Then run the same check again in that shell. ${p.then}`);
  }
  if (known.length === 0) return mend([], `\n${importWords(imported, true)} without changing its ${runtime.name},\nthen run the same check again.`);
  // With no environment active, pip would put it where a kit's programs do not look, or be refused by the system's Python.
  const fresh = !intoActive(env), install = fresh && rest.length > 0 && pinned ? inNewEnv(env, one) : line("python3"), it = imported.length > 0 ? listWords(rest) : rest.length === 1 ? "it" : "them";
  const undigested = `${NOT_BUILT}The kit's list does not name ${rest.length === 1 ? "it" : "them"}, so no digest is checked.\n`;
  return install.length === 0 ? mend([], too === "" ? ` Install ${it} there ${kept}` : `\n${too}Install ${it} there ${kept}`)
    : fresh ? mend(install, `\nThese lines install ${it} in an environment of its own,\nand leave your Python as it is:\n${install.map(l => `  ${l}`).join("\n")}\n${undigested}${too}Then run the same check again in that shell.\n${NO_ENSUREPIP}`)
    : mend(install, `\nThis line installs ${it} and leaves your ${runtime.name} as it is:\n  ${install[0]}\n${undigested}${too}Then run the same check again.`);
}

/** The ends of a check that a missing package can be behind. Beside the person's own server the original is not in this Python. */
const BEHIND: readonly string[] = ["no_runtime", "check_failed", "stock_failed"], BEHIND_BESIDE: readonly string[] = ["no_runtime", "check_failed"];
/** What a kit at the answer() of a person's program needs beside that program. Any other of theirs asks for nothing that the program has not. */
const NUMPY = "numpy";
async function mendProgram(kit: StepKit, a: StepAnswer, env: Env): Promise<Mend | null> {
  const program = programOf(kit), python = program?.atAnswer(kit.step.pieces) && BEHIND.includes(a.word) ? kitPython(kit, env) : null;
  // To say what is missing root starts nothing that somebody else could have put there.
  if (python !== null && program!.pythonOpen(kit, env) !== null) return null;
  const papers = python === null ? null : await papersOf([NUMPY], env, [], undefined, python), user = papers?.user_only?.includes(NUMPY) === true;
  if (papers === null || (papers.found[NUMPY] !== null && !user)) return null;
  const line = `${pipInstall(shellQuote(python!))} ${BUILT_ONLY} ${NUMPY}`, named = !!program!.itsPython(kit, env);
  const head = user ? userWords([{ name: NUMPY, needed_by: null }]) : named ? "The Python that your program runs in lacks numpy, and the kit needs it." : "The Python here lacks numpy, and the kit needs it.\nActivate the Python environment that your program runs in.";
  return { missing: [NUMPY], imported: [], install: [line], says: `${head}\n${named ? "This line installs it into your program's Python" : user ? "This line installs it into the Python that was found on your PATH" : "If it is active already, this line installs numpy there"}:\n  ${line}\n${NOT_BUILT}The kit's list does not name it, so no digest is checked.\nThen run the same check again.` };
}
/** `saved`: the answer is one from before, so a package that came since is no longer missing. */
export async function mendOf(kit: StepKit, a: StepAnswer, env: Env, saved = false): Promise<Mend | null> {
  // The papers of a kit for a program of theirs name no package, so there is none of a list to look for or to install.
  if (kit.step.model.theirs !== undefined) return mendProgram(kit, a, env);
  if (!(a.beside ? BEHIND_BESIDE : BEHIND).includes(a.word)) return null;
  const listed = listedNames(kit), told = a.missing ?? [];
  // Only a kit for the person's own engine is checked with their path (kit/step-check.ts, runCheck).
  const places = kit.step.engine && env.PYTHONPATH ? env.PYTHONPATH.split(delimiter).filter(isAbsolute) : [];
  const papers = await papersOf([...new Set([...listed, ...told])], env, places), seen = papers === null ? [] : lackedOf(listed, papers);
  const own = new Set(listed.map(plain)), asked = papers === null ? [] : askedOf(listed, papers);
  const named = [...new Map(told.filter(n => !(saved && papers?.found[n])).map((n): [string, Lacked] => {
    const by = own.has(plain(n)) ? undefined : asked.find(l => plain(l.name) === plain(n))?.by;
    return [plain(n), { name: n, needed_by: by ?? null, ...(by === undefined && !own.has(plain(n)) && { imported: true }) }];
  })).values()];
  // A listed package that is here at another version is what the check stopped at: the line with the versions mends that.
  const { runtime } = kit.step, other = [runtime, ...runtime.packages].some(p => { const v = papers?.found[p.name]?.version; return v != null && v !== p.version; });
  // Another framework than the kit's is the first reason, and what else is missing comes with its lines. Where only its build
  // differs a kit's check can go on, so names of its own are the reason there.
  const apart = otherFrame(kit, papers);
  if (apart === "version" ? a.word === "no_runtime" || named.length + seen.length > 0 : apart === "build" && a.word === "no_runtime" && named.length === 0) return frameMend(kit, papers!, listed, named.length > 0 ? named : seen, env);
  const all = named.length > 0 ? named : a.word === "no_runtime" && other && !seen.some(l => l.needed_by === null) ? [] : seen;
  const version = papers?.found[runtime.name]?.version ?? null;
  // The check says that a library is not there, and pip says that it is: both are right where it lies in the user's own folder.
  const user = all.length > 0 || a.word !== "no_runtime" || other || kit.step.engine ? [] : inUserOnly(listed, papers);
  return all.length > 0 ? mendWords(kit, all, version, env) : user.length > 0 ? mendWords(kit, user, version, env, true) : null;
}
