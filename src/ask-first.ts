import { createHash } from "node:crypto";
import { candidateWords, type Candidate, type CandidateAnswer, type Target } from "./one-job.ts";
import { BEFORE_START } from "./core/output.ts";

/**
 * The two questions a coding agent asks its person before a Start, word for word: one before anything leaves the machine,
 * one before the Start page. Security agreed to exactly these. The CLI fills in what is sent, so no agent does it from
 * memory, and the check goes out only as it was shown (bodySha).
 */
export const bodySha = (body: unknown): string => createHash("sha256").update(JSON.stringify(body)).digest("hex");

export function checkQuestion(a: { model: string; candidates: readonly Candidate[]; target: Target | null; revision?: string | undefined; engine?: string | undefined; goal?: string | undefined; personal?: boolean; agent: string | null }): string {
  const sent = [`the model ${a.model}`, a.revision && `its commit ${a.revision}`, `the GPUs ${a.candidates.map(c => candidateWords([c])).join(" or ")}`,
    a.target && `your target of ${a.target.value} ms per output token at ${a.target.at_load} ${a.target.at_load === 1 ? "request" : "requests"} at once`,
    a.engine && `the engine ${a.engine}`, `the goal ${!a.goal || a.goal === "speed_per_user" ? "speed for each user" : a.goal}`, a.personal && "that it is your own computer"].filter(Boolean);
  return `May I ask RightNow what this would cost and whether it fits? I would send only this: ${sent.join(", ")}. If you are not signed in here yet, you press Authorize in your browser yourself. ` +
    `That sign-in also tells RightNow the CLI's version, your system and ${a.agent ? `that I am ${a.agent}` : "which coding agent I am"}. It stays on this machine until you sign out. It cannot start, pay for or buy anything. This orders nothing and pays nothing.`;
}

/**
 * A company as a person knows it: its own name first, the short address in brackets behind it. A person typed that name, so
 * it stands in quotation marks, and only a plain one: any other could read as a part of the question.
 */
export const companyWords = (name: unknown, slug: string): string =>
  typeof name === "string" && name !== slug && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'+-]{0,59}$/u.test(name) ? `"${name}" (${slug})` : slug;

const usd = (cents: number): string => `USD ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Null where there is no figure or no fit to name: then the person cannot say yes to anything. */
export function startQuestion(a: { company: string | undefined; fit: CandidateAnswer | undefined; fitWords: string; atMostCents: number | null | undefined }): string | null {
  if (!a.company || !a.fit || a.atMostCents == null) return null;
  const sure = a.fit.fit.verdict === "fits" && (a.fit.room == null || a.fit.room.word === "fits");
  return `RightNow says: ${a.fitWords}, at most ${usd(a.atMostCents)}. ${sure ? "" : `${BEFORE_START} `}May I prepare the Start page in ${a.company} for exactly this? That creates no order. Only you press Start, and only that reserves up to ${usd(a.atMostCents)}.`;
}
