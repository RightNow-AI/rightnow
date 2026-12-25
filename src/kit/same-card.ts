/**
 * Whether two printed names are one card of that maker. Some tools put the maker's word in front ("AMD Instinct MI355X")
 * and some leave it out ("Tesla T4"), and nothing else is let go: a size, a form for a laptop and the case of a letter
 * tell cards apart. It says nothing of the memory: a virtual card can hold a part of its card, so whoever compares looks
 * at that as well.
 */
export function sameCard(one: string, other: string, maker: string): boolean {
  const bare = (name: string): string => {
    const words = name.split(/\s+/).filter(w => w !== "");
    return (words.length > 1 && words[0]!.toLowerCase() === maker.toLowerCase() ? words.slice(1) : words).join(" ");
  };
  const a = bare(one);
  return a !== "" && a === bare(other);
}
