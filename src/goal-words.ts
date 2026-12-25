/**
 * What "speed for each user" means for a model, by what it answers with. RightNow's check says which kind it is, as one
 * closed word (answers_with). It is never read from a model's name. Where nothing says it, the words fit every kind.
 */
const SAYS = {
  text: "after its first word, each answer is written faster",
  picture: "each picture is done sooner",
  sound: "each sound is done sooner",
  video: "each video is done sooner",
  vector: "each vector is done sooner",
} as const;
export type AnswersWith = keyof typeof SAYS;
export const ANY_GOAL = "faster answers";

/** A word that this CLI does not know says nothing. */
export const answersWith = (v: unknown): AnswersWith | undefined => (typeof v === "string" && Object.hasOwn(SAYS, v) ? (v as AnswersWith) : undefined);

/** The kinds of model as RightNow's list names them. A word that is not here says nothing. */
export const MODEL_KINDS = ["writes_text", "reads_pictures", "vectors", "speech", "makes_pictures", "makes_sound", "tables", "other"] as const;
export type ModelKind = (typeof MODEL_KINDS)[number];
const KINDS_WITH: Record<AnswersWith, readonly ModelKind[]> = { text: ["writes_text", "speech"], picture: ["makes_pictures"], sound: ["makes_sound"], video: ["makes_pictures"], vector: ["vectors", "reads_pictures"] };
/** The kinds that a model can be of, by what it answers with. The check names no kind, and no form of answer tells it for sure: "other" can give any of them. */
export const kindsWith = (form: AnswersWith | undefined): readonly ModelKind[] => (form ? [...KINDS_WITH[form], "other"] : MODEL_KINDS);

/** The goal of a run as a person reads it. Any goal but the usual one keeps its own word. */
export const goalSays = (preference: unknown, kind?: AnswersWith): string =>
  preference !== undefined && preference !== "speed_per_user" ? String(preference) : kind ? SAYS[kind] : ANY_GOAL;
