import { isModelId } from "./machine/hf.ts";
import { sizeWords } from "./core/size.ts";

/**
 * A repository that holds only packed files (GGUF) of a model starts no run. Where RightNow knows the model that it was made
 * from, its check names that one beside the refusal (`packed_of`). THE PERSON CHOOSES: nothing here puts another model in the
 * place of the one that was asked for. The name is a word that a stranger wrote and RightNow found to be a public model, so it
 * is kept only in the form of a repository's name, shown and asked about, and never followed.
 */
export const PACKED_FITS = ["fits", "may_fit", "does_not_fit"] as const;
export interface PackedOf {
  hf_repo: string;
  /** What the original's weights take once they are loaded. */
  weights_bytes: number;
  /** The smallest and the largest of the packed files, or null where RightNow does not know them. */
  packed_bytes: { least: number; most: number } | null;
  /** The original on the GPUs that were asked about, the first type where there are several. */
  fit: (typeof PACKED_FITS)[number];
  /** How often Hugging Face says it was downloaded last month, said with its owner: a look-alike under another owner shows there. */
  downloads_last_month: number;
}

/** What is wrong with a model's files, beside which an original can be named. Any other refusal is about something else. */
const FILES: ReadonlySet<unknown> = new Set(["weights_gguf_only", "weights_pickle_only", "weights_format", "quantized", "no_root_config", "second_model", "config_path"]);
export const isFileCause = (word: unknown): boolean => FILES.has(word);

const REPO = /^[\w.-]{1,96}\/[\w.-]{1,96}$/;
const bytes = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
/** An object with so many members, or null. Each of its own ones is read by its name below, so another one in its place is seen there. */
const closed = (v: unknown, members: number): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && Object.keys(v).length === members ? v as Record<string, unknown> : null;

/** The original as RightNow names it for this very model, or null: one member more, less or odd, and none of it is read. */
export function readPackedOf(v: unknown, asked: string | null): PackedOf | null {
  const o = closed(v, 5), downloads = o?.downloads_last_month;
  if (!o || typeof o.hf_repo !== "string" || !REPO.test(o.hf_repo) || !isModelId(o.hf_repo) || o.hf_repo.toLowerCase() === asked?.toLowerCase()) return null;
  if (!Number.isSafeInteger(downloads) || (downloads as number) < 0) return null;
  if (!bytes(o.weights_bytes) || !(PACKED_FITS as readonly unknown[]).includes(o.fit)) return null;
  const size = o.packed_bytes === null ? null : closed(o.packed_bytes, 2);
  if (o.packed_bytes !== null && (!size || !bytes(size.least) || !bytes(size.most) || size.least > size.most)) return null;
  return { hf_repo: o.hf_repo, weights_bytes: o.weights_bytes, packed_bytes: size && { least: size.least as number, most: size.most as number }, fit: o.fit as PackedOf["fit"], downloads_last_month: downloads as number };
}

/** Whose it is, beside the question: anybody can put a model of the same name under another owner, and inside owner/name nobody sees it. */
export const whoseOriginal = ({ hf_repo, downloads_last_month: n }: PackedOf): string =>
  `The original belongs to ${hf_repo.split("/")[0]} and had ${n.toLocaleString("en-US")} ${n === 1 ? "download" : "downloads"} last month.`;

/** Both sizes and the fit, for these GPUs in words. Many took the packed files because the original is too large, so no size is left out. */
export function originalFacts(of: PackedOf, gpus: string): string[] {
  const size = `Its weights take ${sizeWords(of.weights_bytes)} loaded`;
  const { least, most } = of.packed_bytes ?? { least: 0, most: 0 }, from = sizeWords(least), to = sizeWords(most);
  return [
    of.fit === "fits" ? `${size} and fit on ${gpus}.` : of.fit === "may_fit" ? `${size}. They may fit on ${gpus}, but that is not certain.` : `${size} and do not fit on ${gpus}.`,
    ...(of.packed_bytes ? [`The packed files take ${from === to ? from : `${from} to ${to}`}.`] : []),
  ];
}
/** After a no about the GPUs, what a check of the original is still good for. */
export const LARGER_GPUS = "Its own check can name GPUs that hold it, where RightNow has them.";

/** What was given for the copy says nothing about the original, so its check leaves it out and says so. Null: nothing was given. */
export function leftOut(copy: string, given: { revision: boolean; numbers: boolean }): string | null {
  const what = [given.revision && "commit", given.numbers && "measurements"].filter(Boolean);
  if (!what.length) return null;
  const many = given.numbers;
  return `The ${what.join(" and ")} you gave ${many ? "belong" : "belongs"} to ${copy}, so that check leaves ${many ? "them" : "it"} out.`;
}

/** What a coding agent does with it. `at`: where the question stands. `held`: the line carries the digest of the one check that was agreed to. */
export const originalStep = (fact: string, at: "data" | "error.data", held: boolean): string =>
  `${fact} Nothing was ordered. RightNow names another model as the original of this copy, in ${at}.packed_of. Show ${at}.ask word for word and wait for the answer. ` +
  `Only after a yes run ${at}.if_yes as it is${held ? ": its digest holds that yes to this one check" : ""}. Never take an earlier yes for it and never change the model by yourself. After a no ask which model they want.`;
/** The original does not fit on the person's own computer, so no line leads to it. */
export const originalTooLarge = (fact: string, facts: readonly string[], at: "data" | "error.data"): string =>
  `${fact} Nothing was ordered. RightNow names another model as the original of this copy, in ${at}.packed_of. ${facts.join(" ")} Tell the person both, and ask which smaller model they want. Never choose one by yourself.`;
