import { isLoopback } from "../api/client.ts";
import { SIGN_IN_HINT } from "./codes.ts";
import { CliError, runPage, writeLast } from "./errors.ts";
import { LOCK_SAY_HEAD, nextLine, nextStep, type Human, type Next } from "./output.ts";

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
 * read or a wait, kit pull, deploy, update), as the run read names it. A wait given --timeout names it with the same
 * --timeout, in its next and in its block alike.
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
 * The owner authorizes this terminal's code on the page the server named: then the same login call finishes it. The
 * page is checked here once more (auth/login.ts checked it on the way in), so no path hands an agent a page off the site.
 */
/** The sentence a person reads for a terminal's code. */
export const approveSay = (link: string, code: string): string => `Open ${link}, enter the code ${code} and press Authorize. Only the workspace owner can authorize this terminal.`;

/** The sentence a person reads when this terminal is not signed in: the agent starts the sign-in next. */
export const SIGN_IN_SAY = "This terminal is not signed in. Your agent starts the sign-in next. A RightNow page opens in your browser, or you get a link and a code. The workspace owner authorizes it.";

/** The sentence a person reads when a RightNow page opened in this machine's own browser. */
export const BROWSER_SAY = "A RightNow page opened in your browser on this computer. Press Authorize there to sign in this terminal. If no page opened, open the link on this computer. Only the workspace owner can authorize it.";

/** The sentence a person reads for a kit to pay. */
export const paySay = (link: string): string => `Pay for the kit on its run page, ${link}. Your agent pulls it once the payment has cleared.`;

/**
 * The sentence a person reads for a paid kit that is shut (a lock other than clearing: a dispute, a refund still owed, a
 * payment that does not clear): it is paid, so no payment is asked again, and its payment is sorted out on its run page.
 */
export const lockSay = (link: string): string => `${LOCK_SAY_HEAD} until its payment is sorted out on its run page, ${link}. Your agent pulls it once it opens.`;

/** The sentence a person reads for a run that waits on its payment: the run starts after they pay. */
export const orderPaySay = (link: string): string => `Pay for the run on its page, ${link}. The run starts after you pay, and your agent follows it from there.`;

/** The sentence a person reads for a run the account's credit pays whole: no payment, one press of Start. */
export const startSay = (link: string): string => `Press Start on the run's page, ${link}. Your credit pays it. The run starts then, and your agent follows it from there.`;

/**
 * The sentence a person reads for a run RightNow starts on the Start page (2.6.17): the page comes filled in with what
 * was asked and checked, the person checks it and presses Start there, and the agent follows the run from then.
 */
export const startPageSay = (link: string): string => `Open the Start page, ${link}, check what it filled in, and press Start. It shows the most the run can cost and the terms. Your agent follows the run once it starts.`;

/** The sentence a person reads for a run that waits on funds in the workspace's balance before its price is set. */
export const fundsSay = (link: string): string =>
  `Only the workspace owner can add funds to the balance, in the console. The run's price then shows on its page, ${link}, and your agent follows it from there.`;

/**
 * The sentence a person reads for a code shown because the browser sign-in could not start: that first, then the code
 * as the way on, then the line (`retry`) that tries the browser again.
 */
export const fallbackSay = (link: string, code: string, retry: string): string =>
  `The browser sign-in could not start, so this terminal shows a code instead. ${approveSay(link, code)} To try the browser again later, run ${retry}.`;

/**
 * A sign-in page off RightNow's own site is never opened: the step is a current rightnow, then the sign-in again.
 */
export const OFF_SITE_STEP = "Nothing was shown. Open no page it names. Update rightnow with its installer, then sign in again.";

/**
 * The owner authorizes this terminal's code. With `retry` (the line that tries the browser again), the code is a stated
 * fallback: the browser sign-in could not start, and the sentence says so.
 */
export function approveTerminal(pending: { api: string; verification_uri: string; user_code: string }, wait: Next, retry: string | null = null): Human {
  if (!shownToPerson(pending.verification_uri, pending.api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", writeLast(OFF_SITE_STEP));
  }
  if (!barePage(pending.verification_uri, pending.user_code)) {
    throw new CliError("server", "The server's sign-in answer was not complete.", "network", writeLast(`${SIGN_IN_HINT} If it repeats, update rightnow with its installer.`));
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

/**
 * The commands that need a sign-in made with `rightnow login --request` (their summaries say so). stop needs none: it
 * reads and sends nothing, since a run is stopped on its run page only.
 */
export const REQUEST_COMMANDS: readonly string[] = ["catalog", "optimize", "withdraw"];

/** A workspace's slug, the only shape `--workspace` takes (remote.ts checks the same): any other value is never handed on. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/**
 * A sign-in error of a command that orders (REQUEST_COMMANDS): its next sign-in is one that may order, so the owner
 * approves once and the same call then goes through. The hint (its start and its wait), the human block and next all
 * name `login --request`, with the call's --workspace when it had one in a slug's shape (login would refuse any other).
 * A locked keychain (keychain_unread) names that sign-in in its hint only: it hands over no human block and no next, as
 * a sign-in here comes only once the person ended the old session in the console. Any other error, and a refused
 * RIGHTNOW_TOKEN (its hint never names a sign-in here), stays as it is.
 */
export function forOrder(e: CliError, words: readonly string[], workspace?: string): CliError {
  const plain = "rightnow login --json";
  if (!REQUEST_COMMANDS.includes(words.join(" "))) return e;
  if ((e.code !== "signed_out" && e.code !== "token_expired" && e.code !== "keychain_unread") || !e.hint?.includes(plain)) return e;
  const pin = workspace !== undefined && SLUG.test(workspace) ? workspace : undefined;
  const login = pin === undefined ? "rightnow login --request" : `rightnow login --request --workspace ${pin}`;
  const hint = e.hint.replaceAll(plain, `${login} --json`);
  if (e.code === "keychain_unread") return new CliError(e.code, e.message, e.exit, hint, e.data ? { data: e.data } : {});
  const again = new CliError(e.code, e.message, e.exit, hint, {
    data: e.data,
    human: signIn(true, pin),
    next: [nextStep(["login"], null, { request: true, workspace: pin })],
  });
  return Object.assign(again, { person: `Run ${login}, then have the workspace owner authorize it.` });
}

/**
 * A browser sign-in waits: the person presses Authorize on the page that opened. The link is the console page (checked on
 * the way in), the wait is `login --json --wait 90`, and there is no code to type. Checked by shownToPerson like every
 * block: a link off the site is never handed to a person.
 */
export function approveInBrowser(link: string, api: string, wait: Next): Human {
  if (!shownToPerson(link, api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", writeLast(OFF_SITE_STEP));
  }
  return { action: "approve_terminal", link, say: BROWSER_SAY, wait_command: nextLine(wait, true) };
}

/**
 * The owner's press a pay block asks for: a payment, Start (the account's credit pays the run whole), funds added first,
 * or the payment of a paid kit that is shut sorted out (a lock: never a payment asked again).
 */
export type OwnerPress = "pay" | "start" | "funds" | "sort";

/**
 * A kit of `run` opens once it is paid on the run's page; a run (`order`) starts once it is paid there, or, with the
 * press `start` (its step start_run: the account's credit pays it whole), once the owner presses Start there. With
 * `funds` (its step add_funds) the owner adds funds to the balance first, and the run's price then shows on its page.
 * `wait` is the one wait line the agent runs next: the wait for the end, with the --timeout of the wait that returned
 * the block.
 */
export function pay(run: string, link: string = runPage(run), order = false, press: OwnerPress = "pay", wait: Next = runUntilDone(run)): Human {
  const say = press === "sort" ? lockSay(link) : press === "funds" ? fundsSay(link) : order ? (press === "start" ? startSay : orderPaySay)(link) : paySay(link);
  return { action: "pay", run, link, say, wait_command: nextLine(wait, true) };
}

/**
 * The run page an order's answer names (pay_url), when it is RightNow's own console page for that order, in the
 * person's default workspace or in a named one; else the CLI's own address for the run. Never a page off the site. A
 * kit's page may end in the run page's own Kit tab (`?tab=kit#run-kit`, the one suffix taken), so Buy opens there.
 */
export function orderPage(u: unknown, run: string): string {
  if (typeof u !== "string" || u.length > 300) return runPage(run);
  const m = /^https:\/\/www\.rightnowai\.co\/dashboard\/(?:[A-Za-z0-9_-]{1,64}\/)?optimizations\/([A-Za-z0-9_-]{6,64})(?:\?tab=kit#run-kit)?$/.exec(u);
  return m !== null && m[1] === run && u.startsWith(`${SITE_ORIGIN}/`) ? u : runPage(run);
}
