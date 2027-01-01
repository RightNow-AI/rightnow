import { ERRORS } from "./core/codes.ts";
import { CliError } from "./core/errors.ts";
import { checkedLines, checkedRefusal, fitHint, nextLine, nextStep, type Result } from "./core/output.ts";
import { hasMemory, hasNo, readChecks, specificFit } from "./checked.ts";
import { marks, rows } from "./core/style.ts";
import { call, ownUpdate, updateRefusal, toError, FULL as FULL_SHOP, fullIs, ONLY_FULL, startStop, startStopHint, startStopMeaning } from "./api/client.ts";
import { nameNeeded, sameModel, singleName } from "./model-check.ts";
import { candidateWords, fitWords, gpuName, typedGpu, kitLine, ownFirst, placeRows, readCandidates, readPlaces, type Candidate, type Place } from "./one-job.ts";
import { loadWords } from "./core/load.ts";
import { ANSWER_RULES, answersName, rulesOf, type AnswerRule } from "./answers.ts";
import { goalWords, holdFocus, NO_OWN_ENGINE, NOT_A_PROMISE, type Goal } from "./focus.ts";
import { goalSays, type AnswersWith } from "./goal-words.ts";
import { rememberList, seenList } from "./known-words.ts";
import { BY_KIND, INSTEAD_STEP, insteadAgain, insteadFor, insteadWords, offerOf, openWords, ownCountWords, stopToday } from "./offer.ts";
import { sizesTaken } from "./own-sizes.ts";
import { callsOf, holdSizes, parseSizes, sizesList, type Size } from "./sizes.ts";
import { lendsOne, ownRoadHere, saysSpot, theirRows } from "./place.ts";
import { kitPayment, usd } from "./core/money.ts";
import { kitLengths, lentNeeds, ownTakes, readCardHours, readReads } from "./core/own-takes.ts";
import { benchFits } from "./no-target.ts";
import { OWN_CARDS_CHECKED, OWN_CARDS_STEP, ownCardsSay, readStartsNow } from "./open-cards.ts";
import { byBest, exitOf, FULL_BESIDE, heldByStop, MORE, nothingToday, oneForAll, placesReason, readOwnSeveral, reasonOf, refused, takesSetup, type CheckReason } from "./can-start.ts";
import { BY_GPU_WHY, COUNTED_STEP, NEW_RUN_PAGE, OWN_OR_PERSONAL, PERSONAL_TOO, readCatalog, readCheck, startLink, THAT_CHECK_STEP, type Catalog } from "./remote.ts";
import { GATED, licenceNoteSay, readLicenceNote, readSignature, signatureLines, SIGNATURE_WORDS } from "./signature.ts";
import { asNamed, clauseOf, exactFact, exactStep, modelStep, orPrivate, whyExact } from "./why-exact.ts";
import { YES_COVERS_SIGN_IN } from "./ask-first.ts";
import { becauseStep, noAction, onlyPage, readBecause, withCheck, withPage } from "./because.ts";
import { needsRecord, noData, noSays, notItself, readNo } from "./one-face.ts";
import { noteNewest } from "./newer.ts";
import { levelName, levelOf } from "./level.ts";
import { heardList } from "./own/road.ts";
import { ifPrivate, privateStep } from "./their-files.ts";

/**
 * A check without a sign-in: whether a public model fits a GPU and what a run costs at the most, for anybody. How
 * long a run takes is said only where RightNow says it (card_hours). It carries the model and the GPU and nothing of the person: no target, no number of theirs, no
 * workspace. RightNow answers it from what its public calculator shows, starts nothing and keeps no name beside an address.
 */
const UNSEEN = "sign in to see its total";
const noAnswer = (): string => `RightNow cannot say more about this model without a sign-in. Tell the person that, and never guess a fit or a price. Nothing was ordered. Compare the name with the model page. If it is right, a sign-in is the way on. ${YES_COVERS_SIGN_IN} For their own private model a sign-in changes nothing. ${privateStep()}`;
/** What a run costs is named only where a place has a total. A closed one has none. */
const nextOf = (places: readonly Place[] | null, hours: string | null, showFit: boolean): string => `This is an estimate for anybody, made without a sign-in. ${showFit ? "Tell the person whether the model fits" : "Show the list once"}${places?.some(p => typeof p.at_most_cents === "number" || p.fact?.ways?.some(w => w.at_most_cents !== null)) ? " and what a run costs at the most" : ""}, with the word for each place. ${hours ? `On their own GPUs: ${hours}` : "How long a run takes is not known here: never guess it."} Nothing was ordered.`;
/** Said only where a run could start: a sign-in opens nothing for a setup that no run takes. */
const SIGN_IN = " If they want this estimate alone, stop here. To start a run they sign in first. " + YES_COVERS_SIGN_IN;
/** Said where nothing starts at all now: a sign-in changes nothing of that, so nobody is sent through one. */
const SHOP_IDLE = `${ERRORS.shop_closed.meaning} ${ERRORS.shop_closed.say}`;
const IDLE_STEP = ` ${SHOP_IDLE} Tell the person that. A sign-in changes nothing of it, so do not offer one now.`;

/** Why there is no answer about a model that RightNow could not read for anybody. It is never the word for a private one. */
const NOT_READ = "not_read_without_sign_in";

export interface LookBody { hf_repo: string; hf_revision?: string; gpu_kind: string; gpu_count: number; kind?: "personal"; runs_on?: "theirs" | "ours" }

/** The answer, or null where this RightNow has no such address yet: then a check needs the sign-in as before. */
export async function look(base: string, body: LookBody, signal?: AbortSignal, once?: { retry: false; timeoutMs: number }): Promise<Record<string, unknown> | null> {
  const ask = (body: LookBody, pass: number[]) => call<Record<string, unknown>>(base, { method: "POST", path: "/look", body, signal, ...once, pass });
  let r = await ask(body, body.runs_on ? [400, 404, 410] : [404, 410]);
  // A RightNow that does not know the member refuses the question whole. The same one without it is less than the person said yes to.
  if (r.status === 400 && updateRefusal(r.body, body.runs_on === "theirs")) throw toError(r.status, r.body, "/look", "POST", body);
  if (r.status === 400) {
    const { runs_on: _place, ...rest } = body;
    r = await ask(rest, [404, 410]);
    // Without a place the older server's top-level alternative is for hosted runs.
    if (body.runs_on === "theirs" && r.status === 200 && r.body) return { ...r.body, instead: undefined };
  }
  if (r.status === 410 && updateRefusal(r.body, body.runs_on === "theirs")) throw toError(r.status, r.body, "/look", "POST", body);
  if (r.status === 404) {
    const refusal = r.body?.error;
    const code = typeof refusal === "string" ? refusal : (refusal as { code?: unknown } | null)?.code;
    if (code === "private_or_missing" || code === "model_not_found" || code === "private_model" || code === "model_unreadable")
      throw toError(r.status, r.body, "/look", "POST", body);
  }
  return r.status === 200 && typeof r.body === "object" && r.body !== null && !Array.isArray(r.body) ? r.body : null;
}

/**
 * What can be ordered, for anybody: the catalog's own members, asked with nothing in it, not even a model's name. null:
 * RightNow gave no list. Whether it lists it to a sign-in alone or something on the way refused is not told apart, because a
 * refusal without a body reads the same from both. A RightNow that nobody reached, that failed or that asked to wait is
 * thrown as what it is: a sign-in mends none of the three.
 */
export async function lookList(base: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  const r = await call<Record<string, unknown>>(base, { method: "GET", path: "/look", signal, retry: false, timeoutMs: 10_000, pass: [400, 401, 403, 404, 405, 410] })
    .catch((e: unknown) => { if (signal?.aborted || (e instanceof CliError && e.exit === "network" && e.data?.cause !== "proxy")) throw e; return null; });
  const list = r?.status === 200 && Array.isArray(r.body?.gpus) ? r.body : null;
  if (list) heardList(list);
  return list;
}

/** What was typed beyond the model and its GPUs, by the name of its flag. */
type Flags = Readonly<Record<string, string | undefined>>;
/** What the list has an answer to. An engine is not in it. */
const IN_LIST = ["focus", "at-load", "usual-load", "answers", "preference", "sizes", "board"];
/** The model's answer is there by then: the list is waited for this much longer and no more. */
const LATE_MS = 1_000;

/** Whether RightNow's answer says that it could not read the model: one that is private or behind a signature, or a name that nobody finds. */
export const modelUnread = (raw: Readonly<Record<string, unknown>>): boolean =>
  [raw.why, raw.why_exact, raw.not_yet, (raw.because as { line?: unknown } | null | undefined)?.line].some(word => typeof word === "string" && ["private_model", "private_or_missing", "model_not_found", "internal", "private", "not_found"].includes(word));
/**
 * The same list beside the question about the model, in the same moment, so nobody waits for one after the other. Asked only
 * where the person named something that it answers. One that was read a short while ago is not asked for again. A list that
 * fails or comes too late is null: then the answer is the one without it.
 */
export function listBeside(base: string, flags: Flags, signal?: AbortSignal): { asked: boolean; soon: () => Promise<Catalog | null>; stop: () => void } {
  if (!IN_LIST.some(name => flags[name] !== undefined)) return { asked: false, soon: async () => null, stop: () => {} };
  const seen = seenList()?.list, end = new AbortController(), stop = () => end.abort();
  const list = seen ? Promise.resolve(seen) : lookList(base, signal ? AbortSignal.any([signal, end.signal]) : end.signal).then(raw => raw && rememberList(readCatalog(raw))).catch(() => null);
  return { asked: true, stop, soon: async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>(done => { timer = setTimeout(done, LATE_MS, null); });
    try { return await Promise.race([list, late]); } finally { clearTimeout(timer); stop(); }
  } };
}

/** What the list says of one thing that the person named, in closed words. `rules`: which rules for the answers take that load, none where the list is empty. `for_some`: those rules are there for some kinds of model alone. */
export interface Heard { flag: string; goal?: string; load?: number; word: "can_aim" | "every_run" | "cannot_aim" | "number_not_taken" | "taken" | "some_models" | "not_taken"; rules?: AnswerRule[]; for_some?: true; /** Sizes that are not taken, and what goes in their place: how many go in one call. */ usual_load?: number }
/** Those words, and the same as sentences. A list speaks of any model, so nothing in it says how far this one gets. */
export interface ListSays { heard: Heard[]; says: string }

const joined = (xs: readonly string[], word: string): string => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} ${word} ${xs.at(-1)}` : xs.join(""));
const upTo = (n: number, calls: boolean): string => (n === 1 ? loadWords(n, calls) : `up to ${loadWords(n, calls)}`);
const ruleName = (r: AnswerRule): string => answersName(r)[0]!.toLowerCase() + answersName(r).slice(1);
/** Rules inside a sentence: `identical answers`, `answers as accurate as the original`. */
const withRules = (all: readonly AnswerRule[]): string => joined([...(all.includes("identical") ? ["identical answers"] : []),
  ...(r => r.length ? [`answers ${joined(r.map(ruleName), "or")}`] : [])(all.filter(r => r !== "identical"))], "or");
/** What every run of a text model measures and shows, whatever it aims for. */
const MEASURED: Readonly<Record<string, string>> = { first_word: "the first word", words_after: "the words after it", all_together: "the requests a second" };
const refusal = (hold: () => void): CliError | null => { try { hold(); return null; } catch (e) { if (e instanceof CliError) return e; throw e; } };

/**
 * What RightNow's list says of each thing that the person named: a goal, how many requests at once and which rule for the
 * answers takes them, that rule, a preference, the sizes of their requests. `kind`: what this model answers with, as
 * RightNow said. `noText`: it writes no text, so a usual load is how many go in one call. What the list does not say has no
 * line here. `theirs`: the run is meant for the person's own GPUs, and the list may say of sizes there on its own.
 */
export function listSays(list: Catalog, flags: Flags, goals: readonly Goal[] = [], sizes: readonly Size[] = [], kind?: AnswersWith, noText = false, theirs = false): ListSays {
  const heard: Heard[] = [], says: string[] = [], text = kind === "text", asWords = (all: readonly Goal[]) => joined(all.map(goalWords), "and");
  const rows = list.outputs ?? [], takesLoad = (o: (typeof rows)[number], load: number) => o.max_load === null || o.max_load >= load;
  const word = (g: Goal): Heard["word"] => {
    // A number that no rule for the answers takes is no goal of a run, wherever the goal itself is offered.
    if (list.focus?.some(o => o.goal === g.goal)) return refusal(() => holdFocus([g], list.focus))?.data?.which === "out_of_bounds" || (g.goal === "at_once" && g.value !== null && rows.length > 0 && !rows.some(o => takesLoad(o, g.value!))) ? "number_not_taken" : "can_aim";
    // Without a number this is what each run of a text model works on. A no would turn somebody away from the very thing they get.
    return g.goal === "words_after" && g.value === null && text && !flags.preference ? "every_run" : "cannot_aim";
  };
  const at = (w: Heard["word"]) => goals.filter(g => word(g) === w), can = at("can_aim"), no = at("cannot_aim"), off = at("number_not_taken"), every = at("every_run");
  heard.push(...goals.map(g => ({ flag: "focus", goal: g.goal, word: word(g) })));
  if (can.length) says.push(`A run can aim for that today: ${asWords(can)}. ${NOT_A_PROMISE}`);
  if (every.length) says.push(`Every run works on that, with no goal named: ${goalSays(undefined, kind)}.`);
  if (no.length) says.push(`A run cannot aim for ${list.focus ? "that" : "a goal of your own"} today: ${asWords(no)}.`);
  if (off.length) says.push(`A run cannot aim for that number today: ${asWords(off)}.`, ...off.flatMap(g => refusal(() => holdFocus([g], list.focus))?.message ?? []));
  if (no.length + off.length && !can.length && !every.length && !flags.preference) says.push(text ? "It makes each answer faster after its first word." : kind ? `What it works on: ${goalSays(undefined, kind)}.` : "It makes each answer faster.");
  const shown = text ? [...no, ...off].flatMap(g => MEASURED[g.goal] ?? []) : [];
  if (shown.length) says.push(`${(s => s[0]!.toUpperCase() + s.slice(1))(joined(shown, "and"))} ${shown.length === 1 && shown[0] === MEASURED.first_word ? "is" : "are"} measured and shown all the same.`);

  const rule = ANSWER_RULES.find(r => r === flags.answers), typed = flags["at-load"] ?? flags["usual-load"], many = goals.find(g => g.goal === "at_once")?.value ?? undefined;
  const loads: [string, number | undefined][] = [[flags["at-load"] !== undefined ? "at-load" : "usual-load", typed === undefined ? undefined : Number(typed)], ["focus", many]];
  // A rule that RightNow has for some kinds of model is a maybe for this one: the list was read with no model named.
  const forAll = (r: AnswerRule): boolean => rows.some(o => !o.kinds && rulesOf(o.outputs).includes(r));
  let ruled = false, maybe = false;
  if (rows.length) for (const [flag, load] of loads) {
    if (load === undefined) continue;
    const takes = (r: AnswerRule): boolean => rows.some(o => rulesOf(o.outputs).includes(r) && takesLoad(o, load));
    const known = ANSWER_RULES.filter(r => rows.some(o => rulesOf(o.outputs).includes(r))), taking = known.filter(takes), sure = taking.filter(forAll), rules = sure.length ? sure : taking, own = rule !== undefined && known.includes(rule) ? rule : undefined;
    const taken = own ? takes(own) : rules.length > 0, some = taken && !(own ? forAll(own) : sure.length), few = (is: boolean): string => (is ? ", for some models" : "");
    maybe ||= some || (own !== undefined && !taken && rules.length > 0 && !sure.length);
    const row = { load, rules, ...(rules.length && !sure.length && { for_some: true as const }) };
    if (flag === "focus") Object.assign(heard.find(h => h.goal === "at_once")!, row);
    else heard.push({ flag, word: some ? "some_models" : taken ? "taken" : "not_taken", ...row });
    if (flag === "focus" && load === Number(typed)) continue;
    const most = (r: AnswerRule): number => Math.max(...rows.filter(o => rulesOf(o.outputs).includes(r)).map(o => o.max_load ?? Infinity));
    // Where it is no goal, a target still names it. Only a model that answers with text surely has one.
    const goalless = flag === "focus" && word(goals.find(g => g.goal === "at_once")!) !== "can_aim";
    if (goalless && !text) continue;
    const calls = noText && flag === "usual-load";
    const run = goalless ? `With a target (--target-ms MS --at-load ${load}), a run` : "A run";
    if (!rules.length) says.push(`A run does not take ${loadWords(load, calls)} today. It takes ${upTo(Math.max(...known.map(most)), calls)}${few(!known.some(r => forAll(r) && most(r) === Math.max(...known.map(most))))}.`);
    else if (own && !taken) says.push(`With ${withRules([own])}, a run takes ${upTo(most(own), calls)}. ${goalless ? run : "It"} takes ${loadWords(load, calls)} with ${withRules(rules)}${few(!sure.length)}.`);
    else says.push(`${run} takes ${loadWords(load, calls)}${own ? ` with ${withRules([own])}` : rules.length === known.length && known.length > 1 ? ", whichever rule holds the answers" : ` with ${withRules(rules)}`}${few(some)}.` +
      (!own && known.includes("identical") && !takes("identical") ? ` With identical answers it takes ${upTo(most("identical"), calls)}.` : ""));
    ruled ||= own !== undefined;
  }
  if (rule && rows.length) {
    const has = rows.some(o => rulesOf(o.outputs).includes(rule));
    // The two rules that are not identical are one choice to a person, and which of them a model takes is the check's to say.
    if (has || rule === "identical" || rows.every(o => o.outputs === "identical")) {
      const some = has && !forAll(rule);
      maybe ||= some;
      heard.push({ flag: "answers", word: some ? "some_models" : has ? "taken" : "not_taken" });
      if (!ruled) says.push(`A run ${has ? "can" : "cannot"} hold the answers to that rule today${some ? ", for some models" : ""}: ${ruleName(rule)}.`);
    }
  }
  if (maybe) says.push("The check after the sign-in says whether this model is one of them.");
  if (flags.preference !== undefined && list.preferences.length) {
    const has = list.preferences.includes(flags.preference), step = has ? undefined : stopToday(flags.preference, offerOf(list), { gpu: null, count: null, preference: flags.preference, focus: flags.focus })?.step;
    heard.push({ flag: "preference", word: has ? "can_aim" : "cannot_aim" });
    says.push(`A run ${has ? "can" : "cannot"} aim for the preference ${flags.preference} today.${has ? ` ${NOT_A_PROMISE}` : step ? ` ${step}` : ""}`);
  }
  if (sizes.length) {
    const most = sizesTaken(list, theirs), held = refusal(() => holdSizes(sizes, most)), calls = noText && most === undefined && !flags["usual-load"] ? callsOf(sizes) : undefined;
    heard.push({ flag: "sizes", word: held ? "not_taken" : "taken", ...(calls !== undefined && { usual_load: calls }) });
    says.push(...(held ? [held.message, ...(calls === undefined ? [] : [`It does take how many you send in one call: --usual-load ${calls}.`])] : ["A run takes the sizes your code sends."]));
  }
  return { heard, says: says.join(" ") };
}

/** What the same check has to leave out after the sign-in, where RightNow would refuse it. A load that another rule takes stays: the check says which rule. */
function leaveOut(heard: readonly Heard[], flags: Flags): string {
  const out = [...(flags.engine ? [`the engine ${flags.engine}`] : []), ...heard.flatMap(h => h.goal && h.word !== "can_aim" ? [`the goal ${h.goal}`] : []),
    ...heard.flatMap(h => h.flag === "preference" && h.word === "cannot_aim" ? [`the preference ${flags.preference}`] : h.flag === "sizes" && h.word === "not_taken" ? ["the sizes"] : [])];
  const calls = heard.find(h => h.usual_load !== undefined)?.usual_load;
  return (out.length ? ` In that check leave out what a run does not take today: ${joined(out, "and")}.` : "") + (calls === undefined ? "" : ` Add usual-load ${calls} to it: that is how many they send in one call.`);
}

/**
 * What a check asked for and this answer does not hold: goals, a target, an engine, a preference, a rule for the answers.
 * The question to RightNow has no place for them, so the fit and the total come first and the wish is named beside them. A
 * sign-in that is asked for before any answer loses the person. `flags`: as they were typed. `list`: what RightNow's list
 * says of them, told first. `noText`: the model writes none. Only what it leaves open is not in this answer. An answer without a total keeps its own words:
 * no wish opens a setup that no run takes.
 */
export function notLooked(answer: Result, flags: Flags, goals?: readonly Goal[], list?: ListSays | null, noText = false): Result {
  const data = answer.data as Record<string, unknown>, heard = list?.heard.length ? list : null;
  // The row of the person's own GPUs is what --own asks about, so that one is looked at.
  const theirs = Array.isArray(data.places) && data.places.some(p => (p as { where?: unknown } | null)?.where === "theirs");
  const left = Object.fromEntries(Object.entries(flags).filter((e): e is [string, string] => e[1] !== undefined && !(e[0] === "own" && theirs) && !heard?.heard.some(h => h.flag === e[0]))), open = Object.keys(left).length > 0;
  if (!open && !heard) return answer;
  const held = { ...data, ...(open && { not_looked_at: left }), ...(heard && { list_says: heard.heard }) };
  if (data.places === undefined || answer.exit !== undefined) {
    // Nothing starts, and no goal or size changes that. What they typed is said again, so nobody wonders whether it was read.
    const sizes = flags.sizes && !/\bsizes\b/.test(answer.text ?? "") ? parseSizes(flags.sizes) : null, asked = [...(goals ?? []).map(goalWords), ...(sizes ? [sizesList(sizes)] : [])];
    if (!asked.length || !answer.text) return { ...answer, data: held };
    const said = `You asked for this: ${joined(asked, "and")}. The answer is the same without it.`, all = answer.text.split("\n"), end = all.findIndex(line => line.startsWith("Next: "));
    all.splice(end < 0 ? all.length : end, 0, fitHint(said, 78));
    return { ...answer, data: { ...held, next_step: [data.next_step, `Tell the person this too: ${said}`].filter(Boolean).join(" ") }, text: all.join("\n") };
  }
  const at = flags["at-load"], says = [...(left.focus ? goals ?? [] : []).map(goalWords), left["target-ms"] && `${left["target-ms"]} ms per token${at ? ` at ${at} at once` : ""}`,
    left.preference && `the preference ${left.preference}`, left.sizes && "the sizes your code sends", left["shared-card"] && "whether other programs share the card", left["half-precision"] && "how your program loads the model", left.answers && `the rule ${left.answers} for the answers`, levelOf(left.level) && `the level ${levelName(levelOf(left.level)!)}`, left.own && "that the run is on the GPUs of your own company", left["usual-load"] && loadWords(Number(left["usual-load"]), noText)].filter(Boolean).join(", ");
  const engine = left.engine ? NO_OWN_ENGINE : null, fact = says ? `Not in this answer: ${says}. RightNow looks at that after a sign-in${left.focus && goals?.length ? ", and says there which goals a run takes today" : ""}.` : null, lines = answer.text!.split("\n");
  return { ...answer, data: { ...held, next_step: [heard && `What they named, by RightNow's public list. Tell the person this first: ${heard.says}`, engine && `${engine} Tell the person.`, fact && `${fact} Tell the person.`, String(data.next_step) + leaveOut(heard?.heard ?? [], flags)].filter(Boolean).join(" ") },
    text: [...lines.slice(0, -1), ...[heard?.says, engine, fact].flatMap(s => (s ? [fitHint(s, 78)] : [])), lines.at(-1)].join("\n") };
}

/** Whether the answer stops at the name of the GPU alone: nobody compared it with RightNow's list, which needs a sign-in. */
export const nameOpen = (raw: Record<string, unknown>): boolean => readPlaces(raw.places) === null && [raw.why, raw.why_exact].some(word => typeof word === "string" && BY_KIND.includes(word));
/** Whether another spelling of the name is worth a question. One word says that the list has no such name, also where RightNow sent closed places beside it. */
export const nameUnknown = (raw: Record<string, unknown>): boolean => nameOpen(raw) || [raw.why, raw.why_exact].includes("gpu_kind_not_offered");

const mismatch = () => new CliError("server", "RightNow answered about another model or GPU.", "network", "Nothing was ordered. Repeat the check with the same model and GPU.");
/** Validate the first answer before trying a second spelling of the GPU. */
export function lookModel(asked: string, answer: unknown, own: boolean): string {
  if (!sameModel(asked, answer)) throw singleName(asked) ? nameNeeded(asked) : mismatch();
  if (own && singleName(answer)) throw nameNeeded(asked);
  return answer;
}

export const checkedElsewhere = (rows: ReturnType<typeof readChecks>) => rows?.map(row => row.id === "setup_open" && row.said === "yes"
  ? { ...row, says: "A run can start with this model and GPU type on another computer." } : row);

/** Every member is read as an ordinary check's. A total is never shown from an answer about another model or GPU. */
export function lookResult(raw: Record<string, unknown>, asked: Candidate & { model: string; revision?: string | undefined; copyOf?: string; workspace?: string; personal?: true; own?: true; ours?: true; elsewhere?: boolean; /** The hours of a personal run, for the next check. */ between?: string | undefined; /** The run aims for a goal of the person's own, so the usual one is not named. */ aims?: true }, counts?: readonly number[], lendOne?: boolean, /** The model starts by a record of one real call alone: the sentence for it. */ record?: string, publicOrder?: string, firstRecord = false): Result {
  noteNewest(raw);
  const read = readCheck({ reach: raw.reach, why: raw.why, cannot_start: raw.cannot_start, why_exact: raw.why_exact, not_yet: raw.not_yet, takes_converted_copy: raw.takes_converted_copy, converted_copy: raw.converted_copy, instead: raw.instead, answers_with: raw.answers_with, own_cards_open: raw.own_cards_open }), starts = readStartsNow(raw);
  const onOwn = !asked.ours;
  const place = asked.personal ? { personal: true as const, between: asked.between } : onOwn ? { own: true as const, between: asked.between } : { ours: true as const };
  asked = { ...asked, model: lookModel(asked.model, raw.model, onOwn) };
  if (raw.gpu !== asked.gpu_kind || raw.count !== asked.gpu_count ||
      !saysSpot(raw, { kind: asked.personal ? "personal" : "production", runs_on: onOwn ? "theirs" : "ours" })) throw mismatch();
  const checksHere = readChecks(raw.checks), checked = asked.elsewhere ? checkedElsewhere(checksHere) : checksHere;
  const no = hasNo(checked), facts = checked ? { checked } : {};
  const heading = `${marks().going} Checked ${asked.model} on ${candidateWords([asked])}, without a sign-in. Nothing was ordered.`;
  const update = ownUpdate(raw, onOwn);
  if (update) {
    const { says, next_step, person, words, ...time } = update;
    return { command: "check", data: { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, ...refused("shop"),
      start_open: false, start_stop: "shop_closed", ...facts, because: { line: "starts_closed", says }, ...time, ...words, next_step },
      text: [heading, ...checkedRefusal(checked, words ? [says] : [says, person])].join("\n") };
  }
  // Nobody is signed in, so nothing is connected yet, and waiting here changes nothing: the sign-in comes first.
  const signature = readSignature(raw.signature, asked.model);
  if (signature) {
    const lines = signatureLines(signature, NEW_RUN_PAGE);
    return { command: "check", data: { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, ...refused("access"), ...facts, ...(read.why !== null && { why: read.why }), signature,
      next_step: `${SIGNATURE_WORDS.title} Show the person human.say word for word, with every step and address in it. Never accept, sign or connect for them, and never ask for a Hugging Face token. The second step needs a sign-in to RightNow. ${YES_COVERS_SIGN_IN} Add --wait to it: it goes on by itself once they signed.` },
      human: { action: "sign_model", link: signature.page, say: lines.join(" "), wait_command: "" },
      text: [heading, ...checkedRefusal(checked, lines.map(l => `  ${l}`)), "To connect it and to start a run, sign in: rightnow login"].join("\n") };
  }
  // RightNow gives one answer, on purpose, to a name that Hugging Face does not have, to a model whose owner asks for a yes
  // first and to a private one. So all three are named and none is said to be it. A sign-in opens none of them, so none is asked for.
  if (read.why === "private_model" && !read.why_exact) {
    const { fact, step } = GATED.notRead;
    return { command: "check", data: { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, ...refused("access"), ...facts, why: NOT_READ,
      next_step: orPrivate(`RightNow could not read ${asked.model}, so this answer says nothing about fit or cost. ${fact} Tell the person that, and never that RightNow cannot run this model. Nothing was ordered. ${step}`) },
      text: [heading, ...checkedRefusal(checked, ["  RightNow could not read this model, so no fit and no cost.", `  ${fact}`]), step, ifPrivate()].filter(Boolean).join("\n") };
  }
  // Here RightNow did say it: no public model of that name.
  if (read.why_exact === "private_or_missing" || read.why_exact === "model_not_found" ||
      (!read.why_exact && read.not_yet === "internal")) {
    return { command: "check", data: { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count,
      ...refused("access"), ...facts, why: NOT_READ, ...(read.why_exact && { why_exact: read.why_exact }), next_step: modelStep() },
      text: [heading, ...checkedRefusal(checked, [modelStep()])].join("\n") };
  }
  const row = readCandidates([{ gpu_kind: raw.gpu, gpu_count: raw.count, level: "instant", fit: raw.fit, room: raw.room, hardware: raw.hardware, not_yet: null }])![0]!, said = readPlaces(raw.places);
  // Even after a legacy /look retry, only show the requested place and its alternatives.
  const ownRows = onOwn && theirRows(said), places = onOwn ? ownRows && ownRows.length ? ownRows : null : said;
  // A stop that only names the GPU is about RightNow's own. Beside a total for each place it says nothing of the person's, so it never stands above it.
  const byGpu = places !== null && read.why !== null && BY_GPU_WHY.includes(read.why), known = !byGpu || row.fit.verdict !== "unknown";
  // Older servers may ignore runs_on and give one hosted alternative beside both rows.
  const mixed = onOwn && raw.runs_on !== "theirs" && (!places || raw.runs_on !== undefined || said?.some(p => p.where === "ours"));
  const instead = places?.some(p => p.open) || mixed ? null : insteadFor(read.instead, { ...asked, personal: onOwn });
  let named = instead ? insteadWords(instead, gpuName, { theirs: onOwn }) : null;
  let next = instead ? nextStep(["check"], { name: "model", value: asked.model }, { revision: asked.revision, "converted-copy-of": asked.copyOf, workspace: asked.workspace, ...insteadAgain(instead), ...place, "dry-run": true }) : null;
  // RightNow can say what it could not read of the model in the word of the row alone, with no place beside it. A sign-in changes nothing of that, so it is the reason here too.
  const unread = places === null && read.why === null && read.reach !== "quote_at_once" && read.reach !== "quote_by_hand" ? read.why_exact ?? whyExact(read.not_yet) : null;
  const stopped = !byGpu && (read.why !== null || read.reach === "cannot_run" || unread !== null);
  // A stop about a name that nobody compared says that, and never that the run needs another card.
  if (nameOpen(raw)) {
    // The driver has the GPU's own name, and that computer says there what it lacks. No sign-in changes either.
    const fact = `RightNow starts nothing for a GPU named ${typedGpu(asked.gpu_kind)}.`, here = `rightnow check ${asked.model} --gpu here`, needs = onOwn ? lentNeeds() : [];
    // What that computer has to be stands before the line for it, and who has none of that reads the other way on.
    const reads = needs.length ? `If it has that, this reads the GPU's own name there: ${here}` : `On the computer with that GPU this reads its own name: ${here}`, others = needs.length ? "If not, use a computer with another GPU. The names: rightnow catalog" : "The names: rightnow catalog";
    return { command: "check", data: { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, ...refused("gpu"), ...facts, ...starts, gpu_name_checked: false, ...(instead && { instead }),
      next_step: `${[`${fact} The name was not compared with a list. Tell the person, and never say that no such GPU can be used.`, ...needs, `${reads}.`, needs.length ? "If not, use a computer with another GPU." : "", "rightnow catalog lists the names. Nothing was ordered."].filter(Boolean).join(" ")}${named ? ` ${named} ${INSTEAD_STEP}` : ""}` },
      ...(next && { next: [next] }), text: [heading, ...checkedRefusal(checked, [
        `  ${fact}`]), ...needs.map(s => fitHint(s, 78)), ...(named ? [named, `Next: ${nextLine(next!)}`] : []), ...(needs.length ? [reads, others] : [others, reads])].join("\n") };
  }
  const exact = stopped ? unread ?? read.why_exact ?? (read.why === "gated_model" ? "gated_model" as const : undefined) : undefined, way = exact ? [asNamed(exactStep(exact), asked.revision), reasonOf(exact) === "model" && MORE[exact]].filter(Boolean).join(" ") : "";
  // How long their own GPUs are taken, where RightNow says it and a run could start there: a company plans its night by that.
  const onTheirs = !stopped && !!places?.some(p => p.where === "theirs" && p.open), span = onTheirs ? readCardHours(raw.card_hours) : null, takes = span && ownTakes(span).at(-1)!;
  // And which calls a kit makes faster, for a model that reads text and writes none.
  const reads = onTheirs && read.answers_with !== "text" ? readReads(raw.reads) : null;
  const lengths = [...kitLengths(reads, kitPayment(raw) !== "none"), ...(onTheirs && onOwn ? lentNeeds() : [])].join(" ");
  // The one decision (can-start.ts): what stops this setup, and where nothing does, only the sign-in is missing.
  // A stop that everybody reads may not be one for somebody who signed in, so there the sign-in stays the way on.
  // Only a stop that is the same for everybody: every place is taken. What belongs to one workspace is said after its sign-in.
  const taken = raw.start_open === false ? startStop(raw.start_stop, raw) : undefined, crowded = !stopped && taken && FULL_SHOP.has(taken.start_stop) ? taken : undefined, full = heldByStop(places) ? crowded : undefined;
  // Where RightNow names no other setup by itself, a way out that it marks as open is one, as signed in. One that is shut is none, and beside a full shop each of them waits.
  const ways = instead || stopped || crowded || places?.some(p => p.open) ? [] : (places ?? []).flatMap(p => p.fact?.ways ?? []).filter(w => w.open && (w.runs_on === "theirs" || !onOwn)).sort(byBest), open = ways[0], theirs = open?.runs_on === "theirs";
  // Open on the person's own GPUs alone, and nobody said whose use it is: the next check says so.
  const askWhose = theirs && !onOwn && ownRoadHere() && !ways.some(w => w.runs_on === "ours" && w.gpu === open!.gpu && w.count === open!.count) ? OWN_OR_PERSONAL : "";
  if (open) {
    named = openWords(open.gpu, open.count, theirs, gpuName);
    next = nextStep(["check"], { name: "model", value: asked.model }, { revision: asked.revision, "converted-copy-of": asked.copyOf, workspace: asked.workspace, gpu: open.gpu, count: open.count, ...(theirs && !onOwn ? { own: true } : place), "dry-run": true });
  }
  const shut = !stopped && places !== null && !places.some(p => p.open), why: CheckReason = stopped ? reasonOf(exact ?? read.why ?? read.not_yet) ?? "unknown"
    // A place can be named open with its total while every one is taken: the shop is what stops it now, not the sign-in.
    : full ? "shop" : shut ? placesReason(places, { gpu: asked.gpu_kind, count: asked.gpu_count, word: null, theirs: onOwn, instead }) : "sign_in";
  // Paused for everybody, with no other setup to go to. A full shop says it with its hour, and a place that is free again needs the sign-in.
  const idle = shut && why === "shop" && !full && !named;
  // Why nothing starts, by its closed name: only where no other word of this answer says it.
  const reason = !exact && !full && !crowded && (places?.length ? !places.some(p => p.open) : no) ? readBecause(notItself(raw.because, raw.model), lendOne, false, read.takes_converted_copy) : null;
  // This answer is for anybody, so it never tells a private model from one that is not there.
  const told = reason && /^private(?:_|$)/.test(reason.line) ? readBecause({ line: "not_found" }) : onlyPage(reason) && places?.some(p => p.fact || p.disk) ? null : reason;
  const heard = told && withPage(told, startLink(NEW_RUN_PAGE, { model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, model_public: true }, null, asked.revision, undefined,
    { kind: asked.personal ? "personal" : "production", runs_on: onOwn ? "theirs" : "ours", between: asked.between }, asked.copyOf));
  // RightNow's own word that a run there starts on fewer of these GPUs: then the number is what stops it, as signed in.
  const several = readOwnSeveral(raw.own_several), number = why === "own_gpus" && several !== null && several.takes < asked.gpu_count, withOne = number && !(crowded && several.computer_with_one === "starts") ? several.computer_with_one : undefined;
  // Beside a full shop no other GPU is named, whatever shuts this setup. The number that starts is: it stands when a place is free again, and its own check says from when. That number is a way on where the model fits on it, and where a computer with more can lend it or one with it was named.
  const fewer = number && shut && !named && ownRoadHere() && withOne !== "too_small" && (several.computer_with_one || lendsOne()) && places.every(p => !p.fact && !p.disk) ? several.takes : null, whose = { revision: asked.revision, "converted-copy-of": asked.copyOf, workspace: asked.workspace, ...(asked.personal ? { personal: true as const, between: asked.between } : { own: true as const, between: asked.between }) };
  // The very ask would start on these GPUs of the person's own: a check of each of the first two, for the same kind of run.
  // The way in is the reason itself, so the line beside it, which speaks of a run without a record, is left out.
  if (firstRecord && record && !crowded && !fewer && !idle && !number && ownRoadHere()) {
    return { command: "check", data: { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count,
      startable: false, record_first: true, say: record, next_step: record + SIGN_IN },
      text: [record, "To start a run, sign in: rightnow login"].join("\n") };
  }
  const lacks = shut && !crowded && !named && !fewer && !idle && ownRoadHere() ? record : undefined;
  const cards = shut && !crowded && !named && !fewer && !lacks && ownRoadHere() && ["gpu", "count", "own_gpus"].includes(why) ? (read.own_cards_open ?? []).filter(kind => kind !== asked.gpu_kind) : [];
  const checks = (fewer ? [{ gpu: asked.gpu_kind, count: fewer }] : cards.slice(0, OWN_CARDS_CHECKED).map(gpu => ({ gpu, count: asked.gpu_count }))).map(set => nextStep(["check"], { name: "model", value: asked.model }, { ...whose, ...set, "dry-run": true }));
  const face = readNo(raw, firstRecord);
  // A pause does not open a one-GPU retry. Keep the fact and leave the command out.
  const countOnly = (number || idle) && heard?.line === "several_gpus";
  const because = lacks ? null : !face && heard && (named || checks.length || countOnly) ? withCheck(heard, withOne === "too_small") : heard;
  const startCounts = number ? counts ?? [several.takes] : undefined;
  const nothing = cards.length || !shut || named || lacks || why === "shop" ? "" : fewer
    ? ownCountWords(startCounts, { count: fewer, lendOne: lendOne && lendsOne() }) + oneForAll(!!asked.personal) + (crowded ? ` ${FULL_BESIDE}` : "")
    : nothingToday(why, { personal: !!asked.personal, tooLarge: places.some(p => p.fact && !p.fact.alone && !p.fact.counted_with), bench: benchFits({ no_token_target: raw.no_token_target, answers_with: read.answers_with }, why === "kind"), count: asked.gpu_count, on: gpuName(asked.gpu_kind), counts: startCounts, takes: several?.takes, withOne, places });
  // Keep the exit decision independent of which explanation the person sees.
  const fallback = because && !number && !places?.some(p => p.fact || p.disk) ? "" : nothing;
  const note = stopped || asked.personal ? null : readLicenceNote(raw.licence_note, asked.model);
  // Without --own or --personal nobody said whose use it is, and the total is a company's.
  const company = !stopped && !asked.personal && !cards.length && !fewer && ownRoadHere() && places?.find(p => p.where === "theirs" && typeof p.at_most_cents === "number");
  const personalPrice = company && company.personal_at_most_cents !== undefined ? `For your own use, at most ${usd(company.personal_at_most_cents)}. Add --personal.` : "";
  const orPersonal = !company ? "" : personalPrice ? `The total on your own GPUs is a company's. ${personalPrice}` : PERSONAL_TOO;
  const totals = placeRows(places, asked.gpu_kind, UNSEEN, asked.gpu_count, full && fullIs(full));
  if (personalPrice) {
    // The person's own GPUs stand first.
    totals[0]![1] = `For a company, ${totals[0]![1]}`;
    totals.splice(1, 0, ["", personalPrice]);
  }
  const data = { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, ...refused(number ? "count" : why), ...facts, ...(!byGpu && read.why !== null && { why: read.why }), ...(!byGpu && (exact ?? read.why_exact) && { why_exact: exact ?? read.why_exact }), ...(stopped && read.takes_converted_copy && { takes_converted_copy: true }), ...(instead && { instead }),
    ...(read.answers_with && { answers_with: read.answers_with, ...(!stopped && !asked.aims && { goal_says: goalSays(undefined, read.answers_with) }) }), ...(!stopped && known && { fit: row.fit, ...(row.room && { room: row.room }), ...(row.hardware && { hardware: row.hardware }) }), ...(places && { places: ownFirst(places), asked_place: onOwn ? "theirs" as const : "ours" as const }), ...(span && { card_hours: span }), ...(reads && { reads }), ...(note && { licence_note: note }), ...(cards.length && { own_cards_open: read.own_cards_open }), ...(number && { own_several: several }), ...(full && { start_open: false, ...full }), ...(because && { because }), ...starts, // What can be ordered stands in place of the reason's own step.
    next_step: (exact ? `${exactFact(exact)} ${named ? "" : `${way} `}Nothing was ordered.` : stopped && !places ? because ? becauseStep(because) : noAnswer() : (full ? `${startStopMeaning(full)} ${startStopHint(full)} ${takesSetup(places) ? `${ONLY_FULL[fullIs(full)]} ` : ""}` : "") + nextOf(places, takes, !hasMemory(checked) || specificFit(row)) + (lengths && ` Tell them this of a run on their own GPUs too: ${lengths}`) + (because ? ` ${becauseStep(because)}` : "") + (note ? ` Tell the person this too: ${licenceNoteSay(note)}` : "") + (orPersonal && ` ${orPersonal}`) + (cards.length ? ` ${ownCardsSay(cards)} ${OWN_CARDS_STEP}${asked.personal ? "" : ` ${OWN_OR_PERSONAL}`}` : fallback ? ` ${fallback}${fewer ? ` ${asked.personal || asked.own ? "" : `${OWN_OR_PERSONAL} `}${THAT_CHECK_STEP}` : ""}` : idle ? no && because ? " Do not offer a sign-in now." : IDLE_STEP : because ? "" : lacks ? ` ${lacks}${SIGN_IN}` : SIGN_IN) + (places?.some(p => p.fact?.counted_with) ? ` ${COUNTED_STEP}` : "")) + (named ? ` ${named} ${askWhose && `${askWhose} `}${INSTEAD_STEP}` : "") };
  // A model that RightNow cannot read as a public one may be read once its owner signed in.
  const fullLine = full && `${startStopMeaning(full)} ${startStopHint(full)}`;
  // No sign-in opens a gated model, so its own step stands there too.
  const change = exact && !named && (why === "model" || why === "kind" || exact === "gated_model");
  const under = exact ? [exactFact(exact), named || way].filter(Boolean).join(" ") : fullLine || because?.says || named || lacks || (!fewer && fallback) || (idle ? SHOP_IDLE : undefined);
  const namedBelow = named && !(no && (exact || named === under));
  const fit = known && !(exact ? no : hasMemory(checked) && !specificFit(row));
  if (face && (shut || no || stopped || raw.start_open === false)) {
    const { next: first = [], next_step, ifYes, resume } = noAction(face, { change: next ?? checks[0], check: own =>
      nextStep(["check"], { name: "model", value: asked.model }, { gpu: asked.gpu_kind, count: asked.gpu_count,
        revision: asked.revision, "converted-copy-of": asked.copyOf, workspace: asked.workspace, ...(own && !onOwn ? { own: true } : place), "dry-run": true }),
      original: name => nextStep(["check"], { name: "model", value: name }, { gpu: asked.gpu_kind, count: asked.gpu_count, workspace: asked.workspace, ...place, "dry-run": true }) });
    const says = noSays(face);
    // What starts today stays a way on beside the reason, each check once, unless RightNow takes no run at all now.
    const more = taken ? [] : (next ? [next] : checks).filter(step => !first.some(x => x.argv.join("\n") === step.argv.join("\n")));
    const steps = ifYes ? [] : [...first, ...more], leads = !taken && (next !== null || checks.length > 0), whoseUse = asked.personal ? "" : OWN_OR_PERSONAL;
    const lead = !leads ? [] : named ? [named, askWhose] : cards.length ? [ownCardsSay(cards), whoseUse] : [nothing, asked.own ? "" : whoseUse];
    const ask = !leads ? "" : cards.length && !named ? OWN_CARDS_STEP : steps.length > 1 ? THAT_CHECK_STEP : named ? INSTEAD_STEP : THAT_CHECK_STEP;
    return { command: "check", data: { ...data, ...noData(face), ...(resume && { resume }), next_step: [needsRecord(face) && lacks ? next_step + SIGN_IN : next_step, ...lead, ask].filter(Boolean).join(" ") }, ...(ifYes ? { ifYes } : steps.length ? { next: steps } : {}),
      ...exitOf(why, steps.length > 0 || !!ifYes || needsRecord(face), nothing !== ""),
      text: [heading, ...checkedLines(checked), ...rows(totals), fitHint(says, 78), ...kitLine(places),
        ...lead.filter(Boolean).map(line => fitHint(line, 78)), ...(ifYes ? [nextLine(ifYes)] : []), ...steps.map(step => `Next: ${nextLine(step)}`)].join("\n") };
  }
  const signIn = publicOrder && why === "sign_in" && !no && !record && raw.start_open !== false
    ? `Sign in and review the run with this command.\n  ${publicOrder}` : "To start a run, sign in: rightnow login";
  const last = (!fewer && fallback) || (change ? fitHint(way, 78) : idle ? fitHint(SHOP_IDLE, 78) : because ? "" : signIn);
  return { command: "check", data, ...(next ? { next: [next] } : checks.length ? { next: checks } : {}), ...exitOf(why, next !== null || checks.length > 0 || lacks !== undefined || why === "access", nothing !== ""), text: [heading, ...checkedLines(checked, under),
    ...rows([...(!stopped && read.answers_with && !asked.aims ? [["Goal", goalSays(undefined, read.answers_with)] as [string, string]] : []), ...(fit ? [["Fit", exact ? clauseOf(exactFact(exact)) : stopped ? "not said without a sign-in" : fitWords(row)] as [string, string]] : []), ...totals]), ...(!stopped && known && row.hardware ? [fitHint(row.hardware.says, 78)] : []), ...(!no && fullLine ? [fitHint(fullLine, 78)] : []), ...(!no && because ? [fitHint(because.says, 78)] : []), ...(takes || lengths ? [fitHint(`On your own GPUs: ${[takes, lengths].filter(Boolean).join(" ")}`, 78)] : []), ...(note ? [fitHint(licenceNoteSay(note), 78), `  ${note.page}`] : []), ...(orPersonal && !personalPrice ? [fitHint(orPersonal, 78)] : []), ...kitLine(places), ...(named ? [...(namedBelow ? [named] : []), ...(askWhose ? [fitHint(askWhose, 78)] : []), `Next: ${nextLine(next!)}`] : []),
    ...(lacks && !(no && lacks === under) ? [fitHint(lacks, 78)] : []), ...(cards.length ? [fitHint(ownCardsSay(cards), 78), ...(asked.personal ? [] : [fitHint(OWN_OR_PERSONAL, 78)])] : fewer ? [fitHint(nothing, 78), ...(asked.personal || asked.own ? [] : [fitHint(OWN_OR_PERSONAL, 78)])] : []), ...checks.map(step => `Next: ${nextLine(step)}`), ...(no && (change || idle || last === under) ? [] : [last])].join("\n") };
}
