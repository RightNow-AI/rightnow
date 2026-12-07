import { existsSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { pathArg, traceNext } from "../core/files.ts";
import { event, fmt, nextLine, type Io, type Result } from "../core/output.ts";
import { VERSION } from "../core/version.ts";
import type { Command } from "../commands.ts";
import { COLUMNS, check, nowUtc, summarize, type Row, type Trace } from "./trace.ts";

/**
 * `rightnow trace record`: a loopback-only pass-through proxy in front of the customer's own engine. The client is
 * pointed at the recorder; every request is forwarded unchanged and the answer streamed back unchanged, while the
 * recorder keeps, per request, ONLY numbers: when it arrived and how many tokens it carried. No request or answer
 * text is ever read past the one `stream` boolean the forwarding needs, never stored, never written. The upstream is
 * never retried: if it cannot be reached, the client gets one 502, because a trace records what the engine did.
 *
 * Only the loopback addresses are allowed, so nothing on another machine can reach the recorder, and the recorder
 * holds nothing worth reaching anyway.
 */

const MAX_PARSE = 64 * 1024 * 1024;
const SSE_TAIL = 256 * 1024;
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

/** A token count: any finite, non-negative number, rounded to the whole tokens the contract stores. */
function token(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  return Math.round(v);
}

function withoutHop(h: Headers): Headers {
  const out = new Headers();
  for (const [k, v] of h) if (!HOP_BY_HOP.has(k.toLowerCase())) out.append(k, v);
  return out;
}

/** Toward the engine: no compression asked for, so the counted branch reads plain bytes. */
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

/** The `usage` object of the last SSE chunk that carries one, or null. `data: [DONE]` and every other line are ignored. */
function lastSseUsage(text: string): Record<string, unknown> | null {
  let last: Record<string, unknown> | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload.length === 0 || payload === "[DONE]") continue;
    let j: unknown;
    try {
      j = JSON.parse(payload);
    } catch {
      continue;
    }
    if (isObj(j) && isObj(j.usage)) last = j.usage;
  }
  return last;
}

/**
 * Count one streamed-through answer. Reads only the usage numbers; a body over 64 MB, one that does not parse, an
 * answer without usable counts, or a non-integer count is skipped (null), never recorded and never echoed.
 */
async function countBody(body: ReadableStream<Uint8Array>, contentType: string, stream: number, at: number): Promise<Row | null> {
  const reader = body.getReader();
  const sse = contentType.includes("text/event-stream");
  const chunks: Uint8Array[] = [];
  let total = 0;
  let held = 0;
  let tooBig = false;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    total += next.value.byteLength;
    if (sse) {
      // A stream's usage rides on its last chunk: hold only the tail, so a long answer costs no memory.
      chunks.push(next.value);
      held += next.value.byteLength;
      while (held > SSE_TAIL && chunks.length > 1) held -= chunks.shift()!.byteLength;
    } else if (total > MAX_PARSE) tooBig = true;
    else chunks.push(next.value);
  }
  if (tooBig || chunks.length === 0) return null;
  const text = new TextDecoder().decode(concat(chunks));
  let usage: Record<string, unknown> | null = null;
  if (sse) {
    usage = lastSseUsage(text);
  } else {
    let j: unknown;
    try {
      j = JSON.parse(text);
    } catch {
      return null;
    }
    if (isObj(j) && isObj(j.usage)) usage = j.usage;
  }
  if (usage === null) return null;
  const input = token(usage.prompt_tokens);
  const output = token(usage.completion_tokens);
  const details = usage.prompt_tokens_details;
  const cachedRaw = isObj(details) ? details.cached_tokens : undefined;
  const cached = cachedRaw === undefined || cachedRaw === null ? 0 : token(cachedRaw);
  if (input === null || output === null || cached === null) return null;
  // The contract caps these; a bigger number is a bad count, not a row that would refuse the whole trace later.
  if (input > 10_000_000 || output > 1_000_000) return null;
  return [at, input, Math.min(cached, input), output, stream, 0, 0, 0];
}

/** The upstream's base address (origin and any path prefix), refused unless it is a bare http(s) URL. */
export function upstreamBase(v: string): string {
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw usage("--upstream must be a URL like http://127.0.0.1:8000.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw usage("--upstream must start with http:// or https://.");
  if (u.username !== "" || u.password !== "") throw usage("--upstream must not carry a username or password.");
  if (u.search !== "" || u.hash !== "") throw usage("--upstream must not carry a query or hash.");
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

/**
 * Start the pass-through recorder. Every request is forwarded to the upstream unchanged (method, path, query,
 * headers and body, minus hop-by-hop headers) and the answer streamed back unchanged; recording requests (POST to a
 * chat or completions path) also have their answer counted on a second branch of the body. Port 0 picks a free port.
 */
export function startRecorder(o: { upstream: string; host: string; port: number }): { port: number; stop(): { rows: Row[]; recorded: number; skipped: number } } {
  const base = upstreamBase(o.upstream);
  const entries: { at: number; row: Row }[] = [];
  const inflight = new Set<Promise<void>>();
  let recorded = 0;
  let skipped = 0;

  const server = Bun.serve({
    port: o.port,
    hostname: o.host === "[::1]" ? "::1" : o.host,
    async fetch(req) {
      const url = new URL(req.url);
      const recording = req.method === "POST" && (url.pathname.endsWith("/v1/chat/completions") || url.pathname.endsWith("/v1/completions"));
      const at = Date.now();
      const body = new Uint8Array(await req.arrayBuffer());
      let stream = 0;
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
        up = await fetch(base + url.pathname + url.search, { method: req.method, headers: toEngine(req.headers), body: withBody ? body : undefined, redirect: "manual" });
      } catch {
        if (recording) skipped++;
        return new Response('{"error":{"code":"upstream_unreachable"}}', { status: 502, headers: { "content-type": "application/json" } });
      }
      if (!recording || up.status >= 400) {
        if (recording) skipped++;
        return new Response(up.body, { status: up.status, headers: toClient(up.headers) });
      }
      const src = up.body;
      if (src === null) {
        skipped++;
        return new Response(null, { status: up.status, headers: toClient(up.headers) });
      }
      const [forClient, toCount] = src.tee();
      const task = countBody(toCount, up.headers.get("content-type") ?? "", stream, at).then(
        (row) => {
          if (row === null) skipped++;
          else {
            entries.push({ at, row });
            recorded++;
          }
        },
        () => {
          skipped++;
        },
      );
      inflight.add(task);
      void task.then(() => {
        inflight.delete(task);
      });
      return new Response(forClient, { status: up.status, headers: toClient(up.headers) });
    },
  });

  return {
    port: server.port as number,
    stop() {
      server.stop(true);
      const rows = entries.map((e) => e.row).sort((a, b) => a[0] - b[0]);
      return { rows, recorded, skipped };
    },
  };
}

/** Until the seconds are over, the person pressed Ctrl-C, or the call was stopped from outside (the MCP client). */
function wait(seconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, seconds * 1000);
    function onSigint(): void {
      done();
    }
    function done(): void {
      clearTimeout(timer);
      process.removeListener("SIGINT", onSigint);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    process.on("SIGINT", onSigint);
    signal?.addEventListener("abort", done);
    if (signal?.aborted) done();
  });
}

/** The trace file's shape, one row a line, as commands.ts writes it. */
function serializeTrace(t: Trace): string {
  const head = { ...t, rows: undefined };
  const lines = t.rows.map((r) => "    " + JSON.stringify(r));
  const top = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  return `${top},\n  "rows": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

/** Written next to its final name, then renamed: a reader never sees half a file. */
function writeTraceFile(path: string, body: string): string {
  const full = resolve(path);
  const tmp = join(dirname(full), `.${basename(full)}.${process.pid}.tmp`);
  writeFileSync(tmp, body, { mode: 0o644 });
  renameSync(tmp, full);
  return full;
}

export const RECORD_COMMAND: Command = {
  words: ["trace", "record"],
  summary: "Record a trace by passing the client's requests through to your engine for a while. Numbers only, never any text.",
  params: [
    { name: "upstream", type: "string", required: true, description: "The engine to record, e.g. http://127.0.0.1:8000." },
    { name: "listen", type: "string", description: "Where to listen, loopback only (default 127.0.0.1:8001)." },
    { name: "seconds", type: "number", description: "How long to record, 10 to 86400 (default 3600)." },
    { name: "out", type: "string", required: true, description: "Where to write the trace (rightnow-trace.v1 JSON)." },
    { name: "force", type: "boolean", description: "Replace --out if it exists." },
  ],
  booleans: ["force"],
  readOnly: false,
  changesMachine: false,
  async run(p: Parsed, io: Io): Promise<Result> {
    only(p, ["upstream", "listen", "seconds", "out", "force"]);
    const listenRaw = str(p, "listen") ?? "127.0.0.1:8001";
    const { host, port } = parseListen(listenRaw);
    const upstream = req(p, "upstream", "the engine to record, e.g. http://127.0.0.1:8000");
    upstreamBase(upstream);
    const seconds = num(p, "seconds", 10, 86_400) ?? 3_600;
    const out = pathArg(req(p, "out", "where to write the trace"));
    if (existsSync(resolve(out)) && !bool(p, "force")) {
      throw new CliError("exists", `${basename(out)} already exists.`, "refused", "Pass --force to replace it.");
    }
    // A second Ctrl-C (a launcher that passes the signal on, or an impatient hand) must not kill the CLI while it
    // writes the trace: this listener holds SIGINT from the start of the recording until the file is written.
    const hold = (): void => {};
    process.on("SIGINT", hold);
    try {
      return await recordAndWrite();
    } finally {
      process.removeListener("SIGINT", hold);
    }
    async function recordAndWrite() {
    const rec = startRecorder({ upstream, host, port });
    let counts: { rows: Row[]; recorded: number; skipped: number };
    try {
      if (!io.json) io.err(`Recording: point the client at http://${listenRaw}. It stops after ${seconds} s or Ctrl-C, then writes ${out}.`);
      event(io, { event: "recording", listen: `http://${listenRaw}`, seconds, out: resolve(out) });
      await wait(seconds, io.signal);
    } finally {
      counts = rec.stop();
    }
    if (counts.rows.length === 0) {
      throw new CliError(
        "trace_empty",
        "No request with token counts passed through.",
        "refused",
        "Point the client at the listen address, and ask for usage in streamed answers (stream_options.include_usage).",
      );
    }
    const t0 = counts.rows[0]![0];
    const rows: Row[] = counts.rows.map((r) => [r[0] - t0, r[1], r[2], r[3], r[4], 0, 0, 0]);
    const duration_s = Math.round(rows[rows.length - 1]![0] / 10) / 100;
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
    const where = writeTraceFile(out, serializeTrace(trace));
    const next = traceNext(where);
    const text = [
      `Trace written: ${where}`,
      `  ${fmt(counts.recorded)} requests recorded (${fmt(counts.skipped)} skipped without token counts) over ${fmt(trace.duration_s)} s, source record, arrivals measured, token counts from the engine.`,
      "  Nothing of the requests or answers was kept: numbers only.",
      "",
      `Check what would be sent: ${nextLine(next[0]!)}`,
      `Then send it to a run that has not started: ${nextLine(next[1]!)}`,
    ].join("\n");
    return { command: "trace record", data: { file: where, recorded: counts.recorded, skipped: counts.skipped, summary: summarize(trace) }, text, next };
    }
  },
};
