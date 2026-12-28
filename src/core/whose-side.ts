import { capped } from "../agent/check.ts";
import { apiBase } from "../api/client.ts";
import { whenHere } from "./clock.ts";
import type { CliError } from "./errors.ts";
import { nextStep } from "./output.ts";

/**
 * WHOSE SIDE A FAULT IS ON. When RightNow did not answer, an agent begins to repair the person's machine. So our public status
 * page is read once, with no sign-in and nothing of this computer in the question, and its answer is told in our own words. Only
 * two lines of it count, those of what this command calls: an alarm of ours about anything else is no reason for this silence.
 */
export const STATUS_PAGE = "https://status.rightnowai.co";
const LINES: readonly unknown[] = ["Optimizations service", "Orders"];
export interface Side { /** null: the page did not answer, or not in a form that says it. */ fault: boolean | null; since_utc?: string }
type Ask = (url: string, init: RequestInit) => Promise<Pick<Response, "ok" | "body">>;
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null).slice(0, 500) : []);
const row = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? v as Record<string, unknown> : {});

export async function sideNow(o: { ask?: Ask; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<Side> {
  try {
    const timer = AbortSignal.timeout(o.timeoutMs ?? 4_000), r = await (o.ask ?? fetch)(`${STATUS_PAGE}/index.json`, { redirect: "error", signal: o.signal ? AbortSignal.any([o.signal, timer]) : timer });
    const text = r.ok ? await capped(r, 2_000_000) : null, all = text ? rows(row(JSON.parse(new TextDecoder().decode(text))).included) : [];
    const ours = all.filter(x => x.type === "status_page_resource" && LINES.includes(row(x.attributes).public_name)), states = ours.map(x => row(x.attributes).status);
    if (!states.length || !states.every(s => s === "operational" || s === "degraded" || s === "downtime" || s === "maintenance")) return { fault: null };
    if (states.every(s => s === "operational")) return { fault: false };
    // A report that somebody wrote says since when. Its own words are never repeated here.
    const ids = new Set(ours.filter(x => row(x.attributes).status !== "operational").map(x => x.id)), since = all.filter(x => x.type === "status_report" && row(x.attributes).ends_at === null && rows(row(x.attributes).affected_resources).some(a => ids.has(a.status_page_resource_id)))
      .map(x => row(x.attributes).starts_at).find((at): at is string => typeof at === "string" && Number.isFinite(Date.parse(at)));
    return { fault: true, ...(since !== undefined && { since_utc: new Date(since).toISOString().slice(0, 19) + "Z" }) };
  } catch { return { fault: null }; }
}

export const faultSays = (s: Side): string => `RightNow has a fault${s.since_utc ? ` since ${whenHere(s.since_utc)}` : " right now"}, and nothing is wrong with this computer. ${STATUS_PAGE} says when it is over.`;
const NETWORK = "RightNow's status page shows no fault, so it is this network.", NEITHER = "The status page did not answer either, so it is most likely this network.";
const LOOK = "rightnow doctor --network lists what it blocks.";
/** Why nothing came back, where that alone does not say whose side it is on. A certificate, a proxy and another page say it themselves. */
const SILENT: readonly unknown[] = ["timeout", "reset", "refused", "dns"];

/** A practice shop is on no status page, and an address that cannot be read is the error itself. */
const ofTheSite = (env: Record<string, string | undefined>): boolean => { try { return new URL(apiBase(env)).hostname === "www.rightnowai.co"; } catch { return false; } };
/** The same error with whose side it is on, said first. Anything that is no silence of RightNow's is handed back as it is, and nothing is asked. */
export async function withSide(e: CliError, o: Parameters<typeof sideNow>[0] = {}, env: Record<string, string | undefined> = process.env): Promise<CliError> {
  const silent = e.code === "network" && SILENT.includes(e.data?.cause);
  if ((!silent && e.code !== "server") || o.signal?.aborted || !ofTheSite(env)) return e;
  const s = await sideNow(o), silence = e.data?.cause !== "answer_lost" && /^(?:Could not reach RightNow\.|RightNow did not answer within )/.test(e.message);
  // It answered with an error of its own: a page that shows no fault is then only behind.
  if (!silent && s.fault !== true) return e;
  const data = { ...e.data, side: s.fault === true ? "rightnow" : s.fault === false ? "network" : "unknown", ...(s.since_utc && { fault_since_utc: s.since_utc }) };
  const person = (e as { person?: unknown }).person;
  // Nothing was sent and nothing waits, so the look at this network is the next step. A person's one line names it already (unreachable).
  // data.side says that the status page did not answer either, and the look says it in words.
  if (s.fault !== true && silence && !e.next) return Object.assign(e, { hint: [s.fault === false && NETWORK, e.hint].filter(Boolean).join("\n"), next: [nextStep(["doctor"], null, { network: true })], data });
  const says = s.fault === true ? faultSays(s) : `${s.fault === false ? NETWORK : NEITHER} ${LOOK}`;
  // What tells somebody to look at their own machine goes where the fault is ours. What a lost answer needs stays: it is read first.
  const own = s.fault === true && silence;
  return Object.assign(e, { hint: own ? `${says} Change nothing here. Run the same command again later.` : [says, e.hint].filter(Boolean).join("\n"),
    ...(own && { title: undefined }), ...(typeof person === "string" && { person: own ? `${says} Run the same command again later.` : `${says}\n${person}` }), data });
}
