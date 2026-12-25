/**
 * A GPU's name as people and tools write it, read against the types in RightNow's catalog: with or without the maker, a space
 * or a dash it is one card in several spellings. The catalog is the only list of cards. This CLI holds none, so no name is
 * known here by itself.
 */

/**
 * A device's name in RightNow's shape for a GPU type: lower case, the maker's word dropped, every other character turned to
 * "-". Never use a clipped prefix. NVIDIA T4 reads t4, AMD Instinct MI355X reads instinct-mi355x. Longer labels can still be
 * used to look up a whole catalog kind.
 */
export function deviceLabel(name: string): string {
  return name.toLowerCase().replace(/^\s*(?:nvidia|amd)\s+/, "").replace(/[^a-z0-9_-]+/g, "-").replace(/-+/g, "-").replace(/^[-_]+/, "").replace(/-+$/, "");
}

/**
 * One typed name with spaces in it, as its label. Several words that are each a letter and a number ("b200 h200") are a list
 * that a shell took apart, never one card, so they stay as they are and are refused. A count behind ":" is kept.
 */
export function typedKind(part: string): string {
  const [name = "", ...count] = part.split(":"), words = name.trim().split(/\s+/);
  return words.length === 1 || words[0] === "here" || words.every(w => /^[a-z]+[0-9]+[a-z]?$/.test(w)) ? part : [deviceLabel(name), ...count].join(":");
}

export interface ListedGpu { kind: string; memory_gb?: number }
/** A listed type with its memory, where the list says it: two cards of one number are told apart by it. */
export const sized = (g: ListedGpu): string => (g.memory_gb === undefined ? g.kind : `${g.kind} (${g.memory_gb} GB)`);
/**
 * The spellings to ask about next where no list is at hand to compare with: the parts joined the way a listed type joins
 * them, the shortest name first, and one with a mark between the letters and the number. Letters and numbers stay as they
 * were typed and in their order, and nothing behind the number is left out. At most two, since each one is a question to RightNow.
 */
export const otherSpellings = (typed: string): string[] => [...new Set([typed, ...withoutLine(typed)].reverse()
  .flatMap(name => [name, name.replace(/^([a-z]+)([0-9])/, "$1_$2")]).map(name => name.replaceAll("-", "_")))].filter(name => name !== typed).slice(0, 2);

interface Read { /** The name without its memory, in one piece. */ name: string; tokens: string[]; memory: number | null }
function readName(kind: string): Read {
  const words = kind.replace(/([0-9]+)[-_]?gb(?![a-z0-9])/g, "-$1gb").split(/[_-]+/).filter(Boolean);
  const size = words.find(w => /^[0-9]+gb$/.test(w)), name = words.filter(w => w !== size).join("");
  return { name, tokens: name.match(/[a-z]+|[0-9]+/g) ?? [], memory: size === undefined ? null : Number.parseInt(size, 10) };
}
const holds = (all: readonly string[], some: readonly string[]): boolean => {
  const left = [...all];
  return some.length > 0 && some.every(t => { const i = left.indexOf(t); if (i >= 0) left.splice(i, 1); return i >= 0; });
};

/**
 * A name that begins with its number has lost the letters in front. A maker writes the same number on several cards, so it
 * names none of them. It is refused by its shape: no card is known here.
 */
export const halfNamed = (kind: string): boolean => /^[0-9]/.test(kind);

/**
 * A computer writes the maker's line of products in front of a card's own name, and a list often leaves it out. The same name
 * without those words, one less at a time: what is left always begins with letters and holds a number, and nothing behind the
 * first number is ever dropped, since a word there is another card. So is a word for a small computer, wherever a person
 * puts it. "GPU" says nothing of a card.
 */
const SMALL = /^(?:laptop|notebook|mobile)$/;
export function withoutLine(kind: string): string[] {
  const words = kind.split(/[_-]+/).filter(w => w && w !== "gpu"), out: string[] = [];
  const names = (left: readonly string[]) => /^[a-z]/.test(left[0] ?? "") && left.some(w => /[0-9]/.test(w));
  if (names(words) && words.join("-") !== kind.replaceAll("_", "-")) out.push(words.join("-"));
  for (let at = 1; at < words.length && /^[a-z]+$/.test(words[at - 1]!) && !SMALL.test(words[at - 1]!) && names(words.slice(at)); at++) out.push(words.slice(at).join("-"));
  return out;
}

/**
 * What a name of no list most likely means. `clear`: one listed type is the same name written another way, with its letters
 * and its number, and nothing in what was typed is left unexplained but the line of products in front of it. Every other listed type that
 * shares the name is `near`: a number without its series, another word behind it and a second memory size can each be another
 * card, so a person says which one it is.
 */
export function spelledAs(typed: string, listed: readonly ListedGpu[]): { clear?: string; near: string[] } {
  const all = [typed, ...withoutLine(typed)].map(name => readAgainst(name, listed));
  return all.find(r => r.clear !== undefined) ?? all.find(r => r.near.length) ?? { near: [] };
}
function readAgainst(typed: string, listed: readonly ListedGpu[]): { clear?: string; near: string[] } {
  const t = readName(typed), all = listed.map(g => ({ kind: g.kind, r: readName(g.kind), gb: g.memory_gb }));
  if (!t.name) return { near: [] };
  const agrees = (g: (typeof all)[number]): boolean => {
    const gb = g.r.memory ?? g.gb;
    return t.memory === null ? g.r.memory === null : gb !== undefined && Math.abs(t.memory / gb - 1) <= 0.1;
  };
  const same = all.filter(g => g.r.name === t.name), short = /^[0-9]/.test(t.name) ? all.filter(g => /^[a-z]+(.*)$/.exec(g.r.name)?.[1] === t.name) : [];
  const named = same.length ? same : short, fits = same.filter(agrees);
  if (fits.length === 1) return { clear: fits[0]!.kind, near: [] };
  const shared = (g: (typeof all)[number]): number => (holds(t.tokens, g.r.tokens) || holds(g.r.tokens, t.tokens) ? Math.min(g.r.tokens.length, t.tokens.length) : 0);
  return { near: [...new Set([...named, ...all.filter(g => shared(g) > 0).sort((a, b) => shared(b) - shared(a))].map(g => g.kind))].slice(0, 4) };
}
