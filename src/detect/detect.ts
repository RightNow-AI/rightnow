import { only, req, type Parsed } from "../core/args.ts";
import { CliError } from "../core/errors.ts";
import { fmt, nextLine, nextStep, type Io, type Result } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import { API_KEY_ENV_PARAM, endpointWord, engineKey } from "../bench/bench.ts";
import { parseProm } from "../trace/metrics.ts";
import { upstreamBase } from "../trace/record.ts";
import { readGpus, type Gpu } from "../machine/doctor.ts";
import { isModelId } from "../machine/hf.ts";
import type { Command } from "../commands.ts";

/**
 * `rightnow detect`: what serves the model here and now, read before anything is asked of the person. Three GET pages
 * of the OpenAI-compatible engine itself are read in parallel (its model list, its version, its metrics), each with a
 * 5 s cap, and this machine's GPUs are read beside them. An SGLang engine's model info page is read after them, for the
 * model it was started with. The record keeps the engine kind and version, the name the engine serves the model under,
 * the Hugging Face id it was started with, the context window it was given, the load running right now and the GPU. A
 * page that does not answer is left out (null), never an error, and only when every page stayed silent does the command
 * end with an error.
 * The engine's address itself is never printed: the record names it only as loopback, private or public. Nothing is
 * sent anywhere: only this machine read its own engine.
 */

const TIMEOUT_MS = 5_000;

/** A version as an engine prints it: numbers and dots with an optional short tag, never a sentence from outside. */
const VERSION_RE = /^[0-9]+\.[0-9]+(\.[0-9]+)?[a-z0-9.+-]*$/i;

/** A page this large is not a metrics or model page, it is something else: the read is dropped. */
const MAX_PAGE = 50_000_000;

export type DetectEngine = "vllm" | "sglang" | "tgi" | "unknown";

export interface DetectData {
  schema: "rightnow-detect.v1";
  endpoint: "loopback" | "private" | "public";
  engine: DetectEngine;
  engine_version: string | null;
  /** The name the engine serves the model under: what bench asks it by, never a Hugging Face id even when shaped so. */
  served_name: string | null;
  /**
   * The Hugging Face id the engine was started with, as the engine reports it, or null: vLLM's model card root (a base
   * card's), SGLang's model info page, TGI's card id. Only a value that is an id (org/name) is kept, and a folder in the
   * Hugging Face cache reads as the id it was downloaded as. Any other path is dropped and never printed.
   */
  hf_repo: string | null;
  max_model_len: number | null;
  running: number | null;
  kv_cache_used: number | null;
  gpu: { name: string | null; count: number | null };
}

/** One GET of the engine, 5 s cap. A miss (no answer, a bad status, a body too large) is null, never an error. */
async function getPage(url: string, apiKey: string | undefined): Promise<string | null> {
  try {
    const headers: Record<string, string> = {};
    if (apiKey !== undefined) headers.authorization = `Bearer ${apiKey}`;
    // The key never reaches Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
    const res = await fetch(url, { method: "GET", headers, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS), verbose: false });
    if (!res.ok) {
      try {
        await res.body?.cancel();
      } catch {}
      return null;
    }
    const text = await res.text();
    return text.length > MAX_PAGE ? null : text;
  } catch {
    return null;
  }
}

function asObject(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** The first model card as the engine wrote it, read only for the Hugging Face id (hfRepoOf): never printed as it is. */
interface Card {
  id: unknown;
  root: unknown;
  parent: unknown;
  owned_by: unknown;
}

/** The model list: the first entry's id is the name the engine serves the model under, with its context window when given. */
async function readModels(base: string, apiKey: string | undefined): Promise<{ served_name: string | null; max_model_len: number | null; card: Card | null } | null> {
  const text = await getPage(`${base}/v1/models`, apiKey);
  if (text === null) return null;
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  const obj = asObject(j);
  if (obj === null || !Array.isArray(obj.data) || obj.data.length === 0) return null;
  const first = asObject(obj.data[0]);
  if (first === null) return { served_name: null, max_model_len: null, card: null };
  // The engine's own label reaches a terminal: no control character (an escape sequence could redraw the screen), at
  // most 200 characters.
  const label = typeof first.id === "string" ? first.id.replace(/[\u0000-\u001f\u007f-\u009f]/gu, "").slice(0, 200) : "";
  const id = label !== "" ? label : null;
  const len = typeof first.max_model_len === "number" && Number.isFinite(first.max_model_len) ? first.max_model_len : null;
  return { served_name: id, max_model_len: len, card: { id: first.id, root: first.root, parent: first.parent, owned_by: first.owned_by } };
}

/** The longest Hugging Face id kept, as the catalog and the order keep one. */
const MAX_ID = 193;

/**
 * A Hugging Face id from what an engine reports as the model it was started with: an id itself (org/name, as the hub
 * takes it), or a folder in the hub's cache (models--ORG--NAME/snapshots/REVISION), which reads as the id it was
 * downloaded as. Anything else, a local folder above all, is null: a path is never kept, printed or sent.
 */
export function hfIdOf(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 4096) return null;
  if (v.length <= MAX_ID && isModelId(v)) return v;
  const cached = /(?:^|[\\/])models--([^\\/]+?)--([^\\/]+)[\\/]snapshots[\\/][^\\/]+[\\/]?$/u.exec(v);
  if (cached === null) return null;
  const id = `${cached[1]}/${cached[2]}`;
  return id.length <= MAX_ID && isModelId(id) ? id : null;
}

/**
 * SGLang's model info page names the path it was started with (model_path): /model_info, or the older /get_model_info
 * only when that one does not answer (it is deprecated, and the engine warns on each read of it). The same 5 s cap.
 */
async function readModelPath(base: string, apiKey: string | undefined): Promise<unknown> {
  for (const page of ["/model_info", "/get_model_info"]) {
    const text = await getPage(`${base}${page}`, apiKey);
    if (text === null) continue;
    try {
      return asObject(JSON.parse(text))?.model_path;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * The Hugging Face id the engine was started with, as each engine reports it, or null. Never the served name: an engine
 * started with another name to serve under (vLLM and SGLang's --served-model-name) may give it the shape org/name.
 * - TGI serves under its model id alone, so its card's id is the id.
 * - vLLM's card names it as root, on a base model's card only (an adapter's card has a parent, and its root is the
 *   adapter's own path).
 * - SGLang's card names its served name as root, so its model info page is read instead. So is that page for an engine
 *   that does not say what it is (its metrics off) whose root is no more than its served name.
 * An engine whose metrics do not answer (an address that passes only /v1 on) still names itself on its card, as vLLM
 * and SGLang both do (owned_by): that word alone decides which of the two reads applies. data.engine stays the metrics'.
 */
async function hfRepoOf(metricsEngine: DetectEngine, card: Card | null, base: string, apiKey: string | undefined): Promise<string | null> {
  const engine = metricsEngine !== "unknown" ? metricsEngine : card?.owned_by === "vllm" ? "vllm" : card?.owned_by === "sglang" ? "sglang" : "unknown";
  if (engine === "tgi") return hfIdOf(card?.id);
  const root = card !== null && (card.parent === undefined || card.parent === null) ? card.root : undefined;
  if (engine === "vllm") return hfIdOf(root);
  if (engine !== "sglang" && typeof root === "string" && root !== card?.id) return hfIdOf(root);
  return hfIdOf(await readModelPath(base, apiKey));
}

/** The version page. Kept only in the closed shape above, so it can never carry a sentence from outside. */
async function readVersion(base: string, apiKey: string | undefined): Promise<string | null> {
  const text = await getPage(`${base}/version`, apiKey);
  if (text === null) return null;
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  const obj = asObject(j);
  const v = obj === null ? undefined : obj.version;
  if (typeof v !== "string" || v.length > 40 || !VERSION_RE.test(v)) return null;
  return v;
}

export interface MetricsRead {
  engine: DetectEngine;
  running: number | null;
  kv_cache_used: number | null;
}

/**
 * The metrics page: which engine this is, by its own counter names, and the two live numbers worth keeping. parseProm
 * has already summed every counter over its labels.
 */
async function readMetrics(base: string, apiKey: string | undefined): Promise<MetricsRead | null> {
  const text = await getPage(`${base}/metrics`, apiKey);
  if (text === null) return null;
  const s = parseProm(text);
  const has = (prefix: string): boolean => {
    for (const k of s.keys()) if (k.startsWith(prefix)) return true;
    return false;
  };
  const engine: DetectEngine = has("vllm:") ? "vllm" : has("sglang:") ? "sglang" : has("tgi_") ? "tgi" : "unknown";
  const rawRunning = s.get("vllm:num_requests_running") ?? s.get("sglang:num_running_reqs");
  // Newer vLLM names it kv_cache_usage_perc. A share summed over several label sets (several engines on one page) can
  // pass 1 and then says nothing true: it is dropped.
  const rawKv = s.get("vllm:kv_cache_usage_perc") ?? s.get("vllm:gpu_cache_usage_perc");
  return {
    engine,
    running: rawRunning === undefined ? null : Math.round(rawRunning),
    kv_cache_used: rawKv === undefined || rawKv < 0 || rawKv > 1 ? null : rawKv,
  };
}

/** What reads this machine's GPUs: doctor's own GPU read, or in a test a whole doctor report. */
export type GpuRead = () => { gpu: Gpu | null } | Promise<{ gpu: Gpu | null }>;

/**
 * This machine's GPUs, read as doctor reads them, with the GPU's own tool only. Only the name and the count are kept, so
 * the engine's version is never asked for them.
 */
async function readGpu(doctorFn: GpuRead): Promise<{ name: string | null; count: number | null }> {
  try {
    const g = (await doctorFn()).gpu;
    return g === null ? { name: null, count: null } : { name: g.name, count: g.count };
  } catch {
    return { name: null, count: null };
  }
}

/** This machine's GPUs as the GPU row reads them. */
function gpuText(g: { name: string | null; count: number | null }): string {
  if (g.name === null && g.count === null) return "none read";
  if (g.name === null) return `${g.count}x (name not read)`;
  if (g.count === null) return g.name;
  return `${g.count}x ${g.name}`;
}

/**
 * What a person reads: one line that says what serves which model and that nothing left this machine, the values in
 * one column, and the measure to run next. The engine's address is never printed: the line names it loopback, private
 * or public, and the next line leaves it as ENGINE_URL.
 */
function detectText(d: DetectData): string {
  const kind = d.engine !== "unknown" ? d.engine : d.served_name === null ? "The engine" : "An unidentified engine";
  const engine = `${kind}${d.engine_version === null ? "" : ` ${d.engine_version}`}`;
  const what = d.served_name === null ? `${engine} answers, with no model listed` : `${engine} serves ${d.served_name}`;
  return [
    `${marks().done} ${what}  (${d.endpoint}, read here, nothing sent)`,
    ...rows([
      ["model", d.hf_repo === null ? null : `${d.hf_repo} (as the engine reports it)`],
      ["context", d.max_model_len === null ? null : `${fmt(d.max_model_len)} tokens`],
      ["running", d.running === null ? null : `${fmt(d.running)} request${d.running === 1 ? "" : "s"}`],
      ["kv cache", d.kv_cache_used === null ? null : `${Math.round(d.kv_cache_used * 100)}% used`],
      ["GPU", gpuText(d.gpu)],
    ]),
    ...(d.served_name && d.hf_repo === null ? [
      "Use the served name for bench only.",
      "Confirm the Hugging Face ID and revision before a model check.",
    ] : []),
    ...(d.served_name === null ? [] : [`Next: ${nextLine(nextStep(["bench"], null, {
      url: "ENGINE_URL", model: d.served_name,
    }))}`]),
  ].join("\n");
}

/**
 * The body of `rightnow detect`. doctorFn is the GPU read, given as a parameter so a test can hand a report in place
 * of the vendor's tools.
 */
export async function runDetect(p: Parsed, io: Io, doctorFn: GpuRead = readGpus): Promise<Result> {
  only(p, ["url", "api-key-env"]);
  const url = req(p, "url", "the engine to read, e.g. http://127.0.0.1:8000");
  // An address given with its /v1 (as an OpenAI client takes it) is the same engine.
  const base = upstreamBase(url, "--url").replace(/\/v1\/?$/u, "");
  const { keyEnv, apiKey } = engineKey(p);
  if (!io.json) io.err(`${marks().going} Reading the engine`);
  // The three pages start together, and the GPUs are read while they run.
  const modelsP = readModels(base, apiKey);
  const versionP = readVersion(base, apiKey);
  const metricsP = readMetrics(base, apiKey);
  const gpuP = readGpu(doctorFn);
  const [models, engineVersion, metrics, gpu] = await Promise.all([modelsP, versionP, metricsP, gpuP]);
  if (models === null && engineVersion === null && metrics === null) {
    // Nothing refused anything: this machine's engine did not answer, so it ends as the machine's (exit 8). An engine that
    // wants a key answers every page with 401, so the flag that sends one is named when none was given: over MCP as the
    // shell line it is, since no tool call takes it.
    const key = keyEnv !== undefined
      ? ""
      : io.entry === "mcp"
        ? " If the engine asks for a key, it is read in a shell: rightnow detect --url URL --api-key-env NAME, with NAME the variable that holds it."
        : " If the engine asks for a key, pass --api-key-env with the name of the variable that holds it.";
    throw new CliError("detect_failed", "No answer from the engine at that address.", "machine", `Check --url (the engine's address, like http://127.0.0.1:8000) and that the engine runs.${key}`);
  }
  const engine = metrics === null ? "unknown" : metrics.engine;
  const data: DetectData = {
    schema: "rightnow-detect.v1",
    endpoint: endpointWord(base),
    engine,
    engine_version: engineVersion,
    served_name: models?.served_name ?? null,
    hf_repo: await hfRepoOf(engine, models?.card ?? null, base, apiKey),
    max_model_len: models?.max_model_len ?? null,
    running: metrics?.running ?? null,
    kv_cache_used: metrics?.kv_cache_used ?? null,
    gpu,
  };
  const text = detectText(data);
  return { command: "detect", data, text };
}

export const DETECT_COMMAND: Command = {
  words: ["detect"],
  summary: "Read the running engine and version, model, context window, live load and this machine's GPUs. Use data.served_name only for bench. For check, confirm the Hugging Face ID (data.hf_repo when reported) and revision with the person. Never infer them or an unknown engine from a served name. Reads only, and sends nothing to RightNow.",
  params: [
    { name: "url", type: "string", required: true, description: "The engine to read, e.g. http://127.0.0.1:8000 (an OpenAI-compatible engine, such as vLLM, SGLang or TGI)." },
    API_KEY_ENV_PARAM,
  ],
  readOnly: true,
  changesMachine: false,
  // It reads the address its call names, beyond this machine (an MCP host reads it as openWorldHint).
  sendsOut: true,
  async run(p, io) {
    return runDetect(p, io);
  },
};
