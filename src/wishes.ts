import { goalMeant, goalWords, inMs, NO_OWN_ENGINE, usualGoal, type GoalOffer } from "./focus.ts";
import { sent, wishesWords, wishKey, wishText, type SentWish, type WishNow, type WishTaken } from "./wishes-sent.ts";

/**
 * What people ask a run to work on and no goal of --focus says: many adapters on one model, the slowest answers, JSON,
 * streaming, fewer bits, an engine or a kernel language of their own, memory that stays free. Each is answered by what it means, with the nearest goal by its real name, and never by "no such
 * word" alone. A goal that RightNow's own list offers under such a word is a goal, and then nothing here speaks. Only the
 * closed forms below are known, a number of theirs is said again and no other word of theirs is.
 */
export interface Wish {
  /** What a run cannot aim for, or what the word means here. */
  says: string;
  /** The goals that come nearest, with their number, the nearest first. */
  nearest: readonly { goal: string; value: number | null }[];
  /** As RightNow could take it, where it was said with what that needs. */
  sent?: SentWish | undefined;
}
/** The goals that RightNow's list offers. None: it was read and offers none. Undefined: nobody read it. */
export type Offered = readonly Pick<GoalOffer, "goal">[] | undefined;

const ITEM = /^\s*([a-z0-9][a-z0-9_.-]{0,39})(?:\s*[:=]\s*(?:(\d{1,9}(?:\.\d{1,3})?)\s*(ms|s)?|.*))?\s*$/is;
const SLOWEST = /^(?:slowest(?:_answers?|_requests?)?|tail(?:_latency)?|worst(?:_case)?|percentiles?)$/;
/** p99, p95_latency, ttft_p95, p99_9, p99.5, p999, 99_percent, 99th_percentile. A number alone is no share: 64 users, 80 ms. */
const SHARE = /^(?:([a-z_]{2,30})_)?(?:p|percentile_?)([5-9]\d)(?:_?(9{1,2}|(?<=_)\d{1,2}))?(?:_([a-z_]{2,30}))?$/, OF_100 = /^()([5-9]\d)(?:_(\d{1,2}))?(?:th(?:_percentile)?|_percent(?:ile)?)$/;
const AS_JSON = /^(?:(?:valid_)?json(?:_schema|_mode|_output|_object|_answers)?|structured(?:_outputs?)?|schema|guided_json|guided_decoding)$/;
const STREAM = /^(?:stream(?:s|ed|ing)?|sse)$/;
/** One adapter goes into the model first. Many on one model are another thing. */
const ADAPTER = /^(?:lora|adapter)(?:_(?:path|model|name|weights))?$/, ADAPTERS = /^(?:(?:many|multi|multiple|max)_)?(?:lora|adapter)s?$/;
/** Fewer bits by their form, whatever a format is called: int8, fp4, nf4, q4_k_m, 4bit. */
const BITS = /^(?:quanti[sz](?:e|ed|ation)|quant|(?:[2-8]|four|eight)_?bits?|(?:u?int|fp|nf|q)[2-8](?:_[a-z0-9]{1,3}){0,3}|fewer_bits|low_bit)$/;
const IN_WORDS: Readonly<Record<string, number>> = { four: 4, eight: 8 };
/** The bits that such a word names itself. */
const bitsOf = (word: string): number | null => (m => m ? Number(m[1] ?? m[3] ?? IN_WORDS[m[2]!]) : null)(/^(?:(?:([2-8])|(four|eight))_?bits?|(?:u?int|fp|nf|q)([2-8])(?:_.*)?)$/.exec(word));
const number = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
/**
 * What a company asks for beside speed. Each is known by what it is about, and no engine, language, format or maker stands
 * here by its name: a new one is asked for in the same words. What a run does with it stands behind it, and nothing is said
 * to be taken. Only a word of its own counts, never one out of a sentence: "my server must answer sooner" asks for speed.
 */
const ABOUT: readonly (readonly [RegExp, () => string, ((word: string, value: number | null, item: string) => SentWish | undefined)?])[] = [
  [/^(?:keep_)?(?:my_|our_)?(?:(?:serving|inference)_(?:engine|framework|runtime|backend|server)|engine|framework|backend)$/, () => NO_OWN_ENGINE,
    // Only that theirs stays. A value behind it is not read, so nothing is made of it.
    (word, _, item) => word.startsWith("keep_") && !/[:=]/.test(item) ? sent.stays() : undefined],
  [/^(?:(?:gpu_)?kernel|gpu|programming|shader)_(?:language|lang|dsl)s?$|^dsl$/, () => "Start takes no kernel language of your choice today. RightNow picks one that runs on this GPU."],
  [/^(?:dtype|data_type|number_format|weight_(?:bits|format)|torch_dtype|precision)$/, () => "Start takes no number format of your choice today. The rule for the answers says how exact they stay."],
  [/^(?:multi_(?:gpu|node)s?|(?:tensor|pipeline|data)_parallel(?:ism|_size)?|parallel(?:ism)?|(?:gpu_)?topology|interconnect|sharding|shards)$/, () => "A check takes the GPU and the count. It takes nothing about how the GPUs are linked today.",
    (word, value) => /^(?:multi_gpus?|(?:tensor_|pipeline_)?parallel(?:ism|_size)?|sharding|shards)$/.test(word) ? sent.together(value) : undefined],
  [/^(?:(?:gpu_)?(?:memory|vram)_(?:headroom|utili[sz]ation|fraction|reserve|left)|(?:gpu_)?(?:headroom|(?:free|spare|reserved?)_(?:gpu_)?(?:memory|vram)))(?:_gi?b)?$/, () => "A run cannot aim for GPU memory that stays free today. The check says whether the model fits.",
    // A number without its unit may be a part of the memory, so only GB are read.
    (word, value, item) => /utili[sz]ation|fraction/.test(word) ? undefined : sent.left(/_gi?b$/.test(word) ? value : (m => m ? Number(m[1]) : null)(/[:=]\s*(\d{1,5}(?:\.\d{1,3})?)\s*gi?b\s*$/i.exec(item)))],
  [/^(?:(?:custom|own|my|our)_)?eval(?:s|uation|uations)?(?:_(?:command|cmd|script|file|set|data|dataset|metric))?$|^(?:custom|own|my|our)_(?:metric|test|check|benchmark)s?$/, () => "A run takes no evaluation of your own today. When the kit is there, run yours with the original and with the kit on your computer."],
  [/^(?:(?:request|load|traffic|recorded|my|our)_)?(?:trace|traffic|arrivals?|workload)(?:_(?:file|rate|trace|shape|pattern))?$|^(?:load_shape|recorded_load|bursts?)$/, () => "A check takes no recorded load and no arrival rate today. Use usual-load for how many requests are open at once, and sizes for how long they are.",
    (word, value) => /^(?:(?:request|load|traffic|my|our)_)?arrivals?(?:_rate)?$/.test(word) ? sent.arrivals(value) : undefined],
  [/^(?:accuracy|quality|lossless|exact(?:ness)?|bit_(?:identical|exact))$/, () => "How exact the answers stay is no goal but a rule of its own. Choose it with answers: identical, as_accurate or written."],
];

/** The wish that one word of --focus stands for, as it was typed, or undefined. A value that is no number is left unread. */
export function wishOf(item: string, alone = true): Wish | undefined {
  const m = ITEM.exec(item);
  if (!m) return undefined;
  const word = m[1]!.toLowerCase().replaceAll(/[.-]/g, "_"), timed = word.replace(/^target_|_(?:ms|s)$/g, ""), unit = m[3]?.toLowerCase() ?? (/_s$/.test(word) ? "s" : undefined);
  const value = m[2] === undefined ? null : unit === "s" ? inMs(m[2]) : Number(m[2]);
  if (alone && ADAPTER.test(word) && (value === null || value === 1)) return { says: "A run works on the speed of one whole model. Merge the adapter into the model first, then check the merged one.", nearest: [] };
  const count = unit ? null : value;
  // The most at once is another number than how many there are.
  if (ADAPTERS.test(word)) return { says: "A run cannot aim for many adapters on one model today. It works on the speed of one whole model.", nearest: [], sent: word.startsWith("max_") ? undefined : sent.adapters(count) };
  const share = SHARE.exec(timed) ?? OF_100.exec(timed), whole = share && (!share[3] || share[2] === "99" || /p\d\d_\d{1,2}(?!\d)/.test(timed) || OF_100.test(timed));
  const part = whole ? share[2]! + (share[3] ? `.${share[3]}` : "") : timed.startsWith("percentile") && value !== null && value >= 50 && value < 100 && !unit ? number(value) : undefined;
  if (part !== undefined || SLOWEST.test(timed)) {
    const of = share?.[1] || share?.[4], goal = of ? goalMeant(of) : undefined;
    // Both are one figure of all requests together, so their number is no time.
    if (goal === "all_together") return rate(value, `Requests a second are counted over all of them, so ${part} of 100 says nothing there.`);
    if (goal === "at_once") return { says: `A run takes one number of requests at once, not ${part} of 100.`, nearest: [{ goal, value }] };
    // percentile:99 and slowest:1 name a share and no time, so such a number is not said as one.
    const ms = !unit && (timed.startsWith("percentile") || share === null && value !== null && value < 10) ? null : value;
    const time = goal === "first_word" || goal === "words_after" ? goal : "whole_answer";
    return { says: `A run cannot aim for ${part ?? 99} of 100 answers${ms === null ? "" : ` within ${number(ms)} ms`} today.`, nearest: [{ goal: time, value: ms }],
      // A share that nobody named, and a time that this version does not know, are no wish of theirs.
      sent: part === undefined || of && goal !== time ? undefined : sent.slowest(time, Number(part), ms) };
  }
  if (AS_JSON.test(word)) return { says: "A run works on speed. It cannot aim for answers as JSON today.", nearest: [{ goal: "whole_answer", value: null }] };
  if (STREAM.test(word)) return { says: "Streaming is two goals here: first_word, so the first word comes sooner, and words_after, so the words after it come faster.", nearest: [{ goal: "first_word", value: null }, { goal: "words_after", value: null }] };
  if (BITS.test(word)) return { says: "A run cannot aim for weights in fewer bits today. If this model has them already, check the original one.", nearest: [], sent: sent.bits(bitsOf(word) ?? count) };
  const about = alone ? ABOUT.find(([form]) => form.test(word)) : undefined;
  return about && { says: about[1](), nearest: [], sent: about[2]?.(word, count, item) };
}
/** Requests a second, which say nothing without how many are open at once. */
const rate = (value: number | null, says: string): Wish => ({ says, nearest: [{ goal: "all_together", value }] });
/** 99%, 99 percent and 99 of 100, as one word. */
const AS_SHARE = /\b([5-9]\d)(?:\.(\d{1,2}))?\s*(?:%|percent\b|(?:out )?(?:of|in) 100\b)/gi;
/** The same in a sentence of theirs, which --focus does not take: the first word of it that is a wish. */
export const wishIn = (text: string): Wish | undefined => wishOf(text) ?? text.slice(0, 400).replace(AS_SHARE, (_, n: string, part?: string) => `${n}${part ? `_${part}` : ""}_percent `).split(/[^\p{L}\p{N}_-]+/u).slice(0, 40).map(word => wishOf(word, false)).find(w => w !== undefined);

const typed = (g: Wish["nearest"][number]): string => (g.goal === "all_together" ? "at_once:N," : "") + g.goal + (g.value === null ? "" : `:${g.value}`);
/**
 * What the person reads of their wishes, each once. `offered`: what RightNow's list takes as a goal. Where it takes none,
 * nobody is sent to --focus. `starts`: a run of this model can start, so what it does without a goal is true.
 */
export function wishSays(wishes: readonly Wish[], offered: Offered, starts = false): string {
  const nearest = wishes.flatMap(w => w.nearest), own = offered?.length === 0;
  const lines = wishes.flatMap(w => {
    const taken = w.nearest.filter(g => offered?.some(o => o.goal === g.goal));
    if (taken.length) return [w.says, `${w.nearest.length > 1 ? "" : `The nearest goal is ${w.nearest[0]!.goal}: ${goalWords(w.nearest[0]!)}. `}Add ${taken.length > 1 ? "them" : "it"} with --focus ${taken.map(typed).join(",")}${taken.some(g => g.goal === "all_together") ? ", where N is how many requests are open at once" : ""}.`];
    // Two goals are named in their own sentence already.
    return w.nearest.length !== 1 || offered?.length ? [w.says] : [w.says, `The nearest goal is ${w.nearest[0]!.goal}: ${goalWords(w.nearest[0]!)}.`];
  });
  // None of the nearest is taken, and others are: which ones, so there is a step.
  const others = offered?.length && nearest.length && !nearest.some(g => offered.some(o => o.goal === g.goal)) ? [`A run takes ${offered.map(o => o.goal).join(", ")} with --focus today.`] : [];
  return [...new Set([...lines, ...others, ...(own && nearest.length ? [`A run takes no goal of your own today.${starts ? " It works on the speed of each answer." : ""}`] : [])])].filter(Boolean).join(" ");
}
/** A word of --focus that is no goal of RightNow's list, as a wish. `open`: how many are open at once stands beside it. */
function asWish(item: string, as: string, offered: Offered, open: boolean): Wish | undefined {
  const word = as.split(/[:=]/)[0]!.trim(), usual = as !== item, n = /:(.+)$/.exec(as)?.[1];
  // Typed by its usual name, so nobody read here that it goes with the number at once: the check goes on and says it.
  return offered?.some(o => o.goal === word) && !(usual && word === "all_together") ? undefined
    : usual && word === "all_together" && !open ? rate(n === undefined ? null : Number(n), "Requests a second go with how many are open at once.") : wishOf(as);
}
/** What --focus holds: the words of its goals, and the wishes that can go to RightNow, each in its own form and once. A second one stays with the goals, whose reader says what it means. */
export function splitWishes(text: string | undefined, offered?: Offered): { goals: string | undefined; sent: SentWish[] } {
  const all: SentWish[] = [];
  if (text === undefined) return { goals: undefined, sent: all };
  const goals = text.split(",").filter(item => {
    const as = usualGoal(item, offered) ?? item, wish = offered?.some(o => o.goal === as.split(/[:=]/)[0]!.trim()) ? undefined : wishOf(as)?.sent;
    if (!wish || all.some(w => wishKey(w) === wishKey(wish))) return true;
    all.push(wish);
    return false;
  });
  return { goals: goals.length || !all.length ? goals.join(",") : undefined, sent: all };
}
/**
 * Takes the wishes out of --focus, so the check goes on with what a run knows, and says which there were. One that can go
 * to RightNow stays in it, in its own form: `open`. `taken`: what the list takes, where it was read. What it does not name
 * comes out like any other, and out of `again` too: the words as typed, for the line after a yes that did not cover it.
 */
export function takeWishes(flags: Map<string, string | true>, offered: Offered, taken?: readonly WishTaken[] | null): { heard: Wish[]; open: Wish[]; again: string } {
  const text = flags.get("focus"), heard: Wish[] = [], open: Wish[] = [];
  if (typeof text !== "string") return { heard, open, again: "" };
  const out = new Set<number>();
  const typed = text.split(","), items = typed.map(item => usualGoal(item, offered) ?? item), atOnce = items.some(item => /^\s*at_once\b/.test(item));
  const kept = items.flatMap((item, i) => {
    const wish = asWish(typed[i]!, item, offered, atOnce), goes = wish?.sent;
    if (!wish) return [item];
    const no = goes && taken !== undefined && !taken?.some(t => t.about === goes.about);
    if (no) out.add(i);
    if (!goes || no || open.some(w => wishKey(w.sent!) === wishKey(goes))) { heard.push(wish); return []; }
    open.push(wish);
    return [wishText(goes)];
  });
  const again = typed.filter((_, i) => !out.has(i)).join(",");
  if (!heard.length && !open.length) return { heard, open, again };
  if (kept.length) flags.set("focus", kept.join(",")); else flags.delete("focus");
  return { heard, open, again };
}
/** What became of each wish that could go: a word of RightNow's answer, `null` where it is not taken, or undefined where nobody asked yet. */
export type WishFate = WishNow | null | undefined;
/**
 * What the person reads beside the answer. `heard`: what no run takes. `open`: what could go, with its fate. Only RightNow's
 * own answer makes one a wish that is kept or that the run works on. `signIn`: the check that says it comes after a sign-in.
 */
export function fateSays(heard: readonly Wish[], open: readonly Wish[], fates: readonly WishFate[], offered: Offered, starts = false, signIn = false): string {
  const of = (fate: WishFate) => open.filter((_, i) => fates[i] === fate), check = signIn ? "The check after the sign-in says" : "The check says";
  const say = (fate: WishFate, one: string, many: string) => ((all: readonly Wish[]) => all.length ? [`You wish for this too: ${wishesWords(all.map(w => w.sent!))}. ${all.length > 1 ? many : one}`] : [])(of(fate));
  return [...say("used", "The run works on this.", "The run works on these."),
    ...say("kept", "We keep this wish with your order. No run uses it yet.", "We keep these wishes with your order. No run uses them yet."),
    ...say(undefined, `${check} what a run does with it.`, `${check} what a run does with them.`),
    // A goal that comes near is named for these too. Their own sentence stands above.
    wishSays([...heard, ...of(null), ...[...of("kept"), ...of(undefined)].map(w => ({ ...w, says: "" }))], offered, starts)].filter(Boolean).join(" ");
}
