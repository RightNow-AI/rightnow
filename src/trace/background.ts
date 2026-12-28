import { resolve } from "node:path";
import type { Command } from "../commands.ts";
import type { Parsed } from "../core/args.ts";
import { showTraceEndpoint } from "./endpoint.ts";
import { CliError } from "../core/errors.ts";
import { pathArg, pathText, sameFileKey } from "../core/files.ts";
import { MCP_CALL_WAIT_S, nextStep, type AgentEvent, type Io, type Next, type Result } from "../core/output.ts";

/**
 * A trace window over MCP (trace metrics, trace record). The window may be longer than one tool call waits (Io.waitCapS,
 * set by the MCP server in code), so such a call runs the command here, in this server's process, and returns as soon
 * as the window runs, with data.state watching or recording. The same call again (the same tool, the same arguments)
 * waits at most one call's wait for it, then answers where it stands again, or the command's own result once the
 * window ended, exactly as the shell prints it. The window is never shortened: it is the one asked for. A window that
 * ends within one call's wait runs in that call, as before, and a stop of that call stops it.
 *
 * The window lives as long as this server. When its client closes the server, the window is stopped as Ctrl-C stops it
 * (stopBackground): trace metrics then writes nothing, since a shorter window is not the one asked for, and trace record
 * writes what passed through by then, or nothing when no request did. One window a file at a time: a call with other
 * arguments for the same file while one runs is refused (call_running).
 */

/** The state a running window answers with, which is also the event its command sends once the window runs. */
export type WindowState = "watching" | "recording";

interface Job {
  /** The call's arguments as one key: only the same call reads this window. */
  key: string;
  state: WindowState;
  started_ms: number;
  seconds: number;
  /** Maximum additional time for replies that began in a recording window. */
  finishSeconds: number;
  /** The address the person's client is pointed at (trace record), from the command's own event. */
  listen: string | null;
  out: string;
  /** out as one key however it is spelled (files.ts sameFileKey): the key of JOBS. */
  at: string;
  stop: AbortController;
  done: Promise<void>;
  end: { result: Result } | { error: unknown } | null;
  /** The call the window runs in, while one does: its progress events go there. */
  attached: ((e: AgentEvent) => void) | null;
  next: Next | null;
}

const JOBS = new Map<string, Job>();

/**
 * The same call, as one key: the command line the tool's arguments became (mcp.ts argvOf), so the order of the arguments,
 * a number given as text (60 or "60") and a false switch left out or given all read as the same call. A next followed as
 * it is (its numbers typed by the tool's schema) is then the call it names.
 */
function callKey(parsed: Parsed): string {
  return JSON.stringify([parsed.words, [...parsed.flags.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)), parsed.rest]);
}

/** Waits ms, or less when the signal stops it. Never fails. */
function nap(ms: number, ended: Promise<void>, signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal?.aborted) return done();
    const timer = setTimeout(finish, ms);
    function finish(): void {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      done();
    }
    signal?.addEventListener("abort", finish, { once: true });
    void ended.then(finish); // A completed window must not keep the process alive for the rest of the poll.
  });
}

function settle(job: Job): Result {
  JOBS.delete(job.at);
  const end = job.end!;
  if ("error" in end) throw end.error;
  return end.result;
}

/** Keep the same call as next only if the address is safe to repeat. */
function standing(job: Job, command: Command): Result {
  const started = new Date(job.started_ms).toISOString();
  const ends = new Date(job.started_ms + job.seconds * 1000).toISOString();
  const finishing = job.finishSeconds > 0 && Date.now() >= job.started_ms + job.seconds * 1000;
  const what = job.state === "watching" ? "Watching the engine's metrics" : `Recording what passes through ${job.listen ?? "the recorder"}`;
  return {
    command: command.words.join(" "),
    data: { state: job.state, seconds: job.seconds, started_utc: started, ends_utc: ends, ...(job.state === "recording" ? { listen: finishing ? null : job.listen, finish_seconds: job.finishSeconds } : {}), out: job.out },
    text: (finishing ? "Waiting for outstanding replies." : `${what} until ${ends}.`) +
      (job.finishSeconds ? ` Replies have up to ${job.finishSeconds} more seconds.` : "") +
      ` The trace is written to ${pathText(job.out)} when finished. Call it again with the same arguments to read it.`,
    ...(job.next && { next: [job.next] }),
  };
}

/** The same call as a next step: the shell line beside it, and the tool's arguments as they were given. */
function sameCall(command: Command, args: Record<string, unknown>): Next | null {
  // The original arguments still identify the window. A shortened address would start a different call.
  const field = command.words[1] === "metrics" ? "url" : "upstream";
  if (!showTraceEndpoint(args[field], field) || (typeof args.out === "string" && pathText(args.out) !== args.out)) return null;
  const flags: Record<string, string | true | undefined> = {};
  for (const [k, v] of Object.entries(args)) flags[k] = v === true ? true : v === false || v === null || v === undefined ? undefined : String(v);
  return { ...nextStep(command.words, null, flags), arguments: { ...args } };
}

/**
 * Run a trace window's tool call: the command with its parsed arguments, and the tool's arguments as the call gave them.
 * `state` names the event the command sends once its window runs (the event's seconds say how long the window is).
 */
export async function windowCall(command: Command, parsed: Parsed, args: Record<string, unknown>, io: Io, state: WindowState): Promise<Result> {
  if (io.signal?.aborted) throw new CliError("call_cancelled", "The call was cancelled before the trace window opened.", "stopped");
  const called = Date.now();
  const cap = Math.min(MCP_CALL_WAIT_S, io.waitCapS ?? MCP_CALL_WAIT_S);
  const out = typeof args.out === "string" && args.out !== "" ? resolve(pathArg(args.out)) : null;
  if (out === null) return command.run(parsed, io);
  const key = callKey(parsed);
  // One window a file: the same file spelled another way (its case on Windows, a link to its folder) is the same file.
  const at = sameFileKey(out);
  const known = JOBS.get(at);
  if (known && known.key !== key) {
    if (known.end === null) throw new CliError("call_running", "A trace window into that file still runs in this server.", "refused", "Call it again with the arguments it started with to read it, or give another out.");
    JOBS.delete(at); // an ended window nobody read: its file is written, and this call is another one
  } else if (known) {
    // The same call again: wait at most one call's wait for the window to end.
    known.attached = io.onEvent ?? null;
    const left = known.started_ms + (known.seconds + known.finishSeconds) * 1000 - Date.now();
    await nap(Math.max(0, Math.min(cap * 1000, left + 1000)), known.done, io.signal);
    known.attached = null;
    return known.end ? settle(known) : standing(known, command);
  }

  let begun!: (e: AgentEvent) => void;
  const running = new Promise<AgentEvent>((r) => (begun = r));
  const job: Job = { key, state, started_ms: Date.now(), seconds: 0, finishSeconds: 0, listen: null, out, at, stop: new AbortController(), done: Promise.resolve(), end: null, attached: io.onEvent ?? null, next: sameCall(command, args) };
  const onEvent = (e: AgentEvent): void => {
    if (e.event === state) begun(e);
    job.attached?.(e);
  };
  // The window has its own stop: it outlives this call. Its io writes nothing a person reads (it runs under --json).
  const wio: Io = { ...io, signal: job.stop.signal, onEvent };
  job.done = command.run(parsed, wio).then(
    (result) => void (job.end = { result }),
    (error) => void (job.end = { error }),
  );
  JOBS.set(at, job);
  // While this call runs, a stop of it stops the window, as a stop of the shell's command does.
  const stopWith = (): void => job.stop.abort();
  if (io.signal?.aborted) stopWith();
  io.signal?.addEventListener("abort", stopWith, { once: true });
  try {
    const first = await Promise.race([running, job.done.then(() => null)]);
    if (job.stop.signal.aborted) await job.done;
    if (first === null || job.end) return settle(job);
    job.started_ms = Date.now();
    job.seconds = typeof first.seconds === "number" && Number.isFinite(first.seconds) ? first.seconds : 0;
    job.finishSeconds = state === "recording" && typeof first.finish_seconds === "number" ? first.finish_seconds : 0;
    job.listen = typeof first.listen === "string" ? first.listen : null;
    // The call's own wait counts from when it was made: a slow first read of the engine leaves less of it for the window.
    const budget = job.started_ms - called + (job.seconds + job.finishSeconds) * 1000;
    // Leave time to write the trace at the exact duration boundary, even on a coarse clock.
    if (budget < cap * 1000 || (job.finishSeconds === 0 && budget === cap * 1000)) {
      // It ends within this call: it runs in it, as before.
      await job.done;
      return settle(job);
    }
    return standing(job, command);
  } finally {
    io.signal?.removeEventListener("abort", stopWith);
    job.attached = null;
  }
}

/** Stop every window still running in this server, as Ctrl-C does: a watch writes nothing, a recording what passed through. */
export async function stopBackground(): Promise<void> {
  const jobs = [...JOBS.values()];
  for (const j of jobs) j.stop.abort();
  await Promise.allSettled(jobs.map((j) => j.done));
  JOBS.clear();
}
