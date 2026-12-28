import { minutesWords } from "./run-usual.ts";

/**
 * A paid run that stands in the line for RightNow's own machines: `live.wait`. How many paid runs stand before it, and
 * how long RightNow's own last runs took from the payment to the GPU work and to the first word of the agent. A measured
 * middle, never a promise and never a countdown.
 */
export const LINE_MOST = 20;
const MINUTES_MAX = 1_440;
export interface LineTime { minutes: number }
export interface RunLine {
  why?: "shop_closed";
  /** 0 is the next one. Absent where the place is not known. */
  ahead?: number;
  /** At least LINE_MOST stand before it, and RightNow counts no further. */
  more?: true;
  start?: LineTime;
  first_sign?: LineTime;
}

const whole = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const timeOf = (v: unknown): LineTime | undefined => {
  const { minutes } = obj(v);
  return whole(minutes, 1, MINUTES_MAX) ? { minutes } : undefined;
};

/** The one place that reads the server's reason for a paid wait. */
const waitReason = (wait: Record<string, unknown>): RunLine["why"] => wait.why === "shop_closed" ? "shop_closed" : undefined;

/** Each member on its own: one that does not read is left out, and the others stand. Without a place the run is in line all the same. */
export function readLine(v: unknown): RunLine | undefined {
  if (v === undefined || v === null) return;
  const o = obj(v), ahead = whole(o.ahead, 0, LINE_MOST) ? o.ahead : undefined, start = timeOf(o.start), sign = timeOf(o.first_sign);
  const why = waitReason(o);
  return { ...(why && { why }), ...(ahead !== undefined && { ahead }), ...(ahead === LINE_MOST && o.more === true && { more: true }), ...(start && { start }), ...(sign && { first_sign: sign }) };
}

/** Its place first, then the usual times. They count from the payment to a first start, so a run that started once has none. */
export function lineSays(w: RunLine | undefined, again: boolean): string[] {
  if (!w) return [];
  const { ahead, start, first_sign: sign } = w, by = (t: LineTime): string => `about ${minutesWords(t.minutes)} after the payment.`;
  const closed = w.why === "shop_closed";
  return [
    closed ? "New runs are closed right now. Yours starts by itself when they open again." : null,
    ahead === undefined ? (again || closed ? null : "Your run is in line.") : ahead === 0 ? "Next in line." : ahead === 1 ? "1 run is ahead of yours." : `${ahead}${w.more ? " or more" : ""} runs are ahead of yours.`,
    start && !again && !closed ? `GPU work usually begins ${by(start)}` : null,
    sign && !again && !closed ? `The first word of our agent usually comes ${by(sign)}` : null,
  ].filter((x): x is string => x !== null);
}

/** What an agent does with it. */
export const lineAdvice = (says: string, why?: RunLine["why"]): string =>
  `${why === "shop_closed" ? "Tell the person data.live.wait.says once." : `Tell the person once: ${says}`} Say nothing more until the run starts or needs them.`;
