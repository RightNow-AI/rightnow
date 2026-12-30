/**
 * Whether two printed names are one card of that maker. Some tools put the maker's word in front ("AMD Instinct MI355X")
 * and some leave it out ("Tesla T4"), and nothing else is let go: a size, a form for a laptop and the case of a letter
 * tell cards apart. It says nothing of the memory: a virtual card can hold a part of its card, so whoever compares looks
 * at that as well.
 */
/**
 * A kit for a chip whose maker or type nobody named carries this word in that place. It is no maker and no type: null, and
 * whoever compares goes by what was said.
 */
export const said = (word: string | null | undefined): string | null => word && word !== "chip" ? word : null;
/** RightNow's own word for a GPU that no list names, made of maker, type and memory. No tool ever says it, so it is held against no name. */
const DESCRIBED = /^(?:[a-z0-9][a-z0-9.-]*--(?:[a-z0-9][a-z0-9.-]*--)?|chip-[0-9a-f]{16}-)(?:[0-9]{1,5}gb|nogb)$/;
export const describedCard = (name: string): boolean => DESCRIBED.test(name);
/** Its memory in GB, as that word says it. Null: it says none, or the name is a tool's own. */
export const describedMemory = (name: string): number | null => { const gb = describedCard(name) ? /-([0-9]+)gb$/.exec(name) : null; return gb && Number(gb[1]) > 0 ? Number(gb[1]) : null; };
export function sameCard(one: string, other: string, maker: string): boolean {
  const bare = (name: string): string => {
    const words = name.split(/\s+/).filter(w => w !== "");
    return (words.length > 1 && words[0]!.toLowerCase() === maker.toLowerCase() ? words.slice(1) : words).join(" ");
  };
  const a = bare(one);
  return a !== "" && a === bare(other);
}
