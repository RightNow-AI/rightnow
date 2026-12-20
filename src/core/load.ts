/** A load counts requests in flight. It is independent of GPU count and arrival rate. */
export const requestLoad = (n: number): string => n === 1 ? "one request at a time" : `${n} requests in flight`;
export const atLoad = (n: number): string => (n === 1 ? "with " : "at ") + requestLoad(n);
