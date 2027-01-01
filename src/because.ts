/**
 * Why nothing starts, beside a check that starts nothing: `because {line, said}` of `POST /check` and `POST /look`. `line` is
 * a closed name, and the sentence here is ours: what RightNow writes in `said` is never printed.
 *
 * Only what a person can act on, or what is plainly so of their GPUs or of this model, has a line here. A line without words here takes
 * the shared table's, and one that no table of this version names is answered by what is known and the check's own page. So RightNow
 * can open or add a line without a release of this command, and no list of models stands in it.
 */
import { modelStep } from "./why-exact.ts";
import { gatedStep, privateStep } from "./their-files.ts";
import { OLD_GPU } from "./core/codes.ts";
import { checkWhere, hereLine } from "./own/able.ts";
import { type No, noSays, readFace, updateFirst, updateLine } from "./one-face.ts";
import type { Next } from "./core/output.ts";
import { PRICING_TEXT } from "./core/errors.ts";

const ONE_GPU = "This run takes one GPU.";
const GPU_STEP = "Run rightnow catalog to see which GPUs can start a run.";
const COUNT_STEP = "Run rightnow catalog to see the numbers that can start.";
const AGAIN = "Run the same check again: it costs nothing.";
const ANOTHER = "Check another model.";
/** The fact, and behind it what the person can do next. A step that names a computer is read from the rows of this release (own/able.ts), and `recorded` says that the check named the record of a real call. */
type Said = string | (() => string) | readonly [fact: string, step: string | ((recorded: boolean) => string)];
export const PERSONAL = "A personal run is on your own GPU, never on RightNow's.";
const SAYS = {
  starts_closed: ["RightNow takes no new runs at the moment.", AGAIN],
  own_closed: ["New runs on your own GPUs are closed at the moment.", AGAIN],
  ours_closed: ["Runs on our GPUs are coming soon.", recorded => `Run it on a GPU of your own. One that you rent counts too: ${hereLine(undefined, recorded)}.`],
  our_gpus: ["Runs on our GPUs are coming soon.", recorded => `Run it on a GPU of your own. One that you rent counts too: ${hereLine(undefined, recorded)}.`],
  personal_own: [PERSONAL, recorded => `On the computer that has it, run ${hereLine(undefined, recorded)} --personal.`],
  gpu_waits: ["This GPU cannot start a run yet.", GPU_STEP],
  old_cards: [OLD_GPU, GPU_STEP],
  not_reached: ["RightNow cannot write kernels for this GPU yet.", GPU_STEP],
  other_makers: ["A run on your own GPUs cannot use a GPU from this maker yet.", recorded => checkWhere("maker", recorded)],
  no_figure: ["This GPU cannot start a run yet: RightNow has no price for it.", GPU_STEP],
  not_rented: ["RightNow has no GPU of this type to rent.", "If you have one, repeat the check there with --gpu here."],
  systems: ["A run on your own GPUs cannot use that operating system yet.", recorded => checkWhere("system", recorded)],
  processors: ["A run on your own GPUs cannot use that processor yet.", recorded => checkWhere("arch", recorded)],
  other_count: ["A run does not start on this number of GPUs yet.", COUNT_STEP],
  count_waits: ["This number of these GPUs is not open for runs yet.", COUNT_STEP],
  too_large: ["This run is too large for these GPUs.", "Name a smaller model, a larger GPU or fewer requests at once."],
  model_too_large: ["This model is larger than a run takes today.", "Check a smaller one."],
  may_not_fit: ["RightNow cannot say yet that this model fits these GPUs.", "Name more of them, or a larger GPU."],
  too_long: ["A run of this model could take longer on this GPU than RightNow allows there.", "Name a smaller model or a faster GPU."],
  too_many_at_once: ["A run does not take so many requests at once on these GPUs yet.", "Name fewer."],
  request_too_large: "One of the sizes that you named is larger than this model or these GPUs take. Name a smaller one.",
  same_answers: ["Identical answers are not offered for this model yet.", "Check with another rule, such as --answers as_accurate."],
  engine_named: ["This run is not open for the engine that you named.", "Repeat the check without --engine and --engine-version."],
  no_such_version: "This model has no version of that name. Repeat the check without --revision.",
  hub_waits: "Hugging Face did not answer just now. Check again in a minute.",
  unread: "RightNow could not read from this model's files what a run has to know. Check another version of it, or another model.",
  no_safetensors: "The model has no weights in safetensors files, the only form that RightNow opens. Name a model that has them.",
  pickle: "The model's weights are in the older .bin form, which can run code when it is opened. RightNow reads safetensors. Name a model that has them.",
  own_code: ["This model brings a program of its own, and RightNow runs no model's own program.", "Check a version of it in the Hugging Face library's own form."],
  private: ["This model is private.", () => privateStep()],
  gated: () => gatedStep() ? `This model asks for an approval on its own page. ${gatedStep()}` : "This model asks for an approval on its own page, and RightNow cannot bring yours yet. Check one that is open to everybody.",
  fewer_bits: "This model's weights are already kept in fewer bits. Name the original model.",
  // What this very model is, never a list of kinds: RightNow decides which model a line is true of.
  written_text: ["RightNow is still checking the kits of models like this one.", "If you serve this model already, rightnow bench measures its speed."],
  rows: ["This model lists what it finds, and a run on your own GPUs needs answers in a fixed order today.", ANOTHER],
  parts: ["This model has several parts, and a run on your own GPUs takes one today.", "Check a part that has a model page of its own."],
  large_answers: ["An answer of this model can be larger than RightNow can test on your own GPUs today.", "Check a version with smaller answers."],
  text_read: ["This model takes texts of many lengths, and RightNow tunes for one length on your own GPUs today.", ANOTHER],
  sounds: ["This model takes sounds of many lengths, and RightNow tunes for one length on your own GPUs today.", ANOTHER],
  films: ["This model takes videos of many lengths, and RightNow tunes for one number of frames on your own GPUs today.", ANOTHER],
  picture_size: ["This model names no single size for its pictures, and a run on your own GPUs needs one today.", "Check a version that names one size."],
  maps_out: ["RightNow cannot check this model's answers at every size on your own GPUs yet.", ANOTHER],
  no_request: ["RightNow cannot test this model on your own GPUs yet.", ANOTHER],
  model_waits: ["RightNow does not open this model yet.", ANOTHER],
  not_found: modelStep,
  several_gpus: ["This computer has more GPUs than this run takes.", "If another one of yours has a single GPU, check with that one."],
  closed_space: ["That computer cannot keep your files apart from RightNow's tests yet.", recorded => checkWhere("system", recorded)],
  disk: "The disk of that computer has too little free space for the run. Free some space and check again.",
  // What the call of this very model asks, as its record says.
  call_inputs: ["A kit on your own GPUs cannot take everything that your call sends yet.", "Check a recording of another call."],
  call_function: ["A run on your own GPUs cannot make your call yet: it uses a special function of the model.", "Check a recording that calls the model itself."],
  last_start_theirs: ["This GPU cannot start a run yet: the kit's last check, on your own GPU, is not open for it.", GPU_STEP],
} as const satisfies Readonly<Record<string, Said>>;
export type BecauseLine = keyof typeof SAYS;
export interface Because { /** The closed name: one of these, or a later one. */ line: string; says: string }
/** Of a line that has no words in this version. Nothing is said of the model or the GPU: either could be a guess. */
const CHECK_PAGE_SAYS = "RightNow can't start this now. The check's page says why.";
const ownWords = (line: string): Said | undefined => Object.hasOwn(SAYS, line) ? SAYS[line as BecauseLine] : undefined;
/** Whether the reason has no words of its own in this version. */
export const onlyPage = (because: Because | null | undefined): boolean => because?.says.startsWith(CHECK_PAGE_SAYS) === true;
/** The address of that page, behind the sentence that names it. */
export const withPage = (because: Because, page: string): Because => because.says === CHECK_PAGE_SAYS ? { line: because.line, says: `${CHECK_PAGE_SAYS} ${page}` } : because;

/** Where RightNow takes a converted copy, another model is not the only way on. */
const PICKLE_COPY = "The model's weights are in the older .bin form, which can run code when it is opened. RightNow opens only a safetensors copy.";

export const BECAUSE_LINES = Object.keys(SAYS) as BecauseLine[];

export function readBecause(v: unknown, lendOne = false, recorded = false, takesCopy = false): Because | null {
  const line = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as { line?: unknown }).line : undefined;
  const face = readFace(v, "because");
  if (face) {
    const key = (v as { face: string }).face.slice("because.".length);
    const named = typeof line === "string" && (ownWords(line) || readFace({ face: `because.${line}` }, "because"));
    return { line: named ? line as string : key, says: noSays(face) };
  }
  if (line === "several_gpus" && lendOne) return { line, says: `${ONE_GPU} Check with --count 1.` };
  if (line === "pickle" && takesCopy) return { line, says: PICKLE_COPY };
  if (typeof line !== "string") return null;
  const message = ownWords(line);
  if (message === undefined) {
    const shared = readFace({ face: `because.${line}` }, "because");
    return { line: shared ? line : "other", says: shared ? noSays(shared) : CHECK_PAGE_SAYS };
  }
  return { line, says: typeof message === "string" ? message : typeof message === "function" ? message() : `${message[0]} ${typeof message[1] === "string" ? message[1] : message[1](recorded)}` };
}
/** Where the answer supplies a check, it replaces the general suggestion beside the fact. The one about a computer with a single GPU stays, unless one GPU is `tooSmall` for the model. */
export function withCheck(because: Because, tooSmall = false): Because {
  const message = ownWords(because.line);
  // The way on for a private model is about that very model, and the check that came along is about another one.
  if (message === undefined || typeof message === "string" || typeof message === "function" || because.line === "private") return because;
  if (because.line === "several_gpus") return because.says.startsWith(ONE_GPU) ? { line: because.line, says: ONE_GPU } : tooSmall ? { line: because.line, says: message[0] } : because;
  return { line: because.line, says: message[0] };
}
/** The same for a coding agent, which has to say it to its person. A reason that ends with a line to run ends there: the next sentence never reads as a part of it. */
export const becauseStep = (because: Because): string => `Tell the person why nothing starts: ${because.says}${/[.?!]$/.test(because.says) ? "" : "\n"}`;

/** The name is a stranger's word about another model, so it never takes the place of the checked one by itself. */
const ORIGINAL_STEP = "The page of the checked model names it in data.original. It is another model: its answers can differ, and training that came after it is not in it. Tell the person the name and ask. Only with their yes run data.if_yes.";

/** Only a local step selects an action. A check uses the original arguments without an earlier yes. */
export function noAction(no: No, options: {
  record?: { next: Next; step: string };
  /** A change of place always gets a fresh local preview. */
  check?: (previewOwn: boolean) => Next;
  change?: Next;
  /** A fresh local preview of another model, without what was said of the checked one alone. */
  original?: (model: string) => Next;
} = {}): { next?: Next[]; ifYes?: Next; resume?: Next; next_step: string } {
  const update = updateFirst(no);
  if (update) {
    const resume = options.check?.(false);
    return { ifYes: updateLine(), ...(resume && { resume }),
      next_step: `Tell the person to update the RightNow CLI. With their yes show them the installation instructions from data.if_yes. Once they have updated, ${resume ? "run data.resume" : "repeat this check"}.` };
  }
  let resume: Next | undefined, ifYes: Next | undefined;
  const next: Next[] = [], steps: string[] = [];
  const actions = new Set([no, ...(no.also ?? [])].map(f => f.step));
  if (actions.has("other_place") && options.check) {
    return { ifYes: options.check(true), next_step: `${noSays(no)} Ask whether they want to check on their own GPUs. Only with their yes run data.if_yes for a fresh preview. Show it and ask before sending the check.` };
  }
  if (no.original && options.original) {
    return { ifYes: options.original(no.original), next_step: `${noSays(no)} ${ORIGINAL_STEP}` };
  }
  for (const step of actions) {
    if (step === "record" && options.record) {
      if (["models", "upgrade"].includes(options.record.next.argv[1]!)) ifYes = options.record.next;
      else next.unshift(options.record.next);
      steps.push(options.record.step);
    } else if (step === "prices") steps.push(`Show the person ${PRICING_TEXT}`);
    else if (step === "change_setup" && options.change) next.push(options.change);
    else if (options.check && ["check_again", "this_computer", "wait_until"].includes(step)) {
      resume ??= options.check(false);
    }
  }
  return { ...(next.length && { next }), ...(resume && { resume }), ...(ifYes && { ifYes }), next_step: [noSays(no), ...steps, resume && "After that, run data.resume."].filter(Boolean).join(" ") };
}
