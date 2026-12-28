import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { FULL, mayHaveReached, repeatKey, startStop, utcTime } from "./api/client.ts";
import { authed, current, isKitKey, type Session } from "./auth/session.ts";
import type { Command } from "./commands.ts";
import { bool, only, str, type Parsed } from "./core/args.ts";
import { askingOf, CODE, codeOf, usedUp } from "./core/asking.ts";
import { whenHere } from "./core/clock.ts";
import { ERRORS } from "./core/codes.ts";
import { CliError, usage } from "./core/errors.ts";
import { fitHint, nextLine, nextStep, ownLine, type Io, type Next, type Result } from "./core/output.ts";
import { expectedWorkspace, pinOf } from "./core/read-workspace.ts";
import { cacheRoot } from "./kit/uk.ts";
import { lookList } from "./look.ts";
import { readStartsNow, startsNowSay } from "./open-cards.ts";
import { ownRoadHere } from "./place.ts";
import { personHere } from "./profiles/profiles.ts";
import { modelWorkspace, sendUnlessStopped, untilUtc } from "./remote.ts";

/**
 * The line for a free place, for whoever finds every place for a run on their own GPUs taken. RightNow keeps the line and
 * says who has their turn first. This reads it, leaves a wish in it and takes the wish back. While the door is not open
 * it answers by its own code, and nothing here offers it to anybody.
 */
export const PLACES = ["free", "full", "day_full", "shut"] as const;
export type Wish = { state: "waits"; asked_at: string; until: string; before: number; before_more?: true } | { state: "kept" | "told"; told_at: string; until: string };
export interface PlaceLine { place: (typeof PLACES)[number]; opens_at: string | null; ask_again_s: number; can_wish: boolean; told_by: "page" | "page_and_mail"; wish: Wish | null }

const second = (v: unknown): v is string => typeof v === "string" && v.length === 20 && utcTime(v) !== null;
const whole = (v: unknown, from: number, to: number): v is number => Number.isSafeInteger(v) && (v as number) >= from && (v as number) <= to;
/** An object with these members and no other one. */
const holds = (v: unknown, must: readonly string[], may: readonly string[] = []): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) && must.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => must.includes(k) || may.includes(k));

function readWish(v: unknown): Wish | undefined {
  const state = (v as { state?: unknown } | null)?.state;
  if (state === "waits") {
    if (!holds(v, ["state", "gpus", "asked_at", "until", "before"], ["before_more"]) || v.gpus !== "theirs" || !second(v.asked_at) || !second(v.until) || !whole(v.before, 0, 1_000_000_000)) return;
    // More than nobody is no number that anybody could be told.
    if (Object.hasOwn(v, "before_more") && (v.before_more !== true || v.before === 0)) return;
    return { state, asked_at: v.asked_at, until: v.until, before: v.before, ...(v.before_more === true && { before_more: true as const }) };
  }
  if (state !== "kept" && state !== "told") return;
  return holds(v, ["state", "gpus", "told_at", "until"]) && v.gpus === "theirs" && second(v.told_at) && second(v.until) ? { state, told_at: v.told_at, until: v.until } : undefined;
}

/** RightNow's answer, or null where one word or one member of it is not known here. Then nothing of it is said: a guess could promise a place. */
export function readPlaceLine(v: unknown): PlaceLine | null {
  if (!holds(v, ["gpus", "place", "opens_at", "ask_again_s", "can_wish", "told_by", "press_waits", "wish"])) return null;
  const place = PLACES.find(word => word === v.place), told_by = v.told_by, wish = v.wish === null ? null : readWish(v.wish);
  if (v.gpus !== "theirs" || !place || !(v.opens_at === null || second(v.opens_at)) || !whole(v.ask_again_s, 10, 3_600) || typeof v.can_wish !== "boolean" || (told_by !== "page" && told_by !== "page_and_mail") || v.press_waits !== false || wish === undefined) return null;
  return { place, opens_at: v.opens_at, ask_again_s: v.ask_again_s, can_wish: v.can_wish, told_by, wish };
}
const readOrStop = (v: unknown): PlaceLine => {
  const line = readPlaceLine(v);
  if (line) return line;
  throw Object.assign(new CliError("server", "RightNow answered something that this version cannot read. Update rightnow.", "network", "Tell the person that, and nothing about a place. Update rightnow with its installer, then run rightnow place again.", { retry: false }),
    { person: `Update it with its installer, then look again:\n  ${ownLine("place")}` });
};

const TAKEN = { full: "Every place is taken.", day_full: "Today's number of runs is used up." } as const;
const SHUT = `${ERRORS.shop_closed.meaning} ${ERRORS.shop_closed.say}`;
const taken = (l: PlaceLine): l is PlaceLine & { place: "full" | "day_full" } => l.place === "full" || l.place === "day_full";
/** The hour that RightNow named, while it is still to come. Beside a wish that waits it would read as their turn, so it is not said there. */
const from = (l: PlaceLine, now: number): string | null => (taken(l) && l.wish?.state !== "waits" && l.opens_at && Date.parse(l.opens_at) > now ? l.opens_at : null);
/** A place is kept up to its hour and not a second longer. After it the wish is one that was told, whatever an older answer says. */
const kept = (l: PlaceLine, now = Date.now()): boolean => l.wish?.state === "kept" && Date.parse(l.wish.until) > now;
/** Whether this reader can leave a wish now, and one would change something. */
const offers = (l: PlaceLine): boolean => l.can_wish && taken(l) && (l.wish === null || (l.wish.state !== "waits" && !kept(l)));
/** A place that they can start on: one that is kept for them, or a free one. */
const canStart = (l: PlaceLine): boolean => l.place !== "shut" && (kept(l) || (l.place === "free" && l.wish?.state !== "waits"));

/** An hour alone names its day only so far ahead. */
const DAY_MS = 24 * 3_600_000;
/** What is so now, a sentence or two each. `kept` alone promises a place. */
export function placeSays(l: PlaceLine, now = Date.now()): string[] {
  const { wish } = l, hour = from(l, now), again = hour ? [`Try again from ${whenHere(hour, now)}.`] : [];
  const waits = wish?.state === "waits" ? [`${wish.before === 0 ? "You are next." : `${wish.before_more ? "More than " : ""}${wish.before.toLocaleString("en-US")} ${wish.before === 1 ? "other is" : "others are"} before you.`} Nothing is charged while you wait.`,
    l.told_by === "page_and_mail" ? "RightNow writes you an e-mail when a place is free." : `Look here again: ${ownLine("place")}`] : null;
  if (l.place === "shut") return [SHUT, ...(waits ?? [])];
  if (waits) return waits;
  if (wish && kept(l, now)) return [`A place is free. We keep it for you until ${Date.parse(wish.until) - now < DAY_MS ? untilUtc(wish.until) : whenHere(wish.until, now)}.`];
  if (wish) return l.place === "free" ? ["A place is free. It is not kept: start now to have it."] : ["That place is taken again.", ...again];
  return taken(l) ? [TAKEN[l.place], ...again] : ["A place is free."];
}

type Scope = Record<string, string | undefined>;
const tellMe = (scope: Scope, agreed?: string): Next => nextStep(["place"], null, { "tell-me": true, agreed, ...scope });
const ASK_FIRST = "Show the person data.ask word for word and wait. Never answer it for them: no answer is a no. Only with their yes, run data.if_yes as it stands.";
/** The way to a run on their own GPUs, as every other page of this command names it. */
const startLine = (): string => (ownRoadHere() ? ownLine("optimize", "ORG/NAME", "--gpu", "here") : ownLine("check", "ORG/NAME", "--gpu", "KIND"));

/** Today's list cannot promise a free place or say whether this workspace has a wish. */
async function shopInstead(e: unknown, session: Session, io: Io, change?: "open" | "end"): Promise<Result> {
  if (!(e instanceof CliError && e.code === "not_available_yet" && "placeMissing" in e && e.placeMissing)) throw e;
  const shop = await lookList(session.base, io.signal);
  if (!shop) throw e;
  const today = readStartsNow(shop), stop = shop.start_open === false ? startStop(shop.start_stop, shop) : undefined;
  const full = stop && FULL.has(stop.start_stop) ? stop : undefined;
  const hour = full?.retry_at && Date.parse(full.retry_at) > Date.now() ? full.retry_at : undefined;
  const fact = stop?.start_stop === "shop_closed" ? SHUT : full ? full.start_stop_why === "new_today" ? "Today's runs for new customers are taken."
    : full.start_stop === "engine_full_today" ? TAKEN.day_full : TAKEN.full
    : shop.start_open === false ? "New runs are paused right now."
    : today.starts_today_gpus?.theirs.length === 0 ? "RightNow lists no GPUs for runs on your own computer today."
    : startsNowSay(today, true) ?? (shop.start_open === true ? "RightNow is open for new runs today." : "Today's list does not say whether a place is free.");
  const gpu = ownRoadHere() ? "here" : "KIND", line = ownLine("check", "ORG/NAME", "--gpu", gpu);
  const say = [change === "open" ? "RightNow could not take your request for a notice." : change === "end" ? "RightNow could not confirm that you left the queue." : "",
    fact, hour && `Try again from ${whenHere(hour)}.`, "Check your model on that computer to see whether a place is free."].filter(Boolean).join(" ");
  return { command: "place", data: { can_wish: false, ...(hour && { opens_at: hour }), say,
    next_step: `Tell the person data.say word for word. Ask before checking their model on their own computer with rightnow check and --gpu ${gpu}. No place is reserved.` },
    text: `${fitHint(say, 78)}\nNext: ${line}` };
}

function answer(l: PlaceLine, scope: Scope, first: readonly string[] = [], left = false): Result {
  const says = [...first, ...placeSays(l)], hour = from(l, Date.now()), offer = !left && offers(l), start = canStart(l), waits = l.wish?.state === "waits";
  const step = offer ? "Offer that RightNow tells them when one is free. next only brings the question for it, and leaves nothing yet."
    : waits ? `Name no hour for their turn: nobody knows it. Look again only when they ask, and never within ${l.ask_again_s} seconds.`
    : start ? "To start, check their model again on their own GPUs with the settings that they chose, and show them the Start page. Only they press Start."
    : "Ask before you look again.";
  return { command: "place", data: { place: l.place, ...(hour && { opens_at: hour }), can_wish: l.can_wish, told_by: l.told_by, ask_again_s: l.ask_again_s, wish: l.wish, say: says.join(" "), next_step: `Tell the person data.say word for word. ${step}` },
    text: [...says.map(line => fitHint(line, 78)), ...(offer ? [`Next: ${nextLine(tellMe(scope))}`] : start ? [`Next: ${startLine()}`] : [])].join("\n"),
    ...(offer ? { next: [tellMe(scope)] } : waits ? { next: [nextStep(["place"], null, scope)] } : {}) };
}

/** Whether the refusal of one send says that it may have arrived all the same. */
function unsure(e: unknown, wish: "open" | "end", scope: Scope): unknown {
  if (!(e instanceof CliError) || !mayHaveReached(e, "/place")) return e;
  const look = nextStep(["place"], null, scope), what = wish === "open" ? "it may have your wish already" : "your wish may be gone already";
  return Object.assign(new CliError(e.code, `RightNow's answer did not arrive, so ${what}.`, e.exit, "Nothing is charged for a wish. Look with next before you send it again.", { retry: false, next: [look] }), { person: `Nothing is charged for a wish. See where it stands first:\n  ${nextLine(look)}` });
}

const askedFile = (): string => join(cacheRoot(), "rightnow-place", "asked");
/** The code of a yes for this one workspace. The number behind it stands in this user's cache folder until the wish has arrived. */
function codeFor(workspace: string, wish: "open" | "end"): string {
  const file = askedFile();
  try { mkdirSync(dirname(file), { recursive: true, mode: 0o700 }); return codeOf(askingOf(file), `place\ntheirs\n${workspace}\n${wish}`); }
  catch { throw new CliError("local_write", "This user cannot write the folder that remembers the question.", "machine", `Nothing was sent. Make ${dirname(file)} writable for this user, then run the same command again.`); }
}

export const PLACE_COMMAND: Command = {
  words: ["place"],
  summary: "Check availability for your own GPUs. Ask for a notice with --tell-me where RightNow offers it. Nothing is charged.",
  params: [
    { name: "tell-me", type: "boolean", description: "Ask for a notice where RightNow offers it. Show data.ask first, or data.say if nothing changes." },
    { name: "leave", type: "boolean", description: "Leave the queue. Show data.ask first. Omit --tell-me." },
    { name: "agreed", type: "string", generated: true, description: "After their yes, use data.agreed once for the same action within 24 hours." },
    { name: "workspace", type: "string", description: "Require this workspace slug. A mismatch blocks the request." },
    { name: "workspace-id", type: "string", generated: true, description: "The workspace's API ID, data.workspace.id from rightnow whoami --json. If you also give workspace, both must match." },
  ],
  booleans: ["tell-me", "leave"],
  readOnly: false,
  sendsOut: true,
  async run(p, io) {
    only(p, ["tell-me", "leave", "agreed", "workspace", "workspace-id"]);
    const tell = bool(p, "tell-me"), leave = bool(p, "leave"), agreed = str(p, "agreed");
    if (p.words.length > 1) throw usage("rightnow place takes no name behind it.", "It is about the places for runs on their own GPUs, for every model alike.");
    if (tell && leave) throw usage("--tell-me and --leave do not go together.", "Nothing was sent. Leave one of them out.");
    if (agreed !== undefined && !tell && !leave) throw usage("--agreed goes with --tell-me or --leave.", "Nothing was sent. Leave it out.");
    if (agreed !== undefined && !CODE.test(agreed)) throw usage("--agreed holds what the first call gave.", "Nothing was sent. Take data.agreed as it stands.");
    const pin = pinOf(p), expected = expectedWorkspace(p), session = await current(), typed: Scope = { workspace: pin ?? undefined, "workspace-id": expected };
    const read = async (same?: () => void): Promise<PlaceLine> => readOrStop((await authed<unknown>(session, { method: "GET", path: "/place?gpus=theirs", signal: io.signal, retry: false }, same)).body);
    if (!tell && !leave) {
      if (pin || expected) await modelWorkspace(session, pin, expected, io.signal, undefined, "Nothing was read.");
      return read().then(now => answer(now, typed), e => shopInstead(e, session, io));
    }
    const workspace = await modelWorkspace(session, pin, expected, io.signal, undefined, "Nothing was sent."), signedIn = session.creds;
    // The wish goes for the workspace that was looked at, never for one that this computer was signed in to a moment later.
    const same = (): void => { if (session.creds !== signedIn && session.creds.workspace.id !== signedIn.workspace.id) throw new CliError("workspace_unverified", "The sign-in changed after the workspace check. Nothing was sent.", "auth", ERRORS.workspace_unverified.next); };
    const send = async (wish: "open" | "end", key: string): Promise<PlaceLine> => {
      try { return readOrStop((await sendUnlessStopped<unknown>(session, io, { method: "POST", path: "/place", body: { place_for: "theirs", wish }, idempotencyKey: repeatKey("w", `place:${wish}:${workspace.id}:${key}`), retry: false }, { sameSignIn: same })).body); }
      catch (e) { throw unsure(e, wish, typed); }
    };
    const wish = leave ? "end" : "open", person = agreed === undefined && personHere(io, process.env);
    const key = person ? randomUUID() : agreed !== undefined && agreed === codeFor(workspace.id, wish) ? agreed : null;
    if (key !== null) {
      const now = await send(wish, key).catch(e => shopInstead(e, session, io, wish));
      if ("command" in now) return now;
      // Leaving also takes back any unused yes to a notice.
      // RightNow has answered. A code that stays here says the same wish once more at the most, and it expires within a day.
      if (!person || leave) try { usedUp(askedFile()); } catch { /* The answer stands. */ }
      return answer(now, typed, leave && !now.wish ? ["You are not waiting for a place."] : [], leave);
    }
    const now = leave ? null : await read(same).catch(e => shopInstead(e, session, io, wish));
    let ask = "Give up your place in the queue?";
    if (now) {
      if ("command" in now) return now;
      if (!offers(now) || !taken(now)) return answer(now, typed);
      ask = `${TAKEN[now.place]} Shall RightNow tell you when ${now.place === "full" ? "one" : "a place"} is free? Nothing is charged while you wait.`;
    }
    const code = codeFor(workspace.id, wish), scope = { workspace: workspace.slug ?? undefined, "workspace-id": workspace.id };
    const again = leave ? nextStep(["place"], null, { leave: true, agreed: code, ...scope }) : tellMe(scope, code);
    return { command: "place", data: { ...(now && { place: now.place, can_wish: true, told_by: now.told_by }), sent: false, ask, agreed: code, next_step: ASK_FIRST },
      text: `Nothing was sent. The question for the person:\n${fitHint(ask, 78)}\nOnly after their yes: ${nextLine(again)}`, next: [again], ifYes: again };
  },
};

/** The offer beside a check or an order takes no longer than this, whatever the line does. */
const OFFER_MS = 2_000;
const OFFER = "Offer the person that RightNow tells them when a place is free: the place step in next brings the question for it, and leaves nothing yet.";
async function offerOf(p: Parsed, io: Io): Promise<Next | null> {
  const over = AbortSignal.any([AbortSignal.timeout(OFFER_MS), ...(io.signal ? [io.signal] : [])]);
  const asked = (async () => {
    const session: Session = await current();
    if (isKitKey(session)) return null;
    const line = readPlaceLine((await authed<unknown>(session, { method: "GET", path: "/place?gpus=theirs", signal: over, retry: false })).body);
    return line && offers(line) ? tellMe({ workspace: str(p, "workspace"), "workspace-id": str(p, "workspace-id") }) : null;
  })().catch(() => null);
  return await Promise.race([asked, new Promise<null>(done => { if (over.aborted) done(null); else over.addEventListener("abort", () => done(null), { once: true }); })]);
}
/**
 * Around `check` and `optimize`: where a run on the person's own GPUs stops because every place is taken, or the day's
 * number of them, and RightNow takes a wish from them now, the answer names that step too. In every other case the
 * answer stays as it was, to the letter. Whoever is not signed in is asked nothing, and a preview sends nothing.
 */
export function offersPlace(run: Command["run"]): Command["run"] {
  const theirs = (p: Parsed): boolean => !p.flags.has("dry-run") && (p.flags.has("own") || p.flags.has("personal"));
  return async (p, io) => {
    // `--gpu here` is their own GPU as well. Read before the run, which puts the name of this computer's GPU in its place.
    const here = !p.flags.has("dry-run") && p.flags.get("gpu") === "here" && ownRoadHere();
    let r: Result;
    try { r = await run(p, io); }
    catch (e) {
      const step = e instanceof CliError && FULL.has(e.code) && (here || theirs(p)) ? await offerOf(p, io) : null;
      if (!step || !(e instanceof CliError)) throw e;
      const person = "person" in e && typeof e.person === "string" ? e.person : ERRORS[e.code].say;
      throw Object.assign(new CliError(e.code, e.message, e.exit, [e.hint, OFFER].filter(Boolean).join(" "), { retry: e.retry, data: e.data, human: e.human, next: [...(e.next ?? []), step] }), { person: `${person}\nNext: ${nextLine(step)}` });
    }
    const data = r.data as { start_stop?: unknown; signed_in?: unknown; next_step?: unknown } | null;
    const step = data && typeof data.start_stop === "string" && FULL.has(data.start_stop) && data.signed_in !== false && (here || theirs(p)) ? await offerOf(p, io) : null;
    if (!step) return r;
    return { ...r, data: { ...data, next_step: [data!.next_step, OFFER].filter(Boolean).join(" ") }, text: `${r.text ?? ""}\nNext: ${nextLine(step)}`, next: [...(r.next ?? []), step] };
  };
}
