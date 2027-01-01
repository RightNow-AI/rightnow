import { rulesOf } from "../answers.ts";
import { focusLoad, parseFocus } from "../focus.ts";
import { sizesTaken } from "../own-sizes.ts";
import type { Catalog } from "../remote.ts";
import { sizesList, sizesText, type Size } from "../sizes.ts";
import { splitWishes } from "../wishes.ts";
import form from "./brief.json" with { type: "json" };
import type { SpeedRow } from "./command.ts";

export const { samples, from: requests, day } = form.measure;
/** A gauge reading per interval, counts per finite prompt bucket (not cumulative), and
 * first and whole time for the same requests. No labels or assumed values. */
export interface Evidence {
  busy: number[];
  lengths: [number, number][];
  timed: [number | null, number, number] | null;
  requests: number;
  up: number | null;
}
export interface Proposal {
  flag: "focus" | "sizes" | "usual-load" | "at-load";
  value: string | number;
  from: "counters" | "bench" | "call" | "said";
  says: string;
}
export type Weighted = { size: Size; seen: number };
export const flagsOf = (all: readonly Proposal[]): string => all.map(p => `--${p.flag} ${p.value}`).join(" ");

/** Combine identical sizes before ranking. Largest remainders give whole percentages
 * of the retained observations. Break ties in observation order. */
export function commonSizes(rows: Weighted[], most: number): Size[] {
  const groups = new Map<string, Weighted>();
  for (const { size, seen } of rows) {
    if (!seen) continue;
    const key = JSON.stringify(size);
    groups.set(key, { size, seen: seen + (groups.get(key)?.seen ?? 0) });
  }
  const top = [...groups.values()].sort((a, b) => b.seen - a.seen).slice(0, most);
  const total = top.reduce((n, r) => n + r.seen, 0);
  const parts = top.map(({ size, seen }) => {
    const exact = seen * 100 / total, share = Math.floor(exact);
    return { size, share, rest: exact - share };
  });
  const left = 100 - parts.reduce((n, p) => n + p.share, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest).slice(0, left)) p.share++;
  return parts.filter(p => p.share).map(({ size, share }) => ({ ...size, share }));
}

export function sizeProposal(rows: Weighted[], most: number, from: "call" | "counters"): Proposal | undefined {
  const sizes = commonSizes(rows, most);
  if (!sizes.length) return;
  const value = sizesText(sizes);
  const lengths = sizes.map(s => `${s.length} tokens${sizes.length === 1 ? "" : ` (${s.share}%)`}`).join(", ");
  const says = from === "call" ? `The recorded calls most often used ${sizesList(sizes)}.` :
    `I'd use ${lengths} to represent the most common prompt ranges.`;
  return { flag: "sizes", value, from, says };
}

/** `said` is the load that the person gave for the form. It stands over every reading. `repeats`: the counts hold our own
 * requests, which the brief says in their place, for more traffic would not help. */
export function propose(e: Evidence, bench?: SpeedRow, said?: number, repeats = false) {
  const proposals: Proposal[] = [], gaps: string[] = [];
  const busy = e.busy.filter(n => n > 0).sort((a, b) => a - b);
  const load = busy[Math.floor((busy.length - 1) / 2)];
  const young = e.up !== null && e.up < day;
  if (young) gaps.push(`The server needs ${day - e.up!} more seconds of uptime before its counters can guide the order.`);
  if (said !== undefined) proposals.push({ flag: "usual-load", value: said, from: "said", says: `You said ${said} open at once, so the order uses that load.` });
  else if (busy.length < samples) gaps.push(`I need ${samples - busy.length} more busy readings for the usual load. Run this again while the server is in use, or tell me the load.`);
  else if (!young && load && load <= 1024) proposals.push({ flag: "usual-load", value: load, from: "counters",
    says: `The middle busy reading was ${load} open at once, so the order uses that load.` });
  else if (!young) gaps.push("The middle busy reading is above the order limit of 1024.");

  // The time after the first word is the remainder of the whole answer, never the
  // interval between two tokens. Near an even split neither part dominates.
  const counted = !young && e.timed && e.timed[2] >= requests ? e.timed : null;
  // Counters without the first word say less than a benchmark that has it.
  const timing = counted?.[0] === null && bench?.first_us ? null : counted;
  const whole = timing?.[1] ?? bench?.whole_us[0], first = timing ? timing[0] ?? undefined : bench?.first_us?.[0];
  if (whole && (first === undefined || first <= whole)) {
    const share = first === undefined ? null : first / whole;
    const value = share === null ? "whole_answer" : share >= 0.6 ? "first_word" : share <= 0.4 ? "words_after" : "whole_answer";
    const why = value === "first_word" ? "Most of the time goes into the first word" : value === "words_after" ? "Most of the time goes into the words after the first"
      : share === null ? "Only the whole call was timed" : "The wait is split between the first word and the rest";
    proposals.push({ flag: "focus", value, from: timing ? "counters" : "bench",
      says: `${timing ? why : "In the benchmark, " + why[0]!.toLowerCase() + why.slice(1)}, so the order aims for ${value === "whole_answer" ? "the whole call" : "that"}.` });
  } else if (!young && !repeats) gaps.push(`I need ${requests - (e.timed?.[2] ?? 0)} more timed answers or a benchmark to suggest a goal.`);

  if (e.requests < requests) { if (!repeats) gaps.push(`I need ${requests - e.requests} more counted prompts to suggest sizes.`); }
  else if (!young) {
    const sizes = sizeProposal(e.lengths.map(([length, seen]) => ({ size: { length }, seen })), 6, "counters");
    if (sizes) proposals.push(sizes);
    else gaps.push("The counters give no usable prompt ranges.");
  }
  return { proposals, gaps };
}

/** Only missing settings can be filled. A target is a person's stop rule. */
export function offeredSettings(all: Proposal[], flags: ReadonlyMap<string, string | true>, list: Catalog, theirs: boolean, evidence: Evidence) {
  const added: Proposal[] = [], skipped: string[] = [];
  const target = flags.has("target-ms") || flags.has("at-load");
  for (const p of all) {
    if (flags.has(p.flag)) continue;
    if (p.flag === "focus") {
      if (target || flags.has("preference")) continue;
      if (!list.focus?.some(g => g.goal === p.value)) { skipped.push("The catalog does not offer the suggested goal."); continue; }
    } else if (p.flag === "usual-load") {
      const focus = flags.get("focus");
      if (flags.has("at-load") || typeof focus === "string" && focusLoad(parseFocus(splitWishes(focus).goals)) !== null) continue;
      const answer = flags.get("answers"), exact = list.outputs?.find(o => o.outputs === answer);
      const offered = exact ? [exact] : list.outputs?.filter(o => !answer || rulesOf(o.outputs).some(r => r === answer));
      if (!offered?.some(o => (o.kinds === undefined || o.kinds.length > 0) && (o.max_load === null || o.max_load >= Number(p.value)))) {
        skipped.push("The catalog does not list the measured load for these answers."); continue;
      }
      if (target) {
        if (Number(p.value) <= 256) added.push({ ...p, flag: "at-load" });
        else skipped.push("The measured load exceeds the target limit.");
        continue;
      }
    } else {
      const most = sizesTaken(list, theirs);
      if (!most) { skipped.push("The catalog does not take sizes here."); continue; }
      if (String(p.value).split(",").length > most) {
        added.push(sizeProposal(evidence.lengths.map(([length, seen]) => ({ size: { length }, seen })), most, "counters")!);
        skipped.push(`The catalog takes only ${most} of the measured sizes.`);
        continue;
      }
    }
    added.push(p);
  }
  return { added, skipped };
}
