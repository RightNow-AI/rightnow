import { usage } from "./core/errors.ts";
import { offeredOther, ownGuide, ownLine, ownSpan } from "./own/road.ts";
export { endLending, lendsHere, lendsOne, ownStops } from "./own/road.ts";
import { readPlaces, type Place } from "./one-job.ts";

/**
 * Whom a run is for and on whose GPUs it happens, in the words that the Start page and the pressed ask use. The two stand
 * together or not at all: the page asks the person where only one of them is given.
 */
export interface Spot { kind: "production" | "personal"; runs_on: "ours" | "theirs";
  /** Only between these times of that computer's own clock, as 20:00-06:00. No ask holds it: it stands in the next lines, in the line that lends the computer, and in the Start page's address. */
  between?: string }
export const OURS: Spot = { kind: "production", runs_on: "ours" };

/** This release can lend a computer to a run. Without that, no page of a run on the person's own GPUs is ever linked. */
export const ownRoadHere = (): boolean => ownLine() !== null;
/** The line that lends a computer to a run, with the hours that its person named. `gpus`: the numbers of the only ones to lend. Null where this release has no such command. */
export const lendLine = (spot: Spot, gpus?: string): string | null => { const line = ownLine(); return line && `${line}${gpus === undefined ? "" : ` --gpus ${gpus}`}${spot.between === undefined ? "" : ` --between ${spot.between}`}`; };
/** What is typed on this computer before that line: it is offered with other GPUs already, and an offer never changes. Null: nothing. */
export const stopFirst = (gpus: string | undefined): string | null => (gpus !== undefined && offeredOther(process.env, gpus) ? `${ownLine()} --stop` : null);
/** Those hours as the Start page reads them: 2000-0600. */
export const linkHours = (between: string): string => between.replaceAll(":", "");
/** What an agent reads where the GPU type of that computer is on no list. */
export const unlistedGuide = (): string => ownGuide().card;
/** The place that somebody asked for: a personal run is always on the person's own GPUs. */
export function spotOf(o: { own?: unknown; personal?: unknown; between?: unknown }): Spot {
  const spot: Spot = o.personal === true ? { kind: "personal", runs_on: "theirs" } : o.own === true ? { kind: "production", runs_on: "theirs" } : OURS;
  if (o.between === undefined) return spot;
  if (spot.runs_on === "ours") throw usage("--between is for a run on your own GPUs.", "Add --own for your company's GPUs or --personal for your own computer, or leave --between out. Nothing was sent.");
  return { ...spot, between: ownSpan(String(o.between)) };
}
/** An ask or an answer that says nothing of a place, or says this one. Another one is never taken for it. */
export const saysSpot = (value: { kind?: unknown; runs_on?: unknown }, spot: Spot): boolean =>
  (value.kind === undefined || value.kind === spot.kind) && (value.runs_on === undefined || value.runs_on === spot.runs_on);
/** The person's own GPUs in an answer's places, and only where RightNow and this release both start a run there today. */
export const openOnTheirs = (places: readonly Place[] | null): Place | null =>
  (ownRoadHere() ? places?.find(p => p.where === "theirs" && p.open) ?? null : null);

/** What an ask says of the place. An ask for GPUs that RightNow rents says nothing, as ever. */
export const spotBody = (spot: Spot): { kind?: Spot["kind"]; runs_on?: Spot["runs_on"] } =>
  spot.runs_on === "ours" ? {} : { kind: spot.kind, ...(ownRoadHere() && { runs_on: spot.runs_on }) };
/**
 * What really leaves. A RightNow that does not say that a check takes the place is told nothing of it and still names the
 * total of every place. That a run is for the person's own use is said as before.
 */
export function asTaken(body: Record<string, unknown>, takes: boolean): Record<string, unknown> {
  if (takes || body.runs_on === undefined) return body;
  const { runs_on: _place, kind, ...rest } = body;
  return kind === "personal" ? { ...rest, kind } : rest;
}

/** What an answer says of a Start on GPUs that RightNow rents. None of it is ever read as a word about the person's own. */
const OF_OURS = ["start_stop", "retry_at", "pass_by", "pay_cents", "instead", "add_funds_first", "missing_cents", "start_pending", "no_gain_returns_fixed", "quote", "quote_v2", "start_return"] as const;
/** The stops that hold on their own GPUs too: they are about the person or the company, and the last one is about their own GPUs alone. */
const OF_THE_PERSON = ["payer_only", "payment_disputed", "faults_today", "limit_reached", "waits_for_our_look"] as const;
/**
 * The answer about their own GPUs, in the shape of every other answer: one place, its own total, and its own word on Start.
 * `takes`: RightNow was told the place, so every member is of that place already. Without that only its row says anything,
 * and whatever stands beside it about a Start is about the other place. Who may press is the same person in both.
 */
export function onTheirSpot(raw: Record<string, unknown>, takes: boolean): Record<string, unknown> {
  const { kind: _kind, runs_on: _place, ...said } = raw;
  const theirRows = (rows: unknown) => (Array.isArray(rows) ? rows.filter(row => (row as { where?: unknown } | null)?.where === "theirs") : rows), places = theirRows(raw.places);
  // Of several GPU types each one holds its places itself.
  if (Array.isArray(raw.candidates)) said.candidates = raw.candidates.map(one => (one && typeof one === "object" && "places" in one ? { ...one, places: theirRows(one.places) } : one));
  if (takes) return { ...said, places };
  const there = openOnTheirs(readPlaces(raw.places));
  const rest = Object.fromEntries(Object.entries(said).filter(([name]) => !(OF_OURS as readonly string[]).includes(name) && (!name.startsWith("answers_") || name === "answers_with")));
  if (!there) return { ...rest, places, start_open: false, start_url: undefined };
  const own = OF_THE_PERSON.find(word => raw.start_stop === word), day = own === "payer_only" ? {} : Object.fromEntries(["retry_at", "pass_by", "pay_cents"].filter(name => raw[name] !== undefined).map(name => [name, raw[name]]));
  return { ...rest, places, start_open: !own, ...(own ? { start_stop: own, ...day } : { start_return: true }), quote_v2: { hold_cents: there.at_most_cents } };
}

/** The kinds of model as RightNow's list of kinds writes them, in a person's words. Any other word is left out. */
const KINDS = { writes_text: "write text", reads_pictures: "read pictures", vectors: "make vectors", speech: "work with speech", makes_pictures: "make pictures", makes_sound: "make sound", tables: "read tables" } as const;
export type TheirsKind = keyof typeof KINDS;
export const theirsKindsOf = (v: unknown): TheirsKind[] => (Array.isArray(v) ? (Object.keys(KINDS) as TheirsKind[]).filter(kind => v.includes(kind)) : []);
const orKinds = (kinds: readonly TheirsKind[]): string => { const said = kinds.map(kind => KINDS[kind]); return said.length > 1 ? `${said.slice(0, -1).join(", ")} or ${said.at(-1)}` : said[0]!; };
/** The guide that says which kinds of model are open. The address stands here and is never read from an answer. */
const OPEN_KINDS_PAGE = "https://www.rightnowai.co/docs/optimizations/request#which-models";
/**
 * The way on beside a model whose kind cannot be ordered yet: the kinds that start at this minute, by the answer itself. Null
 * where the answer says nothing of them, or names only kinds that this release has no words for.
 */
export function openKindsSay(open: unknown): string | null {
  const kinds = theirsKindsOf(open);
  if (!Array.isArray(open) || (open.length > 0 && !kinds.length)) return null;
  return `${kinds.length ? `Only models that ${orKinds(kinds)} can start today, and not each of them: the check of a model says it.` : "No other kind can start today either."} What is open stands in ${OPEN_KINDS_PAGE}`;
}
/** Which models a run on the person's own GPUs takes today. Null where RightNow says nothing of it. */
export function theirsKindsSay(kinds: readonly TheirsKind[] | undefined): string | null {
  if (!kinds?.length) return null;
  return `Your own GPUs take only models that ${orKinds(kinds)} today, and not each of them.`;
}
