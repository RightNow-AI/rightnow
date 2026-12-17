import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { get, type ClientRequest } from "node:http";
import { KIT_LOADERS, type KitOp, type UkKit } from "./uk.ts";

/**
 * Whether the kit is on in an engine that serves. A kit's loader writes one line for each process and op into the engine's
 * log: `<loader> <op> ON | <detail>` or `<loader> <op> OFF | <reason>`. On a GPU, an engine build or a model the kit was not
 * made for it turns itself off and stock serves, so the person is told which, in one sentence, once the engine answers.
 * The log holds whatever else the engine writes, the model's own words included, so on is read only from a line of an op the
 * kit's signed manifest.json names, and where the two could be confused the kit reads off or not known, never on.
 * No op's name and no reason of the log is ever printed: only the closed words below.
 */

/** Why a kit is off, as a person reads it. "this machine" is any reason the CLI does not know. */
export const OFF_WHY = ["the GPU", "the engine build", "the model", "this machine"] as const;
export type OffWhy = (typeof OFF_WHY)[number];

/**
 * on true, off false, and null when the log does not say. `why` only with false. `part` only with true: an op of the kit is
 * in use and another is not (it said OFF, as when the engine is started with a cache setting only one of them fits, or it
 * has not said ON on every rank its line names): the whole kit is on only when every op its
 * signed manifest names said ON by its own loader.
 */
export interface KitOn {
  on: boolean | null;
  why: OffWhy | null;
  part?: true;
}

/**
 * A loader's lines, wherever they stand in a log line: an engine puts its process's name before what a worker prints, and
 * two processes that write at once can leave two on one line, or one right after a word.
 */
const SAID = new RegExp(`(${KIT_LOADERS.join("|")}) ([A-Za-z0-9_][A-Za-z0-9_.-]{0,127}) (ON|OFF) \\|`, "g");
/** The loader's own line: ON says only that it is in the engine and waits for the model, so it proves nothing alone. */
const LOADER = "loader";
/** Any terminal control sequence: a colour, and the moves and erases a progress bar writes. */
const CSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;

/**
 * The loader's closed no's say what differs: "this GPU is ...", "this engine is ...", "this model is ..." or "this model's
 * ...". Only "this engine is" names the build: "this engine runs 2 GPUs a model" and "this engine's KV cache is ..." are
 * how it was started, and another build would not mend them.
 */
function whyOf(detail: string): OffWhy {
  return /^\s*this GPU is /i.test(detail) ? "the GPU" : /^\s*this engine is /i.test(detail) ? "the engine build" : /^\s*this model\b/i.test(detail) ? "the model" : "this machine";
}

/**
 * The kit's state in an engine's log. An OFF line of a loader, or one whose reason is the GPU, the engine build or the
 * model, reads off, whatever else is on and whatever stands before it: that process serves stock. An op's own OFF line for
 * any other reason says only that the op is not in use: beside an op that is on the kit is on in part, alone it is off. On
 * takes the ON line of an op `ops` names (null, when the kit's own do not read: any op's, beside its loader's own ON line), at the
 * start of a word. `whole` false: the log goes on past what was read, so no OFF line in it proves nothing.
 */
export function kitOnIn(log: string, ops: readonly KitOp[] | null, whole = true): KitOn {
  const waits = new Set<string>();
  const on = new Set<string>();
  // Each signed op's ON lines: the ranks they came from, and how many ranks a kitops line names (tp), when it names them.
  const ranks = new Map<number, Set<number>>();
  const tps = new Map<number, number>();
  let why: OffWhy | null = null;
  let opOff = false;
  for (const raw of log.split(/\r\n|\r|\n/)) {
    const line = raw.replace(CSI, "");
    for (const m of line.matchAll(SAID)) {
      const [said, loader, name, state] = m as unknown as [string, string, string, string];
      // The first reason the CLI knows stands: another process may say only that nothing of it is in use.
      if (state === "OFF") {
        const w = whyOf(line.slice(m.index + said.length));
        if (name !== LOADER && w === "this machine") opOff = true;
        else if (why === null || why === "this machine") why = w;
      } else if (m.index > 0 && /[A-Za-z0-9_]/.test(line[m.index - 1]!)) continue;
      else if (name === LOADER) waits.add(loader);
      else if (ops === null) on.add(loader);
      else {
        const i = ops.findIndex((o) => o.loader === loader && o.names.includes(name));
        if (i < 0) continue;
        on.add(loader);
        const t = / \| tp (\d{1,4}) rank (\d{1,4})\b/.exec(line.slice(m.index + said.length));
        const seen = ranks.get(i) ?? new Set<number>();
        if (t) {
          tps.set(i, Math.max(tps.get(i) ?? 0, Number(t[1])));
          seen.add(Number(t[2]));
        } else seen.add(0);
        ranks.set(i, seen);
      }
    }
  }
  if (why !== null) return { on: false, why };
  const used = [...on].some((l) => ops !== null || waits.has(l));
  if (opOff && !used) return { on: false, why: "this machine" };
  if (!whole || !used) return { on: null, why: null };
  // Every signed op ON, on every rank its line names: the whole kit. Fewer: on in part.
  const every = ops === null || ops.every((_, i) => {
    const seen = ranks.get(i);
    if (seen === undefined) return false;
    for (let r = 0; r < (tps.get(i) ?? 0); r++) if (!seen.has(r)) return false;
    return true;
  });
  return { on: true, why: null, ...(opOff || !every ? { part: true as const } : {}) };
}

/** Said before a start, when this machine's GPU or engine is known not to be the kit's. */
export const STAYS_OFF = "The kit will not turn on here: stock will serve.";

/** The one sentence a person reads once the engine answers, or once the look for its answer ends (`answered` false). */
export function kitOnText(k: KitOn, answered = true): string {
  if (!answered) return "Whether the kit is on could not be read: the engine's health address did not answer.";
  if (k.on === true) return k.part ? "The kit is on in part on this machine, so the gain here can be smaller than the one measured." : "The kit is on.";
  if (k.on === null) return "Whether the kit is on could not be read from the engine's log.";
  return `The kit is OFF on this machine, so stock is serving${k.why === null || k.why === "this machine" ? "" : `: ${k.why}`}.`;
}

/** The last value of `--name value` or `--name=value` among the words given to the engine, or undefined. */
function word(extra: readonly string[], name: string): string | undefined {
  let v: string | undefined;
  extra.forEach((w, i) => {
    if (w === `--${name}`) v = extra[i + 1];
    else if (w.startsWith(`--${name}=`)) v = w.slice(name.length + 3);
  });
  return v;
}

/** The port the engine will take: the one the person passed after the double dash, else the kit's own. */
export const servePort = (serve: UkKit["serve"], extra: readonly string[] = []): number => Number(word(extra, "port") ?? serve.port);

/**
 * The engine's health address on this machine: the kit's own path and port, with the port and host the person passed after
 * the double dash. null when the kit names no path, or a word given is not one the CLI reads: then nothing is asked.
 */
export function healthUrl(serve: UkKit["serve"], extra: readonly string[] = []): string | null {
  const port = servePort(serve, extra);
  const host = word(extra, "host") ?? "127.0.0.1";
  if (serve.health === null || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  // Every address of the machine answers on the loopback too.
  if (["0.0.0.0", "::", "localhost", "127.0.0.1"].includes(host)) return `http://127.0.0.1:${port}${serve.health}`;
  return /^[0-9]{1,3}(\.[0-9]{1,3}){3}$/.test(host) ? `http://${host}:${port}${serve.health}` : null;
}

/** How long one look at the health address waits. */
const LOOK_MS = 3_000;

/**
 * Does `url` answer 200 now? Asked of this machine itself, never through a proxy: fetch hands even a loopback address to
 * the one HTTP_PROXY names, so the look would leave the machine and read the proxy's answer as the engine's.
 */
export async function answers(url: string): Promise<boolean> {
  let req: ClientRequest | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<boolean>((done, fail) => {
      timer = setTimeout(() => done(false), LOOK_MS);
      req = get(url, { agent: false }, (r) => {
        r.on("error", () => {});
        done(r.statusCode === 200);
      });
      req.on("error", fail);
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    req?.destroy();
  }
}

/** The most of the log read: an engine writes well under it before it serves. */
const LOG_MAX = 16 * 1024 * 1024;

/**
 * What the log at `path` says, read from byte `from` on: a log appended over every start is read only for what this start
 * wrote (logEnd, taken before it), so an earlier engine's ON or OFF line never speaks for this one. A log shorter than
 * `from` was cut since, and is read whole. One longer than LOG_MAX from there is read to there, so it can say off and
 * never on.
 */
export function readLog(path: string, ops: readonly KitOp[] | null, from = 0): KitOn {
  try {
    const fd = openSync(path, "r");
    try {
      const size = fstatSync(fd).size;
      const start = from >= 0 && from <= size ? from : 0;
      const whole = size - start <= LOG_MAX;
      const buf = Buffer.alloc(Math.min(LOG_MAX, size - start));
      return kitOnIn(buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, start)), ops, whole);
    } finally {
      closeSync(fd);
    }
  } catch {
    return { on: null, why: null };
  }
}

/** Where the log at `path` ends now, in bytes: 0 when there is none. A start reads its own lines from here (readLog). */
export function logEnd(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** A watch of one start: `read` is what it said, null until then. `stop` ends it, and it says nothing more. */
export interface KitWatch {
  read(): KitOn | null;
  stop(): void;
}

/**
 * Wait until the engine answers its health address, then read its log once and hand `say` what it says. Only what the engine
 * wrote before it answered is read, so no request's text is ever in it. Past `limitMs` (the time the kit's own verify gives
 * an engine to get ready) it says once that nothing was read, and looks no more. It never stops or holds the engine.
 */
export function watchKit(url: string, log: string, say: (k: KitOn, answered: boolean) => void, o: { ops: readonly KitOp[] | null; limitMs: number; everyMs?: number }): KitWatch {
  const until = Date.now() + o.limitMs;
  let over = false;
  let found: KitOn | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async (): Promise<void> => {
    const up = await answers(url);
    if (over) return;
    if (up || Date.now() >= until) {
      over = true;
      found = up ? readLog(log, o.ops) : { on: null, why: null };
      say(found, up);
    } else timer = setTimeout(() => void look(), o.everyMs ?? 2_000);
  };
  void look();
  return {
    read: () => found,
    stop: () => {
      over = true;
      clearTimeout(timer);
    },
  };
}
