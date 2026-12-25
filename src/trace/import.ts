import { randomBytes, createHmac } from "node:crypto";
import { CliError } from "../core/errors.ts";
import { isUtf16, unreadable, utf16 } from "../core/files.ts";
import { VERSION } from "../core/version.ts";
import { completionFailure } from "../core/completion.ts";
import { COLUMNS, MAX_ROWS, check, nowUtc, requireActiveTrace, type Row, type Trace } from "./trace.ts";

/**
 * `rightnow trace import`: turn the customer's own request log into rightnow-trace.v1 on their machine.
 *
 * Input, one request a line (JSONL) or a CSV with a header, with these fields and no others needed:
 *   time            when the request arrived: an ISO time, or seconds or milliseconds since 1970
 *   input_tokens    prompt tokens (also read: prompt_tokens, usage.prompt_tokens)
 *   output_tokens   answer tokens (also read: completion_tokens, usage.completion_tokens)
 *   cached_tokens   optional (also read: usage.prompt_tokens_details.cached_tokens, usage.input_tokens_details.cached_tokens,
 *                   usage.cache_read_input_tokens)
 *   stream          optional, true or false (default true)
 *   session         optional: anything that is the same for the turns of one conversation
 *   prefix          optional: anything that is the same for requests that start with the same text (for example a
 *                   hash of the system prompt); prefix_tokens: how many tokens that shared start holds
 *
 * LiteLLM logs are read as they are: its logging payload (JSONL: startTime, prompt_tokens, completion_tokens,
 * metadata.usage_object, model_parameters.stream) and its spend log export (CSV: startTime, prompt_tokens,
 * completion_tokens, session_id, and the metadata cell, whose JSON is read for the usage numbers only). A line LiteLLM
 * answered from its own response cache (cache_hit true) never reached the engine. It is left out, as is a call
 * marked as failed even when it carries partial usage.
 *
 * A line longer than 64 MB (MAX_LINE: a log exported whole as one array) is left out, as a line without counts is, and
 * never held whole.
 *
 * Every other field of a line is ignored and never read further, so a log line that carries the prompt is fine as
 * input: the prompt is not copied anywhere. session and prefix values are keyed with a random salt made for this run
 * and kept only in memory, then replaced by small numbers in order of first sight; neither the values nor the salt
 * is written.
 */

export interface ImportOptions {
  format: "jsonl" | "csv";
  counts: "engine" | "estimated";
  engine: Trace["engine"];
}

interface Imported {
  trace: Trace;
  skipped: number;
  /** Kept locally at import. A saved v1 trace has only the resulting bits. */
  streamDefaulted: number;
  cacheDefaulted: number;
}

interface Raw {
  ms: number;
  input: number;
  output: number;
  cached: number | null;
  stream: 0 | 1 | null;
  /** The conversation and the shared prefix, as numbers in order of first sight in the log (0: none), renumbered once sorted. */
  session: number;
  prefix: number;
  prefixTokens: number;
}

/**
 * One import, fed a line at a time: of each line only the numbers of its request are kept, never the line, so a log of
 * any size costs memory for its requests' numbers alone. More than MAX_ROWS requests are refused as soon as they are
 * counted (trace_too_many), before the rest of the log is read.
 */
export class Importer {
  private readonly raws: Raw[] = [];
  private skipped = 0;
  /** The CSV header's names, once its first line is read. */
  private head: string[] | null = null;
  private readonly salt = randomBytes(32);
  private readonly sessions = new Numbering(this.salt);
  private readonly prefixes = new Numbering(this.salt);

  constructor(private readonly opts: ImportOptions) {}

  /** A line too long to be one request's record (LineCutter): left out, as a line without counts is. */
  skipLine(): void {
    // A CSV header past the most: no column can be named, so no row is read.
    if (this.opts.format === "csv" && this.head === null) this.head = [];
    this.skipped++;
  }

  /** The key that matched sessions and prefixes, wiped: at the end of the import, and at once on a refusal or a stop. */
  drop(): void {
    this.salt.fill(0);
  }

  line(line: string): void {
    if (line.trim() === "") return;
    let o: Record<string, unknown> | null;
    if (this.opts.format === "csv") {
      if (this.head === null) {
        this.head = cells(line).map((h) => h.trim().toLowerCase());
        return;
      }
      o = csvObject(this.head, line);
    } else o = jsonlObject(line);
    const r = o === null ? null : readRaw(o, this.sessions, this.prefixes);
    if (r === null) {
      this.skipped++;
      return;
    }
    this.raws.push(r);
    if (this.raws.length > MAX_ROWS) {
      this.drop();
      throw new CliError("trace_too_many", `The log holds more than ${MAX_ROWS.toLocaleString("en-US")} requests, the most one trace takes.`, "refused", "Import one busy window of the log at a time (an hour or a day is plenty) into a new file.");
    }
  }

  finish(): Imported {
    this.drop();
    const raws = this.raws;
    if (raws.length === 0) {
      throw new CliError("trace_empty", "No line held an eligible request.", "refused", "Use successful requests with time, input_tokens and output_tokens. Replies served from the response cache are skipped.");
    }
    raws.sort((a, b) => a.ms - b.ms);
    const t0 = raws[0]!.ms;
    if (raws[raws.length - 1]!.ms - t0 > 31 * 86_400_000) {
      throw new CliError("trace_too_long", "The log spans more than 31 days.", "refused", "Import one busy window at a time (a day or an hour is plenty), or check that every time is in the same unit.");
    }
    // Numbered again in order of first sight in time, as the trace reads them.
    const sessions = new Renumber();
    const prefixes = new Renumber();
    let streamDefaulted = 0;
    let cacheDefaulted = 0;
    const out: Row[] = raws.map((r) => {
      if (r.stream === null) streamDefaulted++;
      if (r.cached === null) cacheDefaulted++;
      const group = r.input > 0 ? prefixes.of(r.prefix) : 0;
      const pt = group === 0 ? 0 : Math.min(r.prefixTokens, r.input);
      return [Math.round(r.ms - t0), r.input, r.cached ?? 0, r.output, r.stream ?? 1, sessions.of(r.session), group, pt];
    });
    const last = out[out.length - 1]![0];
    const trace = check({
      schema: "rightnow-trace.v1",
      source: "import",
      arrivals: "measured",
      counts: this.opts.counts,
      engine: this.opts.engine,
      created_utc: nowUtc(),
      cli_version: VERSION,
      duration_s: last / 1000,
      columns: [...COLUMNS],
      rows: out,
    });
    return { trace, skipped: this.skipped, streamDefaulted, cacheDefaulted };
  }
}

export function importText(text: string, opts: ImportOptions): Imported {
  const im = new Importer(opts);
  try {
    for (const line of text.split(/\r?\n/)) im.line(line);
    return im.finish();
  } finally {
    im.drop();
  }
}

/**
 * The longest line read as one request's record (64 MB). A longer one (a log exported whole as one array, a stray dump)
 * is left out as it runs, never held whole, so no line costs more memory than this.
 */
export const MAX_LINE = 64 * 1024 * 1024;

/**
 * Text that comes a part at a time, cut into the lines a reader of the whole text would see: \n ends a line, and the \r
 * before it is dropped, wherever the parts end. Each part is scanned once, so a line that runs over many parts costs
 * its length and no more. A line longer than `max` is given as null.
 */
export class LineCutter {
  /** The start of the line not yet ended, in the parts it came in, and their length. */
  private pending: string[] = [];
  private held = 0;
  /** The line not yet ended is past the most: the rest of it is passed over. */
  private over = false;

  constructor(private readonly take: (line: string | null) => void, private readonly max = MAX_LINE) {}

  push(text: string): void {
    const first = text.indexOf("\n");
    if (first === -1) return this.hold(text);
    this.close(text.slice(0, first));
    const last = text.lastIndexOf("\n");
    if (last > first) for (const line of text.slice(first + 1, last).split("\n")) this.give(line);
    this.hold(text.slice(last + 1));
  }

  /** The text has ended: its last line, when the text does not end with one. */
  end(): void {
    this.close("");
  }

  private hold(text: string): void {
    if (this.over || text === "") return;
    this.held += text.length;
    // One more for the \r a line ends with before its \n.
    if (this.held > this.max + 1) {
      this.over = true;
      this.pending = [];
      this.held = 0;
    } else this.pending.push(text);
  }

  private close(tail: string): void {
    const line = this.over || this.held + tail.length > this.max + 1 ? null : this.pending.join("") + tail;
    this.pending = [];
    this.held = 0;
    this.over = false;
    if (line === null) this.take(null);
    else this.give(line);
  }

  private give(line: string): void {
    const l = line.endsWith("\r") ? line.slice(0, -1) : line;
    this.take(l.length > this.max ? null : l);
  }
}

/**
 * The log at `full` (a regular file), read a part at a time and never whole: each line goes to the import as it ends,
 * and a stop from outside (an MCP cancel) is read between parts, so a large log holds up no other call.
 */
export async function importFile(full: string, opts: ImportOptions, signal?: AbortSignal): Promise<Imported> {
  requireActiveTrace(signal);
  const im = new Importer(opts);
  const decoder = new TextDecoder();
  const lines = new LineCutter((line) => (line === null ? im.skipLine() : im.line(line)));
  let first = true;
  try {
    for await (const part of Bun.file(full).stream()) {
      requireActiveTrace(signal);
      if (first && utf16(part)) throw isUtf16("log file");
      first = false;
      lines.push(decoder.decode(part, { stream: true }));
    }
    requireActiveTrace(signal);
    lines.push(decoder.decode());
    lines.end();
    return im.finish();
  } catch (e) {
    throw unreadable(e, "log file") ?? e;
  } finally {
    im.drop();
  }
}

/** Values become 1, 2, 3 in order of first sight, keyed by an HMAC so equal values match without being kept. */
class Numbering {
  private readonly ids = new Map<string, number>();
  constructor(private readonly salt: Buffer) {}
  of(value: string): number {
    const key = createHmac("sha256", this.salt).update(value).digest("base64");
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.ids.size + 1;
      this.ids.set(key, id);
    }
    return id;
  }
}

/** Numbers 1, 2, 3 given again in a new order of first sight; 0 stays 0. */
class Renumber {
  private readonly ids = new Map<number, number>();
  of(n: number): number {
    if (n === 0) return 0;
    let id = this.ids.get(n);
    if (id === undefined) {
      id = this.ids.size + 1;
      this.ids.set(n, id);
    }
    return id;
  }
}

function jsonlObject(line: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(line);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A plain CSV row under its header: commas, double-quoted cells with "" for a quote. A row of another width is null. */
function csvObject(head: string[], line: string): Record<string, unknown> | null {
  const c = cells(line);
  if (c.length !== head.length) return null;
  const o: Record<string, unknown> = {};
  head.forEach((h, i) => (o[h] = c[i]));
  return o;
}

function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

function readRaw(o: Record<string, unknown>, sessions: Numbering, prefixes: Numbering): Raw | null {
  const response = obj(o.response);
  if (flag(o.cache_hit, false) || completionFailure(o) || (response && completionFailure(response))) return null;
  const meta = obj(o.metadata) ?? jsonCell(o.metadata);
  const usage = obj(o.usage) ?? obj(o.usage_object) ?? obj(meta?.usage_object) ?? obj(response?.usage);
  const details = obj(usage?.prompt_tokens_details) ?? obj(usage?.input_tokens_details);
  const ms = time(o.time ?? o.timestamp ?? o.created ?? o.start_time ?? o.startTime ?? o.starttime);
  const input = count(o.input_tokens ?? o.prompt_tokens ?? usage?.prompt_tokens ?? usage?.input_tokens);
  const output = count(o.output_tokens ?? o.completion_tokens ?? usage?.completion_tokens ?? usage?.output_tokens);
  if (ms === null || input === null || output === null) return null;
  const cached = count(o.cached_tokens ?? details?.cached_tokens ?? usage?.cache_read_input_tokens);
  const session = key(o.session ?? o.session_id ?? o.conversation_id ?? meta?.session_id);
  const prefix = key(o.prefix);
  const prefixTokens = count(o.prefix_tokens) ?? 0;
  return {
    ms,
    input,
    output,
    // An impossible cache count is unknown, never evidence of a fully cached prompt.
    cached: cached !== null && cached <= input ? cached : null,
    stream: streamBit(o.stream ?? obj(o.model_parameters)?.stream),
    session: session === null ? 0 : sessions.of(session),
    prefix: prefix === null || prefixTokens === 0 ? 0 : prefixes.of(prefix),
    prefixTokens,
  };
}

function obj(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function count(v: unknown): number | null {
  const n = typeof v === "string" && /^[0-9]+$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10_000_000 ? n : null;
}

/** A CSV cell that holds a JSON object (LiteLLM's metadata column), read for numbers only. */
function jsonCell(v: unknown): Record<string, unknown> | null {
  if (typeof v !== "string" || v.length > 1_000_000 || !v.trimStart().startsWith("{")) return null;
  try {
    return obj(JSON.parse(v));
  } catch {
    return null;
  }
}

/** Preserve the v1 default for missing or unrecognized values, without counting them as reported. */
function streamBit(v: unknown): 0 | 1 | null {
  if (!flag(v)) return 0;
  return v === true || v === 1 || (typeof v === "string" && /^(true|1|yes)$/i.test(v.trim())) ? 1 : null;
}

function flag(v: unknown, empty = true): boolean {
  if (v === undefined || v === null || v === "") return empty;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return !/^(false|0|no)$/i.test(v.trim());
  return v !== 0;
}

function key(v: unknown): string | null {
  if (typeof v === "string" && v !== "") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

/** Milliseconds since 1970 from an ISO time, or from seconds or milliseconds since 1970 (told apart by size). */
export function time(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return v < 1e11 ? v * 1000 : v < 1e14 ? v : v / 1000;
  if (typeof v === "string" && v.trim() !== "") {
    const s = v.trim();
    if (/^[0-9]+(\.[0-9]+)?$/.test(s)) return time(Number(s));
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}
