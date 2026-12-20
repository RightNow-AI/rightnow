import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import type { ClientRequest } from "node:http";
import { isIPv4 } from "node:net";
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
 * takes the ON line of an operation the signed list identifies unambiguously. Without the list, or with a
 * truncated log, the absence of an OFF line cannot establish that this kit is active.
 */
export function kitOnIn(log: string, ops: readonly KitOp[] | null, whole = true): KitOn {
  // One alias can belong to several operations. Only their unique names count in that case.
  const byName = new Map<string, number | null>();
  for (const [i, op] of (ops ?? []).entries()) for (const name of op.names) {
    const key = op.loader + " " + name;
    byName.set(key, !byName.has(key) || byName.get(key) === i ? i : null);
  }
  // Each signed op's ON lines: the ranks they came from, and how many ranks a kitops line names (tp), when it names them.
  const ranks = new Map<number, Set<number>>();
  const tps = new Map<number, number>();
  let why: OffWhy | null = null;
  let opOff = false;
  let rankUnclear = false;
  for (const raw of log.split(/\r\n|\r|\n/)) {
    const line = raw.replace(CSI, "");
    // Two workers can share a physical line. A rank belongs only to the
    // announcement immediately before it, never to a preceding op.
    const messages = line.matchAll(SAID);
    let next = messages.next();
    while (!next.done) {
      const m = next.value;
      next = messages.next();
      const [said, loader, name, state] = m as unknown as [string, string, string, string];
      // The first reason the CLI knows stands: another process may say only that nothing of it is in use.
      if (state === "OFF") {
        const w = whyOf(line.slice(m.index + said.length));
        if (name !== LOADER && w === "this machine") opOff = true;
        else if (why === null || why === "this machine") why = w;
      } else if (m.index > 0 && /[A-Za-z0-9_]/.test(line[m.index - 1]!)) continue;
      else if (name !== LOADER) {
        const i = byName.get(loader + " " + name);
        if (i == null) continue;
        const detail = line.slice(m.index + said.length - 1, next.done ? undefined : next.value.index);
        const t = /\| tp (\d{1,4}) rank (\d{1,4})(?=\s|$)/.exec(detail);
        const seen = ranks.get(i) ?? new Set<number>();
        if (t) {
          const total = Number(t[1]), rank = Number(t[2]);
          if (total < 1 || rank >= total || (tps.has(i) && total !== tps.get(i)) ||
              /\|\s*tp\b/.test(detail.slice(0, t.index)) || /\|\s*tp\b/.test(detail.slice(t.index + t[0].length))) rankUnclear = true;
          else { tps.set(i, total); seen.add(rank); }
        } else if (/\|\s*tp\b/.test(detail)) rankUnclear = true;
        // A rankless announcement is valid on its own. It cannot fill a
        // missing rank zero when the same op also announces multiple ranks.
        ranks.set(i, seen);
      }
    }
  }
  if (why !== null) return { on: false, why };
  if (opOff && !ranks.size) return { on: false, why: "this machine" };
  if (!whole || !ops || !ranks.size) return { on: null, why: null };
  // Every signed op ON, on every rank its line names: the whole kit. Fewer: on in part.
  const every = ops.every((_, i) => {
    const seen = ranks.get(i);
    if (seen === undefined) return false;
    for (let r = 0; r < (tps.get(i) ?? 0); r++) if (!seen.has(r)) return false;
    return true;
  });
  return { on: true, why: null, ...(opOff || rankUnclear || !every ? { part: true as const } : {}) };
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

/** The last value of `--name value` or `--name=value` given to the engine. Only an absent option gives undefined. */
function word(extra: readonly string[], name: string): string | undefined {
  let v: string | undefined;
  extra.forEach((w, i) => {
    if (w === `--${name}`) v = extra[i + 1] ?? "";
    else if (w.startsWith(`--${name}=`)) v = w.slice(name.length + 3);
  });
  return v;
}

/** An unclear override must never direct a health check to the kit's default port. */
export function servePort(serve: UkKit["serve"], extra: readonly string[] = []): number | null {
  const given = word(extra, "port");
  if (given !== undefined && !/^[0-9]+$/.test(given)) return null;
  const port = given === undefined ? serve.port : Number(given);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/**
 * The engine's health address on this machine: the kit's own path and port, with the port and host the person passed after
 * the double dash. null when the kit names no path, or a word given is not one the CLI reads: then nothing is asked.
 */
export function healthUrl(serve: UkKit["serve"], extra: readonly string[] = []): string | null {
  const port = servePort(serve, extra);
  const host = word(extra, "host") ?? "127.0.0.1";
  if (serve.health === null || port === null) return null;
  // Every address of the machine answers on the loopback too.
  if (["0.0.0.0", "::", "localhost", "127.0.0.1"].includes(host)) return `http://127.0.0.1:${port}${serve.health}`;
  return isIPv4(host) ? `http://${host}:${port}${serve.health}` : null;
}

/** How long one look at the health address waits. */
const LOOK_MS = 3_000;

/**
 * Does `url` answer 200 now? Asked of this machine itself, never through a proxy: fetch hands even a loopback address to
 * the one HTTP_PROXY names, so the look would leave the machine and read the proxy's answer as the engine's.
 * A readiness deadline is measured on the same monotonic clock as the caller.
 */
export async function answers(url: string, { deadline = Infinity, signal }: { deadline?: number; signal?: AbortSignal } = {}): Promise<boolean> {
  let req: ClientRequest | undefined;
  let cancel: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const until = Math.min(deadline, performance.now() + LOOK_MS);
    if (!(until > performance.now()) || signal?.aborted) return false;
    const { get } = await import("node:http");
    const left = until - performance.now();
    if (left <= 0 || signal?.aborted) return false;
    return await new Promise<boolean>((done, fail) => {
      cancel = () => done(false);
      signal?.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(cancel, Math.ceil(left));
      req = get(url, { agent: false }, (r) => {
        r.on("error", () => {});
        done(r.statusCode === 200 && performance.now() < until);
      });
      req.on("error", fail);
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    if (cancel) signal?.removeEventListener("abort", cancel);
    req?.destroy();
  }
}

/** The most of the log read: an engine writes well under it before it serves. */
export const LOG_MAX = 16 * 1024 * 1024;

/** Captured from the append descriptor immediately before a detached launch. Never persisted. */
interface LogMark { dev: bigint; ino: bigint; size: number; edge: string }

const openLogReader = (path: string) => openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));

// A truncate followed by regrowth can pass the length check. Compare only the boundary,
// even on a large old log. Identical bytes at this offset cannot distinguish a rewrite.
function logEdge(fd: number, size: number): string | null {
  if (size === 0) return "";
  const bytes = Buffer.alloc(Math.min(size, 64));
  if (readSync(fd, bytes, 0, bytes.length, size - bytes.length) !== bytes.length) return null;
  return createHash("sha256").update(bytes).digest("hex");
}

export function logEnd(path: string, writer: number): LogMark | null {
  try {
    const st = fstatSync(writer, { bigint: true });
    const size = Number(st.size);
    if (!st.isFile() || !Number.isSafeInteger(size) || size < 0) return null;
    const fd = openLogReader(path);
    try {
      const seen = fstatSync(fd, { bigint: true });
      if (seen.dev !== st.dev || seen.ino !== st.ino || seen.size !== st.size) return null;
      const edge = logEdge(fd, size);
      return edge === null ? null : { dev: st.dev, ino: st.ino, size, edge };
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** Foreground reads start at zero. A detached start needs its own known, unchanged append boundary. */
export function readLog(path: string, ops: readonly KitOp[] | null, mark?: LogMark | null): KitOn {
  if (mark === null) return { on: null, why: null };
  try {
    const fd = openLogReader(path);
    try {
      const st = fstatSync(fd, { bigint: true });
      const size = Number(st.size);
      const start = mark?.size ?? 0;
      if (!st.isFile() || !Number.isSafeInteger(size) || size < start ||
          (mark && (st.dev !== mark.dev || st.ino !== mark.ino))) return { on: null, why: null };
      const whole = size - start <= LOG_MAX;
      const buf = Buffer.alloc(Math.min(LOG_MAX, size - start));
      const n = readSync(fd, buf, 0, buf.length, start);
      // Check after the read so a cut and regrowth during the read is visible too.
      if (mark && (n !== buf.length || logEdge(fd, start) !== mark.edge)) return { on: null, why: null };
      return kitOnIn(buf.toString("utf8", 0, n), ops, whole && n === buf.length);
    } finally {
      closeSync(fd);
    }
  } catch {
    return { on: null, why: null };
  }
}

/** A watch of one start: `read` is what it said, null until then. `stop` ends it, and it says nothing more. */
export interface KitWatch {
  /** A write was lost before readiness. The remaining lines can say OFF, never ON. */
  lostLog(): void;
  read(): KitOn | null;
  stop(): void;
}

/**
 * Wait until the engine answers its health address, then read its log once and hand `say` what it says. Only what the engine
 * wrote before it answered is read, so no request's text is ever in it. Past `limitMs` (the time the kit's own verify gives
 * an engine to get ready) it says once that nothing was read, and looks no more. It never stops or holds the engine.
 */
export function watchKit(url: string, log: string, say: (k: KitOn, answered: boolean) => void, o: {
  ops: readonly KitOp[] | null; limitMs: number; everyMs?: number;
  /** The new foreground child must still match its selected private folder. */
  beforeReady?: () => boolean;
}): KitWatch {
  const deadline = performance.now() + o.limitMs;
  const controller = new AbortController();
  let over = false;
  let found: KitOn | null = null;
  let lost = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async (): Promise<void> => {
    const answered = await answers(url, { deadline, signal: controller.signal });
    if (over) return;
    const left = deadline - performance.now();
    const up = answered && left > 0;
    if (up || left <= 0) {
      over = true;
      if (up && o.beforeReady?.() === false) return;
      found = up ? readLog(log, o.ops) : { on: null, why: null };
      if (lost && found.on === true) found = { on: null, why: null };
      say(found, up);
    } else timer = setTimeout(() => void look(), Math.min(o.everyMs ?? 2_000, Math.ceil(left)));
  };
  void look();
  return {
    lostLog: () => { lost = true; },
    read: () => found,
    stop: () => {
      over = true;
      clearTimeout(timer);
      controller.abort();
    },
  };
}
