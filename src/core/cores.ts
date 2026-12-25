import { availableParallelism } from "node:os";

/** How many processor cores a program can use here (a container's share and an affinity counted), where that is a number in RightNow's bounds. */
export function coresHere(): number | undefined {
  const cores = availableParallelism();
  return Number.isSafeInteger(cores) && cores >= 1 && cores <= 4096 ? cores : undefined;
}
