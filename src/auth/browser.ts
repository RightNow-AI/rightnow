import { loopbackUser, sameUser } from "../core/network-env.ts";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { networkInterfaces, platform } from "node:os";
import { spawn } from "node:child_process";
import { dirname } from "node:path";
import { call, DEFAULT_API, isLoopback } from "../api/client.ts";
import { SITE_ORIGIN } from "../core/human.ts";
import { childEnv } from "../core/child.ts";
import { outsideProject, systemHome, systemPath, windowsFolder } from "../core/programs.ts";
import { approveLines, humanLoginLine, nextStep } from "../core/output.ts";
import { marks } from "../core/style.ts";
import { CLIENT_ID, replacedSignIn, REQUEST_SCOPE, revoke, revokeReplaced, saveIfOurs, toCredentials, type Admit, type Env, type Stands, type StandsReason } from "./session.ts";
import { store, type BrowserPending, type Credentials } from "./store.ts";
import { keepHandles } from "../core/own-handles.ts";
import { standsHere } from "../own/road.ts";
import { browserHere, inWsl, ofSystem, WINDOWS_FROM_WSL, type Which } from "./page-opens.ts";

export { browserHere };

/**
 * The browser sign-in (RFC 8252 loopback with PKCE, RFC 9126 pushed requests): this terminal prepares a PKCE pair,
 * binds 127.0.0.1 on a free port, pushes the request to RightNow (POST /par) and opens the console page in this
 * machine's own browser. The person presses Allow; the console sends the code to the loopback listener, which
 * exchanges it once and saves the sign-in. Where no browser can open (a headless GPU box, SSH, CI, a sandbox), the
 * device flow stays as it is and is the fallback.
 *
 * What leaves this machine is the push and the exchange: ids, numbers and closed words only. The verifier lives only
 * in memory and is never in a file, an argument, an output or the pending record. The listener's pages are constants:
 * no query value, no server text and no name of anything on this machine is ever put into one.
 */

/** The one page a browser sign-in opens: the console's authorize route, which carries the request id in its fragment. */
export const AUTHORIZE_ORIGIN = "https://www.rightnowai.co";

/** The request id, the code and the PKCE strings: 43 characters of base64url (32 bytes, no padding). */
export const REQUEST_ID = /^rncli_q_[A-Za-z0-9_-]{43}$/;
export const AUTH_CODE = /^rncli_c_[A-Za-z0-9_-]{43}$/;

export interface Pkce {
  verifier: string;
  challenge: string;
  state: string;
}

/** The PKCE pair and the state: made once per sign-in, kept in memory only. */
export function makePkce(): Pkce {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), state: randomBytes(32).toString("base64url") };
}

export const TEST_OPENER = "RIGHTNOW_TEST_OPENER";

/**
 * The opener for `url`, always an argument array, never a shell string (no `cmd /c start`, no shell injection). The
 * BROWSER variable is never honoured: the opener is the platform's own file handler. In WSL that is the one browserHere
 * found: wslview, or Windows' own beside the curl.exe that the /ping self-test runs. A Linux in there seldom has a browser.
 * Where none is here, the path is the usual one, and a start of it fails as one that is not there.
 */
export function openerArgv(url: string, plat: string = platform(), env: Env = process.env, which: Which = ofSystem(env, plat)): string[] {
  if (plat === "win32") return [`${windowsFolder(env)}\\System32\\rundll32.exe`, "url.dll,FileProtocolHandler", url];
  if (plat === "darwin") return ["/usr/bin/open", url];
  if (inWsl(env)) {
    const wslview = which("wslview");
    return wslview ? [wslview, url] : [which("rundll32.exe") || `${WINDOWS_FROM_WSL}/rundll32.exe`, "url.dll,FileProtocolHandler", url];
  }
  const xdg = which("xdg-open");
  return [typeof xdg === "string" && xdg !== "" ? xdg : "/usr/bin/xdg-open", url];
}

/** The URL an opener may be handed: the pinned page with the request id, or (test seam, loopback API only) its stand-in. */
export function openerUrlOk(url: string, env: Env = process.env): boolean {
  if (/^https:\/\/www\.rightnowai\.co\/cli\/authorize#rncli_q_[A-Za-z0-9_-]{43}$/.test(url)) return true;
  if (env[TEST_OPENER] !== "fetch") return false;
  try {
    const u = new URL(url);
    return isLoopback(u.hostname) && u.pathname === "/cli/authorize" && u.search === "" && REQUEST_ID.test(u.hash.slice(1));
  } catch {
    return false;
  }
}

/**
 * Whether a real browser may be opened for this sign-in. Never when the API is on this machine (a loopback address):
 * that is a test or a local stand-in, and the page the link names is RightNow's own site, which knows nothing of its
 * request. Opening it would put a real tab in the person's browser for every test run (about 173 tabs on one
 * laptop, polling the console until the budget answered 429). The link is still printed and recorded; nothing opens.
 * With RightNow's own API, only the pinned page (or the loopback test stand-in) may open.
 */
export function openerAllowed(url: string, base: string, env: Env = process.env): boolean {
  try {
    if (isLoopback(new URL(base).hostname)) return false;
  } catch {
    return false;
  }
  return openerUrlOk(url, env);
}

/** `failed` turns true once the system's opener could not start, or ended saying that it opened nothing, and `known` once it has no more to say. */
export type Opened = { failed: boolean; known: boolean };

/** Whether the opener failed within its first second: the sign-in then shows an address and a code instead of a page that nobody sees. */
export async function openerFailed(opened: Opened, ms = 1_000): Promise<boolean> {
  for (const until = Date.now() + ms; !opened.known && Date.now() < until;) await Bun.sleep(20);
  return opened.failed;
}

/**
 * Open the link in this machine's own browser. The link is printed anyway. An agent's call that waits reads `failed`: with
 * no page on the screen it hands the link on at once.
 */
export function openBrowser(url: string, base: string, env: Env = process.env, plat: string = platform(), which: Which = ofSystem(env, plat)): Opened {
  if (!openerAllowed(url, base, env)) return { failed: false, known: true };
  return startOpener(openerArgv(url, plat, env, which));
}

/** A run's page `run --open` may hand to the opener: the console's page for that run, in its workspace, or its Kit tab. */
export function runPageOk(url: string, id: string): boolean {
  const m = /^https:\/\/www\.rightnowai\.co\/dashboard\/(?:[A-Za-z0-9_-]{1,64}\/)?optimizations\/([A-Za-z0-9_-]{6,64})(?:\?tab=kit#run-kit)?$/.exec(url);
  return m !== null && m[1] === id;
}

/**
 * What the opener gets of this environment: no token, and PATH with the system's own folders alone, because a Linux opener
 * looks for the browser by its name. It also takes the browser that BROWSER names, as an editor's terminal sets it. That one
 * stays unless it lies in the project.
 */
export function openerEnv(env: Env = process.env, plat: string = platform()): Env {
  const out: Record<string, string | undefined> = { ...childEnv(env) }, look = { env, platform: plat };
  for (const name of Object.keys(out)) if (name === "PATH" || (plat === "win32" && name.toUpperCase() === "PATH")) out[name] = systemPath(look);
  const theirs = (out.BROWSER ?? "").split(":").map(one => one.trim().split(/\s+/)[0]!).filter(one => one.includes("/"));
  if (theirs.some(one => !outsideProject(dirname(one), look))) delete out.BROWSER;
  return out;
}

/**
 * The platform's opener, started apart from the CLI and without its token. It never throws: the link is printed anyway.
 * Windows' own opener ends with 1 after it opened the page too, so its exit code says nothing.
 */
export function startOpener(argv: string[], byExit = !/rundll32\.exe$/i.test(argv[0] ?? "")): Opened {
  const opened: Opened = { failed: false, known: false };
  const failed = () => { opened.failed = opened.known = true; };
  try {
    keepHandles();
    const child = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: "ignore", windowsHide: true, env: openerEnv(), cwd: systemHome() });
    child.on("error", failed);
    if (byExit) child.on("exit", code => { if (code === 0) opened.known = true; else failed(); });
    else child.on("spawn", () => { opened.known = true; });
    child.unref();
  } catch {
    failed();
  }
  return opened;
}

/**
 * Open a run's page in this machine's own browser (`run --open`, from the person's own shell): only a page runPageOk
 * takes for this run, only where a browser can open (browserHere: no CI, no SSH, no sandbox), and never with a loopback
 * API (a test or a local stand-in). True when the opener was started. The sign-in's own opener (openerAllowed) is not
 * widened by it. `o` is a test's stand-in for the machine and the opener.
 */
export function openRunPage(url: string, id: string, base: string,
  o: { env?: Env; plat?: string; which?: Which; net?: typeof networkInterfaces; start?: (argv: string[]) => void } = {}): boolean {
  const env = o.env ?? process.env;
  const plat = o.plat ?? platform();
  const which = o.which ?? ofSystem(env, plat);
  try {
    if (isLoopback(new URL(base).hostname)) return false;
  } catch {
    return false;
  }
  if (!runPageOk(url, id) || browserHere(env, plat, which, o.net) !== "open") return false;
  (o.start ?? startOpener)(openerArgv(url, plat, env, which));
  return true;
}

/**
 * The terminal lines of a browser sign-in (stderr, human mode): the step, the link, where to open it, who allows it and
 * what to do with no browser here, then the wait when there is one. `open` is false with --no-browser: nothing opened,
 * so the step starts with opening the link.
 */
export function browserLines(link: string, waitS: number, open = true, device = "rightnow login --device"): string[] {
  const m = marks();
  // `device` is the code sign-in of the same scope and workspace (rule 5): a person who switches never loses them.
  const [step, ...block] = approveLines(link, null, [["Else", `Ctrl-C, then ${device}`]]);
  return [
    open ? step! : `${m.wait} Open the link and press Authorize to sign in this terminal`,
    ...block,
    ...(waitS > 0 ? [`${m.going} Waiting up to ${waitS} s for the owner to press Authorize...`] : []),
  ];
}

/** The listener's pages, as constants. Nothing from a request is ever put into one. */
const STYLE = "*{margin:0;box-sizing:border-box}body{min-height:100vh;display:grid;place-items:center;padding:24px;background:#fafafa;color:#171717;font:16px/1.5 ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif}" +
  "main{width:100%;max-width:420px;padding:32px;background:#fff;border:1px solid #e5e5e5;border-radius:12px}b{display:block;margin-bottom:24px;font-size:14px;font-weight:600}h1{font-size:20px;line-height:1.3;font-weight:600}p{margin-top:8px;color:#525252}" +
  "@media(prefers-color-scheme:dark){body{background:#0a0a0a;color:#fafafa}main{background:#171717;border-color:#2e2e2e}p{color:#a3a3a3}}";
const PAGE = (heading: string, line: string): string => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>RightNow</title><style>${STYLE}</style><main><b>RightNow</b><h1>${heading}</h1><p>${line}</p></main></html>`;
/**
 * Where the browser ends for each outcome that our own site has a page for: the card that it just came from. What stands
 * behind the # never reaches a server, and nothing of the sign-in is in it. Only the real RightNow: a test's or a local
 * one's sign-in ends on the listener's own page.
 */
const SITE = `${SITE_ORIGIN}/cli/authorize`, ON_SITE = { done: `${SITE}#signed-in`, denied: `${SITE}#cancelled`, failed: `${SITE}#failed` } as const;
export const siteEnd = (how: keyof typeof ON_SITE, base: string): string | null => base === DEFAULT_API ? ON_SITE[how] : null;

const HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const PAGES = {
  done: PAGE("This terminal is signed in", "Close this tab and go back to your terminal or your coding agent."),
  denied: PAGE("Nothing was signed in", "You turned this sign-in down. You can close this tab."),
  failed: PAGE("This terminal is not signed in", "Run rightnow login again in your terminal."),
  owner: PAGE("This terminal is not signed in", "An owner of the workspace can approve this sign-in. Your terminal says how to go on."),
  other: PAGE("This terminal is not signed in", "This sign-in was for another workspace than the terminal asked for, so it was not kept. Your terminal says what to run next."),
  replaced: PAGE("This sign-in was not kept", "A newer sign-in on this machine, or a sign-out, replaced it. You can close this tab."),
  stands: PAGE("This sign-in was not kept", "What this computer does for RightNow hangs on the sign-in that it had. That one stays. Your terminal says how to go on."),
  already: PAGE("This sign-in is already finished", "You can close this tab."),
  notThis: PAGE("This is not the sign-in this terminal waits for", "You can close this tab."),
} as const;

const html = (body: string, status = 200): Response => new Response(body, { status, headers: HEADERS });
/** For a last page that is asked for without its mark: the same before and after the sign-in, with no word about it. */
const notFound = (): Response => new Response("Not found", { status: 404, headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" } });
const LAST_PAGE = /^\/(?:done|denied|owner|failed|other|replaced|stands)$/;
/** The whole text, in constant time once the lengths agree. */
const sameText = (given: string, own: string): boolean => {
  const a = Buffer.from(given), b = Buffer.from(own);
  return a.length === b.length && timingSafeEqual(a, b);
};
/** 303 to a path of this listener itself, or to the fixed page of our site that shows the same outcome. */
const see = (path: string): Response => new Response(null, { status: 303, headers: { ...HEADERS, Location: path } });

/**
 * How a browser sign-in ended without one: turned down, opened by somebody who may not approve it, expired, failed, or (login --workspace) allowed in another
 * workspace than the one asked for, or in one RightNow did not name. Or a run began on this computer since, or this
 * computer was offered, and the new sign-in would have ended it. Those were never saved.
 */
export type BrowserOutcome = "access_denied" | "owner_only" | "expired" | "failed" | "other_workspace" | "workspace_unverified" | StandsReason;

const STANDS: ReadonlySet<BrowserOutcome> = new Set<StandsReason>(["run_stands_here", "offer_stands_here", "offer_unread"]);

/** The wait ended without a sign-in: the pending record already carries the outcome. */
export class BrowserEnded extends Error {
  constructor(readonly outcome: BrowserOutcome) {
    super(outcome);
    this.name = "BrowserEnded";
  }
}

export const PAR_PATH = "/par";
export const TOKEN_PATH = "/token";

export interface BrowserWait {
  /** The console page: the pinned origin, the request id in its fragment. */
  link: string;
  /** The record written to pending-sign-in.json (no verifier in it). */
  pending: BrowserPending;
  state: string;
  redirect_uri: string;
  /** Until when the pushed request works, as the PAR answered it. */
  expires_utc: string;
  /** Wait for the person: resolve with the saved credentials, or throw BrowserEnded. */
  wait(): Promise<Credentials>;
  /** Stop the listener now (a newer sign-in replaced this one, or the CLI is leaving). */
  close(): void;
}

/** A signal that stops a browser sign-in's wait: Ctrl-C, a SIGTERM, or the terminal closing. */
export type StopSignal = "SIGINT" | "SIGTERM" | "SIGHUP";

/** Where a stop of the wait comes from, and how the CLI then ends and says so: the process itself, or a test's stand-in. */
export interface Stops {
  on(signal: StopSignal, stop: () => void): unknown;
  off(signal: StopSignal, stop: () => void): unknown;
  exit(code: number): void;
  say(line: string): void;
}

const PROCESS_STOPS: Stops = {
  on: (signal, stop) => process.on(signal, stop),
  off: (signal, stop) => process.off(signal, stop),
  exit: (code) => process.exit(code),
  say: (line) => void process.stderr.write(`${line}\n`),
};

/** The exit code of a wait a signal stopped, as a POSIX shell reports it: 128 plus the signal's number. */
const STOP_EXIT: Record<StopSignal, number> = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

/**
 * The window of a browser request when the caller names none: the most the API takes. A caller that closes its listener
 * sooner pushes its own (60 to 600 s), so the request ends with the listener and the console says so (S10).
 */
export const REQUEST_WINDOW_S = 600;

/** A request window the API takes: a whole number of seconds, 60 to 600. */
export const requestWindow = (s: number): number => Math.max(60, Math.min(REQUEST_WINDOW_S, Math.ceil(Number.isFinite(s) ? s : REQUEST_WINDOW_S)));

/** The command that starts a stopped sign-in of this scope again, as a person types it: --request kept. */
const startAgain = (scope: string): string => humanLoginLine(nextStep(["login"], null, { request: scope === REQUEST_SCOPE || undefined }));

/** The random string /ping answers, so the WSL self-test proves the listener is reachable from the Windows side. */
const pingNonce = (): string => randomBytes(16).toString("base64url");

/**
 * One browser sign-in on this machine: bind, push, open, wait. Throws (and binds nothing) when the listener cannot
 * bind or the WSL self-test fails; a PAR failure is the caller's to map to the device flow, so the record it may
 * have written is cleaned there. The expires_utc is the caller's clock reading for the record; the PAR's own
 * expires_in bounds the wait. The exchange runs inside the listener: the browser is answered 303 to /done only once
 * the sign-in is saved, 303 to /failed otherwise. The server stops 2 s after the callback, or as soon as the final page
 * has left when that is sooner, and the wait returns only then. It also stops at the expiry or at
 * close(), which end the wait. A stop while it waits (Ctrl-C, SIGTERM, or a closed terminal outside the keeper) clears
 * this process's own record, so the next `rightnow login` starts clean, and ends the CLI with 130, 143 or 129. The
 * keeper marks its record ended instead, so the call watching it reads the end. The line a stop says names `again`:
 * the caller's own command (with --new and --workspace when it has them), else this scope's. A pair the exchange got
 * but this machine could not save is revoked, and the wait throws the save's own error as it is, not a plain failed
 * sign-in. `o.windowS` is how long the request lives (requestWindow: the listener's own bound), and `o.admit` checks
 * the pair before anything is saved (login --workspace): a pair it refuses is revoked, the sign-in saved here stays as
 * it was (nothing of it is replaced or revoked), and the wait ends with that refusal as its outcome. `o.workspace` is
 * that pin as the record names it, so a later login with another pin, or none, never waits on this page. An Allow that
 * comes once this page's record names it no more (a `login --new` or another sign-in started since, or a sign-out)
 * saves nothing and ends nothing here: its pair is revoked, the browser lands on /replaced, and the wait throws
 * replacedSignIn (saveIfOurs). `o.stood` is what hung on the saved sign-in when the login command asked its person
 * about it (left out: it is read now). What hangs on it at the save and began since keeps the saved sign-in: the pair is
 * revoked, the browser lands on /stands, and the wait ends with that as its outcome.
 */
export async function startBrowser(base: string, env: Env, scope: string, label: string, now: number, stops: Stops = PROCESS_STOPS, again: string = startAgain(scope),
  o: { locked?: boolean; windowS?: number; admit?: Admit; workspace?: string | null; stood?: Stands | null } = {}): Promise<BrowserWait> {
  const stood = o.stood === undefined ? await standsHere(env) : o.stood;
  const pkce = makePkce();
  const lives = requestWindow(o.windowS ?? REQUEST_WINDOW_S);
  let waitS = lives;
  let port = 0;
  let server: ReturnType<typeof Bun.serve>;
  let taken = false;
  /** The exchange is under way: a close() now lets it finish, and its answer still ends the wait. */
  let exchanging = false;
  /** `replaced`: the Allow came after a newer sign-in or a sign-out took this page's record (saveIfOurs). */
  let result: { kind: "creds"; creds: Credentials } | { kind: "outcome"; outcome: BrowserOutcome } | { kind: "replaced" } | null = null;
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the armed stop fires. */
  let endAt = Number.POSITIVE_INFINITY;
  let closed = false;
  let finished = false;
  /**
   * The revoke of the sign-in a saved one replaced: the wait returns once it is answered (bounded short), a stop or
   * not, since the CLI's exit right after would cut it off.
   */
  let revoking: Promise<void> = Promise.resolve();
  /** A stop arrived while the wait ran: no end is marked over the stop's. */
  let stopAsked = false;
  /** The save of an exchanged pair failed (the pair is revoked): the wait throws this error as it is. */
  let unsaved: { error: unknown } | null = null;
  /**
   * The one end this listener can reach, with a small margin for the browser to load the last page. It is only ever
   * brought forward: a final page asked for again (a reload, or a local process asking every moment) never holds the
   * listener, or the wait on it, open any longer.
   */
  const stopAfter = (s: number): void => {
    if (closed) return;
    const at = Date.now() + s * 1000;
    if (at >= endAt) return;
    if (endTimer !== null) clearTimeout(endTimer);
    endAt = at;
    endTimer = setTimeout(() => close(), s * 1000);
  };
  let notify: (() => void) | null = null;
  const arrived = new Promise<void>((done) => {
    notify = done;
  });
  let stop: () => void = () => {};
  /** Resolves once the listener has stopped: the wait returns after the last page, never before it. */
  const stopped = new Promise<void>((done) => {
    stop = done;
  });
  let lastAsked: () => void = () => {};
  /** Resolves once the browser asked for the last page of the outcome that this listener reached. */
  const lastPage = new Promise<void>((done) => {
    lastAsked = done;
  });
  const n = pingNonce();
  /** The mark of this sign-in's own last page. It stands in that one redirect alone, never in a record or a log. */
  const own = pingNonce();
  try {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      reusePort: false,
      async fetch(req, listener) {
        const url = new URL(req.url);
        if (req.method !== "GET" || (req.headers.get("host") ?? "") !== `127.0.0.1:${port}`) return html(PAGES.notThis, 404);
        if (url.pathname === "/ping") return new Response(n, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
        // The page the browser lands on after the callback's 303: drawn only for the outcome this listener reached.
        // The wait returns as soon as it has left (pageLeft). Half a second later the listener stops at the latest.
        // Any program here can ask for these addresses. Only the browser that the callback sent on carries the mark, and
        // only it gets the page and ends the listener: another one that was first never leaves that browser before a closed port.
        if (LAST_PAGE.test(url.pathname) && !sameText(url.search, `?${own}`)) return notFound();
        const last = (page: string, how?: keyof typeof ON_SITE): Response => {
          stopAfter(0.5);
          lastAsked();
          const site = how ? siteEnd(how, base) : null;
          return site ? see(site) : html(page);
        };
        if (url.pathname === "/done") return result?.kind === "creds" ? last(PAGES.done, "done") : html(PAGES.notThis, 404);
        if (url.pathname === "/denied") return result?.kind === "outcome" && result.outcome === "access_denied" ? last(PAGES.denied, "denied") : html(PAGES.notThis, 404);
        if (url.pathname === "/owner") return result?.kind === "outcome" && result.outcome === "owner_only" ? last(PAGES.owner) : html(PAGES.notThis, 404);
        if (url.pathname === "/failed") return result?.kind === "outcome" && (result.outcome === "failed" || result.outcome === "workspace_unverified") ? last(PAGES.failed, "failed") : html(PAGES.notThis, 404);
        if (url.pathname === "/other") return result?.kind === "outcome" && result.outcome === "other_workspace" ? last(PAGES.other) : html(PAGES.notThis, 404);
        if (url.pathname === "/replaced") return result?.kind === "replaced" ? last(PAGES.replaced) : html(PAGES.notThis, 404);
        if (url.pathname === "/stands") return result?.kind === "outcome" && STANDS.has(result.outcome) ? last(PAGES.stands) : html(PAGES.notThis, 404);
        if (url.pathname !== "/callback") return html(PAGES.notThis, 404);
        // On a machine several people share, only this person's own browser ends this sign-in. Read on Linux alone.
        if (process.platform === "linux") {
          const from = listener.requestIP(req);
          if (!sameUser(loopbackUser(from?.port ?? 0))) return html(PAGES.notThis, 404);
        }
        const state = url.searchParams.get("state") ?? "";
        // Length first, then constant time; a mismatch is ignored and the wait goes on.
        if (!sameText(state, pkce.state)) return html(PAGES.notThis, 400);
        if (taken) return html(PAGES.already);
        taken = true;
        const error = url.searchParams.get("error");
        if (error !== null) {
          // error_description is never read: the CLI's own words say what a denial or a failure means.
          // Both words say that whoever is signed in there may not approve it. Any other word ends the sign-in as it always did.
          const outcome: BrowserOutcome = error === "access_denied" ? "access_denied" : error === "owner_only" || error === "forbidden" ? "owner_only" : "failed";
          result = { kind: "outcome", outcome };
          stopAfter(2);
          notify?.();
          return see(`${outcome === "access_denied" ? "/denied" : outcome === "owner_only" ? "/owner" : "/failed"}?${own}`);
        }
        const code = url.searchParams.get("code") ?? "";
        if (!AUTH_CODE.test(code)) {
          result = { kind: "outcome", outcome: "failed" };
          stopAfter(2);
          notify?.();
          return see(`/failed?${own}`);
        }
        // The exchange, once, inside the handler: the browser is sent to /done only when the sign-in is saved.
        exchanging = true;
        try {
          const r = await call<Record<string, unknown>>(base, {
            method: "POST",
            path: TOKEN_PATH,
            retry: false,
            pass: [400],
            body: { grant_type: "authorization_code", code, redirect_uri, code_verifier: pkce.verifier, client_id: CLIENT_ID },
          });
          if (r.status !== 200) throw new Error(`the exchange was refused with ${r.status}`);
          const creds = toCredentials(base, r.body, Date.now());
          // A pair from another workspace than the one asked for is ended at once and never saved: the sign-in saved
          // here is neither replaced nor revoked (S1).
          const refused = o.admit ? await o.admit(creds).catch(() => "workspace_unverified" as const) : null;
          if (refused !== null) {
            await revoke(base, creds.refresh_token);
            result = { kind: "outcome", outcome: refused };
            stopAfter(2);
            notify?.();
            return see(`${refused === "other_workspace" ? "/other" : "/failed"}?${own}`);
          }
          // Saved with this page's request id (its hash, on disk only): the sign-in names the page it came from. Only
          // while this page's own record still names it: a newer page's (a `login --new` since), another sign-in's or
          // a sign-out's is not this page's to undo, so its pair is revoked and nothing here changes (saveIfOurs).
          const ours = (): boolean => {
            const p = store.readPending(env);
            return p !== null && "method" in p && p.pid === process.pid && p.link === link;
          };
          let saved: Awaited<ReturnType<typeof saveIfOurs>>;
          try {
            saved = await saveIfOurs(base, creds, env, requestId, ours, () => store.clearPending(env), stood);
          } catch (e) {
            unsaved = { error: e };
            throw e;
          }
          if (!saved.saved && saved.stands) {
            result = { kind: "outcome", outcome: saved.stands };
            stopAfter(2);
            notify?.();
            return see(`/stands?${own}`);
          }
          if (!saved.saved) {
            result = { kind: "replaced" };
            stopAfter(2);
            notify?.();
            return see(`/replaced?${own}`);
          }
          // The sign-in this one replaced here is ended on RightNow too. The browser is not held for it: the wait
          // returns only once it is answered.
          revoking = revokeReplaced(base, saved.old, creds);
          result = { kind: "creds", creds };
          stopAfter(2);
          notify?.();
          return see(`/done?${own}`);
        } catch {
          // Anything else the exchange answered: the same 303 for the browser, and the wait ends with server.
          result = { kind: "outcome", outcome: "failed" };
          stopAfter(2);
          notify?.();
          return see(`/failed?${own}`);
        } finally {
          exchanging = false;
        }
      },
    });
  } catch {
    throw new Error("the loopback listener could not bind");
  }
  port = server.port as number;
  const close = (): void => {
    if (endTimer !== null) clearTimeout(endTimer);
    endTimer = null;
    if (!closed) {
      closed = true;
      try {
        server.stop(true);
      } catch {
        // already stopped
      }
      stop();
    }
    // No callback can reach a stopped listener, so the wait ends with it (at the caller's bound, a newer sign-in, the
    // CLI leaving). An exchange already under way still ends the wait with its own answer.
    if (!exchanging) {
      finished = true;
      notify?.();
    }
  };
  const redirect_uri = `http://127.0.0.1:${port}/callback`;
  /**
   * The browser asked for its last page and no answer of this listener is still being written. What has left is the
   * browser's to read, also after the port is closed, so nobody has to wait for a clock. stopAfter bounds it.
   */
  const pageLeft = async (): Promise<void> => {
    await lastPage;
    do {
      await Bun.sleep(10);
    } while (!closed && server.pendingRequests > 0);
  };

  // WSL: the browser runs on the Windows side, so prove it can reach this listener before the person is sent there.
  if (inWsl(env) && !wslPing(port, n)) {
    close();
    throw new Error("the Windows side of WSL could not reach the loopback listener");
  }

  // The push (RFC 9126), once: retry:false, so a busy server falls back at once and nothing is pushed twice.
  let requestId: string;
  try {
    const r = await call<Record<string, unknown>>(base, {
      method: "POST",
      path: PAR_PATH,
      retry: false,
      pass: [400, 404, 410],
      body: { client_id: CLIENT_ID, redirect_uri, code_challenge: pkce.challenge, code_challenge_method: "S256", state: pkce.state, scope, device_label: label, expires_in: lives },
    });
    const uri = typeof r.body?.request_uri === "string" ? r.body.request_uri : "";
    const expiresIn = typeof r.body?.expires_in === "number" && Number.isFinite(r.body.expires_in) ? r.body.expires_in : 0;
    if (r.status !== 201 || !REQUEST_ID.test(uri) || !(expiresIn > 0) || expiresIn > 3600) throw new ParRefused(r.status, r.body?.error);
    requestId = uri;
    waitS = expiresIn;
  } catch (e) {
    close();
    if (e instanceof ParRefused) throw e;
    throw new ParRefused(0, null);
  }

  const link = `${AUTHORIZE_ORIGIN}/cli/authorize#${requestId}`;
  // The pushed request's own window is the sign-in's: the record names it, and the wait ends with it.
  const expiresUtc = new Date(now + waitS * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const pending: BrowserPending = {
    method: "browser",
    api: base,
    scope,
    link,
    port,
    pid: process.pid,
    started_utc: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
    expires_utc: expiresUtc,
    ...(typeof o.workspace === "string" ? { workspace: o.workspace } : {}),
  };
  // Under the config folder's lock (store.putPending): never during another sign-in's save, whose clear after it would
  // take this record along and turn this page's Allow into a revoked one. A lock that does not come in time ends the
  // start: the listener stops, and the page was never shown.
  try {
    if (o.locked) store.writePending(pending, env);
    else await store.putPending(pending, env);
  } catch (e) {
    close();
    throw e;
  }

  /**
   * A stop while the wait runs. A sign-in already saved, or an exchange under way, is let finish: the listener stops
   * now and the wait returns with its answer once the revoke of the sign-in it replaced is answered (3 s at most).
   * Anything else ends here, the listener stops, and the CLI ends. In this process, its own record goes: a record left
   * behind would answer the next `rightnow login` with a failure. The keeper marks its record ended instead: the call
   * watching it (`login --wait`) reads that the sign-in ended, never the sign-in saved before it, and a plain
   * `rightnow login` still starts afresh over an end that was not a turn-down.
   */
  const stopWait = (signal: StopSignal): void => {
    stopAsked = true;
    // A sign-in saved, or one replaced (its answer is already in), ends as it is.
    if (result?.kind === "creds" || result?.kind === "replaced" || exchanging) {
      close();
      return;
    }
    if (env.RIGHTNOW_LOGIN_KEEPER === "1") {
      // An end the page already gave (a turn-down, a refused exchange) stays the answer.
      const r = store.readPending(env);
      if (result === null && r !== null && "method" in r && r.pid === process.pid && r.link === link) {
        store.writePending({ ...r, outcome: "failed" }, env);
      }
    } else {
      const r = store.readPending(env);
      if (r !== null && "method" in r && r.pid === process.pid && r.link === link) store.clearPending(env);
    }
    close();
    stops.say(`${marks(env).going} Sign-in stopped. To try again, run\n  ${again}`);
    stops.exit(STOP_EXIT[signal]);
  };

  const wait = async (): Promise<Credentials> => {
    // The keeper ignores a hangup (main.ts): the terminal that started it may close, and its sign-in keeps waiting.
    const signals: StopSignal[] = env.RIGHTNOW_LOGIN_KEEPER === "1" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"];
    const held = signals.map((signal) => {
      const stop = (): void => stopWait(signal);
      stops.on(signal, stop);
      return { signal, stop };
    });
    try {
      // The expiry, or the listener stopped by close(), ends the wait as surely as a callback does: the record already
      // carries the moment. An Allow whose exchange started before the expiry is let finish (its call is bounded): its
      // answer ends the wait, saved or not, so a pair RightNow issued is never cut off before its save.
      let gone = 0;
      while (result === null && !finished) {
        const left = Date.parse(expiresUtc) - Date.now();
        if (left <= 0 && !exchanging) break;
        // A sign-out took this page's record, and no sign-in is saved: an Allow could save nothing here any more. The
        // helper that waits in the background ends itself then. Nobody stops it from outside, so no other process can be hit.
        // A newer page leaves the same gap for the moment its own helper starts, so only ten seconds of it count.
        gone = env.RIGHTNOW_LOGIN_KEEPER === "1" && !exchanging && signedOutHere(env) ? gone + 1 : 0;
        if (gone > 20) {
          stopAsked = true;
          break;
        }
        await Promise.race([arrived, Bun.sleep(Math.min(500, Math.max(left, 100)))]);
      }
      if (result === null) {
        close();
        // A stop already left its own end (or none): an expiry is not written over it.
        if (!stopAsked) await mark("expired", pending, env);
        throw new BrowserEnded("expired");
      }
      if (result.kind === "outcome") await mark(result.outcome, pending, env);
      // The browser follows the callback's 303 a moment later: the listener stays up until that page has left (2 s at
      // most), then stops, and only then does this return.
      await Promise.race([stopped, pageLeft()]);
      close();
      if (result.kind === "outcome") {
        if (unsaved !== null) throw unsaved.error;
        throw new BrowserEnded(result.outcome);
      }
      // Its record named another sign-in by the Allow, or none: that one stands, and this pair was revoked.
      if (result.kind === "replaced") throw replacedSignIn();
      // A stop came or not, the revoke is answered first: the CLI's exit right after this would cut it off.
      await revoking;
      // The pair this call issued (store.tracking): the exchange ran in the listener, so it is named here.
      store.noteIssued(result.creds);
      return result.creds;
    } finally {
      for (const h of held) stops.off(h.signal, h.stop);
    }
  };

  return { link, pending, state: pkce.state, redirect_uri, expires_utc: expiresUtc, wait, close };
}

/** No page waits and nobody is signed in here. A record that cannot be read now is no proof of it. */
function signedOutHere(env: Env): boolean {
  try {
    return store.readPending(env) === null && store.where(env) === null;
  } catch {
    return false;
  }
}

/** An expired or refused page cannot put its record back over a renewal or a logout. */
async function mark(outcome: BrowserOutcome, pending: BrowserPending, env: Env): Promise<void> {
  await store.putPending({ ...pending, outcome }, env, () => {
    const r = store.readPending(env);
    return r !== null && "method" in r && r.pid === pending.pid && r.link === pending.link && !r.outcome;
  });
}

/** A push the server did not take as the spec names it: status 0 is a push that never landed (a throw, a network end). */
export class ParRefused extends Error {
  constructor(readonly status: number, readonly error: unknown) {
    super(status === 0 ? "the push never landed" : `the push was refused with ${status}`);
    this.name = "ParRefused";
  }
  /** The error word the server answered, when its body named one (a closed word such as invalid_scope). */
  get word(): string | null {
    return typeof this.error === "string" ? this.error : null;
  }
}

/** WSL's self-test: the Windows curl (the one every WSL2 install has) must read the listener's nonce. */
function wslPing(port: number, n: string): boolean {
  try {
    const p = Bun.spawnSync(["/mnt/c/Windows/System32/curl.exe", "-s", "-m", "2", `http://127.0.0.1:${port}/ping`], { stdout: "pipe", stderr: "ignore", env: childEnv() });
    return p.exitCode === 0 && new TextDecoder().decode(p.stdout).trim() === n;
  } catch {
    return false;
  }
}
