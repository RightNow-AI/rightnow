/** A load is how many requests are open at once. It is independent of GPU count and arrival rate. */
export const requestLoad = (n: number): string => n === 1 ? "one request at a time" : `${n.toLocaleString("en-US")} requests at once`;
export const atLoad = (n: number): string => "with " + requestLoad(n);
/** For a model that writes no text (no-target.ts): it is called through its library, so all of them go in one call. */
export const callLoad = (n: number): string => n === 1 ? "one at a time" : `${n} in one call`;
/** `calls`: RightNow said that this model writes no text. Where it said nothing, the number is of requests, as ever. */
export const loadWords = (n: number, calls = false): string => calls ? callLoad(n) : requestLoad(n);
