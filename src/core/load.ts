/** A server's load counts open requests, independent of GPU count and arrival rate. */
export const requestLoad = (n: number): string => n === 1 ? "one request at a time" : `${n.toLocaleString("en-US")} requests at once`;
export const atLoad = (n: number): string => "with " + requestLoad(n);
/** The server can label both library and engine comparisons "as_it_comes", which leaves the unit unknown. */
export const measuredLoad = (n: number, beside?: string): string => beside === "library"
  ? n === 1 ? "with one input at a time" : `with ${n.toLocaleString("en-US")} inputs in one call`
  : beside === "engine" ? atLoad(n) : `with ${n === 1 ? "one" : n.toLocaleString("en-US")} at a time`;
/** For a model that writes no text (no-target.ts): it is called through its library, so all of them go in one call. */
export const callLoad = (n: number): string => n === 1 ? "one at a time" : `${n} in one call`;
/** `calls`: RightNow said that this model writes no text. Where it said nothing, the number is of requests, as ever. */
export const loadWords = (n: number, calls = false): string => calls ? callLoad(n) : requestLoad(n);
