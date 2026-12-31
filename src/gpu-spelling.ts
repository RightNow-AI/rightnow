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
 * One typed name with spaces or a dot in it, as its label. Several words that are each a letter and a number ("b200 h200") are a list
 * that a shell took apart, never one card, so they stay as they are and are refused. A count behind ":" is kept.
 */
export function typedKind(part: string): string {
  const [name = "", ...count] = part.split(":"), words = name.trim().split(/\s+/);
  if (!/^[a-z0-9 ._+'()-]+$/.test(name)) return part;
  return (words.length === 1 && !name.includes(".")) || words[0] === "here" || words.every(w => /^[a-z]+[0-9]+[a-z]?$/.test(w)) ? part : [deviceLabel(name), ...count].join(":");
}

/**
 * How RightNow writes a GPU that no list of its names: the maker's or its own word, what kernels for it are compiled for or a digest
 * of it, and the memory that this computer said. Its last part is that memory in whole GB, or "no" where none was read.
 */
export const BY_FACTS = /^(?:[a-z][a-z0-9.]{0,15}-(?<type>[a-z]+[0-9][0-9a-f]{1,3})|[a-z][a-z0-9]{0,15}---?(?<wide>[a-z][a-z0-9]*(?:(?:--[dh]|-)[a-z0-9]+)*)-|chip-[0-9a-f]{16})-(?<gb>no|[1-9][0-9]{0,3})gb$/;
/** Such a GPU as a person reads it, in small or in capital letters. null: the word is a name. */
export const factsWords = (word: string): string | null => {
  const gb = BY_FACTS.exec(word.toLowerCase())?.groups?.gb;
  return gb === undefined ? null : gb === "no" ? "GPU, memory not known" : `GPU, ${gb} GB`;
};
/** Whether a run's own name for its GPU ("GPU, 22 GB") says the memory of the kind that was ordered. */
export const factsNamed = (kind: string, name: string): boolean => {
  const words = factsWords(kind);
  return words !== null && (name === words || name.endsWith(` ${words}`));
};

/** A name without what people write differently and no card differs in: capitals, blanks, dashes, underscores and dots. */
const bare = (name: string): string => name.toLowerCase().replace(/[-_.\s]+/g, "");
/** Drop whole words that describe no card, only when comparing with a list. */
const cardName = (name: string): string => name.toLowerCase().split(/[-_.\s]+/).filter(w => !/^(generation|edition|graphics|gpu)$/.test(w)).join("-");
/** One that is written exactly so is the only one. */
export function writtenAlike(typed: string, kinds: readonly string[]): string[] {
  if (kinds.includes(typed)) return [typed];
  const whole = bare(typed), name = bare(cardName(typed));
  return [...new Set(kinds)].filter(kind => bare(kind) === whole || (!!name && !halfNamed(name) && bare(cardName(kind)) === name));
}
/**
 * The listed type of a card that RightNow knows on a person's own computer by a longer name. The typed name is that whole name,
 * whatever signs stand in it. `type` is the listed type that has all its parts in that name: it is the one where the name says
 * its memory too. Without a memory the type is the same name but for the maker's line of products in front (spelledAs), and
 * where another known card reads so as well, neither is taken for it: the words in front can be another card.
 */
export function knownCardAs(typed: string, cards: readonly string[], listed: readonly ListedGpu[], type: (name: string) => ListedGpu | undefined): string | undefined {
  const label = (name: string): string => deviceLabel(name.replace(/[-_.\s]+/g, " ")), mine = label(typed);
  if (!mine || !cards.some(card => bare(label(card)) === bare(mine))) return undefined;
  const has = readName(mine).memory, whole = has === null ? undefined : type(mine), gb = whole && (readName(whole.kind).memory ?? whole.memory_gb);
  if (whole && gb !== undefined && Math.abs(has! / gb - 1) <= 0.1) return whole.kind;
  const kind = spelledAs(mine, listed).clear, core = kind && readName(kind).name;
  if (!core) return undefined;
  const names = new Set(cards.map(label).filter(name => bare(name).includes(core)));
  return [...names].every(name => bare(name) === bare(mine) || spelledAs(name, listed).clear !== kind) ? kind : undefined;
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
  .flatMap(name => [name, name.replace(/^([a-z]+)([0-9])/, "$1_$2")]).map(name => name.replaceAll("-", "_")))].filter(name => name !== typed && name.length <= 32).slice(0, 2);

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
  const alike = writtenAlike(typed, listed.map(g => g.kind));
  if (alike.length > 1) return { near: alike.slice(0, 4) };
  if (alike.length === 1 && bare(alike[0]!) !== bare(typed)) return { clear: alike[0]!, near: [] };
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
