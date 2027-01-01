/**
 * How much room the GPU leaves a model: the least time the hardware allows, as RightNow reckons it from the model's own
 * files and the GPU's own facts. It informs and refuses nobody. For a model or a GPU where one of those facts is missing
 * RightNow says nothing, and then nothing is printed here either.
 */
export interface HardwareRoom {
  per: "token" | "answer";
  /** Less than this is not possible with the files as they are, one request by itself. */
  least_ms: number;
  held_by: "memory_speed" | "compute" | "between_gpus";
  chip_from: "maker" | "driver";
  /** What they measured themselves on this very GPU, one request by itself. */
  today_ms?: number;
  says: string;
}

const MOST_MS = 3_600_000, NEAR = 1.1;
const ms = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= MOST_MS && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-4;
const word = <T extends string>(v: unknown, words: readonly T[]): T | null => words.find(w => w === v) ?? null;
const said = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 3 });
const HELD = { memory_speed: "the memory speed", compute: "the computing speed", between_gpus: "the speed between the GPUs" } as const;

/** Anything but the exact form is not read at all: half a bound is no bound. */
export function readHardware(v: unknown, on: string): HardwareRoom | null {
  const o = typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null;
  const per = word(o?.per, ["token", "answer"]), held_by = word(o?.held_by, ["memory_speed", "compute", "between_gpus"]), chip_from = word(o?.chip_from, ["maker", "driver"]);
  if (!o || !per || !held_by || !chip_from || !ms(o.least_ms)) return null;
  const least_ms = o.least_ms, today = o.today_ms;
  if (today !== undefined && (!ms(today) || today < least_ms)) return null;
  const room = { per, least_ms, held_by, chip_from, ...(today !== undefined && { today_ms: today as number }) };
  return { ...room, says: hardwareSays(room, on) };
}

/** "At least" and "at most" both hold only for the files as they are and for one token after another, so both are said. */
function hardwareSays(h: Omit<HardwareRoom, "says">, on: string): string {
  const unit = h.per === "token" ? " per token" : "", way = h.per === "token" ? "writing one token after another" : "one whole answer";
  // Rounded up, so "at most" stays true.
  const times = h.today_ms === undefined ? null : Math.ceil(h.today_ms / h.least_ms * 100 - 1e-6) / 100;
  return [
    h.per === "token" ? `On ${on} one request by itself takes at least ${said(h.least_ms)} ms per token, ${way}.` : `On ${on} ${way} takes at least ${said(h.least_ms)} ms.`,
    `That is reckoned from the model's files as they are and ${HELD[h.held_by]} that the GPU's ${h.chip_from} names.`,
    times === null ? "" : times < NEAR ? `You measured ${said(h.today_ms!)} ms${unit}, so this way is near its limit.` : `You measured ${said(h.today_ms!)} ms${unit}, so this way it can be at most ${said(times)} times as fast.`,
    "A run shows how near it gets.",
  ].filter(Boolean).join(" ");
}
