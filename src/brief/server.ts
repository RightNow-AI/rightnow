import { readdirSync, readFileSync } from "node:fs";
import { endpointWord } from "../bench/bench.ts";
import { CliError } from "../core/errors.ts";
import { ENGINE_KEY, getPage, hfRepoOf, noEngine, readModels, readVersion } from "../detect/detect.ts";
import { parseProm } from "../trace/metrics.ts";
import { upstreamBase } from "../trace/record.ts";
import type { Seen } from "./command.ts";
import { complete, FORM, measure, modelSha } from "./form.ts";
import { day, samples, type Evidence } from "./order.ts";

/**
 * What a buyer's running server says of itself, for the form (brief.json): its engine and version, the form in which the
 * model is loaded, and the traffic it has counted since its start. It is only read, nothing is asked of the model and
 * nothing is sent to RightNow. No address, name, key, path or line of a program leaves these functions: they give numbers
 * and closed words. Which name on a page means what stands in the form, never here.
 */

/** Why a fact is null, as closed words. */
export const WHY = [
  "not_asked", // the form does not ask it of such an engine
  "not_told", // the engine does not say it
  "no_page", // the engine shows no page with its counts
  "not_on_page", // it shows one, and this is not on it
  "under_a_day", // it is up for less than a day, and a glance is not usual
  "too_few", // it has counted fewer requests than the form takes
  "elsewhere", // the server runs on another machine, so its start line is not here
  "not_readable", // it runs here, and its start line cannot be read
  "in_a_file", // the start line names a file with settings, and says nothing of this itself
  "several", // several servers or models are here, and they are not alike in this
  "no_word", // it says it, and the form has no such word
] as const;
export type Why = (typeof WHY)[number];
/** What was seen, with one word for each fact that is null and for no other. */
export type SeenWhy = Required<Omit<Seen, "order">> & Pick<Seen, "order"> & { why: Partial<Record<keyof Seen, Why>> };

const OF = FORM as unknown as {
  facts: { fact: string; of?: string[]; like?: string }[];
  loaded: { flags: Record<string, Record<string, string>> };
  measure: { page: { prompt: string[]; answer: string[]; open: string[]; waits: string[]; took: string[]; since: string }; from: number };
};
/**
 * A page is outside text. A line of an honest one is short, and so is each word in it, while a pattern can take minutes for a
 * line without an end: so a longer one is left out before any pattern sees it.
 */
const linesOf = (text: string): string[] => text.split("\n").filter(line => line.length <= 1000 && !/\w{100}/.test(line));
const nameOn = (line: string): string => /^[a-zA-Z_:][a-zA-Z0-9_:]*/.exec(line)?.[0] ?? "";
const isRow = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fact = (name: string) => OF.facts.find(f => f.fact === name)!;
const ENGINES = fact("server.engine").of!, PACKED = fact("model.packed").of!, PAGE = OF.measure.page;
/** The names on a page that the form reads. Every other line stays there. */
const COUNTED: ReadonlySet<string> = new Set([...PAGE.prompt, ...PAGE.answer].flatMap(n => [`${n}_bucket`, `${n}_count`]).concat(PAGE.open, PAGE.waits, PAGE.took, PAGE.since));
/** What the form asks of a server with this engine and nothing else known. */
const asked = (engine: string, name: string): boolean => complete({ schema: FORM.schema, server: { engine } })[1].some(a => a.fact === name);

/**
 * Which engine it is, by what it says of itself: its counters begin with its name, or its model card names it as the
 * owner, or its first page says that it is running. Never a guess.
 */
async function engineOf(names: readonly string[], owner: unknown, get: Get): Promise<string | null> {
  const own = (word: unknown): word is string => typeof word === "string" && ENGINES.includes(word) && !["library", "other", "none"].includes(word);
  const counts = ENGINES.find(word => names.some(name => name.startsWith(`${word}:`)));
  if (counts) return counts;
  if (names.some(name => name.startsWith("tgi_"))) return "other";
  if (own(owner)) return owner;
  const running = /^\s*([a-z]+) is running\s*$/i.exec(await get("/") ?? "")?.[1]?.toLowerCase();
  if (own(running)) return running;
  // Its own list, beside the one that every engine has, says of each model how its file is packed.
  return /"compatibility_type"\s*:/.test(await get("/api/v0/models") ?? "") ? "lmstudio" : null;
}

type Get = (path: string) => Promise<string | null>;
const jsonOf = async (get: Get, path: string): Promise<Record<string, unknown>> => { try { const v: unknown = JSON.parse(await get(path) ?? ""); return isRow(v) ? v : {}; } catch { return {}; } };
/** The models that an engine for one's own computer has: those loaded now, and all of them. Each with its name there and how it is packed. */
export async function modelsHere(get: Get): Promise<{ loaded: { name: unknown; packed: unknown }[]; all: { name: unknown; packed: unknown }[] }> {
  const [running, tags, own] = await Promise.all(["/api/ps", "/api/tags", "/api/v0/models"].map(path => jsonOf(get, path)));
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isRow) : []), lists = list(own!.data).filter(m => m.type !== "embeddings");
  const of = (m: Record<string, unknown>) => ({ name: m.name ?? m.id, packed: m.quantization ?? (isRow(m.details) ? m.details.quantization_level : undefined) });
  return { loaded: [...list(running!.models), ...lists.filter(m => m.state === "loaded")].map(of), all: [...list(tags!.models), ...lists].map(of) };
}

/** An engine that says only its build: b6123-ab12 is the release 0.0.6123, as its own build files number it. A build from a copy without its history says 1, which is none. */
const builtAs = (info: unknown): string | null => { const n = typeof info === "string" ? Number(/^b(\d{1,7})(?:-|$)/.exec(info)?.[1]) : NaN; return n > 1 ? `0.0.${n}` : null; };

/** How the model is packed: what the engine says of the ones loaded now, else of all it has, else the end of its file's name. */
async function packedOf(get: Get): Promise<{ word: string } | { why: Why }> {
  const { loaded, all } = await modelsHere(get);
  for (const some of [loaded, all]) {
    const says = new Set(some.map(m => m.packed).filter(v => typeof v === "string" && v !== "").map(v => String(v).toUpperCase()));
    if (says.size > 1) return { why: "several" };
    for (const one of says) return PACKED.includes(one) ? { word: one } : { why: "no_word" };
  }
  const { model_path: path } = await jsonOf(get, "/props"), file = typeof path === "string" ? path.split(/[\\/]/).at(-1)!.replace(/(?:-\d+-of-\d+)?\.gguf$/i, "") : "";
  // The longest word that the name ends with: Q4_K_M, and never the K_M or Q4_K in it.
  const word = PACKED.filter(w => new RegExp(`(?:^|[-._])${w}$`, "i").test(file)).sort((a, b) => b.length - a.length)[0];
  return word ? { word } : { why: file ? "no_word" : "not_told" };
}

/** The start lines of all programs here, each as its words. Null where the system does not show them. */
export type StartLines = () => string[][] | null;
const startLines: StartLines = () => {
  if (process.platform !== "linux") return null;
  try {
    return readdirSync("/proc").filter(pid => /^\d+$/.test(pid)).flatMap(pid => {
      try { return [readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean)]; } catch { return []; }
    });
  } catch { return null; }
};

const value = (line: readonly string[], flag: string): string | null => {
  const at = line.findLastIndex(word => word === flag || word.startsWith(`${flag}=`));
  return at < 0 ? null : line[at] === flag ? line[at + 1] ?? null : line[at]!.slice(flag.length + 1);
};

/** The form in which one start line loads the model: a word of the form, as it is saved where the line says nothing else. */
export function loadedBy(line: readonly string[]): { word: string } | { why: Why } {
  let word: string | null = null;
  // In the form's own order: how it is packed says more than the kind of float, wherever the two stand in the line.
  for (const [flag, says] of Object.entries(OF.loaded.flags)) {
    const given = value(line, flag);
    if (given !== null && Object.hasOwn(says, given)) word = says[given]!;
  }
  if (word === null && value(line, "--config") !== null) return { why: "in_a_file" };
  return { word: word ?? "saved" };
}

/** Of all lines here, those that started this engine, and of these the ones with this port when any names it. */
function loadedHere(engine: string, port: string, lines: string[][] | null): { word: string } | { why: Why } {
  const starts = (lines ?? []).filter(line => line.some(word => word.toLowerCase().includes(engine)) &&
    line.some(word => /^(?:serve|--model(?:-path)?(?:=.*)?)$/.test(word)));
  const here = starts.filter(line => value(line, "--port") === port), found = (here.length ? here : starts).map(loadedBy);
  if (!found.length) return { why: "not_readable" };
  return found.every(one => Bun.deepEquals(one, found[0])) ? found[0]! : { why: "several" };
}

/** What a server's page says of its traffic. */
export type Traffic = Pick<Required<Seen>, "open_usual" | "prompt" | "answer" | "longest" | "days" | "requests" | "up_s">;
/** The traffic on a page, by its lines. Null: the server shows no such page. */
export function trafficOn(lines: readonly string[] | null, now: number): Traffic & { why: Partial<Record<keyof Traffic, Why>> } {
  const seen: ReturnType<typeof trafficOn> = { open_usual: null, prompt: null, answer: null, longest: null, days: null, requests: null, up_s: null, why: {} };
  const counted = (lines ?? []).filter(line => COUNTED.has(nameOn(line))), page = lines === null ? null : parseProm(counted.join("\n")), traffic = measure(counted, now).traffic;
  const count = (names: string[], end: string): number | null => { const some = names.map(n => page?.get(n + end)).filter(n => n !== undefined); return some.length ? Math.max(...some) : null; };
  const took = count(PAGE.took, "");
  // One look at how many are open is no history, whatever stands on the page: only the time since the start is.
  const history: Why | null = page === null ? "no_page" : traffic.days !== undefined ? null : !page.has(PAGE.since) || took === null ? "not_on_page" : took === 0 ? "too_few" : "under_a_day";
  const put = <K extends keyof Traffic>(name: K, found: Traffic[K] | undefined, why: Why) => { if (found == null) seen.why[name] = why; else (seen as Traffic)[name] = found; };
  const requests = (names: string[]) => count(names, "_count") ?? count(names, '_bucket{le="+Inf"}');
  const lengths = (names: string[]): Why => { const n = requests(names); return page === null ? "no_page" : n === null || n >= OF.measure.from ? "not_on_page" : "too_few"; };
  put("open_usual", history ? null : traffic.open_usual, history ?? "not_on_page");
  put("days", history ? null : traffic.days, history ?? "not_on_page");
  put("prompt", traffic.prompt, lengths(PAGE.prompt));
  put("answer", traffic.answer, lengths(PAGE.answer));
  // The counts hold no single request, so the longest one is on no such page. A file of requests has it.
  put("longest", traffic.longest, page === null ? "no_page" : "not_on_page");
  // How much stands behind these numbers, for the person and no part of the form. Several programs of one server began at
  // different moments, and the first of them counts, as in the form's own reader.
  const behind = [PAGE.prompt, PAGE.answer].map(requests).filter(n => n !== null);
  const starts = counted.filter(line => nameOn(line) === PAGE.since).map(line => Number(/^[^{\s]+(?:\{.*\})?[ \t]+(\S+)/.exec(line)?.[1])).filter(n => n > 0);
  put("requests", behind.length ? Math.min(...behind) : null, page === null ? "no_page" : "not_on_page");
  put("up_s", starts.length ? Math.max(0, Math.floor(now - Math.min(...starts))) : null, page === null ? "no_page" : "not_on_page");
  return seen;
}
/** The same of a running server, by that one page alone. Null where it shows none. */
export type Before = Traffic & { snapshot?: { at: number; evidence: Evidence } };
export async function readTraffic(url: string, o: { signal?: AbortSignal; apiKey?: string } = {}): Promise<Before | null> {
  const text = await getPage(`${upstreamBase(url, "--url").replace(/\/v1\/?$/u, "")}/metrics`, o.apiKey, o.signal);
  if (text === null) return null;
  const lines = linesOf(text), at = Date.now(), { why: _, ...traffic } = trafficOn(lines, at / 1000);
  return { ...traffic, snapshot: { at, evidence: counters(parseProm(lines.join("\n")), traffic.up_s) } };
}

/** Whether the start lines of all programs here are read for a server at this address. The person hears of it before. */
export const readsStartLines = (url: string, platform: string = process.platform): boolean => platform === "linux" && endpointWord(url) === "loopback";

const count = (v: number | undefined): v is number => v !== undefined && Number.isSafeInteger(v) && v >= 0;
/** Sum workers on one page once. Neither a worker nor total request time divided
 * by uptime is an observation of the middle of busy time. */
function gauge(page: Map<string, number>): number | null {
  for (const [i, name] of PAGE.open.entries()) {
    const running = page.get(name);
    if (!count(running)) continue;
    const waiting = page.get(PAGE.waits[i]!) ?? 0;
    return count(waiting) && count(running + waiting) ? running + waiting : null;
  }
  return null;
}

/** `longest` is the longest text that the server takes: the end of a range above it is no length of a prompt. */
export function counters(page: Map<string, number>, up: number | null, longest: number | null = null): Evidence {
  const e: Evidence = { busy: [], lengths: [], timed: null, requests: 0, up };
  const open = gauge(page);
  if (open !== null) e.busy.push(open);
  for (const name of PAGE.prompt) {
    const total = page.get(name + "_count") ?? page.get(name + '_bucket{le="+Inf"}');
    if (!count(total) || !total) continue;
    e.requests = total;
    const buckets = [...page].flatMap(([key, many]) => {
      const prefix = name + '_bucket{le="';
      if (!key.startsWith(prefix)) return [];
      const bound = key.slice(prefix.length, -2);
      return bound === "+Inf" ? [] : [{ length: Number(bound), many }];
    }).sort((a, b) => a.length - b.length);
    let below = 0, last = -1;
    for (const { length, many } of buckets) {
      if (!count(length) || length <= last || !count(many) || many < below || many > total) { e.lengths = []; break; }
      if (length > 0 && length <= 1_048_576 && many > below) e.lengths.push([longest !== null && Number.isSafeInteger(longest) && longest > 0 ? Math.min(length, longest) : length, many - below]);
      below = many;
      last = length;
    }
    if (e.lengths.length > 64 || e.lengths.reduce((sum, [, n]) => sum + n, 0) !== total) e.lengths = [];
    break;
  }
  for (const name of PAGE.took) {
    const firstName = name.replace("e2e_request_latency", "time_to_first_token");
    const whole = page.get(name), first = page.get(firstName), n = page.get(name.replace(/_sum$/, "_count"));
    if (count(n) && n > 0 && whole && Number.isFinite(whole) && whole > 0) {
      const paired = firstName !== name && n === page.get(firstName.replace(/_sum$/, "_count")) && first !== undefined && first >= 0 && whole >= first;
      e.timed = [paired ? first! : null, whole, n];
      break;
    }
  }
  return e;
}

/**
 * Read a running server, sampling gauges only on request. Each page has a cap of 5 seconds, and `now` is the clock its
 * start is compared with, in seconds. A stop ends it with an error, and so does a server that answers nothing.
 */
export async function readServer(url: string, o: { signal?: AbortSignal; apiKey?: string; now?: () => number; lines?: StartLines; observe?: boolean } = {}): Promise<SeenWhy> {
  const base = upstreamBase(url, "--url").replace(/\/v1\/?$/u, ""), heard = new Set<number>(), get = (path: string) => getPage(base + path, o.apiKey, o.signal, heard);
  const [models, told, text] = await Promise.all([readModels(base, o.apiKey, o.signal, heard), readVersion(base, o.apiKey, o.signal, undefined, heard), get("/metrics")]);
  const lines = text === null ? null : linesOf(text), engine = o.signal?.aborted ? null : await engineOf([...new Set((lines ?? []).map(nameOn))], models?.card?.owned_by, get);
  if (o.signal?.aborted) throw new CliError("call_cancelled", "Stopped before the server was read.", "stopped", "Nothing was sent. Run it again when you are ready.");
  if (models === null && told === null && (lines === null || parseProm(lines.join("\n")).size === 0) && engine === null) {
    throw noEngine(heard, { given: o.apiKey !== undefined, how: ENGINE_KEY });
  }
  const seen: SeenWhy = { engine, version: null, loaded: null, packed: null, open_usual: null, prompt: null, answer: null, longest: null, days: null, requests: null, up_s: null, why: {} };
  if (engine === null) seen.why.engine = "not_told";

  if (engine !== null && !asked(engine, "server.version")) seen.why.version = "not_asked";
  else {
    // Digits and points alone: what stands behind them stays here.
    const said = told ?? await readVersion(base, o.apiKey, o.signal, "/api/version") ?? builtAs((await jsonOf(get, "/props")).build_info);
    seen.version = new RegExp(`^(?:${fact("server.version").like})`).exec(said ?? "")?.[0] ?? null;
    if (seen.version === null) seen.why.version = "not_told";
  }

  if (engine === null) seen.why.loaded = "not_told";
  else if (!asked(engine, "model.loaded")) seen.why.loaded = "not_asked";
  else if (endpointWord(base) !== "loopback") seen.why.loaded = "elsewhere";
  else {
    const u = new URL(base), loaded = loadedHere(engine, u.port || (u.protocol === "https:" ? "443" : "80"), (o.lines ?? startLines)());
    if ("word" in loaded) seen.loaded = loaded.word; else seen.why.loaded = loaded.why;
  }

  if (engine === null) seen.why.packed = "not_told";
  else if (!asked(engine, "model.packed")) seen.why.packed = "not_asked";
  else {
    const packed = await packedOf(get);
    if ("word" in packed) seen.packed = packed.word; else seen.why.packed = packed.why;
  }

  const { why, ...traffic } = trafficOn(lines, o.now?.() ?? Date.now() / 1000);
  const readAt = performance.now();
  Object.assign(seen, traffic);
  Object.assign(seen.why, why);
  if (o.observe) {
    const repo = models?.multiple ? null : await hfRepoOf("unknown", models?.card ?? null, base, o.apiKey);
    const page = parseProm((lines ?? []).join("\n")), evidence = counters(page, traffic.up_s, models?.max_model_len ?? null);
    seen.order = { evidence, of: repo ? modelSha(repo) : null, multiple: models?.multiple };
    if (evidence.busy.length && !models?.multiple && (traffic.up_s ?? day) >= day) {
      evidence.busy = evidence.busy.filter(n => n > 0);
      const start = performance.now();
      for (let i = 1; i < 2 * samples && evidence.busy.length < samples && !o.signal?.aborted; i++) {
        const wait = start + 500 * i - performance.now();
        if (wait < 0) continue; // Skip a missed interval without taking two readings at once.
        await Bun.sleep(wait);
        const text = await get("/metrics");
        if (!text) break;
        const next = parseProm(linesOf(text).join("\n")), open = gauge(next);
        if (page.get(PAGE.since) !== next.get(PAGE.since)) throw new CliError("brief_refused", "The server restarted during sampling.", "refused", "Run rightnow brief again after it has been up for a day. Nothing was written or sent.");
        if (open === null) break;
        if (open > 0) evidence.busy.push(open);
      }
      if (o.signal?.aborted) throw new CliError("call_cancelled", "Stopped before the server was read.", "stopped", "Nothing was sent.");
    }
    // beforeOurs compares the start time with a five-second tolerance. Sampling
    // can last longer, so account for that time when reporting uptime.
    if (seen.up_s !== null) seen.up_s += Math.floor((performance.now() - readAt) / 1000);
  }
  return seen;
}
