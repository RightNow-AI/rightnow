import { askerLimit, COMMON_WORDS, keepOpen, oneRequest, OPEN_MAX, percentile, RANDOM_WORDS, warm, type Asked } from "../bench/bench.ts";
import { CliError } from "../core/errors.ts";
import { getPage, readModels } from "../detect/detect.ts";
import { parseProm } from "../trace/metrics.ts";
import { upstreamBase } from "../trace/record.ts";
import type { Speed, SpeedRow } from "./command.ts";
import { FORM } from "./form.ts";
import { modelsHere } from "./server.ts";

/**
 * How fast a buyer's own server answers today, for the form (brief.json): at each load the first word, the time between two
 * words and the whole answer, for half of the answers and for 95 of 100. It asks the server with requests as long as theirs.
 * A load in doubt gets no row, only one closed word for why. Numbers and closed words come back, never a prompt, an answer,
 * an address, a name or a key, and nothing is sent to RightNow.
 */

/** Why a load has no row. Each word reads as a sentence once its lines are taken for spaces. */
export const DROPPED = [
  "too_few_answers", // the time was over before enough of them were there
  "a_request_failed",
  "never_steady", // the server did not settle while it was warmed
  "our_own_limit", // this computer cannot ask fast enough, or not so many at once, so it would measure itself
  "out_of_time", // the minutes were over before this load began
  "answers_too_short", // the server ends its answers early, so their time is not the time of answers as long as theirs
  "others_were_asking", // other people used the server meanwhile, so more was open than this says
] as const;
export type Dropped = (typeof DROPPED)[number];

/** What a row is held to. A test shortens these. Nothing else changes them. */
export const SPEED_RULES = {
  answers: 100, ms: 20_000, minutes: 7,
  /** With one request open nothing waits in a line, so fewer answers say as much. From the second number on a row stands, with how many it is from. */
  alone: 40, alone_least: 20,
  /** The least that is kept for each load still to come. */
  later_ms: 60_000,
  /** The share of the asker's own limit from which a load is in doubt, of the asked length that has to come, and of the requests that may be other people's. */
  limit: 0.5, length: 0.9, others: 0.1,
};

type Pair = readonly [number, number];
interface FormFact { fact: string; unsaid?: { value: unknown }[]; of?: { whole_us: { digits: number; least: number; most: number } } }
const fact = (name: string) => (FORM.facts as unknown as FormFact[]).find(f => f.fact === name)!;
/** Where nobody knows how long theirs are, the form's own usual ones stand in. */
const usual = (name: string): Pair => { const v = fact(name).unsaid![0]!.value as number[]; return [v[1]!, v[2]!]; };
const TIME = fact("today").of!.whole_us;

/** Twenty lengths, of which half do not go over the first number and nineteen not over the second. */
export const lengthsOf = ([half, most]: Pair): number[] => Array.from({ length: 20 }, (_, i) => (i + 1) / 20)
  .map(q => Math.max(1, Math.round(q <= 0.5 ? half * (0.5 + q) : q >= 0.95 ? most : half + (most - half) * (q - 0.5) / 0.45)));

/** Whole microseconds with the digits that the form takes, a half rounded up. */
export function timeOf(ms: number): number {
  const us = Math.round(ms * 1000), step = 10 ** Math.max(0, String(us).length - TIME.digits);
  return Math.min(TIME.most, Math.max(TIME.least, Math.floor(us / step + 0.5) * step));
}
const pairOf = (ms: number[]): [number, number] => { const s = ms.sort((a, b) => a - b); return [timeOf(percentile(s, 50)!), timeOf(percentile(s, 95)!)]; };

/** Common words in an order of their own each time: nothing in the engine's memory begins like it, and nothing in it repeats. */
function madeText(words: number): string {
  const any = (list: readonly string[]) => list[Math.floor(Math.random() * list.length)]!;
  return Array.from({ length: words }, (_, i) => any(i < 8 ? RANDOM_WORDS : COMMON_WORDS)).join(" ");
}

/** The name to ask by. An engine for one's own computer lists every model that is there, so the one that is loaded counts. */
async function nameOf(base: string, o: { apiKey?: string; signal?: AbortSignal }): Promise<{ name: string; window: number | null }> {
  const listed = await readModels(base, o.apiKey, o.signal), { loaded, all } = await modelsHere(path => getPage(base + path, o.apiKey, o.signal));
  const some = [...new Set((loaded.length ? loaded : all).map(m => m.name).filter(n => typeof n === "string"))];
  const name = some.length === 1 ? some[0]! : some.length ? null : listed?.name ?? null;
  if (name !== null) return { name, window: listed?.max_model_len ?? null };
  throw new CliError("bench_failed", some.length ? "Several models are there, and the server does not say which one is used." : "The server does not say under which name it serves its model.", "refused",
    some.length ? "Load only the one that is used today, ask it one question, then measure again. Nothing was measured." : "Check --url. Nothing was measured.");
}

/**
 * Measure a running server at each of these loads, the highest first: it takes the least time for as many answers, and one
 * request at a time takes what is left. All of it ends within `minutes`. A stop ends it with an error and no numbers.
 */
export async function measureServer(url: string, o: {
  loads: readonly number[]; texts?: "people" | "made"; minutes?: number; prompt?: Pair | null; answer?: Pair | null; signal?: AbortSignal; apiKey?: string;
  onLoad?: (e: { open: number; state: "warming" | "counting" | "measured" } | { open: number; state: "dropped"; why: Dropped }) => void;
}): Promise<Speed> {
  const R = SPEED_RULES, base = upstreamBase(url, "--url").replace(/\/v1\/?$/u, ""), loads = [...new Set(o.loads)].sort((a, b) => b - a);
  const began = performance.now(), end = began + Math.min(o.minutes ?? R.minutes, R.minutes) * 60_000, left = () => end - performance.now();
  // The minutes that the person allowed end what is open then too.
  const over = new AbortController(), timer = setTimeout(() => over.abort(), left()), signal = AbortSignal.any([over.signal, ...(o.signal ? [o.signal] : [])]);
  const stopped = () => { if (o.signal?.aborted) throw new CliError("call_cancelled", "The measurement stopped before it finished.", "stopped", "No number of it was kept."); };
  try {
    const { name, window } = await nameOf(base, { apiKey: o.apiKey, signal });
    const answers = lengthsOf(o.answer ?? usual("traffic.answer")), mean = answers.reduce((a, b) => a + b, 0) / answers.length;
    // A word is a little more than a token at times: a prompt never comes near the most that the server takes.
    const prompts = lengthsOf(o.prompt ?? usual("traffic.prompt")).map(n => Math.min(n, window === null ? n : Math.max(1, Math.floor((window - answers.at(-1)!) * 0.8))));
    // What this computer itself can ask and read, before the server hears of it.
    const limits = new Map<number, number | null>();
    for (const open of loads) limits.set(open, open > OPEN_MAX ? null : (await askerLimit({ input: prompts[9]!, output: Math.round(mean), concurrency: open, signal }))?.parts_s ?? null);
    const probe = await oneRequest({ base, model: name, prompt: madeText(16), output: 8, apiKey: o.apiKey, signal });
    // An engine that refuses the fields for a fixed length is asked without them.
    const plain = probe.kind === "error" && ["http_400", "http_422"].includes(probe.word);
    /** How many requests the server has finished since its start, whoever asked them. */
    const finished = async (): Promise<number | null> => {
      const text = await getPage(`${base}/metrics`, o.apiKey, signal), page = text === null ? null : parseProm(text);
      return (FORM as unknown as { measure: { page: { prompt: string[] } } }).measure.page.prompt.map(n => page?.get(`${n}_count`)).find(n => n !== undefined) ?? null;
    };

    const few: { open: number; answers: number }[] = [], rows: SpeedRow[] = [], dropped: { open: number; why: Dropped }[] = [];
    for (const [i, open] of loads.entries()) {
      stopped();
      const drop = (why: Dropped) => { dropped.push({ open, why }); o.onLoad?.({ open, state: "dropped", why }); };
      const limit = limits.get(open) ?? null, later = loads.length - 1 - i, mine = Math.max(left() / (later + 1), left() - later * R.later_ms);
      if (mine < R.ms) { drop("out_of_time"); continue; }
      if (limit === null) { drop("our_own_limit"); continue; }
      let k = 0, warmed = 0, failed = 0;
      const took: number[] = [];
      const asks: Asked = { base, model: name, input: prompts[9]!, output: Math.round(mean), apiKey: o.apiKey, plain, concurrency: open, signal };
      const before = await finished(), until = performance.now() + mine;
      o.onLoad?.({ open, state: "warming" });
      // The longest ones first, so none of them is the server's first, then all alike: only so does their time say that it is steady.
      const w = await warm({ ...asks, request: () => { const [p, a] = k++ < open ? [19, 19] : [9, 9]; return { prompt: madeText(prompts[p]!), output: answers[a]! }; } }, Math.min(120_000, mine / 2),
        a => { warmed++; if (a.kind === "error") failed++; else took.push(a.last_ms); });
      stopped();
      if (failed > 0 && (failed === warmed || !w.steady)) { drop("a_request_failed"); continue; }
      if (!w.steady) { drop("never_steady"); continue; }
      // Far too slow for so many answers in the time that is left: people may be using this server, so it is not loaded for nothing.
      const [want, enough] = open === 1 ? [R.alone, R.alone_least] : [R.answers, R.answers];
      if (enough / open * percentile(took.sort((a, b) => a - b), 50)! > 2 * (until - performance.now())) { drop("too_few_answers"); continue; }

      o.onLoad?.({ open, state: "counting" });
      const least = Math.max(want, 4 * open), all: { at: number; first: number; word: number | null; whole: number }[] = [];
      let n = 0, wrong = 0, wanted = 0, came = 0, from = Infinity, to = 0;
      await keepOpen({ ...asks,
        // Each length once in twenty, and the two in another order, so a long prompt has short answers too.
        request: () => { const at = n++; return { at, prompt: madeText(prompts[at * 7 % 20]!), output: answers[(at * 11 + Math.floor(at / 20)) % 20]! }; },
        more: () => wrong === 0 && performance.now() < until && !(all.length >= least && to - from >= R.ms),
        ended: (a, start, finish, asked) => {
          if (a.kind === "error") { wrong++; return; }
          from = Math.min(from, start); to = Math.max(to, finish); wanted += asked.output; came += a.out_tokens;
          all.push({ at: asked.at!, first: a.ttft_ms, word: a.tok_s === null ? null : 1000 / a.tok_s, whole: a.last_ms });
        } });
      stopped();
      const after = await finished(), ours = warmed + all.length + wrong;
      if (wrong) { drop("a_request_failed"); continue; }
      // Whole rounds of the twenty lengths alone: a few more of the long ones would move the half.
      // One that the time broke off leaves its round open, so that round counts for nothing.
      const came20 = new Map<number, number>();
      for (const a of all) came20.set(Math.floor(a.at / 20), (came20.get(Math.floor(a.at / 20)) ?? 0) + 1);
      const round = all.filter(a => came20.get(Math.floor(a.at / 20)) === 20), word = round.map(a => a.word).filter(w => w !== null);
      if (all.length < enough || round.length === 0 || to - from < R.ms) { drop("too_few_answers"); continue; }
      if (came < R.length * wanted) { drop("answers_too_short"); continue; }
      if (came * 1000 / (to - from) > R.limit * limit) { drop("our_own_limit"); continue; }
      if (before !== null && after !== null && after - before - ours > R.others * ours) { drop("others_were_asking"); continue; }
      rows.push({ open, first_us: pairOf(round.map(a => a.first)), ...(word.length >= 0.95 * round.length && { word_us: pairOf(word) }), whole_us: pairOf(round.map(a => a.whole)) });
      if (all.length < want) few.push({ open, answers: round.length });
      o.onLoad?.({ open, state: "measured" });
    }
    stopped();
    // The form takes the two times of words for every load or for none: an answer of one word has no time between two.
    if (rows.some(r => !r.word_us)) for (const r of rows) { delete r.first_us; delete r.word_us; }
    const up = (a: { open: number }, b: { open: number }) => a.open - b.open;
    // No text that people wrote is in this program, whatever was asked for, so the answer says what was used.
    return { rows: rows.sort(up), dropped: dropped.sort(up), ...(few.length && { few }), texts: "made" };
  } finally {
    clearTimeout(timer);
  }
}
