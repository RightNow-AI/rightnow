import guide from "./guide.md" with { type: "text" };
import prompt from "./prompt.md" with { type: "text" };
import never from "./never.md" with { type: "text" };
import { npmChannel } from "../core/packages.ts";
import { VERSION } from "../core/version.ts";

/**
 * The agent guide and the one-paste prompt, as release text: one source file each (guide.md, prompt.md), compiled into
 * the binary. `rightnow guide` prints them, and scripts/catalog.ts publishes the same two texts in docs/commands.json,
 * so no page types them again.
 */

/** Where RightNow's site serves the guide. The prompt names this exact address. */
export const GUIDE_URL = "https://www.rightnowai.co/agents/optimize.md";

/**
 * The guide as a release prints it: a block between `<!-- npm -->` and `<!-- /npm -->` only while npm serves this
 * version (core/packages.ts, npmChannel), a block between `<!-- no-npm -->` and `<!-- /no-npm -->` only while it does
 * not. The markers themselves never print.
 */
export function guideText(text: string, npm: boolean): string {
  return text.replace(/<!-- (no-)?npm -->\r?\n([\s\S]*?)<!-- \/(?:no-)?npm -->\r?\n/g, (_m, no: string | undefined, body: string) => (Boolean(no) !== npm ? body : ""));
}

/** The agent guide (guide.md): the steps, the install lines and the report an agent ends with. */
export const GUIDE: string = guideText(guide, npmChannel(VERSION));

/** How many numbered steps the guide has (its `## N. ` headings). */
export const GUIDE_STEPS: number = [...GUIDE.matchAll(/^## [0-9]+\. /gm)].length;

/**
 * One step of the guide for an agent that reads it again mid-way (`rightnow guide --step N`), so one call stays small:
 * the Rules, then step N, then the report after the last step. Every word is the guide's own, in its order. null when
 * the guide has no step N.
 */
export function guideStep(n: number, text: string = GUIDE): string | null {
  const parts = text.split(/^(?=## )/m);
  const rules = parts.find((p) => p.startsWith("## Rules"));
  const step = parts.find((p) => p.startsWith(`## ${n}. `));
  if (rules === undefined || step === undefined) return null;
  const last = !parts.some((p) => p.startsWith(`## ${n + 1}. `));
  const report = last ? parts.find((p) => p.startsWith("## The report")) : undefined;
  return [rules, step, report ?? ""].join("").trimEnd() + "\n";
}

/**
 * The Never lines (never.md): one source for every way into an agent's session. The pasted prompt carries them, and so
 * does the skill `rightnow setup agent` writes, word for word, so neither way in can say less than the other.
 */
export const NEVER: string = never.trimEnd();

/** The prompt a person pastes into a coding agent (prompt.md), with the Never lines in place. */
export const START_PROMPT: string = prompt.replace("{{never}}", NEVER);
