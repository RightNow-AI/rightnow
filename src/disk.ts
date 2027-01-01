import { GB } from "./core/size.ts";

/**
 * How much disk the finished kit's own start on the person's computer needs, and how much the computer was given. RightNow
 * says both in bytes, in three places: at an offer, beside a place of a check, and at a run's end. Read whole or not at all:
 * a sentence with half of it, or with two numbers of which the first is not the larger, would send somebody the wrong way.
 */
export interface DiskShort { needs_bytes: number; given_bytes: number }
const bytes = (v: unknown, least: number): v is number => Number.isSafeInteger(v) && (v as number) >= least;
export function diskShort(v: unknown): DiskShort | null {
  const { needs_bytes: needs, given_bytes: given } = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  return bytes(needs, 1) && bytes(given, 0) && needs > given ? { needs_bytes: needs, given_bytes: given } : null;
}
/** A whole number of bytes that a look needs, as the catalog names it for a card. Anything else is nothing said. */
export const lookDisk = (v: unknown): number | undefined => (bytes(v, 1) ? v : undefined);
/**
 * The least that an offer has to allow, by RightNow's public list and by the catalog: `own_disk_least_bytes`, for any model.
 * Each order still has its own number, which RightNow says at a check and before Start. Not there: `own_look_disk_bytes` stays the least.
 */
export const leastDiskWord = (list: unknown): number | undefined => lookDisk((list as { own_disk_least_bytes?: unknown } | null)?.own_disk_least_bytes);
/** In GB: what is needed rounded up, what was given rounded down, so that nobody frees too little and the two never read the same. */
export const needsGb = (d: Pick<DiskShort, "needs_bytes">): number => Math.ceil(d.needs_bytes / GB);
/** Of a computer that somebody lent, as the reader has it: "your machine". */
export const diskShortSay = (d: DiskShort): string => `The last start of the finished kit needs ${needsGb(d)} GB of free disk on your machine, and it was given ${Math.floor(d.given_bytes / GB)} GB`;
