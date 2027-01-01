import { bool, str, type Parsed } from "./core/args.ts";
import { usage } from "./core/errors.ts";
import { refOf } from "./brief/sent.ts";
import { copyParsed } from "./profiles/profiles.ts";
import { readGpus, type Gpu } from "./machine/doctor.ts";
import { closedToday, systemHere, type Closed } from "./own/able.ts";
import { offeredOther, ownCommand, ownGuide, ownLine, ownSpan } from "./own/road.ts";
export { endLending, lendingLines, lendsHere, lendsOne, ownStops } from "./own/road.ts";
import { readPlaces, type Place } from "./one-job.ts";

/**
 * Whom a run is for and on whose GPUs it happens, in the words that the Start page and the pressed ask use. The two stand
 * together or not at all: the page asks the person where only one of them is given.
 */
export interface Spot { kind: "production" | "personal"; runs_on: "ours" | "theirs";
  /** Only between these times of that computer's own clock, as 20:00-06:00. No ask holds it: it stands in the next lines, in the line that lends the computer, and in the Start page's address. */
  between?: string }
export const OURS: Spot = { kind: "production", runs_on: "ours" };

/** Keep a spelled boolean like --personal=false from becoming two argv words,
 * an MCP string or a request to inspect a computer that was not selected. */
export function placeSwitches(p: Parsed, entries: Iterable<readonly [string, string | true]> = p.flags): Parsed["flags"] {
  const flags = new Map(entries), selected = copyParsed(p, { flags });
  for (const key of ["personal", "own", "ours"]) {
    if (bool(selected, key)) flags.set(key, true);
    else flags.delete(key);
  }
  return flags;
}

/** This release can lend a computer to a run. Without that, no page of a run on the person's own GPUs is ever linked. */
export const ownRoadHere = (): boolean => ownLine() !== null;
export const rootOnly = (shut: Closed | null): Closed | undefined => shut?.reason.startsWith("root_") ? shut : undefined;
/** Why root can't lend this computer, or nothing. The GPU is read only for root, and RightNow's public list only where its word decides. `bare`: a container without a GPU is looked at too. */
export async function rootHere(here = systemHere(), env: Record<string, string | undefined> = process.env, signal?: AbortSignal, read: () => Promise<Gpu | null> = async () => (await readGpus()).gpu, bare = false): Promise<Closed | undefined> {
  const gpu = here.root ? await read() : null;
  if (!here.root || !(gpu || (bare && here.container))) return undefined;
  return (gpu ? rootOnly(closedToday(here, gpu.vendor)) : undefined) ?? await ownCommand()?.wordShut(env, signal, here) ?? undefined;
}
/**
 * The same before a sign-in and before a check, where this very computer is to be lent. A GPU would change nothing in a container that isn't
 * taken, so one without a GPU hears it too. A word that nobody could read is no no: the check asks for it again.
 */
export async function rootFirst(here?: Parameters<typeof rootHere>[0], env?: Parameters<typeof rootHere>[1], signal?: AbortSignal): Promise<Closed | undefined> {
  const shut = await rootHere(here, env, signal, undefined, true);
  return shut?.reason === "word_unread" ? undefined : shut;
}
/** For display only. Never put a placeholder in a command an agent can run. */
export const gpuForm = (count: number): string => Array.from({ length: count }, () => "N").join(",");
/** `line`: the command that lends, named where the person reads this at another one. */
export const chooseGpus = (count: number, line = ""): string => {
  const how = `with ${line && `${line} `}--gpus ${gpuForm(count)}. Use ${count === 1 ? "its number" : "their numbers"} from rightnow doctor.`, which = count === 1 ? "one free GPU" : `${count} free GPUs`;
  return line ? `When you lend, choose ${which} ${how}` : `Choose ${which} ${how}`;
};
/** The line that lends a computer to a run, with the hours that its person named. `gpus`: the numbers of the only ones to lend. Null where this release has no such command. */
export const lendLine = (spot: Spot, gpus?: string, model?: string, revision?: string): string | null => {
  const line = ownLine(), fetch = model === undefined ? "" : ` --fetch-model ${model}${revision ? ` --revision ${revision}` : ""}`;
  return line && `${line}${gpus === undefined ? "" : ` --gpus ${gpus}`}${spot.between === undefined ? "" : ` --between ${spot.between}`}${fetch}`;
};
/** What is typed on this computer before that line: it is offered with other GPUs already, and an offer never changes. Null: nothing. */
export const stopFirst = (gpus: string | undefined): string | null => (gpus !== undefined && offeredOther(process.env, gpus) ? `${ownLine()} --stop` : null);
/** Those hours as the Start page reads them: 2000-0600. */
export const linkHours = (between: string): string => between.replaceAll(":", "");
/** What an agent reads where the GPU type of that computer is on no list. */
export const unlistedGuide = (): string => ownGuide().card;
export const OURS_HELP = "RightNow GPUs, subject to availability.";

/** One part of --gpu that means this very computer, with a count behind it or none. */
export const isHere = (part: string): boolean => part.split(":")[0]!.trim().toLowerCase() === "here";

/** An omitted place on a new request is the customer's computer, including a rental. */
export function spotOf(o: { own?: unknown; ours?: unknown; personal?: unknown; between?: unknown; gpu?: unknown }): Spot {
  if (o.ours === true) {
    const other = o.personal === true ? "--personal" : o.own === true ? "--own" : o.between !== undefined ? "--between"
      : typeof o.gpu === "string" && o.gpu.split(",").some(isHere) ? "--gpu here" : null;
    if (other) throw usage(`--ours and ${other} cannot be used together.`, "Choose one. Nothing was sent.");
    return OURS;
  }
  return { kind: o.personal === true ? "personal" : "production", runs_on: "theirs",
    ...(o.between !== undefined && { between: ownSpan(String(o.between)) }) };
}
export const typedSpot = (p: Parsed): Spot => spotOf({ own: bool(p, "own"), ours: bool(p, "ours"), personal: bool(p, "personal"), between: str(p, "between"), gpu: str(p, "gpu") });
/** A prepared line before the change used no place flag for hosted runs. New continuations always name one. */
export const unplaced = (p: Parsed): boolean => !["own", "ours", "personal", "between"].some(name => p.flags.has(name)) && !str(p, "gpu")?.split(",").some(isHere);
/** An ask or an answer that says nothing of a place, or says this one. Another one is never taken for it. */
export const saysSpot = (value: { kind?: unknown; runs_on?: unknown }, spot: Spot): boolean =>
  (value.kind === undefined || value.kind === spot.kind) && (value.runs_on === undefined || value.runs_on === spot.runs_on);
/** The person's own GPUs in an answer's places, and only where RightNow and this release both start a run there today. */
export const openOnTheirs = (places: readonly Place[] | null): Place | null =>
  (ownRoadHere() ? places?.find(p => p.where === "theirs" && p.open) ?? null : null);

/** The preview and its approval always name the place. Only the wire format depends on the server. */
export const spotBody = ({ kind, runs_on }: Spot) => ({ kind, runs_on });
/**
 * What really leaves. A RightNow that does not say that a check takes the place is told nothing of it and still names the
 * total of every place. That a run is for the person's own use is said as before.
 */
export function asTaken(body: Record<string, unknown>, takes: boolean): Record<string, unknown> {
  // Of a person's sent numbers a check names the reference alone. The digest beside it is for the Start page.
  const sends = typeof body.brief === "string" ? { ...body, brief: refOf(body.brief) } : body;
  if (takes || sends.runs_on === undefined) return sends;
  const { runs_on: _place, kind, ...rest } = sends;
  return kind === "personal" ? { ...rest, kind } : rest;
}

/** A check can also return a list of other setups inside each row. Keep those on the same GPUs. */
export function theirRows(rows: readonly Place[] | null): Place[] | undefined {
  return rows?.filter(row => row.where === "theirs").map(row => {
    const fact = row.fact;
    if (!fact?.ways) return row;
    const ways = fact.ways.filter(w => w.runs_on === "theirs");
    if (!ways.length && fact.word === "needs_gpus") return { where: row.where, open: false, why: row.why ?? ("unknown" as const) };
    return { ...row, fact: { ...fact, ways } };
  });
}

/** What an answer says of a Start on GPUs that RightNow rents. None of it is ever read as a word about the person's own. */
const OF_OURS = ["start_stop", "retry_at", "pass_by", "pay_cents", "pays_at_start", "instead", "add_funds_first", "missing_cents", "start_pending", "no_gain_returns_fixed", "quote", "quote_v2", "start_return"] as const;
/** The stops that hold on their own GPUs too: they are about the person or the company, and the last one is about their own GPUs alone. */
const OF_THE_PERSON = ["payer_only", "payment_disputed", "faults_today", "limit_reached", "waits_for_our_look"] as const;
/**
 * The answer about their own GPUs, in the shape of every other answer: one place, its own total, and its own word on Start.
 * `takes`: RightNow was told the place, so every member is of that place already. Without that only its row says anything,
 * and whatever stands beside it about a Start is about the other place. Who may press is the same person in both.
 */
export function onTheirSpot(raw: Record<string, unknown>, takes: boolean): Record<string, unknown> {
  const { kind: _kind, runs_on: _place, ...said } = raw;
  const places = theirRows(readPlaces(raw.places));
  // Of several GPU types each one holds its places itself.
  if (Array.isArray(raw.candidates)) said.candidates = raw.candidates.map(one => (one && typeof one === "object" && "places" in one ? { ...one, places: theirRows(readPlaces(one.places)) } : one));
  if (takes) return { ...said, places };
  const there = openOnTheirs(places ?? null);
  const rest = Object.fromEntries(Object.entries(said).filter(([name]) => !(OF_OURS as readonly string[]).includes(name) && (!name.startsWith("answers_") || name === "answers_with")));
  if (!there) return { ...rest, places, start_open: false, start_url: undefined };
  const own = OF_THE_PERSON.find(word => raw.start_stop === word), day = own === "payer_only" ? {} : Object.fromEntries(["retry_at", "pass_by", "pay_cents"].filter(name => raw[name] !== undefined).map(name => [name, raw[name]]));
  return { ...rest, places, start_open: !own, ...(own ? { start_stop: own, ...day } : { start_return: true }), quote_v2: { hold_cents: there.at_most_cents } };
}

