import { availableParallelism } from "node:os";

/** How many processor cores a program can use here (a container's share and an affinity counted), where that is a number in RightNow's bounds. */
export function coresHere(/** What a container may use of them, where that was read. */ most: number | null = null): number | undefined {
  const cores = Math.min(availableParallelism(), most ?? Infinity);
  return Number.isSafeInteger(cores) && cores >= 1 && cores <= 4096 ? cores : undefined;
}
