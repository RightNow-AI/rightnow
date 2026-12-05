import guide from "./guide.md" with { type: "text" };
import prompt from "./prompt.md" with { type: "text" };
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

/** The prompt a person pastes into a coding agent (prompt.md). */
export const START_PROMPT: string = prompt;
