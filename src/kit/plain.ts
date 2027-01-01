import { createHash, randomInt } from "node:crypto";
import { chmodSync, chownSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { heardOut } from "../core/child.ts";
import { CliError } from "../core/errors.ts";
import { markGone, processMark, type StepKit } from "./local.ts";
import { foldersAboveSafe, SELF } from "./owner.ts";
import PLAIN from "./plain.py" with { type: "text" };
import { stepMark } from "./started.ts";
import { checkEnv, takeAnswer } from "./step-check.ts";

/**
 * A kit's programs never run as root unless the person says so. Many containers know no other user, so none has to exist:
 * the check and the server run under a free number, with an empty home of their own, no way back to root, and a copy of
 * the kit that they can read and not change. What they cannot read, the model's folder or the Python, is said before
 * anything starts.
 */
type Env = Record<string, string | undefined>;

/** Numbers that Linux systems keep for users that exist only while a program runs. One that no program uses: whatever runs under it later is this kit's. */
const FIRST = 61_184, LAST = 65_519;
/** The files through which a program reaches the GPU. Data: another kind of card is one more row. */
const CARD_FILES: readonly (readonly [string, RegExp])[] = [["/dev", /^(?:nvidia(?:\d+|ctl|-uvm)|kfd|dxg)$/], ["/dev/dri", /^renderD\d+$/]];
const ANSWER_MAX = 64 * 1024;
/** The folder of one start among the short-lived files, and the file in it that names the command it belongs to. */
const PLACE = "rightnow-", OWNER = "owner";

const lines = (path: string): string[] => { try { return readFileSync(path, "utf8").split("\n"); } catch { return []; } };
/** The users that something runs as now. */
function busyNumbers(): Set<number> {
  const all = new Set<number>();
  try { for (const p of readdirSync("/proc")) if (/^\d+$/.test(p)) try { all.add(statSync(`/proc/${p}`).uid); } catch { /* gone */ } } catch { /* no such list here */ }
  return all;
}
function freeNumber(): number | null {
  // Every program of a kit's user is ended with it, so no two starts may share one, also before anything runs as it.
  const taken = new Set([...busyNumbers(), ...placesHere().map(p => p.user)]);
  for (const l of lines("/etc/passwd")) for (const n of l.split(":").slice(2, 4)) taken.add(Number(n));
  for (const l of lines("/etc/group")) taken.add(Number(l.split(":")[2]));
  // Any free one and not the first: two starts in the same moment see the same ones free.
  const free = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i).filter(n => !taken.has(n));
  return free.length > 0 ? free[randomInt(free.length)]! : null;
}

/**
 * The card's files, and the groups that open them: only of a real device file that belongs to root. Root's own group is
 * never given: such a file stays closed, and that is said.
 */
export function cardFiles(places = CARD_FILES): { files: string[]; groups: number[] } {
  const files: string[] = [], groups = new Set<number>();
  for (const [dir, like] of places) {
    let names: string[];
    try { names = readdirSync(dir).filter(n => like.test(n)); } catch { continue; }
    for (const name of names) {
      try {
        const s = lstatSync(join(dir, name));
        if (!s.isCharacterDevice()) continue;
        files.push(join(dir, name));
        if (s.uid === 0 && (s.mode & 0o006) !== 0o006 && (s.mode & 0o060) === 0o060 && s.gid !== 0) groups.add(s.gid);
      } catch { /* gone */ }
    }
  }
  return { files, groups: [...groups] };
}

/** The first folder that every user can reach and in which nobody else can put another folder in the place of ours. */
function openPlace(): string {
  const reached = (at: string): boolean => { for (let p = at; ; p = dirname(p)) { if ((statSync(p).mode & 0o001) === 0) return false; if (p === dirname(p)) return true; } };
  const found = [tmpdir(), "/var/tmp", "/tmp", "/srv", "/"].find(p => { try { return realpathSync(p) === p && reached(p) && foldersAboveSafe(p, SELF); } catch { return false; } });
  if (found === undefined) throw stays("user");
  return found;
}

/** The folders of such starts that are here now, each with its user's number. Another user's folder is never one of them. */
function placesHere(): { place: string; user: number }[] {
  let all: string[];
  try { const at = openPlace(); all = readdirSync(at).filter(n => n.startsWith(PLACE)).map(n => join(at, n)); } catch { return []; }
  return all.flatMap(place => {
    try {
      const s = lstatSync(place);
      return s.isDirectory() && s.uid === 0 ? [{ place, user: lstatSync(join(place, "home")).uid }] : [];
    } catch { return []; } // gone, or none of ours
  });
}

/**
 * Take away what a command that was killed outright left here, as a check in the background can be: only where that command
 * has ended, and only once nothing runs as its user any more.
 */
export function sweepPlaces(): void {
  if (process.getuid?.() !== 0) return;
  for (const { place, user } of placesHere()) {
    try {
      if (markGone(readFileSync(join(place, OWNER), "utf8")) && !busyNumbers().has(user)) rmSync(place, { recursive: true, force: true });
    } catch { /* gone, or none of ours */ }
  }
}

export class Plain {
  /** The one folder that this user may write. */
  readonly home: string;
  /** The kit as this user reads it: a copy that belongs to root. */
  readonly kit: StepKit;
  private readonly program: string;

  private constructor(private readonly place: string, private readonly python: string, readonly id: number, private readonly groups: readonly number[], kit: StepKit) {
    this.home = join(place, "home");
    this.program = join(place, "plain.py");
    const dir = join(place, "kit");
    writeFileSync(join(place, OWNER), processMark() ?? "", { mode: 0o600 });
    chmodSync(place, 0o711);
    writeFileSync(this.program, PLAIN, { mode: 0o644 });
    mkdirSync(this.home, { mode: 0o700 });
    chownSync(this.home, id, id);
    for (const f of kit.manifest.files) {
      const to = join(dir, f.path);
      mkdirSync(dirname(to), { recursive: true, mode: 0o755 });
      copyFileSync(join(kit.dir, f.path), to, constants.COPYFILE_EXCL);
      chmodSync(to, f.executable ? 0o755 : 0o644);
      // The folder it came from may have changed since it was opened: what counts is the copy, held to the signed list.
      if (createHash("sha256").update(readFileSync(to)).digest("hex") !== f.sha256) throw new CliError("kit_changed", "A file of the kit changed while it was copied, so nothing was started.", "refused", "Pull the kit again, into a folder that nothing else writes.", { retry: false });
    }
    this.kit = { ...kit, dir };
  }

  /** Null where this shell is not root. Otherwise the user that the kit's programs run as, or why there is none. */
  static async of(kit: StepKit, model: string, python: string | null, env: Env, more: readonly string[] = [], own: readonly string[] = [], what: "sounds" | "requests" | "rows" = "sounds"): Promise<Plain | null> {
    if (process.platform === "win32" || process.getuid?.() !== 0) return null;
    sweepPlaces();
    const id = freeNumber(), card = cardFiles();
    let me: Plain | undefined;
    try {
      if (id === null) throw stays("user");
      if (python === null) throw stays("python");
      // Only while nothing else of this process can run: an MCP server takes other calls beside this one.
      const place = mkdtempSync(join(openPlace(), PLACE)), umask = process.umask(0o022);
      try { me = new Plain(place, python, id, card.groups, kit); } catch (e) { rmSync(place, { recursive: true, force: true }); throw e; } finally { process.umask(umask); }
      const child = Bun.spawn(me.words([]), { cwd: me.home, env: me.env(checkEnv(env, stepMark())), stdin: new Blob([JSON.stringify({ model: [...kit.step.model.files.map(f => join(model, f.path)), ...more], card: card.files, sounds: own })]), stdout: "pipe", stderr: "ignore", windowsHide: true });
      const { text, code } = await heardOut(child);
      let said: Record<string, unknown> = {};
      try { said = JSON.parse(text) as Record<string, unknown>; } catch { /* it became nobody */ }
      if (code !== 0) throw stays("user");
      const no = closedToUser(said, what, model, kit.step.model.theirs !== undefined);
      if (no) throw no;
      return me;
    } catch (e) {
      me?.end();
      throw e;
    }
  }

  words(words: readonly string[]): string[] {
    return [this.python, "-I", "-B", this.program, String(this.id), String(this.id), this.groups.length > 0 ? this.groups.join(",") : "-", ...words];
  }

  /** `env` is always checkEnv's list of names, never root's whole environment. Root's places are closed to this user, so each is one of its own. */
  env(env: Env): Record<string, string> {
    const { HF_HUB_CACHE: _, XDG_RUNTIME_DIR: __, SHELL: ___, ...rest } = env, base = env.PYTHONUSERBASE ?? (env.HOME && process.platform === "linux" ? join(env.HOME, ".local") : undefined);
    return { ...Object.fromEntries(Object.entries(rest).filter((e): e is [string, string] => e[1] !== undefined)), HOME: this.home, USER: "rightnow", LOGNAME: "rightnow", TMPDIR: this.home,
      XDG_CACHE_HOME: join(this.home, "cache"), HF_HOME: join(this.home, "hf"), ...(base && { PYTHONUSERBASE: base }) };
  }

  /** One file that the program wrote into its home: a file, no link to another place, and no more than an answer holds. */
  take(name: string, most = ANSWER_MAX): string { return takeAnswer(join(this.home, name), most); }

  /** A file beside the kit's copy that this user may read. */
  put(name: string, text: string): string {
    const at = join(this.place, name);
    writeFileSync(at, text, { mode: 0o644 });
    chmodSync(at, 0o644);
    return at;
  }

  /** Once none of its programs runs. */
  end(): void {
    try { rmSync(this.place, { recursive: true, force: true }); } catch { /* It lies among the short-lived files. */ }
  }
}

const AS_ROOT = "or go on as root with --as-root";
const WHY = {
  user: ["This machine gives no other user", `Start it from an ordinary user's shell, ${AS_ROOT}.`],
  python: ["That user cannot use the Python that was found here", `Activate an environment that every user can read, outside /root, ${AS_ROOT}.`],
  model: ["That user cannot read the model's files", `Move the model to a folder that every user can read, outside /root, and pass it with --model, ${AS_ROOT}.`],
  // The copy lies in the home of the user who made it, and a check finds it nowhere else.
  program: ["That user cannot read the copy of your program", "Go on as root with --as-root. Or, from an ordinary user's shell, run rightnow program original.py and then this check."],
  card: ["That user cannot open the GPU", `Give the GPU's device files a group of their own, ${AS_ROOT}.`],
  // Recordings of people are not to be opened to every user of a machine, so no other place is proposed for them.
  sounds: ["That user cannot read the recordings", `Start it from the shell of a user who can, ${AS_ROOT}.`],
  requests: ["That user cannot read your examples", `Start it from the shell of a user who can, ${AS_ROOT}.`],
  rows: ["That user cannot read the file with your requests", `Start it from the shell of a user who can, ${AS_ROOT}.`],
} as const;
type Why = keyof typeof WHY;
const named = (what: Why): string => what === "program" ? "model" : what;
const refusal = (whys: readonly Why[], says: string, hint: string, model?: string): CliError => new CliError("start_refused", `This shell is root, and a kit runs as an ordinary user. ${says}, so nothing was started.`, "refused", hint,
  { data: { as_root_needed_for: named(whys[0]!), ...(whys.length > 1 && { as_root_needed_for_each: whys.map(named) }), ...((whys.includes("model") || whys.includes("program")) && model !== undefined && { model_dir: model }) }, retry: false });
const stays = (what: Why, model?: string): CliError => refusal([what], WHY[what][0], WHY[what][1], model);
/**
 * What that user cannot open, all of it in one answer: whoever mends the first should not meet the second at the next start.
 * `said`: the answer of plain.py. Null where nothing is closed.
 */
export function closedToUser(said: Readonly<Record<string, unknown>>, what: "sounds" | "requests" | "rows", model: string, program: boolean): CliError | null {
  const whys = (["python", "model", "card", "sounds"] as const).filter(k => said[k] !== true).map((k): Why => k === "sounds" ? what : k === "model" && program ? "program" : k);
  if (whys.length < 2) return whys[0] ? stays(whys[0], model) : null;
  const cannot = whys.map(w => WHY[w][0].replace(/^That user /, "")), copy = whys.includes("program");
  // Recordings, examples and the copy of a program are a person's own. A shell of theirs opens all the others as well.
  const hint = copy || whys.includes(what) ? `Start it from the shell of a user who can do all of that, ${AS_ROOT}.${copy ? " In that shell run rightnow program original.py first." : ""}`
    : `${whys.map(w => WHY[w][1].replace(`, ${AS_ROOT}.`, ".")).join(" ")} Or ${AS_ROOT.slice(3)}.`;
  return refusal(whys, `That user ${cannot.slice(0, -1).join(", ")} and ${cannot.at(-1)!}`, hint, model);
}
