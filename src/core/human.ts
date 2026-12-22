import { actionAdvice, isLoopback, mayHaveReached } from "../api/client.ts";
import { ERRORS, SIGN_IN_HINT, TRACE_REVIEW, retrySafe } from "./codes.ts";
import { checkedWorkspaceId } from "./read-workspace.ts";
import { CliError, runPage, writeLast } from "./errors.ts";
import { BEFORE_START, CHECK_KIT_HEAD, DASHBOARD_FUNDS, FUNDS_SAY_HEAD, KIT_SAY_HEAD, LOCK_SAY_HEAD, START_SAY_HEAD, nextLine, nextStep, type Human, type Next } from "./output.ts";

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
const OWNER_STEP = "Only the workspace owner can authorize this terminal.";

/** The sentence a person reads for a terminal's code. */
export const approveSay = (link: string, code: string): string => `Open ${link}, enter the code ${code} and press Authorize. ${OWNER_STEP}`;

/** The sentence a person reads when this terminal is not signed in: the agent starts the sign-in next. */
export const SIGN_IN_SAY = "This terminal is not signed in. Your agent starts the sign-in next. The workspace owner presses Authorize on the RightNow page. You may need to open a link or enter a code.";

/** The sentence a person reads when a RightNow page opened in this machine's own browser. */
export const BROWSER_SAY = "A RightNow page opened in your browser on this computer. Press Authorize there to sign in this terminal. If no page opened, open the link on this computer. " + OWNER_STEP;

/** The sentence a person reads for a kit to pay. */
export const paySay = (link: string): string => `${KIT_SAY_HEAD}, ${link}. Once the kit is ready, confirm where to download it with your agent.`;

/** A status check only. The lock does not establish how or when access can change. */
export const lockSay = (link: string): string => `${LOCK_SAY_HEAD} Do not pay again. Check access on the run page, ${link}.`;

/** The sentence a person reads for a run that waits on its payment: the run starts after they pay. */
export const orderPaySay = (link: string): string => `${BEFORE_START} Pay for the run on its page, ${link}. The run starts after you pay, and your agent follows it from there.`;

/** The sentence a person reads for a run the account's credit pays whole: no payment, one press of Start. */
export const startSay = (link: string): string => `${START_SAY_HEAD}, ${link}. Your credit pays it. The run starts then, and your agent follows it from there.`;

/**
 * An unregistered Start needs the original workspace and ID confirmed by the person who pressed it.
 */
// What to do comes first, with its link. What is good to know follows it.
export const startPageSay = (link: string, registered = false, revision?: string, kitIncluded = false): string =>
  "Review the settings, At most and the terms on the Start page. If you already pressed Start, skip this page. " +
  `Otherwise open ${link}` +
  (revision ? ` and select the exact commit ${revision}. Stop if it differs or is missing. ` : " . ") +
  "If everything matches, press Start once. " +
  (kitIncluded ? "The price includes the kit if the run produces one. " : "A kit, if the run produces one, is a second payment after the result. ") +
  BEFORE_START + " " + DASHBOARD_FUNDS + " " +
  (registered ? "Keep this link private. If no run ID comes back, confirm the workspace and run ID with your agent." :
    "Confirm the workspace and run ID with your agent.");

/** The sentence a person reads for a run that waits on funds in the workspace's balance before its price is set. */
export const fundsSay = (link: string): string =>
  `${FUNDS_SAY_HEAD} to the balance, in the console. The run's price then shows on its page, ${link}, and your agent follows it from there.`;

/**
 * The sentence a person reads for a code shown because the browser sign-in could not start: that first, then the code
 * as the way on, then the line (`retry`) that tries the browser again.
 */
export const fallbackSay = (link: string, code: string, retry: string): string =>
  `The browser sign-in could not start, so this terminal shows a code instead. ${approveSay(link, code)} To try the browser again later, run\n${retry}`;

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
  return signInStep(nextStep(["login"], null, { request: request || undefined, workspace }));
}

/** Keep the selected sign-in method, renewal and workspace together in every view. */
export function signInStep(step: Next): Human {
  const say = step.arguments.new === true
    ? "This sign-in expired. Start a new one only with your approval. The workspace owner presses Authorize on the RightNow page."
    : SIGN_IN_SAY;
  return { action: "sign_in", link: DEVICE_PAGE, say, wait_command: nextLine(step, true) };
}

/**
 * The commands that need a sign-in made with `rightnow login --request` (their summaries say so). stop needs none: it
 * reads and sends nothing, since a run is stopped on its run page only.
 */
export const REQUEST_COMMANDS: readonly string[] = ["optimize", "withdraw"];

/** A workspace's slug, the only shape `--workspace` takes (remote.ts checks the same): any other value is never handed on. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** Local log state, kept separate from both the response body and executable actions. */
export class LogSignOut extends CliError {
  constructor(error: CliError, readonly position: { id: string; next: string; line: string }) {
    super("signed_out", error.message, "auth", error.hint, { human: error.human, retry: false });
  }
}

/** A lost order response or failed status read leaves the outcome unconfirmed. */
function unconfirmedStart(e: CliError): CliError {
  const reason: Partial<Record<CliError["code"], string>> = {
    request_open_exists: "An open run could not be linked to this Start.",
    requests_open_limit: "This workspace has as many open runs as it can hold.",
    insufficient_scope: "This sign-in cannot read the status.",
    token_expired: "The sign-in expired. Ask the owner to renew access.",
    keychain_unread: "Unlock the keychain to access the original sign-in.",
    cli_outdated: "Update the CLI before checking the run.",
    not_yet: "The check could not confirm a run.",
  };
  const message = reason[e.code] ?? (e.exit === "refused" || e.exit === "payment" ? "The status check was refused." : e.message);
  const open = typeof e.data?.order_id === "string" ? "Open run " + e.data.order_id + ". " : "";
  return new CliError(e.code, message, e.exit,
    open + "A run may have started. Confirm the original workspace and run ID before continuing. Do not submit again or reopen Start.",
    { data: { ...e.data, start_unconfirmed: true } });
}

/** A person checks their own terminal. No local profile name belongs in an agent's next step. */
export function accessRecoveryWords(code: "other_workspace" | "workspace_unverified" | "token_expired" | "keychain_unread"): string {
  const first = code === "other_workspace" || code === "workspace_unverified"
    ? "Keep your current sign-in. If you use profiles, find the matching one in your own terminal. RIGHTNOW_TOKEN takes precedence.\nrightnow profile list\nIf the workspace is the right one, the profile can hold a wrong workspace ID. Save a new profile with the right one."
    : ERRORS[code].say;
  return [first, "Confirm the original workspace before continuing.", "rightnow whoami --json",
    "Confirm both the API ID and slug. Keep any run ID and log cursor. Do not submit again."].join("\n");
}

/**
 * A sign-in error of a command that orders (REQUEST_COMMANDS): its next sign-in is one that may order, so the owner
 * approves once and the same call then goes through. The hint (its start and its wait), the human block and next all
 * name `login --request`, with the call's --workspace when it had one in a slug's shape (login would refuse any other).
 * A locked keychain or expired access does not authorize a new sign-in.
 */
export function forOrder(e: CliError, words: readonly string[], workspace?: string, flags?: ReadonlyMap<string, string | true>, terminal = false): CliError {
  // Transport retries can reuse a trace's checked bytes. A second CLI or MCP invocation cannot.
  const trace = words[0] === "trace" && words[1] === "upload";
  if (trace &&
      (retrySafe(e.code) || e.code === "refused" || e.code === "cli_outdated")) {
    const wait = e.data?.retry_after_s;
    const delay = typeof wait === "number" ? `Wait ${wait} s. ` : "";
    const cause = e.data?.cause;
    const step = cause === "tls" || cause === "proxy" || cause === "redirect"
      ? "Stop and have your network administrator check the connection. Leave trust settings unchanged. "
      : e.code === "cli_outdated" ? "Check rightnow version --human on this copy before updating. " : "";
    return new CliError(e.code, e.message, e.exit, delay + step + TRACE_REVIEW, { data: e.data });
  }
  // Repeating an order command can change its body or sign-in and lose the original key's protection.
  if (words[0] === "optimize" && mayHaveReached(e, "/optimizations")) return unconfirmedStart(e);
  // No order endpoint is available on a checked browser review. In particular a signed-out
  // workspace read may only offer a plain, scoped sign-in, even before the fresh Check.
  const prepare = flags?.get("start-only");
  if (words[0] === "optimize" && (prepare === true || prepare === "true" || prepare === "1")) {
    return forOrder(e, ["check"], workspace, flags, terminal);
  }
  const wait = flags?.get("wait");
  // A generated Start wait and its optional workspace lookup only read status.
  const status = words[0] === "optimize" && (("startRead" in e && e.startRead === true) ||
    (flags?.has("check-sha256") && (wait === true || wait === "true" || wait === "1")));
  const observe = status || (words[0] === "runs" && flags?.has("workspace-id"));
  if (status && e.code !== "usage" && e.code !== "signed_out") return unconfirmedStart(e);
  if (words[0] === "optimize" && !e.data?.order_id) {
    const advice = actionAdvice(e);
    if (advice) return new CliError(e.code, e.message, e.exit,
      advice + " Confirm the workspace and review the original request before deciding whether to submit it again. Never resubmit automatically.",
      { data: e.data, retry: false });
  }
  if (observe && e.code === "insufficient_scope") return new CliError(e.code, "This sign-in cannot list runs.", e.exit,
    "Confirm the original workspace and run ID before continuing. Do not submit again.", { data: e.data });
  const pin = workspace !== undefined && SLUG.test(workspace) ? workspace : undefined;
  // A refused new submission may already suggest login. Keep its workspace, without adding
  // a sign-in step for a fixed token or treating a previous order as this request.
  const requestLogin = "rightnow login --request --json";
  if (pin && words[0] === "optimize" && e.code === "insufficient_scope" && !e.data?.order_id && e.hint?.includes(requestLogin)) {
    const login = nextStep(["login"], null, { request: true, workspace: pin });
    const step = e.next?.length === 1 ? e.next[0] : undefined;
    const here = step?.tool === "rightnow_login" && step.arguments.request === true;
    const next = here ? [login] : e.next;
    const named = new CliError(e.code, e.message, e.exit, e.hint.replaceAll(requestLogin, nextLine(login, true)), { next, data: e.data, human: e.human });
    if (!terminal) return named;
    // Keep sentence punctuation out of the copied workspace slug. A fixed token
    // gets no login action in the current shell, even when the account is known.
    const id = checkedWorkspaceId(flags?.get("workspace-id"));
    return Object.assign(named, { person: [
      here ? "Only with approval, have the owner authorize this sign-in."
        : "Leave this shell unchanged. Only with approval, use a separate terminal without RIGHTNOW_TOKEN.",
      nextLine(login),
      `Confirm workspace ${pin}${id ? " and ID " + id : ""}.`,
      nextLine(nextStep(["whoami"], null), true),
      "Review a fresh rightnow check before preparing a new run. Never replay the old submission.",
    ].join("\n") });
  }
  // A failed read does not justify asking the owner for permission to order.
  const lookup = ["catalog", "check", "runs", "run", "logs", "whoami"].includes(words.join(" "));
  const accessFailure = lookup || words[0] === "withdraw" || words[0] === "login" ||
    (words[0] === "optimize" && !e.data?.order_id);
  if (accessFailure &&
      (e.code === "other_workspace" || e.code === "workspace_unverified" || e.code === "token_expired" || e.code === "keychain_unread")) {
    return Object.assign(new CliError(e.code, e.message, e.exit, ERRORS[e.code].next, { data: e.data, retry: false }),
      { person: accessRecoveryWords(e.code) });
  }
  if (lookup && (e.code === "insufficient_scope" || e.code === "forbidden")) {
    const stop = "Check read access in the original workspace. Leave the current sign-in unchanged.";
    return Object.assign(new CliError(e.code, "Read access was denied.", e.exit, stop, { data: e.data }), { person: stop });
  }
  // Only a signed-out session gets the browser handoff. Keep the original workspace.
  const namedRead = !observe && lookup && pin !== undefined;
  if (lookup && (e.code !== "signed_out" || e.human?.action !== "sign_in")) return e;
  // A trace can use an ordinary sign-in. Never turn a fixed token refusal into a browser login.
  const traceLogin = trace && e.human?.action === "sign_in";
  const original = e.code === "signed_out" && (observe || lookup || traceLogin) ? checkedWorkspaceId(flags?.get("workspace-id")) : undefined;
  const read = observe || namedRead || original !== undefined;
  if (!read && !REQUEST_COMMANDS.includes(words.join(" "))) return e;
  const plain = "rightnow login --json";
  if ((e.code !== "signed_out" && e.code !== "token_expired" && e.code !== "keychain_unread") || !e.hint?.includes(plain)) return e;
  const login = "rightnow login" + (read ? "" : " --request") + (pin ? " --workspace " + pin : "");
  const hint = e.hint.replaceAll(plain, `${login} --json`);
  if (e.code === "keychain_unread") return new CliError(e.code, e.message, e.exit, hint, e.data ? { data: e.data } : {});
  // Login can check a slug but cannot enforce the original API ID. Leave that decision with the person.
  if (original) {
    const log = pin && words[0] === "logs" && e instanceof LogSignOut ? e.position : undefined;
    const keep = traceLogin ? "Keep the original run ID, --workspace-id, any --workspace and --trace-sha256. Review the full trace and get fresh approval. Never resend automatically."
      : status ? "Keep the original Start wait if you have one. Do not submit again or reopen Start."
      : words[0] === "check" ? "Keep the original model and revision. Ask before checking again. Do not submit an order."
      : words[0] === "runs" ? "Keep the original lookup. Ask before listing runs and confirm the exact run ID."
      : words[0] === "logs" ? "Keep the original run ID and log cursor." : "Keep the original run ID.";
    const check = `After sign-in, run rightnow whoami --json. Continue only if data.workspace.id is ${original}${pin ? " and data.workspace.slug is " + pin : ""}. ${keep}`;
    const named = pin ? `${pin} (API ID ${original})` : original;
    const person = traceLogin ? [
      "With approval, sign in to the original workspace.", nextLine(nextStep(["login"], null, { workspace: pin }), true),
      "Check the workspace after sign-in.", nextLine(nextStep(["whoami"], null), true),
      `Confirm ID ${original}${pin ? " and slug " + pin : ""}.`, keep,
    ].join("\n") : [
      // The command keeps both workspace checks, so the CLI compares the workspace itself. Only a Start is never repeated.
      `Sign in to workspace ${named} first:`, "  " + login,
      status || !["check", "runs", "run", "logs"].includes(words[0]!) ? keep : "Then run the same command again.",
    ].join("\n");
    return Object.assign(new CliError(e.code, e.message, e.exit, `Ask before signing in. ${hint} ${check}`, {
      data: { ...e.data, ...(log && { id: log.id, next: log.next }), requested_workspace: { id: original, ...(pin && { slug: pin }) } },
      human: { ...signIn(!read, pin), say: traceLogin ? person : `Sign in to workspace ${named}. ${SIGN_IN_SAY}${status ? " " + keep : ""}` },
    }), { person: log && terminal ? person + "\nOnly after confirming the same account and workspace, resume here.\n" + log.line : person });
  }
  const again = new CliError(e.code, e.message, e.exit, hint, {
    data: e.data,
    human: signIn(!read, pin),
    next: namedRead ? undefined : [nextStep(["login"], null, { request: observe ? undefined : true, workspace: pin })],
  });
  return Object.assign(again, { person: `Run ${login}, then have the workspace owner authorize it.` });
}

/**
 * A browser sign-in waits for Authorize on this computer, even if the owner must open the link manually.
 * Preserve the returned wait with its selected options. There is no code to type. Checked by shownToPerson like every
 * block: a link off the site is never handed to a person.
 */
export function approveInBrowser(link: string, api: string, wait: Next): Human {
  if (!shownToPerson(link, api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", writeLast(OFF_SITE_STEP));
  }
  const say = wait.arguments["no-browser"] === true
    ? "Open the link on this computer and press Authorize to sign in this terminal. " + OWNER_STEP
    : BROWSER_SAY;
  return { action: "approve_terminal", link, say, wait_command: nextLine(wait, true) };
}

/**
 * The owner's press a pay block asks for: a payment, Start (the account's credit pays the run whole), funds added first,
 * or a kit access check. A lock never asks for another payment.
 */
export type OwnerPress = "pay" | "start" | "funds" | "sort" | "check_kit";

/**
 * A kit of `run` opens once it is paid on the run's page; a run (`order`) starts once it is paid there, or, with the
 * press `start` (its step start_run: the account's credit pays it whole), once the owner presses Start there. With
 * `funds` (its step add_funds) the owner adds funds to the balance first, and the run's price then shows on its page.
 * `wait` is the one wait line the agent runs next: the wait for the end, with the --timeout of the wait that returned
 * the block.
 */
export function pay(run: string, link: string = runPage(run), order = false, press: OwnerPress = "pay", wait: Next = runUntilDone(run)): Human {
  const say = press === "check_kit" ? `${CHECK_KIT_HEAD}, ${link}. Confirm the current status before any purchase or download.`
    : press === "sort" ? lockSay(link) : press === "funds" ? fundsSay(link) : order ? (press === "start" ? startSay : orderPaySay)(link) : paySay(link);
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

/** A fallback run address is fine for viewing, but cannot create a payment instruction.
 * When both pages are supplied, keep the console workspace and run identical. */
export function suppliedOrderPage(raw: unknown, run: string, view?: unknown): string | undefined {
  if (typeof raw !== "string" || orderPage(raw, run) !== raw) return undefined;
  if (view == null) return raw;
  const base = (page: string) => page.replace(/\?tab=kit#run-kit$/, "");
  return typeof view === "string" && orderPage(view, run) === view && base(view) === base(raw) ? raw : undefined;
}
