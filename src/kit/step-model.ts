import { bad, list, MODEL_FILE, obj, SHA, TB, text, whole, type StepManifest } from "./step.ts";

/**
 * The model that a step kit is for. A public one has its repository and its revision, and each file by the name it has
 * there. Two others say more, or less:
 *
 * A company's own: the kit goes to its machines and perhaps further, so it says no name. `repo` is a number behind
 * `private/`, `revision` is zeros, and a file has a number in the order of the digests. What a file is called here only
 * its digest says (kit/step-lay.ts).
 *
 * One whose owner saved the weights in an older form, which is a program and runs when it is opened. The kit was judged
 * with plain files that a closed reader took out of it. No repository holds those, so the kit brings that reader along and
 * says of which files it made them.
 */
export interface StepModel { repo: string; revision: string; files: { path: string; sha256: string; bytes: number }[]; read?: ReadOut;
  /** The digest of a program of the person's own, which has no name and no list of files here (own/program-kit.ts). */ theirs?: string }
export interface ReadOut {
  reader: number;
  programs: { path: string; sha256: string }[];
  /** A file as the repository has it, and which of the model's files came out of it. */
  files: { path: string; sha256: string; bytes: number; is: string }[];
  /** The lists of parts that the reader wrote beside them. */
  lists: string[];
}

const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const OWN = /^private\/[0-9a-f]{8}$/, NOBODYS = "0".repeat(40);
/** The program of the kit that makes the plain files on this machine. */
export const READ_PROGRAM = "run/old_form.py";

/** Whether it is a company's own model, which nobody can fetch by what the kit calls it. */
export const ownModel = (m: { repo: string }): boolean => OWN.test(m.repo);

export function modelOf(v: unknown, files: readonly { path: string; sha256: string }[]): StepModel {
  const m = obj(v, "model", ["repo", "revision", "files"], ["read"]), out: StepModel = {
    repo: text(m.repo, "model.repo", REPO), revision: text(m.revision, "model.revision", /^[0-9a-f]{40}$/),
    files: list(m.files, "model.files", 1, 4096).map(f => {
      const x = obj(f, "model.files", ["path", "sha256", "bytes"]);
      return { path: text(x.path, "model.files", MODEL_FILE), sha256: text(x.sha256, "model.files", SHA), bytes: whole(x.bytes, "model.files", 0, TB) };
    }),
  };
  const named = new Set(out.files.map(f => f.path)), own = ownModel(out);
  if (named.size !== out.files.length) throw bad("model.files");
  // Both or neither, or a name would stand where the other member says there is none.
  if (own !== (out.revision === NOBODYS)) throw bad("model.revision");
  if (own && !out.files.every((f, i, all) => f.path === String(i + 1) && (i === 0 || all[i - 1]!.sha256 < f.sha256 || (all[i - 1]!.sha256 === f.sha256 && all[i - 1]!.bytes < f.bytes)))) throw bad("model.files");
  // The reader lies in a kit that says what it read, and in no other.
  if ((m.read !== undefined) !== files.some(f => f.path === READ_PROGRAM)) throw bad("model.read");
  if (m.read === undefined) return out;
  if (own) throw bad("model.read");
  const r = obj(m.read, "model.read", ["reader", "programs", "files", "lists"]), path = (p: unknown) => text(p, "model.read", MODEL_FILE), sha = (s: unknown) => text(s, "model.read", SHA);
  const read: ReadOut = { reader: whole(r.reader, "model.read", 1, 2 ** 16),
    programs: list(r.programs, "model.read", 1, 8).map(p => { const x = obj(p, "model.read", ["path", "sha256"]); return { path: text(x.path, "model.read", /^run\/[a-z0-9_]{1,64}\.py$/), sha256: sha(x.sha256) }; }),
    files: list(r.files, "model.read", 1, 4096).map(f => { const x = obj(f, "model.read", ["path", "sha256", "bytes", "is"]); return { path: path(x.path), sha256: sha(x.sha256), bytes: whole(x.bytes, "model.read", 1, TB), is: path(x.is) }; }),
    lists: list(r.lists, "model.read", 0, 64).map(path) };
  const made = [...read.files.map(f => f.is), ...read.lists], once = (all: readonly string[]) => new Set(all).size === all.length;
  if (!once(made) || !made.every(p => named.has(p)) || !once(read.files.map(f => f.path)) || !once(read.programs.map(p => p.path))) throw bad("model.read");
  // The program that would be started is one of those, and each is the signed list's own.
  if (!read.programs.some(p => p.path === READ_PROGRAM) || !read.programs.every(p => files.some(f => f.path === p.path && f.sha256 === p.sha256))) throw bad("model.read");
  return { ...out, read };
}

/** A name that a line holds as it is: nothing to quote in it, no flag, no sign that a shell reads at the start of a word, and no pattern to the program that fetches. */
const PLAIN = /^[A-Za-z0-9._+][A-Za-z0-9._/+=@-]*$/, NAMES = 12, WIDE = 400;
/**
 * The line that gets the model of the kit, whose folder goes in --model. It names the kit's own files alone, since a
 * repository often holds the same weights in other forms too. The program prints the folder only for two names or more.
 * One name, a name that would need quotes, or more names than one line holds: the whole revision, which has them all.
 */
export function modelLine(m: StepModel, hf = "hf"): string {
  const made = madeHere(m), names = [...new Set([...m.files.map(f => f.path).filter(p => !made.has(p)), ...(m.read?.files ?? []).map(f => f.path)])];
  const some = names.length > 1 && names.length <= NAMES && names.every(n => PLAIN.test(n)) && names.join(" ").length <= WIDE;
  return `${hf} download ${m.repo}${some ? ` ${names.join(" ")}` : ""} --revision ${m.revision}`;
}

/** The files of the repository itself: what came out of an older form is in none. */
export const madeHere = (m: StepManifest["model"]): ReadonlySet<string> => new Set(m.read ? [...m.read.files.map(f => f.is), ...m.read.lists] : []);
