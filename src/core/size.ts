/**
 * What rightnow calls a GB of a disk or a download: 10^9 bytes, as Hugging Face, the Start page and --disk-gb count it. So the
 * number that doctor reads is the one that connect names. A GPU's memory stays in 2^30, as its maker's tool says it.
 */
export const GB = 1e9;
/** The Check and lend wire field memory_gb holds whole GiB per GPU. */
export function gpuMemoryGiB(read: number | null): number | null {
  const gib = Math.round(read ?? 0);
  return gib >= 1 && gib <= 1_048_576 ? gib : null;
}
/** A size as a person reads it. */
export const sizeWords = (bytes: number): string => bytes < GB ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / GB).toFixed(1)} GB`;
