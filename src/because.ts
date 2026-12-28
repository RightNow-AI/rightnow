/**
 * Why nothing starts, beside a check that starts nothing: `because {line, said}` of `POST /check` and `POST /look`. `line` is
 * a closed name, and the sentence here is ours: what RightNow writes in `said` is never printed.
 *
 * Only what a person can act on, or what is plainly so of their GPUs or of this model, has a line here. A line that this version does not know
 * is dropped, and the check says that nothing starts in its own words, as it does without one. So RightNow can open or add a
 * line without a release of this command, and no list of models stands in it.
 */
export const OLD_GPU = "This GPU is older than the ones that RightNow can write kernels for.";
const SAYS = {
  starts_closed: "RightNow takes no new runs at the moment. Run the same check again: it costs nothing.",
  own_closed: "New runs on your own GPUs are closed at the moment. Run the same check again: it costs nothing.",
  ours_closed: "Runs on RightNow's GPUs are not open yet.",
  our_gpus: "Runs on RightNow's GPUs are not open yet. Your own GPUs are.",
  personal_own: "A personal run is on your own GPUs, never on RightNow's.",
  gpu_waits: "This GPU cannot start a run yet. rightnow catalog names the ones that can.",
  old_cards: OLD_GPU,
  not_reached: "RightNow cannot write kernels for this GPU yet.",
  other_makers: "A run on your own GPUs works with NVIDIA GPUs so far. If another computer of yours has one, check with that one.",
  no_figure: "This GPU cannot start a run yet: RightNow has no price for it.",
  not_rented: "RightNow has no GPU of this type to rent.",
  systems: "A run on your own GPUs works on Linux so far. If another computer of yours has it, check with that one.",
  processors: "A run on your own GPUs works beside an Intel or AMD processor so far. If another computer of yours has one, check with that one.",
  other_count: "A run does not start on this number of GPUs yet. Name another number.",
  count_waits: "This number of these GPUs is not open for runs yet.",
  too_large: "This run is too large for these GPUs. Name a smaller model, a larger GPU or fewer requests at once.",
  model_too_large: "This model is larger than a run takes today. Name a smaller one.",
  may_not_fit: "RightNow cannot say yet that this model fits these GPUs. Name more of them, or a larger GPU.",
  too_long: "A run of this model could take longer on this GPU than RightNow allows there. Name a smaller model or a faster GPU.",
  too_many_at_once: "A run does not take so many requests at once on these GPUs yet. Name fewer.",
  request_too_large: "One of the sizes that you named is larger than this model or these GPUs take. Name a smaller one.",
  same_answers: "Identical answers are not offered for this model yet. Choose another rule for the answers.",
  engine_named: "This run is not open for the engine that you named. Leave the engine out and check again.",
  no_such_version: "This model has no version of that name. Leave the version out and check again.",
  hub_waits: "Hugging Face did not answer just now. Check again in a minute.",
  unread: "RightNow could not read from this model's files what a run has to know.",
  no_safetensors: "The model has no weights in safetensors files, the only form that RightNow opens. Name a model that has them.",
  pickle: "The model's weights are in the older .bin form, which can run code when it is opened. RightNow reads safetensors. Name a model that has them.",
  own_code: "This model brings a program of its own, and RightNow runs no model's own program.",
  private: "This model is private, and RightNow reads public ones so far. The public model that it was made from can be checked.",
  gated: "This model asks for an approval on its own page, and RightNow cannot bring yours yet. Name one that is open to everybody.",
  fewer_bits: "This model's weights are already kept in fewer bits. Name the original model.",
  // What this very model is, never a list of kinds: RightNow decides which model a line is true of.
  written_text: "RightNow is still checking the kits of models like this one.",
  rows: "This model lists what it finds, and a run on your own GPUs needs answers in a fixed order today.",
  parts: "This model has several parts, and a run on your own GPUs takes one today.",
  large_answers: "An answer of this model can be larger than RightNow can test on your own GPUs today.",
  text_read: "This model takes texts of many lengths, and RightNow tunes for one length on your own GPUs today.",
  sounds: "This model takes sounds of many lengths, and RightNow tunes for one length on your own GPUs today.",
  films: "This model takes videos of many lengths, and RightNow tunes for one number of frames on your own GPUs today.",
  picture_size: "This model names no single size for its pictures, and a run on your own GPUs needs one today.",
  maps_out: "RightNow cannot check this model's answers at every size on your own GPUs yet.",
  no_request: "RightNow cannot test this model on your own GPUs yet.",
  model_waits: "RightNow does not open this model yet. Check another one.",
  not_found: "RightNow cannot read a model of this name. It is private, or there is none of this name.",
  several_gpus: "This computer has more GPUs than this run takes. If another one of yours has a single GPU, check with that one.",
  closed_space: "That computer cannot keep your files apart from RightNow's tests yet, so no run starts on it.",
  disk: "The disk of that computer has too little free space for the run. Free some space and check again.",
  // What the call of this very model asks, as its record says.
  call_inputs: "A kit on your own GPUs cannot take everything that your call sends yet.",
  call_function: "A run on your own GPUs cannot make your call yet: it uses a function of the model that RightNow's program does not call there.",
  last_start_theirs: "This GPU cannot start a run yet: the kit's last check, on your own GPU, is not open for it.",
} as const;
export type BecauseLine = keyof typeof SAYS;
export interface Because { line: BecauseLine; says: string }

export const BECAUSE_LINES = Object.keys(SAYS) as BecauseLine[];

export function readBecause(v: unknown, lendOne = false): Because | null {
  const line = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as { line?: unknown }).line : undefined;
  if (line === "several_gpus" && lendOne) return { line, says: "This run takes one GPU." };
  return typeof line === "string" && Object.hasOwn(SAYS, line) ? { line: line as BecauseLine, says: SAYS[line as BecauseLine] } : null;
}
/** The same for a coding agent, which has to say it to its person. */
export const becauseStep = (because: Because): string => `Tell the person why nothing starts: ${because.says}`;
