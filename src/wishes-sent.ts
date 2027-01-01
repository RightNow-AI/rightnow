/**
 * What a company asks for beside its goals, as RightNow can take it: closed words and numbers, never a name or a sentence of
 * theirs. It is a wish and no goal: it moves no price, no target and no refusal. RightNow's list says which of them it takes
 * (`wishes_taken` in GET /catalog and GET /look). One that is not named there is never sent, and no list names one: nothing is.
 */
export type SentWish =
  | { about: "slowest"; of: TimeOf; share: number; most_ms: number | null }
  | { about: "arrivals"; per_second: number }
  | { about: "engine"; stays: true; thing: null }
  | { about: "precision"; today_bits: null; may_bits: number }
  | { about: "adapters"; many: number; at_once: null }
  | { about: "gpus_together"; many: number; link_gb_s: null }
  | { about: "memory_left"; gb: number };
export type TimeOf = "whole_answer" | "first_word" | "words_after";
/** What a run does with it: works on it, or RightNow keeps it with the order and no run reads it yet. */
export type WishNow = "used" | "kept";
export interface WishTaken { about: SentWish["about"]; now: WishNow }

const num = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const whole = (n: number | null, least: number, most: number): n is number => n !== null && Number.isInteger(n) && n >= least && n <= most;
const within = (n: number | null, least: number, most: number): n is number => n !== null && n >= least && n <= most;

/** Each with the bounds that RightNow takes. A number outside them makes no wish that is sent. */
export const sent = {
  /** `share`: 50 to 99.9 of 100, with one digit behind the point at most. */
  slowest: (of: TimeOf, share: number, most_ms: number | null): SentWish | undefined =>
    within(share, 50, 99.9) && Number(share.toFixed(1)) === share && (most_ms === null || within(most_ms, 0.1, 3_600_000)) ? { about: "slowest", of, share, most_ms } : undefined,
  arrivals: (n: number | null): SentWish | undefined => within(n, 0.001, 1_000_000) ? { about: "arrivals", per_second: n } : undefined,
  stays: (): SentWish => ({ about: "engine", stays: true, thing: null }),
  bits: (n: number | null): SentWish | undefined => whole(n, 1, 64) ? { about: "precision", today_bits: null, may_bits: n } : undefined,
  adapters: (n: number | null): SentWish | undefined => whole(n, 1, 100_000) ? { about: "adapters", many: n, at_once: null } : undefined,
  together: (n: number | null): SentWish | undefined => whole(n, 2, 1024) ? { about: "gpus_together", many: n, link_gb_s: null } : undefined,
  left: (gb: number | null): SentWish | undefined => within(gb, 0.1, 10_000) ? { about: "memory_left", gb } : undefined,
};

/** Its one writing in --focus and in the Start link (`wishes=`). Typed again it is the same wish. */
export function wishText(w: SentWish): string {
  switch (w.about) {
    case "slowest": return `p${String(w.share).replace(".", "_")}_${w.of}${w.most_ms === null ? "" : `:${w.most_ms}`}`;
    case "arrivals": return `arrivals:${w.per_second}`;
    case "engine": return "keep_my_engine";
    case "precision": return `fewer_bits:${w.may_bits}`;
    case "adapters": return `adapters:${w.many}`;
    case "gpus_together": return `parallel:${w.many}`;
    case "memory_left": return `memory_left:${w.gb}gb`;
  }
}
/** What the person reads of it. */
export function wishWords(w: SentWish): string {
  switch (w.about) {
    case "slowest": {
      const time = w.most_ms === null ? "" : ` within ${num(w.most_ms)} ms`, of = `in ${w.share} of 100 answers`;
      return w.of === "whole_answer" ? `${w.share} of 100 answers ${time ? `done${time}` : "sooner"}` : w.of === "first_word" ? `the first word ${time ? time.trim() : "sooner"} ${of}` : `each word after the first ${time ? time.trim() : "sooner"} ${of}`;
    }
    case "arrivals": return `${num(w.per_second)} new ${w.per_second === 1 ? "request" : "requests"} each second`;
    case "engine": return "your own engine stays";
    case "precision": return `weights in ${w.may_bits} bits`;
    case "adapters": return `${num(w.many)} adapters on one model`;
    case "gpus_together": return `${num(w.many)} GPUs that work on one model together`;
    case "memory_left": return `${num(w.gb)} GB of memory left free on each GPU`;
  }
}
export const wishesWords = (all: readonly SentWish[]): string => all.map(wishWords).join("; ");
export const wishesText = (all: readonly SentWish[]): string => all.map(wishText).join(",");
/** Each thing is wished once, and a share of a time once for each of the three times. */
export const wishKey = (w: SentWish): string => w.about === "slowest" ? `slowest ${w.of}` : w.about;

const ABOUTS: ReadonlySet<string> = new Set<SentWish["about"]>(["slowest", "arrivals", "engine", "precision", "adapters", "gpus_together", "memory_left"]);
/** What RightNow's list says it takes. A word that this version does not know is left out, for it has nothing to send there. */
export function readWishesTaken(v: unknown): WishTaken[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const all: WishTaken[] = [];
  for (const row of v.slice(0, 32) as unknown[]) {
    const { about, now } = (typeof row === "object" && row !== null ? row : {}) as Record<string, unknown>;
    if (typeof about === "string" && ABOUTS.has(about) && (now === "used" || now === "kept") && !all.some(w => w.about === about)) all.push({ about: about as SentWish["about"], now });
  }
  return all.length ? all : undefined;
}
/** Those of them that the list names. */
export const wishesTaken = (all: readonly SentWish[], taken: readonly WishTaken[] | undefined): SentWish[] => all.filter(w => taken?.some(t => t.about === w.about));
/**
 * What the answer of a check says of each that went out, in their order: one row for each. A wish without a row of its own, or
 * with a word that this version does not know, was not taken. Nobody is told that it is kept then.
 */
export function readWishesBack(v: unknown, went: readonly SentWish[]): (WishNow | null)[] {
  const rows = (Array.isArray(v) ? v.slice(0, 32) : []).map(row => (typeof row === "object" && row !== null ? row : {}) as Record<string, unknown>);
  return went.map(w => {
    // A share of the slowest may stand there for each of the three times, and its row says for which.
    const at = rows.findIndex(row => row.about === w.about && (w.about !== "slowest" || row.of === undefined || row.of === w.of)), now = at < 0 ? null : rows.splice(at, 1)[0]!.now;
    return now === "used" || now === "kept" ? now : null;
  });
}
/** Behind the goals and the sizes, before the reference behind the #. */
export const withWishes = (link: string, all: readonly SentWish[] | null): string => (all?.length ? `${link}${link.includes("?") ? "&" : "?"}wishes=${wishesText(all)}` : link);
