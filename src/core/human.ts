import { actionAdvice, isLoopback, mayHaveReached } from "../api/client.ts";
import { browserHere } from "../auth/page-opens.ts";
import { ERRORS, SIGN_IN_ANEW, SIGN_IN_CODE, SIGN_IN_LINE, SIGN_IN_LINK } from "./codes.ts";
import { type KitLastStart, lastStartWords } from "./last-start.ts";
import { KIT_IN_PRICE, NO_KIT_BUILD, type KitPayment } from "./money.ts";
import { LENT_AT, LENT_CONNECT, LENT_ELSE, LENT_GET } from "./packages.ts";
import { checkedWorkspaceId } from "./read-workspace.ts";
import { typedSlug } from "./workspace-words.ts";
import { blockedHere, CliError, isBlockedHere, runPage, signedOut, writeLast } from "./errors.ts";
import { namesSeveral } from "../models/road.ts";
import { beforeStart, CHECK_KIT_HEAD, CODE_PRESSES, DASHBOARD_FUNDS, FUNDS_ELSEWHERE, fundsSayHead, KIT_SAY_HEAD, LOCK_SAY_HEAD, OWN_CHARGED, startSayHead, nextLine, nextStep, waitFor, type Human, type Next } from "./output.ts";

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

/** What an admin's sign-in does, in one text for `login` and `whoami`. Said only where the server named the role. */
export const ADMIN_MAY = "an admin: it reads this workspace's runs and downloads its paid kits";

/**
 * The owner authorizes this terminal's code on the page the server named: then the same login call finishes it. The
 * page is checked here once more (auth/login.ts checked it on the way in), so no path hands an agent a page off the site.
 */
const OWNER_STEP = "An owner of the workspace can authorize this terminal.";
/** Who opened it is not known here, and who can approve stands on the page, for the person who is signed in there. */
export const OTHER_OPENED = "Somebody opened the sign-in page but cannot approve it. An owner of the workspace can.";
/**
 * After a minute without an approval. Whoever may not approve it presses nothing, and the page does not end by itself, since
 * an owner can still press there. Nobody here knows who sees the page, so nothing is said of them.
 */
export const NOBODY_YET = "Nobody has approved this sign-in yet.";
export const NOBODY_YET_LINES = [`${NOBODY_YET} An owner of the workspace can.`, "Press Ctrl-C to stop."] as const;
export const NOBODY_AFTER_MS = 60_000;
/** The same for an agent's next look: in front of the words for its person, once. `since`: when the page or the code was made. */
export const stillNobody = <H extends { say: string }>(human: H, since: string | undefined, other = false, now = Date.now()): H => {
  const head = other ? OTHER_OPENED : now - Date.parse(since ?? "") >= NOBODY_AFTER_MS ? NOBODY_YET : null;
  return head === null ? human : { ...human, say: `${head} ${human.say}` };
};

/**
 * How long a sign-in page or code still works, from the time the server gave it: a person who comes back later knows why
 * it does not, and what to do.
 */
export function stillWorks(what: "code" | "link", expiresUtc: string, now = Date.now()): string {
  const minutes = Math.floor((Date.parse(expiresUtc) - now) / 60_000);
  if (Number.isNaN(minutes)) return "";
  return ` The ${what} works for ${minutes < 1 ? "less than a minute" : minutes === 1 ? "about 1 more minute" : `about ${minutes} more minutes`}. After that, ask your agent for a new one.`;
}

/** The sentence a person reads for a terminal's code. */
export const approveSay = (link: string, code: string, expiresUtc: string): string => `Open ${link}, enter the code ${code}, press ${CODE_PRESSES}. ${OWNER_STEP}${stillWorks("code", expiresUtc)}`;

/** The sentence a person reads when this terminal is not signed in: the agent starts the sign-in next, and only a computer where a page can open says so. */
export const signInSay = (step: Next, env: Record<string, string | undefined> = process.env): string =>
  "no-browser" in step.arguments ? SIGN_IN_LINK : "device" in step.arguments || browserHere(env) === null ? SIGN_IN_CODE : SIGN_IN_LINE;

/** A launcher can fail even after the page was issued. The link still works. */
export const BROWSER_SAY = "Still waiting. If no page opened, open the link on this computer. " + OWNER_STEP;

/**
 * What an agent does with a page or a code that still waits. An agent that starts the wait first shows its person nothing
 * for as long as it lasts, so the message comes first, and both stand in one turn: nobody has to say that they pressed.
 */
export const pendingStep = (h: Pick<Human, "say" | "link">): string =>
  `First write this to your person as a message, unless they have it from you: ${sayWithLink(h)}\nThen run next in the same turn. It waits for their press.`;

/** The sentence with its address in it, for an answer that has to stand on its own. */
export const sayWithLink = (h: Pick<Human, "say" | "link">): string => `${h.say}${h.link && !h.say.includes(h.link) ? ` ${h.link}` : ""}`;

/**
 * The same for a code, or a link that no page opened for. Many hosts show a message only once the turn has ended, so a
 * wait in that turn holds back the very code it waits for. The line for after the press stands in data.resume.
 */
export const unseenStep = (h: Pick<Human, "say" | "link">): string =>
  `Write this to your person now and end your turn: ${unseenSay(h)}\n${ONCE_PRESSED}`;
/** Nobody waits for the press meanwhile, so the message itself asks for a word afterwards. */
export const unseenSay = (h: Pick<Human, "say" | "link">): string => `${sayWithLink(h)} Tell me here once you pressed it.`;
export const ONCE_PRESSED = "When they say that they pressed Authorize, run data.resume.";

/** The sentence a person reads for a kit to pay. */
export const paySay = (link: string): string => `${KIT_SAY_HEAD}, ${link}. Once the kit is ready, confirm where to download it with your agent.`;

/** A status check only. The lock does not establish how or when access can change. */
export const lockSay = (link: string): string => `${LOCK_SAY_HEAD} Do not pay again. Check access on the run page, ${link}.`;

/** The sentence a person reads for a run that waits on its payment: the run starts after they pay. `theirs`: it is on their own GPUs. */
export const orderPaySay = (link: string, theirs = false): string => `${beforeStart(theirs)} Pay for the run on its page, ${link}. The run starts after you pay, and your agent follows it from there.`;

/** The sentence a person reads for a run that the account's balance pays whole: no payment, one press of Start. */
export const startSay = (link: string, theirs = false): string => `${startSayHead(theirs)}, ${link}. Your balance pays it. The run starts then, and your agent follows it from there.`;

/** Before Start of a run on the person's own GPUs: what has to lie on that computer, and what the run fetches to it by itself. */
export const MODEL_THERE = "Before you press Start, the model has to be on the computer with these GPUs.";
export const TEST_DATA = "The run also downloads a few GB of test data to your machine.";
/** Where the line that lends the computer names the model: nobody types a second one. */
export const FETCHES_MODEL = "The yes there also downloads the model's missing files from Hugging Face.";
/** The line starts Hugging Face's command from the Python that the lending lays on that computer: before that, a fresh server has none. */
const GETS_MODEL = "Once that computer shows its code, run this line in another terminal there to get the model.";
const MODELS_THERE = "Before you press Start, the models have to be on the computer with these GPUs.";
export const lendFirst = (connect: string): string => `On the computer with these GPUs, run ${connect} and leave it open.`;
declare const OWN_ROAD_LEFT_OUT: true | undefined;
const installToLend = (connect: string): string => typeof OWN_ROAD_LEFT_OUT === "undefined" && connect === "rightnow connect" ? `run ${LENT_CONNECT}.`
  : `run ${LENT_GET} there first, then ${connect.replace(/^rightnow(?= )/, LENT_AT)}. ${LENT_ELSE}`;
export const GETS_MODELS = "Once that computer shows its code, run each line in another terminal there to get the models.";
const commands = (lines: string): string => "\n\n   ```sh\n   " + lines.replaceAll("\n", "\n   ") + "\n   ```\n";
/**
 * The same message as an agent writes it on: its chat reads markdown, and an agent that is careful with it puts a backslash
 * before a star or an underscore. A line that was copied from there then names no folder. So every line to type stands in code
 * marks here, and the long one in a block of its own. A terminal gets the plain one.
 */
export const typedInCode = (say: string): string => say
  .replace(/ run (rightnow [^`\n]*?) and leave it open\./, " run `$1` and leave it open.")
  .replace(`run ${LENT_GET} there first, then `, `run \`${LENT_GET}\` there first, then `)
  .replace(`run ${LENT_CONNECT}.`, `run \`${LENT_CONNECT}\`.`)
  .replace(new RegExp(`, then (${LENT_AT} [^\`\\n]*?)\\. ${LENT_ELSE}`), `, then \`$1\`. ${LENT_ELSE}`)
  .replace(new RegExp(`${GETS_MODEL} (.+)$`, "m"), (_, line: string) => GETS_MODEL + commands(line))
  .replace(new RegExp(`${GETS_MODELS}\\n([\\s\\S]+?)(?=\\n\\d+\\. |$)`), (_, lines: string) => GETS_MODELS + commands(lines));
/** Before anybody presses: what a test can do to the person's own computer, in the words of the question before the lend. */
const SAVE_FIRST = "Before you press Start, save your work on that computer: a test can freeze its screen, reset every GPU there or restart it.";
const COME_BACK = "Once you have pressed Start, come back here and write: pressed. This agent cannot look by itself.";
/** What the bill of a run can hold, each part by its name, as the Start page lists them. No amount: the page has it. `fixed`: whether this run has a fixed part, by RightNow's own word. */
const BILL = (fixed: boolean | null): string => `You pay for our agent's work${fixed === false ? " and rented GPUs, if any." : fixed ? ", a fixed part and rented GPUs, if any." : ", rented GPUs and a fixed part, if any."}`;
export const ownBill = (fixed: boolean | null): string => `You never pay more than At most. It covers our agent's work${fixed === false ? "" : ", a fixed part"} and rented GPUs, if any. What is not used goes back to your balance, not your card. If the run ends without a gain before our first version is ready for your machine to download, all of it goes back. After that you pay for what was used, even if no version wins, unless the fault was ours.`;
/**
 * What a person hears before Start, in four short points: what to look at, the page, one press, the money with the kit.
 * `notice` names what the link leaves out. `connect`: the run is on their own GPUs, so the command that lends that computer
 * comes first, because the page asks which computer it is. `get`: the line that gets the model onto it, which a run there waits
 * for. `fewer`: what to add to it on a computer with more GPUs than the run takes. Everything else is for the agent, in `aboutStart`.
 */
export const startPageSay = (link: string, registered = false, revision?: string, kit?: KitPayment, notice = "", connect: string | null = null, get: string | null = null, fewer = "", /** Nothing reads this page back and the agent has tools alone: the person has to come back. */ back = false, /** Whether this run has a fixed part. Null: nobody said. */ fixed: boolean | null = null, machineCode?: string, /** The finished kit starts for the last time on their own GPU: said right before the link. */ last?: KitLastStart, agentLends = false): string => [
  ...(machineCode ? [`Choose "Your GPUs" and match this computer’s code ${machineCode}.`] : connect === null ? [] :
    agentLends ? [`Your agent asks you before it lends this computer. Choose "Your GPUs" and match this computer's code on Start. If you mean another computer, tell your agent. It gives you the line for that one. ${fewer}`.trim()] :
    [`${lendFirst(connect)} It shows a code, and the Start page asks for that computer. If one is lent already, only choose it there. ${fewer && `${fewer} `}If rightnow is not on it, ${installToLend(connect)}`]),
  // What happens on that computer is one point. A line to type ends its own.
  ...(get === null ? [] : [connect?.includes(" --fetch-model ") ? `${FETCHES_MODEL} ${TEST_DATA} ${SAVE_FIRST}` : get.includes("\n") ? `${MODELS_THERE} ${TEST_DATA} ${GETS_MODELS}\n${get}` : `${MODEL_THERE} ${TEST_DATA} ${GETS_MODEL} ${get}`]),
  ...(!connect && !get || connect?.includes(" --fetch-model ") ? [] : [SAVE_FIRST]),
  "Review the settings, At most and the terms" +
    (revision ? `, then select the exact commit ${revision} or stop.` : " on the Start page.") + (notice ? " " + notice : ""),
  ...(last ? [lastStartWords(last).says] : []),
  `If you already pressed Start, skip this page. Otherwise open ${registered ? "this private link: " : ""}${link}`,
  "If everything matches, press Start once. If a card payment follows, check the amount and pay there. Once it is paid, the run starts by itself: do not press Start again.",
  // A page that is shown again names no computer to lend, and still the line that gets the model there: each is of their own GPUs alone.
  (connect === null && get === null ? `${BILL(fixed)} What is not charged goes back to your balance, not your card, and all of it if RightNow cannot run this model. A run that finds no gain can still be charged.`
    : ownBill(fixed))
    + (kit === "none" ? ` ${NO_KIT_BUILD}` : kit === "included" ? ` ${KIT_IN_PRICE}` : kit ? " A kit, if the run makes one, is a second payment after the result." : ""),
  ...(back ? [COME_BACK] : []),
].map((point, i) => `${i + 1}. ${point}`).join("\n");

export const NO_RETURN = "No automatic return. Confirm the original workspace and exact run ID after Start.";
export const FIND_AFTER_START = "After Start, if they allow it, find the run and tell them its ID.";
/** The same for a run on the person's own GPUs, with the two commands that find it and follow it. */
export const FIND_PRESS = "RightNow cannot tell this terminal of that press. After Start, rightnow runs shows the run, and rightnow run ID --wait follows it.";
/** The agent gets the same time as its person. A page without a registration names no run by itself. */
export const aboutStart = (registered: boolean, get: string | null = null, fetches = false, limit = "", already = false, theirs = get !== null, local?: { line: string; fewer: string }): string[] => [
  ...(get === null ? []
    : already ? ["Have them choose the lent computer on the Start page. Ask before fetching any missing model files there."]
    : fetches ? [`Tell them before they press Start: ${FETCHES_MODEL}`, "If you work on that computer, you run the line that lends it there yourself, only after their yes to its whole question. Say that beside the page."]
    : get.includes("\n") ? ["Tell them every model must be on the GPU computer before Start. The message has one line per model.", "If you work there, run the lending and download lines only after a separate yes to each. Say so beside the page."]
    : [`Tell them the model has to be on the computer with these GPUs before they press Start. ${GETS_MODEL} ${get}`, "If you work on that computer, you run both lines there, the one that lends it and this one, each only after their yes. Say that beside the page."]),
  ...(local ? [`If rightnow prepare asked for this lend, show its card and whole question word for word. Only after their yes run data.if_yes, then data.resume to get the code. Otherwise get the question here with ${local.line} --json and follow its answer. If they mean another computer, give them that line to run there. If rightnow is not on it, ${installToLend(local.line)} ${local.fewer}`.trim()] : []),
  // A model in a folder has no line that gets it there. The one that lends the computer names the folder.
  ...(theirs && get === null ? ["If you work on that computer, you run the line that lends it there yourself, only after their yes to its whole question. Say that beside the page."] : []),
  // Its own reckoning made "13 or more" of "at most 12 hours", and a careful person lends once more for nothing.
  ...(!theirs ? [] : ["The Start page itself says if their computer is lent for too few hours. Never reckon them."]),
  // The own GPU deadline and charge rule stand in the message, which the agent hands on whole.
  ...(limit && !theirs ? [limit] : []),
  theirs ? beforeStart(true).replace(`${OWN_CHARGED} `, "") : beforeStart(false),
  "Money that goes back to the balance can have a last day. The run's page names it.",
  // The full payment warning is already in the invitation. Keep the longer own GPU answer short.
  theirs ? FUNDS_ELSEWHERE : DASHBOARD_FUNDS,
  ...(registered ? ["Keep the link private."] : [NO_RETURN]),
  FIND_AFTER_START,
];

/** The sentence a person reads for a run that waits on funds in the workspace's balance before its price is set. */
export const fundsSay = (link: string, theirs = false): string =>
  `${fundsSayHead(theirs)} to the balance, in the console. The run's price then shows on its page, ${link}, and your agent follows it from there.`;

/**
 * The sentence a person reads for a code shown because the browser sign-in could not start: that first, then the code
 * as the way on, then the line (`retry`) that tries the browser again.
 */
export const fallbackSay = (link: string, code: string, expiresUtc: string, retry: string): string =>
  `The browser sign-in could not start, so this terminal shows a code instead. ${approveSay(link, code, expiresUtc)} To try the browser again later, run\n${retry}`;

/**
 * A sign-in page off RightNow's own site is never opened: the step is a current rightnow, then the sign-in again.
 */
export const OFF_SITE_STEP = "Nothing was shown. Open no page it names. Update rightnow with its installer, then sign in again.";

/**
 * The owner authorizes this terminal's code. With `retry` (the line that tries the browser again), the code is a stated
 * fallback: the browser sign-in could not start, and the sentence says so.
 */
export function approveTerminal(pending: { api: string; verification_uri: string; user_code: string; expires_utc: string }, wait: Next, retry: string | null = null): Human {
  if (!shownToPerson(pending.verification_uri, pending.api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", writeLast(OFF_SITE_STEP));
  }
  if (!barePage(pending.verification_uri, pending.user_code)) {
    throw new CliError("server", "The server's sign-in answer was not complete.", "network", writeLast(`${SIGN_IN_ANEW} If it repeats, update rightnow with its installer.`));
  }
  const link = pending.verification_uri;
  const say = retry === null ? approveSay(link, pending.user_code, pending.expires_utc) : fallbackSay(link, pending.user_code, pending.expires_utc, retry);
  return { action: "approve_terminal", link, code: pending.user_code, say, ...waitFor(wait) };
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
  // No link here: the page or the code exists only once the sign-in has begun, and that answer brings it.
  return { action: "sign_in", say: signInSay(step), wait_command: nextLine(step, true) };
}

/**
 * The commands that need a sign-in made with `rightnow login --request` (their summaries say so). stop needs none: it
 * reads and sends nothing, since a run is stopped on its run page only.
 */
export const REQUEST_COMMANDS: readonly string[] = ["withdraw"];

/** A workspace's slug, the only shape `--workspace` takes (remote.ts checks the same): any other value is never handed on. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** Local log state, kept separate from both the response body and executable actions. */
export class LogSignOut extends CliError {
  constructor(error: CliError, readonly position: { id: string; next: string; line: string }) {
    super("signed_out", error.message, "auth", error.hint, { human: error.human, retry: false });
  }
}

/** The start of every text about an answer that was lost. */
const LOST = "A run may have started.";

/**
 * A Start whose answer was lost: the one read that lists the workspace's runs, and what to know this run by. Words only.
 * No next step and no human block comes with them, so nothing runs by itself and no rule of a Start changes.
 */
export function lostStart(scope: { workspace?: unknown; "workspace-id"?: unknown } = {}): { hint: string; person: string } {
  const { workspace } = scope;
  const look = nextStep(["runs"], null, { workspace: typeof workspace === "string" && SLUG.test(workspace) ? workspace : undefined,
    "workspace-id": checkedWorkspaceId(scope["workspace-id"]) });
  return {
    hint: `${LOST} Confirm the original workspace and run ID before continuing. Do not submit again or reopen Start. ` +
      `To find it, ask: "May I list this workspace's runs?" With a yes: \`${nextLine(look, true)}\`. ` +
      "Look for this model, these GPUs and the hour of this order. None or more than one: ask the person for its ID. Nobody starts it again before that, here or on the page. The console lists it too.",
    person: [`${LOST} Do not submit again.`, "Nobody starts it again, here or on the page, before you have looked for it.",
      "Confirm the original workspace and run ID in your runs. Look for this model,", "these GPUs and the hour of this order:",
      nextLine(look), "The console lists it too."].join("\n"),
  };
}

/** A lost order response or failed status read leaves the outcome unconfirmed. */
function unconfirmedStart(e: CliError, scope: Parameters<typeof lostStart>[0]): CliError {
  const reason: Partial<Record<CliError["code"], string>> = {
    request_open_exists: "An open run could not be linked to this Start.",
    requests_open_limit: "This workspace has as many open runs as it can hold.",
    insufficient_scope: "This sign-in cannot read the status.",
    token_expired: "The sign-in expired. Ask the owner to renew access.",
    keychain_unread: ERRORS.keychain_unread.meaning,
    cli_outdated: "Update the CLI before checking the run.",
    not_yet: "The check could not confirm a run.",
  };
  const message = reason[e.code] ?? (e.exit === "refused" || e.exit === "payment" ? "The status check was refused." : e.message);
  if ("openedStart" in e && typeof e.openedStart === "string") {
    const hint = "Keep waiting on the original Start page for the result. Do not submit again.";
    return new CliError(e.code, message, e.exit, hint, { retry: false, data: { ...e.data, start_unconfirmed: true, opened_at: e.openedStart } });
  }
  const open = typeof e.data?.order_id === "string" ? "Open run " + e.data.order_id + ". " : "";
  const lost = lostStart(scope);
  return Object.assign(new CliError(e.code, message, e.exit, open + lost.hint, { data: { ...e.data, start_unconfirmed: true } }),
    { person: open + lost.person });
}

/** A person checks their own terminal. No local profile name belongs in an agent's next step. */
export function accessRecoveryWords(code: "other_workspace" | "workspace_unverified" | "token_expired"): string {
  const first = code === "other_workspace" || code === "workspace_unverified"
    ? "Keep your current sign-in. If you use profiles, find the matching one in your own terminal. RIGHTNOW_TOKEN takes precedence.\nrightnow profile list\nIf the workspace is the right one, the profile can hold a wrong workspace ID. Save a new profile with the right one."
    : ERRORS[code].say;
  return [first, "Confirm the original workspace before continuing.", "rightnow whoami --json",
    "Confirm both the API ID and slug. Keep any run ID and log cursor. Do not submit again."].join("\n");
}

/** What this computer knows of the sign-in a command used, with no request: its workspace's name, and whether RIGHTNOW_TOKEN stood in for it. */
export interface SignInHere { workspace?: string; token?: boolean }

/** What each command wanted to read when RightNow said no. */
const REFUSED_READ: Readonly<Record<string, string>> = {
  check: "check a model", catalog: "read the list of GPUs", runs: "list runs", run: "read this run", logs: "read this run's log", whoami: "say which workspace it is in",
};

/** A workspace's name goes on the screen in quotes, so one that could end them, or that moves the cursor, is not shown. */
const NAME_SHOWN = /^[^"\p{C}\p{Zl}\p{Zp}]{1,60}$/u;

/**
 * Who can change a refused read, and the one line to go on with. A sign-in keeps the rights it was approved with, and
 * only an owner approves one (contracts/cli-api.md), so a new one of theirs is the way. An admin's sign-in needs none:
 * it does what an admin may do, and the rest is an owner's.
 */
function refusedWords(code: string, command: string, here: SignInHere): string {
  const of = here.workspace !== undefined && NAME_SHOWN.test(here.workspace) ? `the workspace "${here.workspace}"` : "the workspace";
  if (code === "owner_only") return `You are signed in as an admin, and this is for an owner of ${of}. Ask one of them to run it. You can read the runs:\nrightnow runs`;
  if (here.token) return "This terminal uses the key in RIGHTNOW_TOKEN, and an owner of its workspace decides what it may do. Ask one of them for another key, or use a terminal without it."
    + (command === "whoami" ? "" : " See whose key it is:\nrightnow whoami");
  return `An owner of ${of} can change that with a new sign-in on this computer:\nrightnow login --new`;
}

/** A read that RightNow refused: what was refused, then who can change it. An agent leaves the sign-in alone and tells the person. */
function readRefused(e: CliError, command: string, here: SignInHere): CliError {
  const message = `This sign-in may not ${REFUSED_READ[command] ?? "read this"}.`;
  const hint = e.code === "owner_only" ? e.hint ?? ERRORS.owner_only.next
    : "Stop. An owner of the workspace can change what this sign-in may read. Check the original workspace with rightnow whoami --json. Leave the current sign-in unchanged.";
  return Object.assign(new CliError(e.code, message, e.exit, hint, { data: e.data }), { person: (e.data?.profile_selected === true && (e as CliError & { person?: string }).person) || refusedWords(e.code, command, here) });
}

/**
 * Keep the workspace in the hint, the human block and next. Only terminal withdrawal asks for extra access.
 * A locked keychain or expired access does not authorize a new sign-in.
 */
export function forOrder(e: CliError, ...at: ForOrder): CliError {
  // Who is no owner hands a message on. The owner keeps the sign-in that the same refusal names.
  const message = e.data?.for_owner;
  if (typeof message !== "string") return ordersNext(e, ...at);
  if (e.code === "owner_only") return e;
  const own = ordersNext(e, ...at);
  return Object.assign(own, {
    hint: `${own.hint ?? ERRORS[own.code].next} They are no owner of the workspace? Give them data.for_owner to forward.`,
    person: `${(own as CliError & { person?: string }).person ?? own.hint ?? ERRORS[own.code].say}\nNot an owner of the workspace? Forward this to one:\n${message}`,
  });
}

type ForOrder = [words: readonly string[], workspace?: string, flags?: ReadonlyMap<string, string | true>, terminal?: boolean, here?: SignInHere];
function ordersNext(e: CliError, ...[words, workspace, flags, terminal = false, here = {}]: ForOrder): CliError {
  // The watch of a Start page has said its error in full, with the run or the same read beside it (watch-press.ts).
  if ("watched" in e) return e;
  // A personal saved read already names the recovery for its original profile.
  if (words[0] === "run" && flags?.has("resume") && e.title && "person" in e && e.person === "") return e;
  // Repeating an order command can change its body or sign-in and lose the original key's protection.
  // An answer that came back whole and names no run is lost as well (remote.ts readOrder).
  const scope = { workspace, "workspace-id": flags?.get("workspace-id") };
  if (words[0] === "optimize" && (mayHaveReached(e, "/optimizations") || (e.code === "server" && e.data?.start_unconfirmed === true))) return unconfirmedStart(e, scope);
  // No order endpoint is available on a checked browser review. In particular a signed-out
  // workspace read may only offer a plain, scoped sign-in, even before the fresh Check.
  const prepare = flags?.get("start-only");
  // An order of several models only opens its page too, so its own next steps stay.
  if (words[0] === "optimize" && (prepare === true || prepare === "true" || prepare === "1" || namesSeveral(flags))) {
    return ordersNext(e, ["check"], workspace, flags, terminal, here);
  }
  const wait = flags?.get("wait");
  // A generated Start wait and its optional workspace lookup only read status.
  const waitOnly = words[0] === "optimize" && flags?.has("check-sha256") && (wait === true || wait === "true" || wait === "1");
  const status = waitOnly || (words[0] === "optimize" && "startRead" in e && e.startRead === true);
  const observe = status || (words[0] === "runs" && flags?.has("workspace-id"));
  if (status && e.code !== "usage" && e.code !== "signed_out") {
    const unconfirmed = unconfirmedStart(e, scope);
    if (!waitOnly || !isBlockedHere(e)) return unconfirmed;
    // A generated wait only reads, so the same line may run again outside a closed space. The rest of the warning stays.
    return Object.assign(new CliError(e.code, e.message, e.exit, `${e.hint} ${unconfirmed.hint}`, { retry: false, data: unconfirmed.data }),
      { person: `${e.hint}\n${(unconfirmed as CliError & { person: string }).person}` });
  }
  if (isBlockedHere(e)) return e;
  if (e.code === "keychain_unread") {
    const locked = blockedHere(e.code);
    return new CliError(e.code, locked.message, e.exit, locked.hint, { retry: false, data: { ...e.data, ...locked.data } });
  }
  if (words[0] === "optimize" && !e.data?.order_id) {
    // A no that this command gave itself, before anything was sent: it holds its own step, and no other version changes it.
    const advice = e.code === "refused" && e.data?.sent === false ? undefined : actionAdvice(e);
    if (advice) return new CliError(e.code, e.message, e.exit,
      advice + " Confirm the workspace and review the original request before deciding whether to submit it again. Never resubmit automatically.",
      { data: e.data, retry: false });
  }
  if (observe && e.code === "insufficient_scope") return Object.assign(new CliError(e.code, "This sign-in cannot list runs.", e.exit,
    "Confirm the original workspace and run ID before continuing. Do not submit again.", { data: e.data }),
  status ? {} : { person: refusedWords(e.code, "runs", here) });
  const pin = workspace !== undefined && SLUG.test(workspace) ? workspace : undefined;
  // A refused new submission may already suggest login. Keep its workspace, without adding
  // a sign-in step for a fixed token or treating a previous order as this request.
  const requestLogin = "rightnow login --new --json";
  if (pin && words[0] === "optimize" && e.code === "insufficient_scope" && !e.data?.order_id && e.hint?.includes(requestLogin)) {
    const login = nextStep(["login"], null, { new: true, workspace: pin });
    const step = e.next?.length === 1 ? e.next[0] : undefined;
    const here = step?.tool === "rightnow_login" && step.arguments.new === true;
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
      `Confirm ${typedSlug(pin) ? `workspace ${pin}${id ? " and ID " + id : ""}` : id ? "workspace ID " + id : "your workspace"}.`,
      nextLine(nextStep(["whoami"], null), true),
      "Review a fresh rightnow check before preparing a new run. A person orders on the Start page. Never replay the old submission.",
    ].join("\n") });
  }
  // A failed read does not justify asking the owner for permission to order.
  const lookup = ["catalog", "check", "runs", "run", "logs", "whoami"].includes(words.join(" "));
  const accessFailure = lookup || words[0] === "withdraw" || words[0] === "login" ||
    (words[0] === "optimize" && !e.data?.order_id);
  if (accessFailure &&
      (e.code === "other_workspace" || e.code === "workspace_unverified" || e.code === "token_expired")) {
    return Object.assign(new CliError(e.code, e.message, e.exit, ERRORS[e.code].next, { data: e.data, retry: false }),
      { person: accessRecoveryWords(e.code) });
  }
  if (lookup && (e.code === "insufficient_scope" || e.code === "forbidden" || e.code === "owner_only")) {
    return readRefused(e, words[0]!, here);
  }
  // Only a signed-out session gets the browser handoff. Keep the original workspace.
  const namedRead = !observe && lookup && pin !== undefined;
  if (lookup && (e.code !== "signed_out" || e.human?.action !== "sign_in")) return e;
  const original = e.code === "signed_out" && (observe || lookup) ? checkedWorkspaceId(flags?.get("workspace-id")) : undefined;
  const read = observe || namedRead || original !== undefined || words[0] === "optimize";
  if (!read && !REQUEST_COMMANDS.includes(words.join(" "))) {
    // A lookup only reads, so the sign-in that its hint names is its next step.
    return lookup && !e.next ? Object.assign(e, { next: [nextStep(["login"], null)] }) : e;
  }
  const plain = "rightnow login --json";
  if ((e.code !== "signed_out" && e.code !== "token_expired") || !e.hint?.includes(plain)) return e;
  const login = "rightnow login" + (read ? "" : " --request") + (pin ? " --workspace " + pin : "");
  const hint = e.hint.replaceAll(plain, `${login} --json`);
  // Login can check a slug but cannot enforce the original API ID. Leave that decision with the person.
  if (original) {
    const log = words[0] === "logs" && e instanceof LogSignOut ? e.position : undefined;
    const keep = status ? "Keep the original Start wait if you have one. Do not submit again or reopen Start."
      : words[0] === "check" ? "Keep the original model and revision. Ask before checking again. Do not submit an order."
      : words[0] === "runs" ? "Keep the original lookup. Ask before listing runs and confirm the exact run ID."
      : words[0] === "logs" ? "Keep the original run ID and log cursor." : "Keep the original run ID.";
    const check = `After sign-in, continue only if data.workspace.id in its answer is ${original}. ${keep}`;
    const named = typedSlug(pin) ? `${pin} (API ID ${original})` : original;
    const person = [
      // The command keeps both workspace checks, so the CLI compares the workspace itself. Only a Start is never repeated.
      `Sign in to workspace ${named} first:`, "  " + login,
      status || !["check", "runs", "run", "logs"].includes(words[0]!) ? keep : "Then run the same command again.",
    ].join("\n");
    const asked = signIn(!read, pin);
    return computerFirst(Object.assign(new CliError(e.code, e.message, e.exit, `${hint} ${check}`, {
      data: { ...e.data, ...(log && { id: log.id, next: log.next }), requested_workspace: { id: original, ...(pin && { slug: pin }) } },
      human: { ...asked, say: `Sign in to workspace ${named}. ${asked.say}${status ? " " + keep : ""}` },
    }), { person: log && terminal ? person + "\nOnly after confirming the same account and workspace, resume here.\n" + log.line : person }));
  }
  const again = new CliError(e.code, e.message, e.exit, hint, {
    data: e.data,
    human: signIn(!read, pin),
    next: namedRead ? undefined : [nextStep(["login"], null, { request: read ? undefined : true, workspace: pin })],
  });
  return computerFirst(signedOut(again, e, login));
}

/** The check's own no for this very computer (data.this_computer) stands before the way to sign in: at a terminal, and in what an agent shows. */
function computerFirst<E extends CliError & { person?: unknown }>(e: E): E {
  const no = (e.data?.this_computer as { says?: unknown } | undefined)?.says, way = /^(Not signed in\.) (Run: .+)$/.exec(e.title ?? "");
  return typeof no !== "string" || !no || !e.human ? e : Object.assign(e, { ...(way && { title: way[1] }),
    person: [no, way?.[2], e.person].filter(Boolean).join("\n"), human: { ...e.human, say: `${no} ${e.human.say}` } });
}

/**
 * A browser sign-in waits for Authorize on this computer, even if the owner must open the link manually.
 * Preserve the returned wait with its selected options. There is no code to type. Checked by shownToPerson like every
 * block: a link off the site is never handed to a person.
 */
export function approveInBrowser(link: string, api: string, wait: Next, expiresUtc: string): Human {
  if (!shownToPerson(link, api)) {
    throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", writeLast(OFF_SITE_STEP));
  }
  const say = (wait.arguments["no-browser"] === true
    ? "Open the link on this computer and press Authorize to sign in this terminal. " + OWNER_STEP
    : BROWSER_SAY) + stillWorks("link", expiresUtc);
  return { action: "approve_terminal", link, say, ...waitFor(wait) };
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
 * the block. `theirs`: the run is on the person's own GPUs, where another rule says when it is charged.
 */
export function pay(run: string, link: string = runPage(run), order = false, press: OwnerPress = "pay", wait: Next = runUntilDone(run), theirs = false): Human {
  const say = press === "check_kit" ? `${CHECK_KIT_HEAD}, ${link}. Confirm the current status before any purchase or download.`
    : press === "sort" ? lockSay(link) : press === "funds" ? fundsSay(link, theirs) : order ? (press === "start" ? startSay : orderPaySay)(link, theirs) : paySay(link);
  return { action: "pay", run, link, say, ...waitFor(wait) };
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
