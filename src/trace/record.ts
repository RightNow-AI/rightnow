import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { freshOut, pathArg, pathText, serializeTrace, traceNext, traceNextText, writeOutFile } from "../core/files.ts";
import { event, fitHint, fmt, nextStep, terminalWidth, type Io, type Result } from "../core/output.ts";
import { completionEvents } from "../core/sse.ts";
import { VERSION } from "../core/version.ts";
import type { Command } from "../commands.ts";
import { completionFailure } from "../core/completion.ts";
import { COLUMNS, MAX_ROWS, check, nowUtc, summarize, traceFields, traceSha256, type Row } from "./trace.ts";
import { showTraceEndpoint } from "./endpoint.ts";

/**
 * `rightnow trace record`: a loopback-only pass-through proxy in front of the customer's own engine. The client is
 * pointed at the recorder. The response passes through one stream. Only arrival times, stream flags and token counts
 * enter the trace. The parser holds transient bytes to read the request's stream flag and the response's usage object.
 * A client disconnect cancels upstream work. Failed requests are never retried.
 *
 * Only the listener is restricted to loopback. Real headers and bodies reach the selected upstream.
 */

const MAX_PARSE = 64 * 1024 * 1024;
const FINISH_SECONDS = 10;
const IDLE_SECONDS = 10; // Bun's normal HTTP idle limit, independent of the recording's shutdown budget.
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "proxy-authenticate",
  "proxy-authorization",
  "host",
]);

/** A JSON object (never an array or null), read field by field. */
function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Never round invalid evidence into a token count. */
function token(v: unknown): number | null {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

function withoutHop(h: Headers): Headers {
  const out = new Headers();
  for (const [k, v] of h) if (!HOP_BY_HOP.has(k.toLowerCase())) out.append(k, v);
  return out;
}

/** Toward the engine: no compression asked for, so the usage reader sees plain bytes. */
function toEngine(h: Headers): Headers {
  const out = withoutHop(h);
  out.set("accept-encoding", "identity"); // deleting it lets fetch ask for gzip, br and zstd itself
  return out;
}

/** Back to the client: fetch already undid any compression, so the encoding and length headers no longer describe the body. */
function toClient(h: Headers): Headers {
  const out = withoutHop(h);
  if (out.has("content-encoding")) {
    out.delete("content-encoding");
    out.delete("content-length");
  }
  return out;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const c of chunks) n += c.byteLength;
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** Explicit completion failures can carry partial token counts even with HTTP 200. */
function failed(j: Record<string, unknown>): boolean {
  if (completionFailure(j)) return true;
  if (j.choices === undefined) return false;
  return !Array.isArray(j.choices) || j.choices.some((choice) => !isObj(choice));
}

type Usage = { row: Row; cacheDefaulted: boolean };

/** A fully received usage event may be the final event even when the server omits [DONE].
 * A count from before a later output, malformed data or an error is never a final count. */
function streamedUsage(stream: number, at: number) {
  let last: Usage | null = null;
  const events = completionEvents((j) => {
    if (!isObj(j) || failed(j)) return false;
    if (Array.isArray(j.choices) && j.choices.length) last = null;
    if (j.usage != null) last = isObj(j.usage) ? usageRow(j.usage, stream, at) : null;
    return true;
  });
  return {
    push: events.push,
    result() {
      const end = events.end();
      return end === "done" || end === "eof" ? last : null;
    },
  };
}

/** Only successful completion requests need a usage reader. */
function responseUsage(contentType: string, stream: number, at: number) {
  if (contentType.split(";", 1)[0]?.trim().toLowerCase() === "text/event-stream") return streamedUsage(stream, at);
  const chunks: Uint8Array[] = [];
  let total = 0;
  return {
    push(chunk: Uint8Array) {
      total += chunk.byteLength;
      if (total <= MAX_PARSE) chunks.push(chunk);
      else chunks.length = 0;
    },
    result: () => jsonUsage(chunks, stream, at),
  };
}

/** One reader for every reply. Pull on demand and count only at EOF. */
function forwardedBody(src: ReadableStream<Uint8Array>, counts: ReturnType<typeof responseUsage> | null, finish: (usage: Usage | null) => void, broken: () => void): ReadableStream<Uint8Array> {
  const reader = src.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (next.done) {
          finish(counts?.result() ?? null);
          controller.close();
          return;
        }
        counts?.push(next.value);
        controller.enqueue(next.value);
      } catch {
        finish(null);
        broken();
        controller.error(new Error("The upstream response ended early."));
      }
    },
    cancel() {
      finish(null);
      return reader.cancel().catch(() => {});
    },
  });
}

function jsonUsage(chunks: Uint8Array[], stream: number, at: number): Usage | null {
  if (chunks.length === 0) return null;
  try {
    const j: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(concat(chunks)));
    return isObj(j) && !failed(j) && isObj(j.usage) ? usageRow(j.usage, stream, at) : null;
  } catch {
    return null;
  }
}

function usageRow(usage: Record<string, unknown>, stream: number, at: number): Usage | null {
  const input = token(usage.prompt_tokens);
  const output = token(usage.completion_tokens);
  const details = usage.prompt_tokens_details;
  if (details != null && !isObj(details)) return null;
  const cachedRaw = details?.cached_tokens;
  const cached = cachedRaw === undefined || cachedRaw === null ? 0 : token(cachedRaw);
  if (input === null || output === null || cached === null) return null;
  // The contract caps these; a bigger number is a bad count, not a row that would refuse the whole trace later.
  if (input > 10_000_000 || output > 1_000_000 || cached > input) return null;
  return { row: [at, input, cached, output, stream, 0, 0, 0], cacheDefaulted: cachedRaw == null };
}

/**
 * The upstream's base address (origin and any path prefix), refused unless it is a bare http(s) URL. `flag` names the
 * flag it came from in the words (bench and detect take --url).
 */
export function upstreamBase(v: string, flag = "--upstream"): string {
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw usage(`${flag} must be a URL like http://127.0.0.1:8000.`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw usage(`${flag} must start with http:// or https://.`);
  if (u.username !== "" || u.password !== "") throw usage(`${flag} must not carry a username or password.`);
  if (u.search !== "" || u.hash !== "") throw usage(`${flag} must not carry a query or hash.`);
  return u.origin + (u.pathname === "/" ? "" : u.pathname);
}

/** The listen address: loopback only, so no other machine can reach the recorder. */
function parseListen(v: string): { host: string; port: number } {
  const shape = "--listen must look like 127.0.0.1:8001, localhost:8001 or [::1]:8001.";
  let host: string;
  let portPart: string;
  if (v.startsWith("[")) {
    const m = /^\[(::1)\]:(\d+)$/.exec(v);
    if (m === null) throw usage(shape);
    host = m[1]!;
    portPart = m[2]!;
  } else {
    const i = v.lastIndexOf(":");
    if (i <= 0) throw usage(shape);
    host = v.slice(0, i);
    portPart = v.slice(i + 1);
  }
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
    throw usage("--listen must be the loopback address only (127.0.0.1, localhost or [::1]): the recorder must not be reachable from other machines.");
  }
  const port = Number(portPart);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw usage("--listen port must be a whole number from 1 to 65535.");
  return { host, port };
}

/** What a recording kept: its rows, how many requests it counted and skipped, and how many it left out once full. */
export interface Recorded {
  rows: Row[];
  recorded: number;
  /** Kept rows with no readable boolean stream flag. The v1 recording default is 0. */
  stream_defaulted?: number;
  cache_defaulted?: number;
  skipped: number;
  /** Subset of skipped that the engine answered with an error status, and the last such status. */
  refused?: { requests: number; status: number };
  /** Subset of skipped still awaiting a complete answer at the end of the grace period. */
  timed_out: number;
  /** Requests counted after the trace held maxRows, the most one trace takes: passed through, never kept. */
  left_out: number;
}

/**
 * Start the pass-through recorder. Every request is forwarded to the upstream unchanged (method, path, query,
 * headers and body, minus hop-by-hop headers) and the answer streamed back unchanged; recording requests (POST to a
 * chat or completions path) have usage counted as the answer passes through. Port 0 picks a free port.
 * It keeps at most maxRows rows (MAX_ROWS, the most one trace takes), the first requests to finish counting: past that
 * every request still passes through, onFull is called once, and the rest are only counted (left_out), so the window
 * ends with a trace that is whole. onBroken is called once, when the engine first breaks an answer off or sends one that
 * nobody can pass on.
 */
export function startRecorder(o: { upstream: string; host: string; port: number; maxRows?: number; onFull?: () => void; onBroken?: () => void; finishMs?: number }): { port: number; stop(): Promise<Recorded> } {
  const base = upstreamBase(o.upstream);
  const maxRows = o.maxRows ?? MAX_ROWS;
  const entries: Row[] = [];
  const pending = new Set<() => void>();
  let closing: Promise<Recorded> | undefined;
  let skipped = 0;
  let refused: Recorded["refused"];
  let leftOut = 0;
  let streamDefaulted = 0;
  let cacheDefaulted = 0;
  let broke = false;
  const broken = () => {
    if (broke) return;
    broke = true;
    o.onBroken?.();
  };

  const server = Bun.serve({
    port: o.port,
    // Without these two Bun prints this program's own code here and sends the client a page of it, a page that also names
    // folders of this computer. The client gets one closed word, and an answer that had begun just ends, as the engine's did.
    development: false,
    error() {
      broken();
      return new Response('{"error":{"code":"upstream_invalid"}}', { status: 502, headers: { "content-type": "application/json" } });
    },
    idleTimeout: IDLE_SECONDS,
    hostname: o.host === "[::1]" ? "::1" : o.host,
    async fetch(req, server) {
      if (closing) return new Response(null, { status: 503, headers: { connection: "close" } });
      const url = new URL(req.url);
      const recording = req.method === "POST" && (url.pathname.endsWith("/v1/chat/completions") || url.pathname.endsWith("/v1/completions"));
      const at = Date.now();
      let stream: 0 | 1 | null = null;
      // Track from arrival, including requests still waiting for the engine's first byte.
      const skip = () => finish(null);
      function finish(usage: Usage | null): void {
        if (!pending.delete(skip)) return;
        req.signal.removeEventListener("abort", skip);
        if (usage === null || req.signal.aborted) skipped++;
        else if (entries.length >= maxRows) {
          if (leftOut++ === 0) o.onFull?.();
        } else {
          if (stream === null) streamDefaulted++;
          if (usage.cacheDefaulted) cacheDefaulted++;
          entries.push(usage.row);
        }
      }
      if (recording) {
        pending.add(skip);
        req.signal.addEventListener("abort", skip, { once: true });
      }
      let body: Uint8Array<ArrayBuffer>;
      try {
        body = new Uint8Array(await req.arrayBuffer());
      } catch {
        skip();
        return new Response(null, { status: 400 });
      }
      if (recording && body.byteLength > 0 && body.byteLength <= MAX_PARSE) {
        try {
          const j: unknown = JSON.parse(new TextDecoder().decode(body));
          // The only field ever read from a request: whether the client asked for a stream. The text is not kept.
          if (isObj(j) && typeof j.stream === "boolean") stream = j.stream ? 1 : 0;
        } catch {}
      }
      let up: Response;
      try {
        const withBody = req.method !== "GET" && req.method !== "HEAD";
        // Any engine reply can pause. The client can still cancel it, and close() bounds shutdown.
        // The client's key and its prompt never reach Bun's request log (verbose false, as every request rightnow sends:
        // api/client.ts).
        up = await fetch(base + url.pathname + url.search, {
          method: req.method, headers: toEngine(req.headers), body: withBody ? body : undefined,
          redirect: "manual", verbose: false, timeout: false, signal: req.signal,
        });
      } catch {
        skip();
        return new Response('{"error":{"code":"upstream_unreachable"}}', { status: 502, headers: { "content-type": "application/json" } });
      }
      const init = { status: up.status, headers: toClient(up.headers) };
      if (recording && up.status >= 400) refused = { requests: (refused?.requests ?? 0) + 1, status: up.status };
      if (!up.ok || up.body === null) skip();
      if (up.body === null) return new Response(null, init);
      const counts = recording && up.ok ? responseUsage(up.headers.get("content-type") ?? "", stream ?? 0, at) : null;
      // The client sends its whole workload through this listener, including replies we never count.
      server.timeout(req, 0);
      return new Response(forwardedBody(up.body, counts, (row) => {
        // Bun keeps the override on an idle keep-alive socket after EOF.
        if (!req.signal.aborted) server.timeout(req, IDLE_SECONDS);
        finish(row);
      }, () => {
        // A client that went away ends the read as well, and that is no fault of the engine.
        if (!req.signal.aborted) broken();
      }), init);
    },
  });

  async function close(): Promise<Recorded> {
    // Stop accepting work immediately. A bounded wait also covers requests without a counting stream.
    const stopped = server.stop(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<false>((done) => {
      timer = setTimeout(() => done(false), o.finishMs ?? FINISH_SECONDS * 1000);
    });
    const complete = await Promise.race([stopped.then(() => true), deadline]);
    clearTimeout(timer);
    const timedOut = complete ? 0 : pending.size;
    for (const skip of pending) skip();
    if (!complete) void server.stop(true);
    const rows = entries.sort((a, b) => a[0] - b[0]);
    return { rows, recorded: rows.length, skipped, timed_out: timedOut, left_out: leftOut,
      ...(refused ? { refused } : {}),
      ...(streamDefaulted ? { stream_defaulted: streamDefaulted } : {}),
      ...(cacheDefaulted ? { cache_defaulted: cacheDefaulted } : {}) };
  }

  return { port: server.port as number, stop: () => closing ??= close() };
}

/** Stop accepting work when the recording window ends or the caller asks to finish. */
function wait(seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, seconds * 1000);
    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
    if (signal.aborted) done();
  });
}

/** A free port on the loopback address `host` now, for a refusal's next step. 0 when none could be read. */
function freePort(host: string): number {
  try {
    const s = Bun.serve({ port: 0, hostname: host, fetch: () => new Response(null, { status: 404 }) });
    const port = s.port as number;
    s.stop(true);
    return port;
  } catch {
    return 0;
  }
}

/** The address as --listen takes it: an IPv6 host in brackets. */
const listenOf = (host: string, port: number): string => (host === "::1" ? `[::1]:${port}` : `${host}:${port}`);

export const RECORD_COMMAND: Command = {
  words: ["trace", "record"],
  summary: "Record a local trace. The listener forwards real requests and headers to the chosen upstream. The file keeps counts, arrival times and request stream flags, never prompts or answers.",
  params: [
    { name: "upstream", type: "string", required: true, description: "The engine to record, e.g. http://127.0.0.1:8000." },
    { name: "listen", type: "string", description: "Where to listen, loopback only (default 127.0.0.1:8001)." },
    { name: "seconds", type: "number", numeric: { minimum: 10, maximum: 86_400, default: 3_600 }, description: "Accept requests for 10 to 86400 seconds (default 3600). Allow up to 10 more seconds for replies." },
    { name: "out", type: "string", required: true, description: "Where to write the trace (rightnow-trace.v1 JSON)." },
    { name: "force", type: "boolean", description: "Replace --out if it exists." },
  ],
  booleans: ["force"],
  readOnly: false,
  changesMachine: false,
  // It passes the client's requests on to the engine its call names, beyond this machine (an MCP host reads it as
  // openWorldHint).
  sendsOut: true,
  async run(p: Parsed, io: Io): Promise<Result> {
    if (io.signal?.aborted) throw new CliError("call_cancelled", "The call was cancelled before recording began.", "stopped");
    only(p, ["upstream", "listen", "seconds", "out", "force"]);
    const listenRaw = str(p, "listen") ?? "127.0.0.1:8001";
    const { host, port } = parseListen(listenRaw);
    const upstream = req(p, "upstream", "the engine to record, e.g. http://127.0.0.1:8000");
    upstreamBase(upstream);
    const seconds = num(p, "seconds", 10, 86_400) ?? 3_600;
    // Checked before the window: a recording that took an hour is never lost to an --out that could not be written.
    const out = freshOut(pathArg(req(p, "out", "where to write the trace")), bool(p, "force"));
    // Keep listening through the final write. Repeated signals cannot shorten the grace period.
    // Only a standalone CLI owns SIGTERM. The MCP host manages its own process and cancels calls through io.signal.
    const stop = new AbortController();
    const finish = () => stop.abort();
    process.on("SIGINT", finish);
    if (io.entry === "shell") process.on("SIGTERM", finish);
    try {
      return await recordAndWrite();
    } finally {
      process.removeListener("SIGINT", finish);
      if (io.entry === "shell") process.removeListener("SIGTERM", finish);
    }
    async function recordAndWrite() {
    // Once the trace holds the most it takes: said once, and the window goes on, so the client pointed here keeps working.
    const onFull = (): void => {
      event(io, { event: "record_full", rows: MAX_ROWS });
      if (!io.json) io.err(`The trace holds ${fmt(MAX_ROWS)} requests, the most one trace takes. Requests still pass through, but no more are kept. Ctrl-C ends the window and allows up to ${FINISH_SECONDS} s for replies.`);
    };
    // Said once, to a person alone: the client saw the same break, and data.skipped counts the request.
    const onBroken = (): void => { if (!io.json) io.err("The engine broke an answer off, or sent one that cannot be passed on. That request is not in the trace. Recording goes on."); };
    let rec: ReturnType<typeof startRecorder>;
    try {
      rec = startRecorder({ upstream, host, port, onFull, onBroken });
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      if (code !== "EADDRINUSE" && code !== "EACCES") throw e;
      // Another program holds the address (the default 8001 is a common engine port), or this user may not use it.
      const free = freePort(host === "[::1]" ? "::1" : host);
      const listen = free > 0 ? listenOf(host === "[::1]" ? "::1" : host, free) : null;
      const next = listen && pathText(out) === out && showTraceEndpoint(upstream, "upstream") ? [nextStep(["trace", "record"], null, { upstream, listen, seconds, out, force: bool(p, "force") ? true : undefined })] : undefined;
      throw new CliError("listen_busy", code === "EADDRINUSE" ? "Another program already listens on the --listen address, so nothing was recorded." : "This user may not listen on the --listen port, so nothing was recorded.", "refused",
        listen ? `Pass --listen ${listen}, a loopback port free now, and point the client there.` : "Pass --listen with another loopback port above 1024, and point the client there.", { next });
    }
    let counts: Recorded;
    try {
      if (!io.json) io.err(`Recording: point the client at http://${listenRaw}. After ${seconds} s or Ctrl-C, new requests stop. Replies have up to ${FINISH_SECONDS} s to finish before the trace is written to ${pathText(out)}.`);
      event(io, { event: "recording", listen: `http://${listenRaw}`, seconds, finish_seconds: FINISH_SECONDS, out, ...(pathText(out) !== out && { untrusted: ["out"] }) });
      await wait(seconds, io.signal ? AbortSignal.any([stop.signal, io.signal]) : stop.signal);
    } finally {
      counts = await rec.stop();
    }
    if (counts.rows.length === 0) {
      // Where only some were refused, the engine works: what the others lacked is the thing to mend.
      const refused = counts.refused && counts.refused.requests >= counts.skipped ? counts.refused : undefined;
      throw new CliError(
        "trace_empty",
        refused ? `The engine answered ${refused.requests} of ${counts.skipped} requests with an error, the last one with ${refused.status}.` : "No completed request had usable token counts.",
        "refused",
        refused ? "Make one request work against the engine itself first. Then record again." : counts.timed_out ? "Some replies were still open after 10 seconds. Allow more time before ending the recording."
          : "Point the client at the listen address, and ask for usage in streamed answers (stream_options.include_usage).",
        { data: { skipped: counts.skipped, timed_out: counts.timed_out } },
      );
    }
    const t0 = counts.rows[0]![0];
    const rows: Row[] = counts.rows.map((r) => [r[0] - t0, r[1], r[2], r[3], r[4], 0, 0, 0]);
    const duration_s = rows[rows.length - 1]![0] / 1000;
    const trace = check({
      schema: "rightnow-trace.v1",
      source: "record",
      arrivals: "measured",
      counts: "engine",
      engine: "unknown",
      created_utc: nowUtc(),
      cli_version: VERSION,
      duration_s,
      columns: COLUMNS,
      rows,
    });
    // A file made at --out during the recording is never replaced: the trace is kept beside it, and named.
    const where = writeOutFile(out, serializeTrace(trace), { force: bool(p, "force"), keep: { noun: "trace", next: traceNext } });
    const after = traceNextText(where);
    const full = counts.left_out > 0;
    const defaults = counts.stream_defaulted ?? 0;
    const missingCache = counts.cache_defaulted ?? 0;
    const summary = summarize(trace, defaults, missingCache);
    const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : 80;
    const details = [
      `  ${fmt(counts.recorded)} ${counts.recorded === 1 ? "request" : "requests"} recorded. Kept arrivals span ${trace.duration_s} s.`,
      `  ${fmt(counts.skipped)} skipped with failed or incomplete replies or missing counts.`,
      "  Source record, arrivals measured, token counts from the engine.",
      ...(counts.timed_out ? [`  ${fmt(counts.timed_out)} of the skipped requests were still open after ${FINISH_SECONDS} s and were closed.`] : []),
      ...(full ? [`  It holds the first ${fmt(MAX_ROWS)} requests to finish, the most one trace takes: ${fmt(counts.left_out)} more passed through and were not kept.`] : []),
      "  Only timings, token counts and request stream flags were kept.",
      "  The flags cannot confirm whether replies streamed.",
      ...(missingCache ? [`  Cache use was unknown for ${fmt(missingCache)} of ${fmt(counts.recorded)} requests. Those rows store zero.`] : []),
      ...(defaults ? [`  ${fmt(defaults)} missing or unreadable stream ${defaults === 1 ? "flag" : "flags"} defaulted to 0.`] : []),
    ].join("\n");
    const text = `Trace written: ${pathText(where)}\n` + fitHint(details, width) + after.text;
    return { command: "trace record", data: { file: where, fields: traceFields(trace), recorded: counts.recorded, skipped: counts.skipped, timed_out: counts.timed_out, full, left_out: counts.left_out, summary, sha256: traceSha256(trace) }, text, next: after.next };
    }
  },
};
