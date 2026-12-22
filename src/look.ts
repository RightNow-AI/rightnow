import { CliError } from "./core/errors.ts";
import type { Result } from "./core/output.ts";
import { marks, rows } from "./core/style.ts";
import { call } from "./api/client.ts";
import { candidateWords, fitWords, placeRows, readCandidates, readPlaces, type Candidate } from "./one-job.ts";
import { readCheck } from "./remote.ts";
import { asNamed, clauseOf, exactFact, exactStep } from "./why-exact.ts";

/**
 * A check without a sign-in: whether a public model fits a GPU and what a run costs at the most, for anybody. How
 * long a run takes is not said: RightNow does not tell it beside a total. It carries the model and the GPU and nothing of the person: no target, no number of theirs, no
 * workspace. RightNow answers it from what its public calculator shows, starts nothing and keeps no name beside an address.
 */
const UNSEEN = "sign in to see its total";
const NEXT = "This is an estimate for anybody, made without a sign-in. Tell the person whether the model fits and what a run costs at the most, with the word for each place. How long a run takes is not known here: never guess it. Nothing was ordered. To start a run they sign in first: ask, then run rightnow login --json and the same check again.";

export interface LookBody { hf_repo: string; hf_revision?: string; gpu_kind: string; gpu_count: number; kind?: "personal" }

/** The answer, or null where this RightNow has no such address yet: then a check needs the sign-in as before. */
export async function look(base: string, body: LookBody, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  const r = await call<Record<string, unknown>>(base, { method: "POST", path: "/look", body, signal, pass: [404, 410] });
  return r.status === 200 && typeof r.body === "object" && r.body !== null && !Array.isArray(r.body) ? r.body : null;
}

/** Every member is read as an ordinary check's. A total is never shown from an answer about another model or GPU. */
export function lookResult(raw: Record<string, unknown>, asked: Candidate & { model: string; revision?: string | undefined }): Result {
  const read = readCheck({ reach: raw.reach, why: raw.why, why_exact: raw.why_exact, not_yet: raw.not_yet });
  if (raw.model !== asked.model || raw.gpu !== asked.gpu_kind || raw.count !== asked.gpu_count) throw new CliError("server", "RightNow answered about another model or GPU.", "network", "Nothing was ordered. Run the same check again later.");
  const row = readCandidates([{ gpu_kind: raw.gpu, gpu_count: raw.count, level: "instant", fit: raw.fit, room: raw.room, not_yet: null }])![0]!, places = readPlaces(raw.places);
  const stopped = read.why !== null || read.reach === "cannot_run", exact = stopped ? read.why_exact : undefined;
  const data = { signed_in: false, model: asked.model, gpu: asked.gpu_kind, count: asked.gpu_count, startable: false, ...(read.why !== null && { why: read.why }), ...(read.why_exact && { why_exact: read.why_exact }),
    ...(!stopped && { fit: row.fit, ...(row.room && { room: row.room }) }), ...(places && { places }), next_step: exact ? `${exactFact(exact)} ${asNamed(exactStep(exact), asked.revision)} Nothing was ordered.` : NEXT };
  return { command: "check", data, text: [`${marks().going} Checked ${asked.model} on ${candidateWords([asked])}, without a sign-in. Nothing was ordered.`,
    ...rows([["Fit", exact ? clauseOf(exactFact(exact)) : stopped ? "RightNow cannot read this model as a public one" : fitWords(row)], ...placeRows(places, UNSEEN)]),
    "To start a run, sign in: rightnow login"].join("\n") };
}
