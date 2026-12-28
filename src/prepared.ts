import { usage } from "./core/errors.ts";
import { ANSWER_RULES, answersFor, type AnswerRule, type AnswersOffer } from "./answers.ts";
import type { Goal } from "./focus.ts";
import { BENCH_ENGINES, type Target } from "./one-job.ts";
import { CARD_WORDS, cardSent, type CardWord } from "./shared-card.ts";
import type { Size } from "./sizes.ts";

/**
 * What the Start page is handed beside its reference, so that it opens as a finished order: the check as its person saw it,
 * their own figures where they sent them with that check, and why this setup. Numbers and closed words alone: never a text
 * of the person or of their agent, never a path, never the name of a computer. It goes out only where RightNow's catalog
 * says that it takes it.
 */
export const PLACES = ["ours", "theirs"] as const;
export const WHY = { gpu: ["named_by_person", "least_that_fits", "their_own"], target: ["named_by_person", "from_their_measurement"] } as const;
/** Why this GPU and this target were asked for. Null where nobody said it: no reason is ever made up here. */
export interface Why { gpu: (typeof WHY.gpu)[number] | null; target: (typeof WHY.target)[number] | null }
export const NO_WHY: Why = { gpu: null, target: null };

/** What a check answered, as far as a card shows it. */
interface CheckedSetup {
  at_most_cents?: number | null; compiled_kit_included?: boolean; no_kit?: boolean; usual_load?: number;
  places?: readonly PlaceSaid[] | null; candidates?: readonly { fit?: { verdict?: string }; room?: { word?: string }; places?: readonly PlaceSaid[] }[] | null;
  answers?: AnswersOffer | null; wish?: AnswerRule; target?: Target | null; focus?: { goals: readonly Goal[] } | null; sizes?: { sent: readonly Size[] } | null; shared_card?: CardWord;
}
interface PlaceSaid { where: string; open?: boolean; at_most_cents?: number | null }
export interface CardFacts {
  fit: "fits" | "not_sure"; at_most_cents: { ours?: number; theirs?: number }; open: (typeof PLACES)[number][]; kit_included: boolean;
  /** Null: this check named no rule, and nobody asked for one. */
  answers: AnswerRule | null;
  usual_load: number | null; target: { value_tenths_ms: number; at_load: number } | null; goals: readonly Goal[]; sizes: readonly Size[];
  /** Whether other programs share the card. Absent where the check said nothing of it, so that no line stood anywhere. */
  shared?: CardWord;
}
/**
 * The one reading of a check for the terminal's card and for the page's, so that the two can never differ. `place`: whose
 * GPUs the check was about. Its total is that place's own, so a check of the person's own GPUs names no figure for ours.
 */
export function cardFacts(c: CheckedSetup, place: (typeof PLACES)[number] = "ours"): CardFacts {
  const one = c.candidates?.[0], ways = (c.places ?? one?.places ?? []).filter(w => place === "ours" || w.where === place);
  const own = ways.find(w => w.where === "theirs" && typeof w.at_most_cents === "number")?.at_most_cents, theirs = place === "theirs" ? c.at_most_cents ?? own : own;
  return {
    fit: one?.fit?.verdict === "fits" && (one.room?.word === undefined || one.room.word === "fits" || one.room.word === "not_known") ? "fits" : "not_sure",
    at_most_cents: { ...(place === "ours" && typeof c.at_most_cents === "number" && { ours: c.at_most_cents }), ...(typeof theirs === "number" && { theirs }) },
    open: PLACES.filter(place => ways.some(w => w.where === place && w.open === true)),
    kit_included: c.compiled_kit_included === true && !c.no_kit,
    // The rule that was asked for stands in the next command too, also where RightNow names none beside its answer.
    answers: c.answers ? answersFor(c.answers, c.wish) ?? c.answers.stands : c.wish ?? null,
    usual_load: c.usual_load ?? null,
    target: c.target ? { value_tenths_ms: Math.round(c.target.value * 10), at_load: c.target.at_load } : null,
    goals: c.focus?.goals ?? [], sizes: c.sizes?.sent ?? [],
    ...(c.shared_card && { shared: c.shared_card }),
  };
}

const WHY_NEXT = `For gpu: ${WHY.gpu.join(", ")}. For target: ${WHY.target.join(", ")}.`;
/** --why gpu:WORD,target:WORD. Each at most once, each from its closed list, and nothing in the person's own words. */
export function parseWhy(text: string | undefined, hasTarget: boolean): Why {
  const why: { gpu: string | null; target: string | null } = { gpu: null, target: null };
  if (text === undefined) return NO_WHY;
  for (const part of text.split(",")) {
    const [of, word, ...rest] = part.split(":");
    if ((of !== "gpu" && of !== "target") || rest.length || why[of] !== null || !(WHY[of] as readonly (string | undefined)[]).includes(word)) {
      throw usage("--why takes gpu:WORD and target:WORD, each once.", WHY_NEXT);
    }
    why[of] = word!;
  }
  if (why.target !== null && !hasTarget) throw usage("--why names a target, and this command has none.", "Leave target:WORD out, or add --target-ms and --at-load.");
  return why as Why;
}

export const ENGINES = [...BENCH_ENGINES, "other"] as const;
/** The most bytes of a registration that carries the finished order. */
const MOST_BYTES = 4096;
/** A release by its numbers. What a build writes behind its plus sign is somebody's own word, so it stays here. */
const RELEASE = /^v?(b\d{1,6}|\d{1,6}(?:\.\d{1,6}){0,3}(?:(?:a|b|rc|\.post|\.dev)\d{1,8})?)(?:\+[0-9A-Za-z.]{1,24})?$/u;
/** The person's own figures at one load, as they went out with the check. */
export interface Measured { engine: string; /** Null: it has no plain release number. */ engine_version: string | null; gpu_kind: string; gpu_count: number; load: number; first_ms: number; token_ms: number }
/**
 * From the record that this very check carried, and from nothing else: at the load that was asked, or their usual one, or
 * else the largest one that they measured. Null where that row has not both figures, or one out of bounds, and for a GPU
 * that RightNow's catalog does not list: the page has no word for that one.
 */
export function measuredOf(record: unknown, at: number | undefined, listed: readonly { kind: string }[]): Measured | null {
  const r = record as { engine: string; engine_version: string; gpu_kind: string; gpu_count: number; loads: { concurrency: number; ttft_ms: { p50: number | null }; ms_per_token: { p50: number | null } }[] } | null | undefined;
  if (!r || !listed.some(g => g.kind === r.gpu_kind)) return null;
  const row = r.loads.find(l => l.concurrency === at) ?? r.loads.reduce((a, b) => (b.concurrency > a.concurrency ? b : a));
  const first_ms = row.ttft_ms.p50, token_ms = row.ms_per_token.p50;
  if (first_ms === null || token_ms === null) return null;
  const measured = { engine: r.engine, engine_version: RELEASE.exec(r.engine_version)?.[1] ?? null, gpu_kind: r.gpu_kind, gpu_count: r.gpu_count, load: row.concurrency, first_ms, token_ms };
  return handedText({ card: { fit: "not_sure", at_most_cents: {}, open: [], kit_included: false, answers: "identical" }, measured, why: NO_WHY }) === undefined ? null : measured;
}

/** What only the check knows. The rest of the card stands in the flags of the next command already. */
export interface Shown { card: Pick<CardFacts, "fit" | "at_most_cents" | "open" | "kit_included" | "answers" | "shared">; measured: Measured | null; why: Why }
const MEASURED = { engine: "engine", version: "engine_version", on: "gpu_kind", count: "gpu_count", load: "load", first: "first_ms", token: "token_ms" } as const;
/** The same as one word of the next command, which its digest covers: what the person said yes to is what the page gets, whatever a later check answers. */
export function shownText({ card, measured, why }: Shown): string {
  const all: [string, string | number | null | undefined][] = [["fit", card.fit], ["ours", card.at_most_cents.ours], ["theirs", card.at_most_cents.theirs],
    ["open", card.open.join("+") || null], ["kit", card.kit_included ? 1 : 0], ["answers", card.answers], ["card", card.shared], ["gpu", why.gpu], ["target", why.target],
    ...(measured ? Object.entries(MEASURED).map(([key, name]): [string, string | number | null] => [key, measured[name]]) : [])];
  return all.flatMap(([key, value]) => (value == null ? [] : [`${key}:${value}`])).join(",");
}
/** That word read back, or null for anything that this CLI did not write itself. */
export function readShown(text: string): Shown | null {
  const at = new Map<string, string>();
  for (const part of text.length <= 600 ? text.split(",") : []) {
    const [, key, value] = /^([a-z]{2,8}):([0-9A-Za-z._+-]{1,40})$/.exec(part) ?? [];
    if (key === undefined || at.has(key)) return null;
    at.set(key, value!);
  }
  // Whole numbers, and times with three digits behind the point at the most.
  const number = (key: string, least: number, most: number, digits = 0): number | null => {
    const n = Number(at.get(key) ?? NaN);
    return n >= least && n <= most && Number(n.toFixed(digits)) === n ? n : null;
  };
  const word = <T extends string>(key: string, list: readonly T[]): T | null => list.find(w => w === at.get(key)) ?? null;
  const ours = number("ours", 1, 1e10), theirs = number("theirs", 1, 1e10), fit = word("fit", ["fits", "not_sure"]), answers = word("answers", ANSWER_RULES), shared = word("card", CARD_WORDS);
  const own = { engine: word("engine", ENGINES), gpu_kind: at.get("on"), gpu_count: number("count", 1, 64), load: number("load", 1, 1024), first_ms: number("first", 0, 1e7, 3), token_ms: number("token", 0, 1e7, 3) };
  // The page takes no card without a rule for the answers.
  if (fit === null || answers === null) return null;
  const shown: Shown = {
    card: { fit, at_most_cents: { ...(ours !== null && { ours }), ...(theirs !== null && { theirs }) }, open: PLACES.filter(place => at.get("open")?.split("+").includes(place)),
      kit_included: at.get("kit") === "1", answers, ...(shared && { shared }) },
    measured: Object.values(own).every(v => v != null) ? { ...own, engine_version: RELEASE.exec(at.get("version") ?? "")?.[1] ?? null } as Measured : null,
    why: { gpu: word("gpu", WHY.gpu), target: word("target", WHY.target) },
  };
  // Whatever is unknown, out of bounds or half there was left out above, so the word no longer comes out the same.
  return shownText(shown) === text ? shown : null;
}

/** The word for the next command, or none where this CLI could not read it back: then the page opens as it always did. */
export function handedText(shown: Shown): string | undefined {
  const text = shownText(shown);
  return readShown(text) ? text : undefined;
}

/** The member `prepared` of a registration, in its one form. The settings are those of the line itself. */
export function preparedBody(shown: Shown, set: Pick<CardFacts, "usual_load" | "target" | "goals" | "sizes">) {
  const { shared, ...card } = shown.card;
  return { card: { ...card, ...set, ...(shared && { shared_card: cardSent(shared) }) }, ...(shown.measured && { measured: shown.measured }), why: shown.why };
}

/** A registration with the finished order in it, or as it always went where that would be more than the page takes: too much of it refuses the reference too. */
export function withPrepared<T extends object>(plain: T, prepared: ReturnType<typeof preparedBody>): T | (T & { prepared: ReturnType<typeof preparedBody> }) {
  const whole = { ...plain, prepared };
  return Buffer.byteLength(JSON.stringify(whole)) <= MOST_BYTES ? whole : plain;
}
