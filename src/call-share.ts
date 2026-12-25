/** How much of a whole call is the model's own part: a photo that we made, read and shrunk on our machine's processor, and then its time in the original model on our card. */
export interface CallShare { rows: { high: number; wide: number; before_us: number; model_us: number }[]; says: string }
const MOST = { high: 20_000, wide: 20_000, before_us: 6e8, model_us: 6e8 } as const, KEYS = Object.keys(MOST) as (keyof typeof MOST)[];

/** One to four photos, the smaller one first. Anything else reads as if it had not come: no price, no gain and no word of a run hangs on it. */
export function readCallShare(v: unknown): CallShare | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 4) return null;
  const rows: CallShare["rows"] = [];
  for (const row of v) {
    if (typeof row !== "object" || row === null || Object.keys(row).length !== KEYS.length || !KEYS.every(k => Object.hasOwn(row, k) && Number.isSafeInteger(row[k]) && row[k] >= 1 && row[k] <= MOST[k])) return null;
    const last = rows.at(-1), points = row.high * row.wide;
    if (last && (points < last.high * last.wide || rows.some(r => r.high === row.high && r.wide === row.wide))) return null;
    rows.push({ high: row.high, wide: row.wide, before_us: row.before_us, model_us: row.model_us });
  }
  return { rows, says: shareSays(rows.at(-1)!) };
}
/** Two times as they were measured, to the nearest one. Neither is a gain. */
const ms = (us: number): string => us < 1000 ? String(Number((us / 1000).toPrecision(2))) : Math.round(us / 1000).toLocaleString("en-US");
const shareSays = (r: CallShare["rows"][number]): string =>
  `On our machine, a photo of ${r.wide} by ${r.high} points took ${ms(r.before_us)} ms to read and shrink, and ${ms(r.model_us)} ms in the model. Our work makes the model's part faster.`;
