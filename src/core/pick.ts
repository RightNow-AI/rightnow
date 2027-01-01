import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { clipFrame, motionOn, STDERR, type LiveTerminal } from "./live.ts";
import { commandLine, personsScreen, typedBin, type Io } from "./output.ts";
import { boldLine, colourOn, dimLine } from "./style.ts";
import { inFront, type Again } from "./yes.ts";

/** Every word that a list says by itself. */
const SAYS = {
  keys: "Arrows or a number, then Enter. Esc leaves.",
  letters: "Arrows or letters, then Enter. Esc leaves.",
  none: "Nothing here has these letters.",
  number: "A number, then Enter: ",
} as const;

export interface Entry {
  label: string;
  /** The same as a line to type, without the program's own name. */
  argv?: readonly string[];
  /** In place of that line: the part of one that this entry stands for. */
  part?: string;
}
export interface PickList {
  title: string;
  /** One sentence right under the title. */
  note?: string | null;
  entries: readonly Entry[];
  /** Nothing is chosen at first, so Enter alone takes nothing: for a question whose answer changes what somebody pays. */
  open?: true;
  /** The lines right above the title, always as many while the list stands. `ends`: it is over, and what comes back now stays on the screen. */
  above?: (ends: boolean) => readonly string[];
  /** Once each of these is over, however it ends, the lines above are drawn again. */
  late?: Promise<unknown> | readonly Promise<unknown>[];
  /** The entries as they are by then, where what came late changes them. Whoever gives this goes by the same ones from that moment on. The entry with the sign keeps it. */
  renewed?: () => readonly Entry[];
  signal?: AbortSignal | undefined;
  env?: Record<string, string | undefined>; input?: NodeJS.ReadableStream; term?: LiveTerminal;
  /** Where the keys wait for the screen (afterQuestion): a question that is shown again is waited for again. */
  again?: Again;
  /** How long nobody presses a key before the list leaves by itself. */
  idleMs?: number;
  /** How long after it came up no key counts. */
  deafMs?: number;
}
/** An entry by its place. "left": Escape. "unanswered": no key for a long time, or nothing can be typed any more, so nobody said anything. "stopped": Ctrl-C. "unread": no key was read here, and the list stands as plain lines. */
export type Picked = number | "left" | "unanswered" | "stopped" | "unread";

const IDLE_MS = 5 * 60_000;
/** Nobody reads a list and answers it so fast: such a key was pressed for something before it. */
const DEAF_MS = 150;
/** So many entries have a number each. A longer list is narrowed by the letters that are typed. */
const NUMBERED = 9;

/** A line of this program to type, by its plain name where that is enough, else by its whole path (output.ts typedBin). */
export const lineFor = (argv: readonly string[]): string => commandLine([typedBin(), ...argv]);

/**
 * A list to pick from, for a person at their own terminal: arrows or a number move to an entry, Enter takes it, Escape leaves.
 * A pick only opens what a typed line opens too. It is a yes to nothing: whatever lends a computer, starts something or ends it
 * still asks its own question after it.
 *
 * Beside each entry stands the line that does the same, so whoever types no keys here has those lines before the first key is
 * read. No entry changes its place while the list stands, except where `renewed` says so. Else only the lines above it change, for what is known later.
 */
export async function pick(io: Io, o: PickList): Promise<Picked> {
  const env = o.env ?? process.env, term = o.term ?? STDERR, input: NodeJS.ReadableStream = o.input ?? process.stdin, on = colourOn(io.tty?.err === true, env);
  const width = (): number => term.columns() || Infinity, above = o.above ?? (() => []), say = (...lines: string[]): void => { if (lines.length > 0) io.err(lines.join("\n") + "\n"); };
  const rowsOf = (entries: readonly Entry[]) => entries.map(e => ({ label: e.label, line: e.part ?? (e.argv ? lineFor(e.argv) : "") }));
  let rows = rowsOf(o.entries);
  const note = o.note ? [o.note] : [], title = [boldLine(o.title, on), ...note];
  const columnOf = (): number => Math.max(0, ...rows.map(r => (r.line ? r.label.length : 0))) + 2, many = rows.length > NUMBERED;
  let column = columnOf();
  // A line stands beside its entry only where it fits whole. Half of a line to type is another line, so a longer one gets a row of its own.
  type Row = (typeof rows)[number];
  const beside = (r: Row): boolean => r.line === "" || 2 + column + Bun.stringWidth(r.line) < width();
  const short = (r: Row, sign = "  "): string => (sign + r.label.padEnd(column) + (beside(r) ? r.line : "")).trimEnd();
  /** The entry in full weight, its line dim. The chosen one is bold too, and its sign says the same without any colour. */
  const paint = (s: string): string => boldLine(s.slice(0, 2 + column), on && s.startsWith("> ")) + (s.length > 2 + column ? dimLine(s.slice(2 + column), on) : "");
  const whole = (r: Row, sign?: string): string[] => [paint(short(r, sign)), ...(beside(r) ? [] : [`    ${r.line}`])];

  if (!personsScreen() || (input === process.stdin && (process.stdin.isTTY !== true || !inFront()))) {
    say(...above(true), "", ...title, "", ...rows.flatMap(r => whole(r)));
    return "unread";
  }

  const picked = Promise.withResolvers<Picked>();
  let over = false, idle: ReturnType<typeof setTimeout> | undefined;
  const end = (p: Picked): void => { over = true; picked.resolve(p); }, stop = (): void => end("stopped");
  const awake = (): void => { clearTimeout(idle); idle = setTimeout(end, o.idleMs ?? IDLE_MS, "unanswered"); };
  const rest = (): void => { clearTimeout(idle); o.signal?.removeEventListener("abort", stop); };
  o.signal?.addEventListener("abort", stop, { once: true });
  if (o.signal?.aborted) stop();
  awake();

  // A terminal that draws no row again shows the list once, and the number is typed as a line of its own.
  if (!motionOn(io, env, term)) {
    say(...above(true), "", ...title, "", ...rows.flatMap((r, i) => whole(r, `${i + 1} `)), "");
    const rl = createInterface({ input, terminal: false }), ask = (): void => { if (!over) term.write(SAYS.number); };
    rl.on("line", said => {
      // It came in one piece with a number that was none, before the question stood again.
      if (o.again?.stands() === false) return;
      const n = Number(said);
      awake();
      if (said.trim() === "") end("left");
      else if (Number.isInteger(n) && n >= 1 && n <= rows.length) end(n - 1);
      else { ask(); o.again?.show(); }
    });
    rl.on("close", () => end("unanswered"));
    ask();
    try { return await picked.promise; } finally { rest(); rl.close(); }
  }

  const long = rows.filter(r => !beside(r));
  if (long.length > 0) say("", ...long.flatMap(r => whole(r)), "");
  let at = o.open ? -1 : 0, letters = "", drawn: number[] = [];
  const open = (): number[] => rows.flatMap((r, i) => (r.label.toLowerCase().includes(letters.trim().toLowerCase()) ? [i] : []));
  /** Back to the first cell of what was drawn. A window that became narrower has folded its rows since, so they are counted anew. */
  const back = (): string => {
    const up = drawn.reduce((n, w) => n + Math.max(1, Math.ceil(w / width())), 0) - 1;
    return up < 0 ? "" : `\r${up > 0 ? `\u001b[${up}A` : ""}`;
  };
  const erase = (): void => { if (drawn.length > 0) term.write(`${back()}\u001b[J`); drawn = []; };
  const draw = (): void => {
    if (over) return;
    const list = open(), cut = (s: string): string => clipFrame(s.replace(/[\r\n]+/g, " "), width() - 1);
    const top = [...above(false), ""].map(cut), asks = cut(many && letters ? `${o.title} ${letters}` : o.title), under = [...note.map(cut), ""], head = [...top, asks, ...under];
    // All of it stays within the window: a row that scrolled away could not be drawn again.
    const room = Math.max(1, (term.rows?.() || Infinity) - head.length - 3), from = Math.max(0, at - room + 1);
    const seen = list.slice(from, from + room).map((i, n) => cut(short(rows[i]!, from + n === at ? "> " : "  ")));
    const help = cut(`  ${many ? SAYS.letters : SAYS.keys}${list.length > room ? ` ${at + 1} of ${list.length}` : ""}`);
    const body = seen.length > 0 ? seen : [cut(`  ${SAYS.none}`)];
    // Each row is written over the one before it, and only its rest is erased: a list that went away for a moment would flicker.
    term.write(`${back()}${[...top, boldLine(asks, on), ...under, ...body.map(paint), "", dimLine(help, on)].join("\u001b[K\n")}\u001b[J`);
    drawn = [...head, ...body, "", help].map(s => Bun.stringWidth(s));
  };

  const rl = createInterface({ input, output: new Writable({ write: (_chunk, _how, done) => done() }), terminal: true, historySize: 0 });
  const keys = (raw: boolean): void => void (input as Partial<NodeJS.ReadStream>).setRawMode?.(raw), hears = Date.now() + (o.deafMs ?? DEAF_MS);
  const press = (said: string | undefined, key: { name?: string } = {}): void => {
    if (over || Date.now() < hears) return;
    awake();
    const n = open().length;
    if (key.name === "escape") return end("left");
    if (key.name === "up" || key.name === "down") at = n === 0 ? 0 : at < 0 ? (key.name === "up" ? n - 1 : 0) : (at + (key.name === "up" ? n - 1 : 1)) % n;
    else if (!many && /^[1-9]$/.test(said ?? "") && Number(said) <= n) at = Number(said) - 1;
    else if (many && rl.line !== letters) { letters = rl.line; at = 0; }
    draw();
  };
  input.on("keypress", press);
  rl.on("line", () => { const i = open()[at]; if (i !== undefined && !over && Date.now() >= hears) end(i); });
  rl.on("SIGINT", stop);
  rl.on("close", () => end("unanswered"));
  // The shell gets its keys back before this program sleeps. It wakes up right here, below whatever was shown meanwhile.
  rl.on("SIGTSTP", () => { keys(false); term.write("\n"); process.kill(process.pid, "SIGTSTP"); drawn = []; keys(true); draw(); });
  process.once("exit", erase);
  draw();
  const came = (): void => {
    if (!over && o.renewed) {
      const chosen = rows[open()[at]!]?.label, before = new Set(rows.map(r => r.line));
      rows = rowsOf(o.renewed());
      column = columnOf();
      at = Math.max(o.open ? -1 : 0, open().findIndex(i => rows[i]!.label === chosen));
      const long = rows.filter(r => !beside(r) && !before.has(r.line));
      if (long.length > 0) { erase(); say("", ...long.flatMap(r => whole(r)), ""); }
    }
    draw();
  };
  for (const one of o.late instanceof Promise ? [o.late] : o.late ?? []) void one.then(came, came);
  try {
    const p = await picked.promise;
    erase();
    // What was taken stays, with its line. Where nothing was, the whole list stays, without its sign and its help.
    say(...above(true), "", ...(typeof p === "number" ? whole(rows[p]!, "> ") : [...title, "", ...rows.map(r => paint(short(r)))]));
    return p;
  } finally {
    rest();
    process.off("exit", erase);
    input.off("keypress", press);
    rl.close();
  }
}
