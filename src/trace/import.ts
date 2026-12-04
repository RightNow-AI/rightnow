import { randomBytes, createHmac } from "node:crypto";
import { CliError } from "../core/errors.ts";
import { VERSION } from "../core/version.ts";
import { COLUMNS, check, nowUtc, type Row, type Trace } from "./trace.ts";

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
 * answered from its own response cache (cache_hit true) never reached the engine, and a failed call has no counts:
 * both are left out.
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

interface Raw {
  ms: number;
  input: number;
  output: number;
  cached: number;
  stream: number;
  session: string | null;
  prefix: string | null;
  prefixTokens: number;
}

export function importText(text: string, opts: ImportOptions): { trace: Trace; skipped: number } {
  const lines = text.split(/\r?\n/);
  const raws: Raw[] = [];
  let skipped = 0;
  const rows = opts.format === "csv" ? csvObjects(lines) : jsonlObjects(lines);
  for (const o of rows) {
    if (o === null) {
      skipped++;
      continue;
    }
    const r = readRaw(o);
    if (r === null) skipped++;
    else raws.push(r);
  }
  if (raws.length === 0) {
    throw new CliError("trace_empty", "No line held a time and token counts.", "refused", "Each line needs time, input_tokens and output_tokens (see `rightnow trace import --help`).");
  }
  raws.sort((a, b) => a.ms - b.ms);
  const t0 = raws[0]!.ms;
  if (raws[raws.length - 1]!.ms - t0 > 31 * 86_400_000) {
    throw new CliError("trace_too_long", "The log spans more than 31 days.", "refused", "Import one busy window at a time (a day or an hour is plenty), or check that every time is in the same unit.");
  }
  const salt = randomBytes(32);
  const sessions = new Numbering(salt);
  const prefixes = new Numbering(salt);
  const out: Row[] = raws.map((r) => {
    const group = r.prefix === null || r.prefixTokens === 0 ? 0 : prefixes.of(r.prefix);
    const pt = group === 0 ? 0 : Math.min(r.prefixTokens, r.input);
    return [Math.round(r.ms - t0), r.input, Math.min(r.cached, r.input), r.output, r.stream, r.session === null ? 0 : sessions.of(r.session), group, pt];
  });
  salt.fill(0);
  const last = out[out.length - 1]![0];
  const trace = check({
    schema: "rightnow-trace.v1",
    source: "import",
    arrivals: "measured",
    counts: opts.counts,
    engine: opts.engine,
    created_utc: nowUtc(),
    cli_version: VERSION,
    duration_s: Math.round(last / 10) / 100,
    columns: [...COLUMNS],
    rows: out,
  });
  return { trace, skipped };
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

function jsonlObjects(lines: string[]): (Record<string, unknown> | null)[] {
  const out: (Record<string, unknown> | null)[] = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    try {
      const v: unknown = JSON.parse(line);
      out.push(typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
    } catch {
      out.push(null);
    }
  }
  return out;
}

/** A plain CSV reader: a header row, commas, double-quoted cells with "" for a quote. */
function csvObjects(lines: string[]): (Record<string, unknown> | null)[] {
  const nonEmpty = lines.filter((l) => l.trim() !== "");
  if (nonEmpty.length === 0) return [];
  const head = cells(nonEmpty[0]!).map((h) => h.trim().toLowerCase());
  return nonEmpty.slice(1).map((l) => {
    const c = cells(l);
    if (c.length !== head.length) return null;
    const o: Record<string, unknown> = {};
    head.forEach((h, i) => (o[h] = c[i]));
    return o;
  });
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

function readRaw(o: Record<string, unknown>): Raw | null {
  if (flag(o.cache_hit, false) || o.status === "failure") return null;
  const meta = obj(o.metadata) ?? jsonCell(o.metadata);
  const usage = obj(o.usage) ?? obj(o.usage_object) ?? obj(meta?.usage_object) ?? obj(obj(o.response)?.usage);
  const details = obj(usage?.prompt_tokens_details) ?? obj(usage?.input_tokens_details);
  const ms = time(o.time ?? o.timestamp ?? o.created ?? o.start_time ?? o.startTime ?? o.starttime);
  const input = count(o.input_tokens ?? o.prompt_tokens ?? usage?.prompt_tokens ?? usage?.input_tokens);
  const output = count(o.output_tokens ?? o.completion_tokens ?? usage?.completion_tokens ?? usage?.output_tokens);
  if (ms === null || input === null || output === null) return null;
  const cached = count(o.cached_tokens ?? details?.cached_tokens ?? usage?.cache_read_input_tokens) ?? 0;
  return {
    ms,
    input,
    output,
    cached,
    stream: flag(o.stream ?? obj(o.model_parameters)?.stream) ? 1 : 0,
    session: key(o.session ?? o.session_id ?? o.conversation_id ?? meta?.session_id),
    prefix: key(o.prefix),
    prefixTokens: count(o.prefix_tokens) ?? 0,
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
