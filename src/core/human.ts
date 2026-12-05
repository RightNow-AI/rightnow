import { isLoopback } from "../api/client.ts";
import { CliError, runPage, tellPerson } from "./errors.ts";
import { nextLine, nextStep, type Human, type Next } from "./output.ts";

/**
 * The human blocks the CLI hands an agent (core/output.ts, Human): each names a page on RightNow's own site and the
 * exact command the agent runs next to wait. A page off that origin is never shown (auth/login.ts checks the page a
 * server names against SITE_ORIGIN).
 */

/** The one origin a page shown to the person may have. */
export const SITE_ORIGIN = "https://www.rightnowai.co";

/** The console's page where the workspace owner types a terminal's code (and ends a session by hand). */
export const DEVICE_PAGE = `${SITE_ORIGIN}/cli/device`;

/** The step that waits on a run until it moves: `rightnow run <id> --wait`. */
export const runWait = (run: string): Next => nextStep(["run"], { name: "id", value: run }, { wait: true });

/**
 * Whether a person may be shown `link`: a page on exactly SITE_ORIGIN, or, for a self-test, on the loopback stand-in of
 * the API the sign-in came from (`api`). No user name or password in it.
 */
export function shownToPerson(link: string, api: string): boolean {
  try {
    const u = new URL(link);
    if (u.username || u.password) return false;
    if (u.origin === SITE_ORIGIN) return true;
    const b = new URL(api);
    return isLoopback(b.hostname) && u.origin === b.origin;
  } catch {
    return false;
  }
}

/**
 * The owner approves this terminal's code on the page the server named: then the same login call finishes it. The page
 * is checked here once more (auth/login.ts checked it on the way in), so no path hands an agent a page off the site.
 */
/** The sentence a person reads for a terminal's code. */
export const approveSay = (link: string, code: string): string =>
  `Open ${link} and enter the code ${code}. Only the workspace owner can approve this terminal.`;

/** The sentence a person reads when this terminal is not signed in: the agent starts the sign-in, which shows the code. */
export const SIGN_IN_SAY = "This terminal is not signed in. Your agent starts the sign-in next and shows you the page and the code the workspace owner approves.";

/** The sentence a person reads for a kit to pay. */
export const paySay = (link: string): string => `Pay for the kit on its run page, ${link}. Your agent pulls it once the payment has cleared.`;

/** The sentence a person reads for an order RightNow quoted, which waits on its payment before the run starts. */
export const orderPaySay = (link: string): string => `Check the quote and pay on the run's page, ${link}. The run starts once the payment has cleared, and your agent follows it from there.`;

export function approveTerminal(pending: { api: string; verification_uri: string; user_code: string }, wait: Next): Human {
  if (!shownToPerson(pending.verification_uri, pending.api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", tellPerson(null));
  }
  const link = pending.verification_uri;
  return { action: "approve_terminal", link, code: pending.user_code, say: approveSay(link, pending.user_code), wait_command: nextLine(wait, true) };
}

/** This terminal is not signed in: `rightnow login` starts a code the owner approves. */
export function signIn(): Human {
  return { action: "sign_in", link: DEVICE_PAGE, say: SIGN_IN_SAY, wait_command: nextLine(nextStep(["login"], null), true) };
}

/** A kit of `run` opens once it is paid on the run's page; an order (`order`) starts once its quote is paid there. */
export function pay(run: string, link: string = runPage(run), order = false): Human {
  return { action: "pay", run, link, say: (order ? orderPaySay : paySay)(link), wait_command: nextLine(runWait(run), true) };
}

/**
 * The run page an order's answer names (pay_url), when it is RightNow's own console page for that order, in the
 * person's default workspace or in a named one; else the CLI's own address for the run. Never a page off the site.
 */
export function orderPage(u: unknown, run: string): string {
  if (typeof u !== "string" || u.length > 300) return runPage(run);
  const m = /^https:\/\/www\.rightnowai\.co\/dashboard\/(?:[A-Za-z0-9_-]{1,64}\/)?optimizations\/([A-Za-z0-9_-]{6,64})$/.exec(u);
  return m !== null && m[1] === run && u.startsWith(`${SITE_ORIGIN}/`) ? u : runPage(run);
}
