import { store } from "./auth/store.ts";
import type { Session } from "./auth/session.ts";
import { pageOf } from "./person-order.ts";
import { startRef, validStartAttempt } from "./start-return.ts";

/**
 * The Start pages that this sign-in prepared and nobody pressed as far as this computer knows. RightNow says that one is
 * open for the same model, GPUs and target. It says neither its link nor the settings that a person may still correct
 * there (the rule for the answers, the sizes, the goals, the usual load), so this list does: a check with other settings
 * can go on, and the same settings get the same page back. Each is read from RightNow again before anything is offered.
 */
export interface OpenPage { workspace: string; /** The digest that RightNow keeps for it (startAskDigest). */ ask: string; attempt: string; link: string; until_ms: number }
/** RightNow holds more, and nobody has as many open for one model. The oldest goes first. */
const MOST = 8;
const text = (v: unknown, most: number): v is string => typeof v === "string" && v.length > 0 && v.length <= most;

/** A file on a disk is never taken at its word: only a Start page of RightNow, with the reference of its own attempt. */
function readPages(session: Session, now: number): OpenPage[] {
  // A token given for one command keeps nothing here.
  if (session.fixed) return [];
  let all: unknown;
  try { all = store.readPages(session.env); } catch { return []; }
  const page = pageOf(session.env);
  return (Array.isArray(all) ? all.slice(-MOST) : []).filter((p: OpenPage | null): p is OpenPage => p !== null && typeof p === "object" && text(p.workspace, 200) &&
    text(p.ask, 64) && text(p.attempt, 32) && validStartAttempt(p.attempt) && text(p.link, 2000) && page.test(p.link) && p.link === registeredPage(addressOf(p.link), startRef(p.attempt)) &&
    typeof p.until_ms === "number" && p.until_ms > now);
}

/** Those for this very ask, where the one that RightNow means is among them: it names no page but the end of its newest. */
export function openPages(session: Session, workspace: unknown, ask: string | undefined, expires: string, now = Date.now()): OpenPage[] {
  const its = ask ? readPages(session, now).filter(p => p.workspace === workspace && p.ask === ask) : [];
  return its.some(p => p.until_ms === Date.parse(expires)) ? its : [];
}

/**
 * A disk that takes no file costs the way back to the page, never the page. Two commands at once each read the list and
 * write it anew, so it is read and written under the lock of the sign-in's own records. A lock that another command holds
 * for longer than `waitMs` keeps nobody from the page: it is written without it then.
 */
export async function keepPage(session: Session, page: OpenPage, now = Date.now(), waitMs = 5_000): Promise<void> {
  if (session.fixed || !pageOf(session.env).test(page.link)) return;
  const until = Date.now() + waitMs;
  const unlock = await store.lockSettle(session.env, { strict: true, giveUp: () => Date.now() >= until }).catch(() => () => {});
  try { store.writePages([...readPages(session, now), page].slice(-MOST), session.env); } catch { /* the link is in the chat */ } finally { unlock(); }
}

/** The page of a link without the reference behind its #: two of the same address open with the same settings. */
export const addressOf = (link: string): string => link.replace(/([#&])start_ref=[0-9a-f]{32}$/, "");
/** The address with that reference. The digest of a person's own files stands before it, as the page reads them. */
export const registeredPage = (address: string, ref: string): string => `${address}${address.includes("#") ? "&" : "#"}start_ref=${ref}`;
const SETTINGS = { answers: "the rule for the answers", sizes: "the sizes of the requests", focus: "the goals", at: "the usual number of requests at once", hours: "the hours in which the computer may be used" } as const;
/** What the page of one link opens with differently, in words. */
export function differs(a: string, b: string): string {
  const [x, y] = [a, b].map(link => new URL(link).searchParams), all = Object.entries(SETTINGS).filter(([name]) => x!.get(name) !== y!.get(name)).map(([, words]) => words);
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0] ?? "its settings";
}
