import { createHash } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fmt, nextLine, type Next, type Result } from "../core/output.ts";
import { marks, rows as styleRows } from "../core/style.ts";
import type { StepKit } from "./local.ts";
import { gradeWords } from "./step.ts";
import { replayCall, REPLAYED } from "./step-papers.ts";
import { ANSWERS, ANSWERS_SCHEMA, recordedCall, checkLog, forgetAnswers, keepMismatch, ownSha, readAnswer, silentSays, startCheck, UNKNOWN, unread, WORDS, type AnswersLook, type CheckOptions } from "./step-check.ts";
import { roomWords, type RoomBeside } from "./step-room.ts";
import { checkLimitS, checkTime, timeWords } from "./step-time.ts";

/**
 * The kit's first look while something else uses the GPU, a server of the person's that must not stop for example. The check
 * runs beside it where the memory that it needs is free (kit/step-room.ts), and only after the person's yes, since what runs
 * there can get slower for those minutes. Two programs on one GPU say nothing sure of either's speed, so nothing here ever
 * says one: not in the text, not in the answer, and not in what is kept. It says whether the answers held, and how to get
 * to the speed. A look like this opens nothing: whether the kit may be used here, its check with the GPU to itself says.
 * Other answers are other answers, whatever ran beside them: after those no earlier pass stands (lastAnswer).
 */
export const ANSWERS_ASKED = "step-answers-asked";
export const ANSWERS_QUESTION = "Compare the answers now? [y/N] ";
const ALONE = "At another time, on a GPU that is free, or on another computer with the same GPU";

/** What the person says yes to, whatever the memory holds at the second call: that is held anew there. */
export const answersKey = (kit: StepKit): string => createHash("sha256").update(`the answers alone\n${ownSha(kit)}`).digest("hex");
export function answersAsk(kit: StepKit, room: RoomBeside): string {
  return [
    "Compare only the answers of the kit with the original, while something else uses the GPU?",
    roomWords(room),
    `What runs there goes on. For about ${timeWords(checkTime(kit.step, true), "minutes")} it can be slower, and whoever uses it then will feel it.`,
    "If it takes more memory meanwhile, one of the two can run out of it.",
    "This look says whether the answers hold. It says no speed, for two programs share the GPU.",
    `${ALONE}, the same check says the speed too.`,
    "Nothing of this look is sent to RightNow.",
  ].join("\n");
}
export const answersStart = (kit: StepKit): string => `Comparing only the answers of the kit with the original's, beside what runs on the GPU. About ${timeWords(checkTime(kit.step, true))}. No speed is said, and nothing is sent.`;

const NO_TIMES = "Times were not measured because another program was using the GPU.";
const DISCARDED = "Times were left out because another program was using the GPU.";
const HELD: readonly string[] = ["answers_held", "faster_here", "no_gain", "settings_only"];
/** Run it. What the check writes is read once, and only its answers are kept: the figures of a shared GPU are gone when this returns, its log with them. */
export async function runAnswers(kit: StepKit, model: string, o: CheckOptions): Promise<{ answers: AnswersLook; log: string | null }> {
  const { got, log } = await startCheck(kit, model, o, {
    name: ANSWERS, words: ["--quick"], about: checkTime(kit.step, true), limitS: checkLimitS(kit.step, true),
    before: work => forgetAnswers(kit, work, o.env),
    read(text, work, requireZero): AnswersLook {
      const a = readAnswer(text, ownSha(kit), kit.step.answers.grade, { answersOnly: true, replay: replayCall(kit.step) !== null });
      if (!a.quick) throw unread("quick");
      const held = HELD.includes(a.word) && a.file.manifest_sha256 === ownSha(kit) && (a.asked ?? 0) > 0 && (kit.step.answers.grade !== "identical" || a.outside === 0);
      if (held) requireZero();
      // Older checks may still time --quick. Keep no figures and never say those checks skipped timing.
      const timed = a.gain_middle !== null || a.settings_gain !== null || (held && a.word !== "answers_held");
      const kept: AnswersLook = { word: held ? "answers_held" : HELD.includes(a.word) ? "unknown" : a.word, seconds: a.seconds, asked: a.asked, outside: a.outside,
        ...(a.replayed && { replayed: true }), ...(timed && { timings_discarded: true }) };
      if (held || kept.word === "different_answers") rmSync(checkLog(work), { force: true });
      if (kept.word === "different_answers") keepMismatch(kit, o.env);
      writeFileSync(join(work, ANSWERS), JSON.stringify({ schema: ANSWERS_SCHEMA, manifest_sha256: ownSha(kit), ...kept, ...(held && { clean_exit: true }) }), { mode: 0o600 });
      return kept;
    },
  });
  return { answers: got, log: existsSync(log) ? log : null };
}

/** What a person and an agent read of it. `passed`: the kit's own check passed on this machine, with the GPU to itself, and still counts. */
export function answersResult(kit: StepKit, a: AnswersLook, from: { source: "fresh" | "saved"; next: Next; passed: boolean; log: string | null; took: (s: number) => string }): Result {
  const times = a.timings_discarded ? DISCARDED : NO_TIMES;
  const held = a.word === "answers_held", differ = a.word === "different_answers", says = held ? "the answers held beside what runs on the GPU" : a.word === "candidate_failed" ? "the kit did not run to its end beside what runs on the GPU, and the original did" : a.word === "kernel_silent" ? silentSays(a) : (Object.hasOwn(WORDS, a.word) ? WORDS[a.word]! : UNKNOWN)[1];
  const step = held ? from.passed ? "The kit's own check passed here before, and that stands." : `The speed is still open, and so is whether the kit may be used here. ${ALONE}, the same check says both.`
    : differ ? "Leave the kit out here. The original goes on as before. What runs on the GPU was not touched."
    : a.word === "kernel_silent" ? recordedCall(kit)
    : a.word === "changed_kit" ? "Then run the same check again."
    : a.word === "candidate_failed" ? `The GPU that both share can be the reason. ${ALONE}, its check says. Do not use the kit here before that.`
    : `Nothing is known about the kit from this. ${ALONE}, run its check again.`;
  const next = differ || (held && from.passed) ? [] : [from.next], count = a.asked === null || a.outside === null ? null : `${fmt(a.asked)} requests, ${fmt(a.outside)} outside the rule`;
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, verification_source: from.source, answers_only: true, verdict: held ? "answers_held" : differ ? "failed" : "not_comparable", reason: a.word, says,
      ...(a.replayed && { replayed: true }),
      answers: { asked: a.asked, outside: a.outside, rule: gradeWords(kit.step.answers.grade) }, speed: null, not_measured: times, usable_here: held && from.passed, seconds: a.seconds, posted: false, ...(from.log !== null && { log: from.log }), next_step: step },
    text: [`${held ? marks().done : differ ? marks().failed : marks().going} Kit ${kit.manifest.kit_id}: ${says}`,
      ...(a.replayed ? [REPLAYED] : []),
      ...styleRows([...(count === null ? [] : [["answers", count], ["", `The rule: ${gradeWords(kit.step.answers.grade)}`]] as [string, string][]), ["took", from.took(a.seconds)], ["sent", "nothing"]]), times,
      ...step.split(/(?<=\.) (?=[A-Z])/), ...(from.log !== null ? [`Its log: ${from.log}`] : []), ...next.map(l => `Next: ${nextLine(l)}`)].join("\n"),
    ...(next.length > 0 && { next }), ...(!held && { exit: "refused" as const }),
  };
}
