/**
 * What a kit was measured with: every input of the model by its own name, the type of its numbers, and the least and the
 * most of each side. RightNow sends it with the run's kit (`inputs`). It is read whole or not at all, since a list with a
 * gap would say that a size was measured which was not. The names are the model's own code, held to a closed form.
 */
export interface KitInput { name: string; dtype: string; least: number[]; most: number[] }
const NAME = /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/, TYPE = /^[a-z]{1,12}[0-9]{0,3}$/, MOST = 2_147_483_647;
const sides = (v: unknown, least: number): v is number[] => Array.isArray(v) && v.length <= 8 && v.every(x => Number.isInteger(x) && x >= least && x <= MOST);

export function readKitInputs(v: unknown): KitInput[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 64) return null;
  const all: KitInput[] = [];
  for (const raw of v) {
    if (typeof raw !== "object" || raw === null) return null;
    const { name, dtype, least, most } = raw as Record<string, unknown>;
    if (typeof name !== "string" || !NAME.test(name) || all.some(x => x.name === name) || typeof dtype !== "string" || !TYPE.test(dtype)) return null;
    if (!sides(least, 0) || !sides(most, 1) || least.length !== most.length || least.some((x, i) => x > most[i]!)) return null;
    all.push({ name, dtype, least, most });
  }
  return all;
}

const num = (v: number): string => v.toLocaleString("en-US");
const sizeOf = (x: KitInput): string => (x.least.length ? x.least.map((low, i) => (low === x.most[i] ? num(low) : `${num(low)} to ${num(x.most[i]!)}`)).join(" by ") : "one number");
const said = (all: readonly KitInput[], shown: number): string => {
  const more = all.length - shown;
  return `Measured with ${all.slice(0, shown).map(x => `${x.name} (${sizeOf(x)})`).join(", ")}${more ? ` and ${num(more)} more ${more === 1 ? "input" : "inputs"}` : ""}.`;
};
/** The run page's sentence: two inputs where that stays short, else the first. --json holds them all. */
export function kitInputsSaid(all: readonly KitInput[]): string {
  const two = said(all, Math.min(2, all.length));
  return `${all.length > 1 && two.length > 60 ? said(all, 1) : two} No other size was measured.`;
}
