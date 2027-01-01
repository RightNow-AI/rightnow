import { store } from "./auth/store.ts";
import { splitSent, withSent } from "./brief/sent.ts";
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
const text = (v: unknown, most: number): v is string => typeof v === "string" && v.length > 0 && v.length <= most;

/** Keep only the address and ids of a page whose reference matches its attempt. */
function checked(value: unknown, page: RegExp): OpenPage | null {
  if (!value || typeof value !== "object") return null;
  const { workspace, ask, attempt, link, until_ms } = value as OpenPage;
  return text(workspace, 200) && text(ask, 64) && text(attempt, 32) && validStartAttempt(attempt) &&
    text(link, 2000) && page.test(link) && link === registeredPage(addressOf(link), startRef(attempt)) &&
    Number.isSafeInteger(until_ms) ? { workspace, ask, attempt, link, until_ms } : null;
}

function savePage(files: ReturnType<typeof store.pageFiles>, p: OpenPage, page: RegExp): boolean {
  return files.save(p) || JSON.stringify(checked(files.read(p.attempt), page)) === JSON.stringify(p);
}

function readPages(session: Session, now: number): OpenPage[] {
  if (session.fixed) return [];
  const live = new Map<string, OpenPage>();
  try {
    const files = store.pageFiles(session.env), page = pageOf(session.env);
    // Publish each old page before retiring the list. A second reader or a restart can repeat any part.
    try {
      const old = files.read();
      if (Array.isArray(old)) {
        let saved = true;
        for (const value of old) {
          const p = checked(value, page);
          if (!p) { saved = false; continue; }
          if (p.until_ms <= now) continue;
          live.set(p.attempt, p);
          try {
            if (!savePage(files, p, page)) saved = false;
          } catch { saved = false; }
        }
        if (saved && JSON.stringify(files.read()) === JSON.stringify(old)) files.drop();
      }
    } catch { /* a held list leaves the separate pages readable */ }
    for (const attempt of files.attempts()) {
      try {
        const p = checked(files.read(attempt), page);
        if (!p || p.attempt !== attempt) continue;
        if (p.until_ms <= now) files.drop(attempt);
        else live.set(attempt, p);
      } catch { /* one unreadable page cannot hide another */ }
    }
  } catch { /* no private storage */ }
  return [...live.values()].sort((a, b) => a.until_ms - b.until_ms);
}

/** Those for this very ask, where the one that RightNow means is among them: it names no page but the end of its newest. */
export function openPages(session: Session, workspace: unknown, ask: string | undefined, expires: string, now = Date.now()): OpenPage[] {
  const its = ask ? readPages(session, now).filter(p => p.workspace === workspace && p.ask === ask) : [];
  return its.some(p => p.until_ms === Date.parse(expires)) ? its : [];
}

/** A disk that takes no record costs the way back to the page, never the page. */
export async function keepPage(session: Session, page: OpenPage, now = Date.now()): Promise<string | undefined> {
  if (session.fixed) return;
  const pattern = pageOf(session.env), p = checked(page, pattern);
  if (!p || p.until_ms <= now) return;
  readPages(session, now);
  try {
    if (savePage(store.pageFiles(session.env), p, pattern)) return;
  } catch { /* the registered link still works */ }
  return "This computer could not save the Start link. Copy it and keep it private.";
}

/** The page of a link without the reference behind its #: two of the same address open with the same settings. */
export const addressOf = (link: string): string => {
  const [page, sent] = splitSent(link);
  return withSent(page.replace(/([#&])start_ref=[0-9a-f]{32}$/, ""), sent);
};
/** The address with that reference. The digest of a person's own files stands before it and the numbers of their server behind it, as the page reads them. */
export const registeredPage = (address: string, ref: string): string => {
  const [page, sent] = splitSent(address);
  return withSent(`${page}${page.includes("#") ? "&" : "#"}start_ref=${ref}`, sent);
};
const SETTINGS = { answers: "the rule for the answers", sizes: "the sizes of the requests", focus: "the goals", at: "the usual number of requests at once", hours: "the hours in which the computer may be used", level: "how long our agent may work", wishes: "what you wish for beside the goals" } as const;
/** What the page of one link opens with differently, in words. */
export function differs(a: string, b: string): string {
  const [x, y] = [a, b].map(link => new URL(link).searchParams), all = Object.entries(SETTINGS).filter(([name]) => x!.get(name) !== y!.get(name)).map(([, words]) => words);
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0] ?? "its settings";
}
