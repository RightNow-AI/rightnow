/**
 * Whose sign-in this computer holds, for the first screen and for rightnow doctor, and the one line that doctor begins
 * with. From files alone: nothing is sent, and RightNow is not asked whether it still takes that sign-in.
 */
import { apiBase } from "./api/client.ts";
import { workspaceSaid } from "./ask-first.ts";
import { clean, kitKeySet } from "./auth/session.ts";
import { store } from "./auth/store.ts";
import { fitHint } from "./core/output.ts";
import { marks } from "./core/style.ts";

type Env = Record<string, string | undefined>;
export type Who = { workspace: string } | "signed_out" | "unread" | "token" | "kit_key";

/** `saved`: null where none is saved for this address, undefined where it could not be read. */
export function whoHere(env: Env): { who: Who; saved: ReturnType<typeof store.savedWorkspace> | undefined } {
  let saved: ReturnType<typeof store.savedWorkspace> | undefined;
  try { const s = store.savedWorkspace(env); saved = s?.api === apiBase(env) ? s : null; } catch { saved = undefined; }
  const who: Who = env.RIGHTNOW_TOKEN ? (kitKeySet(env) ? "kit_key" : "token") : saved ? { workspace: clean(workspaceSaid(saved.name), 60) } : saved === null ? "signed_out" : "unread";
  return { who, saved };
}

/** What `sign_in` says in doctor's JSON. */
export const SIGN_INS = ["saved", "none", "unread", "token", "kit_key"] as const;
/** `step`: what is left to do stands there alone, before what works. */
const WHO: Record<Extract<Who, string>, { word: (typeof SIGN_INS)[number]; line: string; step?: true }> = {
  signed_out: { word: "none", line: "Not signed in. Run: rightnow login", step: true },
  unread: { word: "unread", line: "The sign-in saved here cannot be read right now. Run: rightnow whoami", step: true },
  token: { word: "token", line: "RIGHTNOW_TOKEN is your sign-in." },
  kit_key: { word: "kit_key", line: "The server key in RIGHTNOW_TOKEN downloads kits here." },
};
/**
 * What this computer can do with RightNow today, and who is signed in. A person reads it first, before any row: what works,
 * or the one step to it. `gpus`: how many of its own GPUs a run could take, as
 * far as doctor read them, or null for none. The check of a model says whether its run starts there, so this never does.
 */
export function todayHere(who: Who, gpus: number | null): { text: string; data: { says: string; sign_in: (typeof SIGN_INS)[number]; workspace?: { name: string } } } {
  const can = who === "kit_key" ? "Today you can download kits here with the server key in RIGHTNOW_TOKEN"
    : `Today you can check a model ${gpus === null ? "and order its run from here" : `for this computer's ${gpus === 1 ? "GPU" : "GPUs"} and order its run`}`;
  const { line, step } = typeof who === "object" ? { line: `Signed in to ${who.workspace}.`, step: undefined } : WHO[who];
  const works = step || who === "kit_key" ? "" : gpus === null ? " You can check models and order runs from here." : ` You can check a model for this computer's ${gpus === 1 ? "GPU" : "GPUs"} and order its run.`;
  return {
    text: `${step ? marks().wait : marks().done} ${fitHint(line + works, 78).replaceAll("\n", "\n  ")}`,
    data: { says: `${can}.`, sign_in: typeof who === "object" ? "saved" : WHO[who].word, ...(typeof who === "object" && { workspace: { name: who.workspace } }) },
  };
}
