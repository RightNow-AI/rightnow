import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CliError } from "../core/errors.ts";
import { regularFile } from "../core/files.ts";
import { day, samples, type Evidence } from "./order.ts";
import { canonical } from "../job/job.ts";
import formJson from "./brief.json" with { type: "json" };
import { reader, type Assumed, type Brief, type Problem } from "./reader.mjs";
import { SENDS } from "./sent.ts";

/**
 * What a buyer's own server does today, as one short form of numbers and closed words. The form itself is data (brief.json):
 * its facts, their bounds, how each is found and what stands in where nobody can say it. Nothing here knows an engine or a
 * model by name, and a member that the form does not name never leaves.
 */
export interface Fact { fact: string; type: string; of?: unknown; asks: string; hint?: string; find: { any: string }; unsaid?: unknown[]; may_lack?: boolean }
export const FORM = formJson as unknown as { schema: string; bytes: number; facts: Fact[] };
export const { opened, check, complete, measure } = reader(formJson);
export type { Assumed, Brief, Problem };

/** Where to look, where the form's own sentence names what this command can never find there. */
const LOOK: Readonly<Record<string, string>> = {
  "traffic.longest": "Ask the person, or look up how many tokens your server is set to take.",
};
export const lookFor = (f: Fact): string => LOOK[f.fact] ?? f.find.any;
/** What the form says of a problem, with the same places to look. */
export function sayOf(q: Problem): string {
  const f = FORM.facts.find(x => x.fact === q.fact);
  return f ? q.says.replace(f.find.any, () => lookFor(f)) : q.says;
}

const split = (fact: string): [string | null, string] => { const at = fact.lastIndexOf("."); return at < 0 ? [null, fact] : [fact.slice(0, at), fact.slice(at + 1)]; };
const isRow = (v: unknown): v is Brief => typeof v === "object" && v !== null && !Array.isArray(v);
/** A fact's value in a brief, and whether it stands there at all: null is an answer, and a missing one is none. */
export function valueOf(brief: unknown, fact: string): { there: boolean; value: unknown } {
  const [home, name] = split(fact), row = isRow(brief) ? home === null ? brief : brief[home] : null;
  return isRow(row) && Object.hasOwn(row, name) ? { there: true, value: row[name] } : { there: false, value: null };
}
export function put(brief: Brief, fact: string, value: unknown): void {
  const [home, name] = split(fact);
  if (home === null) brief[name] = value;
  else ((brief[home] ??= {}) as Brief)[name] = value;
}

/** The brief as it is handed over: what is asked and no more, each null still a null, and what may be left out left out where it was. */
export function handed(brief: Brief): Brief {
  const [out, assumed] = complete(brief);
  for (const { fact } of assumed) {
    if (!FORM.facts.find(f => f.fact === fact)?.may_lack || valueOf(brief, fact).there) { put(out, fact, null); continue; }
    const [home, name] = split(fact);
    delete (home === null ? out : out[home] as Brief)[name];
  }
  return out;
}

/** The one spelling that RightNow takes: names sorted, no space, no line end. So nothing can hide in how it is written. */
export const briefText = (brief: Brief): string => canonical(handed(brief));
export const briefSha = (text: string | Uint8Array): string => createHash("sha256").update(text).digest("hex");

/** A model's address reads the same in capital and in small letters. */
export const modelSha = (model: string): string => briefSha(model.toLowerCase());
/** The usual load where a person gave it and no program read it. */
export function saidLoad(brief: Brief): number | undefined {
  const known = valueOf(brief, "known").value as Record<string, string> | null, load = valueOf(brief, "traffic.open_usual").value;
  return known?.open_usual === "told" && typeof load === "number" ? load : undefined;
}

/** A local file only. The closed wire form and its reader stay separate. The checksum
 * detects edits, it does not authenticate a writer. Never read flags from the file. */
export interface LocalBrief { brief: Brief; of: string; at: number; evidence: Evidence; bench: number | null }
export const localText = ({ brief, of, at, evidence, bench }: LocalBrief): string => {
  const content = { schema: "rightnow-local-brief.v1", brief, of, at, evidence, bench };
  return canonical({ ...content, checksum: briefSha(canonical(content)) });
};
export const LOCAL_BYTES = FORM.bytes + 8192;
/** The file that a person sends is no local one, and making it again would give the very same. */
const forSending = () => new CliError("brief_refused", "This file is for sending, so --from-brief does not read it.", "refused",
  "Send it after the person's yes: rightnow brief --send FILE. Then give data.brief to --brief here. Or leave out --from-brief. Nothing was sent.", { data: { reason: "for_sending", sent: false } });
export const newBrief = () => new CliError("brief_refused", "This file is old, incomplete, changed or for another model.",
  "refused", "Make a new file with rightnow brief --model ORG/NAME --url URL --out FILE. Ask first with --dry-run.", { data: { reason: "not_as_written", sent: false } });
/** No file stands at the path: nothing in it can be old or changed, and the path itself is the thing to put right. It is not repeated. */
const noFile = (missing: boolean) => new CliError("brief_refused", missing ? "The file that --from-brief names does not exist." : "The path that --from-brief names is not a file.",
  "refused", "Give the full path of the file that rightnow brief wrote. Without one, leave out --from-brief. Nothing was sent.", { data: { reason: "no_file", sent: false } });

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
export const fresh = (at: number, now = Date.now()) => count(at) && at <= now && now - at <= 7 * day * 1000;
/** Read only the numeric fields, also for the local note from before a benchmark. */
export function evidenceOf(e: Evidence | undefined): Evidence | null {
  if (!e || !count(e.requests) || !(e.up === null || count(e.up)) || !Array.isArray(e.busy) || e.busy.length > samples || !e.busy.every(count)
    || !Array.isArray(e.lengths) || e.lengths.length > 64 || !e.lengths.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(count) && pair[0] > 0 && pair[0] <= 1_048_576)
    || !(e.timed === null || Array.isArray(e.timed) && e.timed.length === 3 && Number.isFinite(e.timed[1]) && e.timed[1] > 0 && count(e.timed[2])
      && (e.timed[0] === null || Number.isFinite(e.timed[0]) && e.timed[0] >= 0 && e.timed[0] <= e.timed[1]))) return null;
  return { busy: e.busy, lengths: e.lengths, timed: e.timed, requests: e.requests, up: e.up };
}
export function localBrief(raw: Buffer, now = Date.now()): LocalBrief {
  const file = JSON.parse(raw.toString("utf8")) as LocalBrief;
  const { brief, of, at, bench } = file, evidence = evidenceOf(file.evidence);
  if (!fresh(at, now) || typeof of !== "string" || !/^[a-f0-9]{64}$/.test(of)
    || !readBrief(Buffer.from(canonical(brief))).ok || !(bench === null || count(bench) && bench >= 1 && bench <= 1024)
    || !evidence || !raw.equals(Buffer.from(localText({ brief, of, at, bench, evidence })))) throw newBrief();
  return file;
}
export function forOrder(path: string, model: string): LocalBrief {
  try {
    const { full, size } = regularFile(path, "brief");
    if (!size || size > LOCAL_BYTES) throw newBrief();
    const raw = readFileSync(full);
    if (SENDS.open && readBrief(raw).ok) throw forSending();
    const file = localBrief(raw);
    if (file.of === modelSha(model)) return file;
  } catch (e) { /* No path or file contents in a refusal. */
    if (e instanceof CliError && e.data?.reason === "for_sending") throw e;
    if (e instanceof CliError && (e.code === "not_found" || e.code === "not_a_file")) throw noFile(e.code === "not_found");
  }
  throw newBrief();
}

/** A file as it lies there: the brief, or why nothing of it may leave. `not_as_handed`: it holds the right facts in another spelling, or more than is asked. */
export function readBrief(raw: Uint8Array): { ok: true; brief: Brief; sha256: string; assumed: Assumed[]; notes: Problem[] } | { ok: false; problems: Problem[] } {
  const [brief, unread] = opened(raw);
  if (!brief) return { ok: false, problems: unread };
  const problems = check(brief), stops = problems.filter(p => p.stops);
  if (stops.length) return { ok: false, problems: stops };
  const text = briefText(brief);
  if (!Buffer.from(text, "utf8").equals(Buffer.from(raw))) return { ok: false, problems: [{ word: "not_as_handed", fact: "brief", stops: true, says: "This file is not as rightnow brief writes it, so it may hold more than what you were shown. Write it again with rightnow brief." }] };
  return { ok: true, brief, sha256: briefSha(raw), assumed: complete(brief)[1], notes: problems };
}
