/**
 * A GAIN WHOSE FIGURE THIS READ COULD NOT BRING. Missing is not contradicting, and the line between the two is drawn here alone.
 *
 * Missing: the member is absent or null, or a part of it is. The run's end, its money and its kit then stand exactly as they do
 * with a figure, and one sentence says where the figure is. Impossible: anything that is there and that no gain could be, as
 * another type, a zero, a loss or a word nobody writes. That stays held, and so does whatever disagrees with another member
 * (remote.ts unreadIssue). No figure is ever made up from another one.
 */
export const GAIN_UNREAD = "Gain confirmed. Its figure could not be read here, the run's page shows it.";
/** RightNow's own word (agent_gain_unsaid) that its figures for this gain do not agree: then no page shows one either. */
export const GAIN_HELD = "Gain confirmed. We hold back its size: our own figures for it do not agree yet.";
/** The same two of a gain without a kit: its own line says the gain already, and its title is about the kit. */
export const NO_KIT_GAIN_UNREAD = "The gain's figure could not be read here, the run's page shows it.";
export const NO_KIT_GAIN_HELD = "We hold back the size of the gain: our own figures for it do not agree yet.";

const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const share = (v: unknown): boolean => v == null || (typeof v === "number" && v >= 0.001 && v <= 1e4);

/** Of a run that our own judge ended with a gain. Asked only where its figure could not be read. */
export const agentGainMissing = (v: unknown): boolean => v == null ||
  (plain(v) && share(v.at_least) && share(v.middle) && (v.beside == null || (typeof v.beside === "string" && /^[a-z_]{1,40}$/.test(v.beside))));

/** The parts of a measured pair. Null is a part that did not come. */
export interface BestParts { stock: number | null; ours: number | null; gain: number | null; load: number | null; outputs: unknown }

/** Every part that came, or null where one of them is impossible, or the load came in another measure. */
export function bestParts(v: unknown): BestParts | null {
  if (v == null) return { stock: null, ours: null, gain: null, load: null, outputs: null };
  if (!plain(v) || v.confirmed !== true || (v.at_load != null && !Number.isInteger(v.at_load)) || v.offered_per_s != null) return null;
  const all = [v.stock_ms_per_token, v.best_ms_per_token, v.gain_pct, v.at_load];
  if (!all.every(x => x == null || (typeof x === "number" && x > 0 && x <= 1e9))) return null;
  const [stock, ours, gain, load] = all.map(x => (x ?? null) as number | null);
  return { stock: stock!, ours: ours!, gain: gain!, load: load!, outputs: v.outputs ?? null };
}
export const partsMissing = (p: BestParts): boolean => p.stock === null || p.ours === null || p.gain === null || p.load === null;
/** Two readings disagree only where both came. */
export const differ = (x: number | null | undefined, y: number | null | undefined): boolean => x != null && y != null && x !== y;
