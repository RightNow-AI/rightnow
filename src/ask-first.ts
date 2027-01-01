import { createHash } from "node:crypto";
import { ONLY_IF_ASKED } from "./core/codes.ts";
import { COPY_IS, copySends, type CopyCommits } from "./converted-copy.ts";
import { answersName, type AnswerRule } from "./answers.ts";
import { goalWords, type Goal } from "./focus.ts";
import { sizesList, type Size } from "./sizes.ts";
import { wishesWords, type SentWish } from "./wishes-sent.ts";
import { candidateWords, gpuName, type Candidate, type CandidateAnswer, type Target } from "./one-job.ts";
import { callLoad, requestLoad } from "./core/load.ts";
import { type KitPayment, usd } from "./core/money.ts";
import type { Measured } from "./prepared.ts";
import { beforeStart } from "./core/output.ts";
import { ANY_GOAL, goalSays } from "./goal-words.ts";
import { typedSlug } from "./core/workspace-words.ts";
import { nameOf } from "./own/able.ts";
import { levelName, levelOf } from "./level.ts";

/**
 * The two questions a coding agent asks its person before a Start, word for word: one before anything leaves the machine,
 * one before the Start page. Security agreed to exactly these. The CLI fills in what is sent, so no agent does it from
 * memory, and the check goes out only as it was shown (bodySha).
 */
export const bodySha = (body: unknown): string => createHash("sha256").update(JSON.stringify(body)).digest("hex");

export interface OwnMachine { maker: string; name: string; count: number; /** Null: its driver gives none, and nobody guesses. */ memory_gb: number | null; /** What a compiler builds for on it, by its driver's own word (doctor.ts typeOf). With the memory it is all that a run needs to know of a GPU that no list holds. */ target?: string; host_gb?: number; disk_gb?: number }
const plainWords = (text: string): string => ` ${text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ")} `;
/** The maker goes out beside the card's name, so it is said beside it, and once where that name holds it already. */
const cardName = (own: OwnMachine): string => (plainWords(own.name).includes(plainWords(own.maker)) ? own.name : `${nameOf(own.maker)} ${own.name}`);
/** Its type and its memory, each where it goes out. */
const cardSaid = (own: OwnMachine): string => { const said = [own.target && `type ${own.target}`, own.memory_gb !== null && `${own.memory_gb} GB`].filter(Boolean); return said.length ? ` (${said.join(", ")})` : ""; };
/**
 * A check may go again with the name that RightNow writes for the same card (remote.ts checkSignedOut and spelledCheck), so the
 * yes says that too. Only a name with a number or a mark in it has more than one spelling.
 */
const alsoSpelled = (gpus: readonly Candidate[], fewer: boolean): string => { const n = gpus.filter(c => /[0-9_-]/.test(c.gpu_kind)).length, also = [n ? `also as RightNow writes ${gpus.length === 1 ? "that name" : "those names"}` : "", fewer ? "fewer of them if a run takes fewer" : ""].filter(Boolean).join(", and "); return also && ` (${also})`; };

/** What a check with `--gpu here` takes along. The GPU is read after the yes, so the question names all that such a check can hold. */
export const HERE_SENDS = "The check sends the model's name and this computer's GPU type and number. Where RightNow's list does not hold that GPU as it is, its maker, name, type and memory go along, with the free memory and the free disk.";
/** The same beside a comparison: no preview shows it, so the question for the workspace names it. */
export const COMPARES_SENDS = "The check also sends what you measured on your own server: the GPU and how many, the engine and its version, and the numbers of each load. No prompt, no answer and no path goes along.";
/** Without a sign-in nothing else of the computer goes along. The commit goes where one was typed, and so does whom the run is for. */
export const hereSendsLess = (commit: boolean, spot: { kind: string; runs_on: string }): string =>
  `The check sends the model's name${commit ? ", its commit" : ""} and this computer's GPU type and number${spot.kind === "personal" ? ", for your own use on this computer" : spot.runs_on === "theirs" ? ", for a run on your own GPUs" : ""}.`;
/** What goes out with a check, from the very body that goes out. A member without words of its own is still named, as it is written. */
export function sends(body: Readonly<Record<string, unknown>>, beside?: string, /** RightNow's list says at the check how many of this computer's GPUs a run takes. */ fewer = false): string {
  const { hf_repo, hf_revision, gpu_kind, gpu_count, candidates, target, engine, engine_version, preference, kind, runs_on, focus, sizes, wishes, shared_card, half_precision, level, machine, converted_copy, brief, ...more } = body;
  const gpus = (candidates ?? [{ gpu_kind, gpu_count }]) as readonly Candidate[], aim = target as Target | undefined, own = machine as OwnMachine | undefined;
  const sent = [`the model ${hf_repo}`, hf_revision && `its commit ${hf_revision}`, converted_copy && copySends(converted_copy as CopyCommits), own ? `this machine's ${own.count}x ${cardName(own)}${cardSaid(own)}${own.host_gb !== undefined || own.disk_gb !== undefined ? " with its free memory and disk" : ""}` : `the GPUs ${gpus.map(c => candidateWords([c])).join(" or ")}${alsoSpelled(gpus, fewer)}`,
    aim && `your target of ${aim.value} ms per token at ${aim.at_load} ${aim.at_load === 1 ? "request" : "requests"} at once`,
    engine && `the engine ${engine}${engine_version ? `, version ${engine_version}` : ""}`, `the goal ${goalSays(preference) === ANY_GOAL ? `"${ANY_GOAL}"` : preference}`,
    Array.isArray(focus) && `what to aim for: ${(focus as Goal[]).map(goalWords).join(", then ")}`,
    Array.isArray(sizes) && `the sizes your code sends: ${sizesList(sizes as Size[])}`,
    Array.isArray(wishes) && `what you wish for beside that: ${wishesWords(wishes as SentWish[])}`,
    shared_card !== undefined && (shared_card === "unknown" ? "that you do not know whether other programs share the card" : `that ${shared_card === true ? "other programs share" : "no other program shares"} the card`),
    levelOf(level) && `that our agent may work at the level ${levelName(levelOf(level)!)}`,
    brief !== undefined && "the reference of your server's numbers that you already sent",
    half_precision !== undefined && (half_precision === "unknown" ? "that you do not know whether your program loads the model in half precision" : `that your program ${half_precision === true ? "loads" : "does not load"} the model in half precision`),
    // Whom the run is for and whose GPUs they are: one sentence that names both where both go out.
    kind === "personal" ? (runs_on === "theirs" ? "that the run is for your own use on your own computer" : "that it is your own computer") : runs_on === "theirs" ? "that the run is on your own company's GPUs" : runs_on === "ours" ? "that the run is on RightNow's GPUs" : kind !== undefined && `the kind ${kind}`, ...Object.entries(more).map(([name, value]) => `${name} ${JSON.stringify(value)}`), beside].filter(Boolean);
  return onlyThis(sent.join(", "));
}
export const onlyThis = (what: string): string => `I would send only this: ${what}, and as with every call the CLI's version and your system. That starts, orders and pays nothing.`;

/** An existing workspace is named before the yes. That yes cannot start a replacement sign-in. */
export function checkQuestion(a: { body: Readonly<Record<string, unknown>>; agent: string | null; fewer?: boolean; workspace?: string }): string {
  if (a.workspace) return `May I ask RightNow in your workspace${typedSlug(a.workspace) ? ` ${a.workspace}` : ""} if this fits and what it would cost? ${sends(a.body, undefined, a.fewer)}`;
  return `May I ask RightNow if this fits and what it would cost, and start a sign-in if one is needed? ${sends(a.body, undefined, a.fewer)} ` +
    authorizeWords(a.agent);
}

export const authorizeWords = (agent: string | null): string =>
  `You press Authorize yourself in your browser. ${agent ? `RightNow then also learns that I am ${agent}.` : "The sign-in label tells RightNow your operating system and CPU type, and whether this is CI."} The sign-in stays for up to 90 days, or until you sign out, and can buy nothing.`;

/** Where a preview's words go over to its own step. A recorded call has a step of its own, so models/call.ts cuts them here. */
export const THEN_NEXT = " Then run data.if_yes as it stands";

/** For the agent, wherever the answer to that check needs a sign-in to go on: the yes was given already. */
export const YES_COVERS_SIGN_IN = `Their yes to data.ask covers the sign-in too, so do not ask again. Run rightnow whoami --json first. Reuse a matching sign-in silently. Only if signed out, say human.say of that answer, ending "${ONLY_IF_ASKED}", and run rightnow login --json immediately. While pending: with next, run it unchanged in the same turn. Without next, write them the link or the code and end your turn. Once they say that they pressed, run data.resume. Once signed in, name data.workspace of that answer to them, and run the same check with --workspace-id and its id.`;

/**
 * They named a packed copy and RightNow named its original (packed-copy.ts): the one question before that other model is
 * checked. `body` is what the check of the original sends, so the yes is to exactly that one.
 */
export const originalQuestion = (a: { copy: string; original: string; fact: string; facts: readonly string[]; body: Readonly<Record<string, unknown>> }): string =>
  `RightNow says about ${a.copy}: "${a.fact}" It names ${a.original} as the original. ${a.facts.join(" ")} May I check ${a.original} in its place? ${sends(a.body)}`;

/** What RightNow calls a workspace whose name it does not know. It is no name. */
const NAMELESS: readonly unknown[] = ["Your workspace", "Company workspace"];
/** A workspace in a sentence of its own. */
export const workspaceSaid = (name: string | null | undefined): string => (NAMELESS.includes(name) ? "your workspace" : name ?? "?");

/**
 * A company as a person knows it: its own name first, the short address in brackets behind it. A person typed that name, so
 * it stands in quotation marks, and only a plain one: any other could read as a part of the question.
 */
export const companyWords = (name: unknown, slug: string): string => plainCompany(name, slug) ? `"${name}" (${slug})` : slug;
/** Whether the name of a workspace can stand in a question. */
export const plainCompany = (name: unknown, slug: string): name is string =>
  typeof name === "string" && !NAMELESS.includes(name) && name !== slug && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'+-]{0,59}$/u.test(name);
/** The same where its one ID is known too. That ID then stands in place of an address which only RightNow's own makers wrote. */
export const companyAt = (name: unknown, slug: string, id: string): string => typedSlug(slug) ? companyWords(name, slug)
  : plainCompany(name, slug) ? `"${name}" (ID ${id})` : `your workspace (ID ${id})`;

/** The public page of the rules: what a run may charge, what comes back and what a kit is. */
export const RULES_PAGE = "https://www.rightnowai.co/optimization-terms";
/**
 * What the person reads before the yes to the Start page, in the talk with their agent: the facts of this run,
 * and the rest behind one link. What is held and what comes back. How the run can end without a kit and still cost. What the
 * kit is good for. The money is said as hard as in the long texts (data.before_start and data.about_run), which stay.
 */
export function beforeYes(a: { atMostCents: number; payment?: string; /** Undefined where RightNow did not say how a kit is paid for: then nothing is said of it. */ kit: KitPayment | undefined; /** The GPU type of the run by its name. */ gpu: string; /** The part that a run without a gain gives back, as RightNow names it (money-back.ts backWord). */ back: string | null; /** The run is on the person's own GPUs. */ theirs: boolean; /** False only by RightNow's word that this order has no fixed part: then none is named. */ fixed?: false }): string {
  const ends = `it finds no gain, finds only better settings, reaches that amount${a.theirs ? ", your computer restarts" : ""} or you stop it`, pay = a.fixed === false ? "for the work it did" : "for the work it did and, once GPU work has started, a fixed part";
  const cost = a.theirs ? `once a compiled version of ours was made available to your machine you can still be charged for the work it did${a.fixed === false ? "" : " and a fixed part"}` : `you still pay ${pay}`;
  const only = `is for this version of the model on ${a.gpu} alone`;
  return [`Start holds ${usd(a.atMostCents)}, and what the run does not use goes back to your balance, not your card${a.back ? `, and so does ${a.back[0]!.toLowerCase()}${a.back.slice(1)} if the run finds no gain` : ""}.`,
    ...(a.payment ? [a.payment] : []),
    a.kit === "none" ? `This build makes no kit: if ${ends.replace("finds only better settings, ", "")}, ${cost}.` : `The run can end without a kit, because ${ends}, and ${cost}.`,
    a.kit === "none" ? "A new version proven faster gives all your money back, and a gain from settings alone is charged only if you get the settings."
      : a.kit === "included" ? `If it makes a kit, the price includes it, and the kit ${only}.` : a.kit === "second_payment" ? `If it makes a kit, the kit is a second payment after the result and ${only}.` : `If it makes a kit, the kit ${only}.`,
    `All the rules: ${RULES_PAGE}`].join(" ");
}

/** What of their own server goes to that page, each figure of it, so that nobody takes it for the price or the target. */
const measuredWords = (m: Measured): string => `Your workspace sees the measurements of your own server there for 24 hours: ${m.engine === "other" ? "your engine" : m.engine}${m.engine_version ? ` ${m.engine_version}` : ""} on ${m.gpu_count}x ${gpuName(m.gpu_kind)}, ${requestLoad(m.load)}, first word ${m.first_ms} ms, ${m.token_ms} ms per token.`;
export const sureFit = (c: CandidateAnswer): boolean => c.fit.verdict === "fits" && (c.room == null || c.room.word === "fits");
/** Null where there is no figure or no fit to name: then the person cannot say yes to anything. */
export function startQuestion(a: { /** The very body that the check sent. */ body: Readonly<Record<string, unknown>>; company: string | undefined; fit: CandidateAnswer | undefined; fitWords: string; atMostCents: number | null | undefined; /** What the run makes faster, only where the check says what the model answers with. */ goal?: string | undefined; /** The rule for the answers and the usual load, only where the person gave one: the Start page opens with them. */ answers?: AnswerRule | null | undefined; usualLoad?: number | undefined; /** The model writes no text, so that number is how many go in one call. */ calls?: boolean; /** What the load or this model means for that rule, and what RightNow says of this very run that no public page can. */ why?: string | undefined; /** Where the run happens, only where the person has more than one place to choose from. */ place?: "ours" | "company" | "personal" | undefined; /** Their own figures go to that page with this very check: these. */ measured?: Measured | null }): string | null {
  if (!a.company || !a.fit || a.atMostCents == null) return null;
  const sure = sureFit(a.fit);
  const { hf_repo, hf_revision, gpu_kind, gpu_count, candidates, target, engine, engine_version, preference, focus, sizes, wishes } = a.body, aim = target as Target | undefined;
  const theirs = a.place === "company" || a.place === "personal", there = a.place === undefined ? "" : theirs ? " on your own GPUs" : " on GPUs that RightNow rents";
  const what = [`${hf_repo}${hf_revision ? ` at commit ${hf_revision}` : ""}${a.body.converted_copy ? `, ${COPY_IS},` : ""} on ${theirs ? "your own " : ""}${candidateWords((candidates ?? [{ gpu_kind, gpu_count }]) as readonly Candidate[])}`,
    engine && `the engine ${engine}${engine_version ? ` ${engine_version}` : ""}`,
    aim ? `a target of ${aim.value} ms per token at ${aim.at_load} ${aim.at_load === 1 ? "request" : "requests"} at once` : "no target",
    // Only what the person chose: a default is not theirs to confirm here, and the page shows it.
    preference !== undefined && goalSays(preference) !== ANY_GOAL && `the goal ${preference}`,
    Array.isArray(focus) && `what to aim for: ${(focus as Goal[]).map(goalWords).join(", then ")}`,
    Array.isArray(sizes) && `the sizes your code sends: ${sizesList(sizes as Size[])}`,
    Array.isArray(wishes) && `what you wish for beside that: ${wishesWords(wishes as SentWish[])}`,
    a.answers && `the answers "${answersName(a.answers)}"`,
    a.usualLoad && (a.calls ? callLoad(a.usualLoad) : `a usual load of ${a.usualLoad} ${a.usualLoad === 1 ? "request" : "requests"} at once`),
    // Whose run it is decides the total: without --personal it is a company's.
    a.place === "personal" ? "for your own use" : a.place === "company" && "for your company"].filter(Boolean).join(", ");
  return `RightNow says: ${a.fitWords}, at most ${usd(a.atMostCents)}${there}. ${a.goal ? `The goal: ${a.goal}. ` : ""}${a.why ? `${a.why} ` : ""}${sure ? "" : `${beforeStart(theirs)} `}May I prepare the Start page in ${a.company} for exactly this: ${what}? ${a.measured ? `${measuredWords(a.measured)} ` : ""}That creates no order. Only you press Start, and only that reserves up to ${usd(a.atMostCents)}.`;
}
