import { isLoopback } from "../api/client.ts";
import { SIGN_IN_HINT } from "./codes.ts";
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
 * The one wait line while a step is the person's: `rightnow run <id> --wait --until done`. Every pay block names it as
 * its wait_command, and the wait in next beside it is the same line, wherever the block comes from (an order, a run
 * read or a wait, kit pull, deploy, update), as the run read names it.
 */
export const runUntilDone = (run: string): Next => nextStep(["run"], { name: "id", value: run }, { wait: true, until: "done" });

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
 * Whether `link` is a bare page to type `code` on: no query, no fragment, and the code nowhere in its path (with its dash
 * or without, in any case). Only such a page is shown with a code, so a page handed on never approves on one click.
 */
export function barePage(link: string, code: string): boolean {
  try {
    const u = new URL(link);
    if (u.search !== "" || u.hash !== "" || /[?#]/.test(u.href)) return false;
    const path = decodeURIComponent(u.pathname).toUpperCase();
    const c = code.toUpperCase();
    return !path.includes(c) && !path.includes(c.replaceAll("-", ""));
  } catch {
    return false;
  }
}

/**
 * The owner approves this terminal's code on the page the server named: then the same login call finishes it. The page
 * is checked here once more (auth/login.ts checked it on the way in), so no path hands an agent a page off the site.
 */
/** The sentence a person reads for a terminal's code. */
export const approveSay = (link: string, code: string): string => `Open ${link} and enter the code ${code}. Only the workspace owner can approve this terminal.`;

/** The sentence a person reads when this terminal is not signed in: the agent starts the sign-in next. */
export const SIGN_IN_SAY = "This terminal is not signed in. Your agent starts the sign-in next. A RightNow page opens in your browser, or you get a link and a code. The workspace owner allows it.";

/** The sentence a person reads when a RightNow page opened in this machine's own browser. */
export const BROWSER_SAY = "A RightNow page opened in your browser on this computer. Press Allow there to sign in this terminal. If no page opened, open the link on this computer. Only the workspace owner can allow it.";

/** The sentence a person reads for a kit to pay. */
export const paySay = (link: string): string => `Pay for the kit on its run page, ${link}. Your agent pulls it once the payment has cleared.`;

/** The sentence a person reads for an order RightNow quoted, which waits on its payment before the run starts. */
export const orderPaySay = (link: string): string => `Check the quote and pay on the run's page, ${link}. The run starts once the payment has cleared, and your agent follows it from there.`;

/**
 * The sentence a person reads for a code shown because the browser sign-in could not start: that first, then the code
 * as the way on, then the line (`retry`) that tries the browser again.
 */
export const fallbackSay = (link: string, code: string, retry: string): string =>
  `The browser sign-in could not start, so this terminal shows a code instead. ${approveSay(link, code)} To try the browser again later, run ${retry}.`;

/**
 * The owner approves this terminal's code. With `retry` (the line that tries the browser again), the code is a stated
 * fallback: the browser sign-in could not start, and the sentence says so.
 */
export function approveTerminal(pending: { api: string; verification_uri: string; user_code: string }, wait: Next, retry: string | null = null): Human {
  if (!shownToPerson(pending.verification_uri, pending.api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", tellPerson(null));
  }
  if (!barePage(pending.verification_uri, pending.user_code)) {
    throw new CliError("server", "The server's sign-in answer was not complete.", "network", `${SIGN_IN_HINT} ${tellPerson(null, "If it repeats")}`);
  }
  const link = pending.verification_uri;
  const say = retry === null ? approveSay(link, pending.user_code) : fallbackSay(link, pending.user_code, retry);
  return { action: "approve_terminal", link, code: pending.user_code, say, wait_command: nextLine(wait, true) };
}

/**
 * This terminal is not signed in: `rightnow login` starts a sign-in the owner approves. With `request`, the sign-in
 * starts as one that may order (`rightnow login --request`), so the owner approves once. With `workspace`, the sign-in
 * names the workspace it must be in.
 */
export function signIn(request = false, workspace?: string): Human {
  return { action: "sign_in", link: DEVICE_PAGE, say: SIGN_IN_SAY, wait_command: nextLine(nextStep(["login"], null, { request: request || undefined, workspace }), true) };
}

/** The commands that need a sign-in made with `rightnow login --request` (their summaries say so). */
export const REQUEST_COMMANDS: readonly string[] = ["catalog", "optimize", "withdraw", "stop"];

/** A workspace's slug, the only shape `--workspace` takes (remote.ts checks the same): any other value is never handed on. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/**
 * A sign-in error of a command that orders (REQUEST_COMMANDS): its next sign-in is one that may order, so the owner
 * approves once and the same call then goes through. The hint (its start and its wait), the human block and next all
 * name `login --request`, with the call's --workspace when it had one in a slug's shape (login would refuse any other).
 * Any other error, and a refused RIGHTNOW_TOKEN (its hint never names a sign-in here), stays as it is.
 */
export function forOrder(e: CliError, words: readonly string[], workspace?: string): CliError {
  const plain = "rightnow login --json";
  if (!REQUEST_COMMANDS.includes(words.join(" "))) return e;
  if ((e.code !== "signed_out" && e.code !== "token_expired") || !e.hint?.includes(plain)) return e;
  const pin = workspace !== undefined && SLUG.test(workspace) ? workspace : undefined;
  const login = pin === undefined ? "rightnow login --request" : `rightnow login --request --workspace ${pin}`;
  const again = new CliError(e.code, e.message, e.exit, e.hint.replaceAll(plain, `${login} --json`), {
    data: e.data,
    human: signIn(true, pin),
    next: [nextStep(["login"], null, { request: true, workspace: pin })],
  });
  return Object.assign(again, { person: `Run ${login}, then have the workspace owner approve it.` });
}

/**
 * A browser sign-in waits: the person presses Allow on the page that opened. The link is the console page (checked on
 * the way in), the wait is `login --json --wait 90`, and there is no code to type. Checked by shownToPerson like every
 * block: a link off the site is never handed to a person.
 */
export function approveInBrowser(link: string, api: string, wait: Next): Human {
  if (!shownToPerson(link, api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", tellPerson(null));
  }
  return { action: "approve_terminal", link, say: BROWSER_SAY, wait_command: nextLine(wait, true) };
}

/** A kit of `run` opens once it is paid on the run's page; an order (`order`) starts once its quote is paid there. */
export function pay(run: string, link: string = runPage(run), order = false): Human {
  return { action: "pay", run, link, say: (order ? orderPaySay : paySay)(link), wait_command: nextLine(runUntilDone(run), true) };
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
