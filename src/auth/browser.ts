import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { networkInterfaces, platform } from "node:os";
import { spawn } from "node:child_process";
import { call, isLoopback } from "../api/client.ts";
import { approveLines, nextLine, nextStep } from "../core/output.ts";
import { marks } from "../core/style.ts";
import { CLIENT_ID, REQUEST_SCOPE, revokeReplaced, saveIssued, toCredentials, type Env } from "./session.ts";
import { store, type BrowserPending, type Credentials } from "./store.ts";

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

type Which = (name: string) => string | null | undefined;

/**
 * The opener for `url`, always an argument array, never a shell string (no `cmd /c start`, no shell injection). The
 * BROWSER variable is never honoured: the opener is the platform's own file handler.
 */
export function openerArgv(url: string, plat: string = platform(), env: Env = process.env, which: Which = Bun.which): string[] {
  if (plat === "win32") return [`${env.SystemRoot ?? "C:\\Windows"}\\System32\\rundll32.exe`, "url.dll,FileProtocolHandler", url];
  if (plat === "darwin") return ["/usr/bin/open", url];
  const xdg = which("xdg-open");
  return [typeof xdg === "string" && xdg !== "" ? xdg : "xdg-open", url];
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

/** Open the link in this machine's own browser. A failed spawn is ignored: the link is printed anyway. */
export function openBrowser(url: string, base: string, env: Env = process.env, plat: string = platform(), which: Which = Bun.which): void {
  if (!openerAllowed(url, base, env)) return;
  const argv = openerArgv(url, plat, env, which);
  try {
    const child = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // the link is printed anyway
  }
}

/** Whether this machine has no address but its own: a sandbox with no network. */
function onlyInternal(net: ReturnType<typeof networkInterfaces>): boolean {
  const all = Object.values(net).flat();
  return all.length > 0 && all.every((i) => i?.internal);
}

/**
 * Can a browser open here, for this sign-in? "open" or null, in the spec's order: the device flag, a CI run, SSH, a
 * sandbox or a machine with no real network address, WSL (before the Linux display rule), a Linux with no display or
 * no opener.
 */
export function browserHere(env: Env = process.env, plat: string = platform(), which: Which = Bun.which, net: typeof networkInterfaces = networkInterfaces): "open" | null {
  if (env.RIGHTNOW_NO_BROWSER === "1") return null;
  const ci = env.CI?.trim().toLowerCase();
  if ((ci !== undefined && ci !== "" && ci !== "0" && ci !== "false") || env.GITHUB_ACTIONS === "true" || env.GITLAB_CI === "true" || env.BUILDKITE === "true") return null;
  if ((env.SSH_CONNECTION ?? "") !== "" || (env.SSH_CLIENT ?? "") !== "" || (env.SSH_TTY ?? "") !== "") return null;
  if (env.CODEX_SANDBOX !== undefined || env.CODEX_SANDBOX_NETWORK_DISABLED !== undefined) return null;
  if (onlyInternal(net())) return null;
  if (plat === "win32" || plat === "darwin") return "open";
  if (inWsl(env)) {
    // The opener exists; the real proof is the /ping self-test after the bind (startBrowser).
    return which("wslview") !== null || env.WSL_INTEROP !== undefined ? "open" : null;
  }
  if (env.DISPLAY === undefined && env.WAYLAND_DISPLAY === undefined) return null;
  if (which("xdg-open") === null) return null;
  return "open";
}

function inWsl(env: Env): boolean {
  return env.WSL_DISTRO_NAME !== undefined || env.WSL_INTEROP !== undefined;
}

/**
 * The terminal lines of a browser sign-in (stderr, human mode): the step, the link, where to open it, who allows it and
 * what to do with no browser here, then the wait when there is one. `open` is false with --no-browser: nothing opened,
 * so the step starts with opening the link.
 */
export function browserLines(link: string, waitS: number, open = true): string[] {
  const m = marks();
  const [step, ...block] = approveLines(link, null, [["Else", "Ctrl-C, then rightnow login --device"]]);
  return [
    open ? step! : `${m.wait} Open the link and press Allow to sign in this terminal`,
    ...block,
    ...(waitS > 0 ? [`${m.going} Waiting up to ${waitS} s for the Allow...`] : []),
  ];
}

/** The five pages, as constants. Nothing from a request is ever put into one. */
const PAGE = (heading: string, line: string): string => `<!doctype html><meta charset="utf-8"><title>RightNow</title><h1>${heading}</h1><p>${line}</p>`;

const HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

const PAGES = {
  done: PAGE("This terminal is signed in", "You can close this tab and go back to your terminal."),
  denied: PAGE("Nothing was signed in", "You turned this sign-in down. You can close this tab."),
  failed: PAGE("This terminal is not signed in", "Run rightnow login again in your terminal."),
  already: PAGE("This sign-in is already finished", "You can close this tab."),
  notThis: PAGE("This is not the sign-in this terminal waits for", "You can close this tab."),
} as const;

const html = (body: string, status = 200): Response => new Response(body, { status, headers: HEADERS });
/** 303 to a path of this listener itself. */
const see = (path: string): Response => new Response(null, { status: 303, headers: { ...HEADERS, Location: path } });

export type BrowserOutcome = "access_denied" | "expired" | "failed";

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

/** The command that starts a stopped sign-in of this scope again, as a person types it: --request kept. */
const startAgain = (scope: string): string => nextLine(nextStep(["login"], null, { request: scope === REQUEST_SCOPE || undefined }));

/** The random string /ping answers, so the WSL self-test proves the listener is reachable from the Windows side. */
const pingNonce = (): string => randomBytes(16).toString("base64url");

/**
 * One browser sign-in on this machine: bind, push, open, wait. Throws (and binds nothing) when the listener cannot
 * bind or the WSL self-test fails; a PAR failure is the caller's to map to the device flow, so the record it may
 * have written is cleaned there. The expires_utc is the caller's clock reading for the record; the PAR's own
 * expires_in bounds the wait. The exchange runs inside the listener: the browser is answered 303 to /done only once
 * the sign-in is saved, 303 to /failed otherwise. The server stops 2 s after the callback, or half a second after it
 * first served the final page when that is sooner, and the wait returns only then. It also stops at the expiry or at
 * close(), which end the wait. A stop while it waits (Ctrl-C, SIGTERM, or a closed terminal outside the keeper) clears
 * this process's own record, so the next `rightnow login` starts clean, and ends the CLI with 130, 143 or 129. The
 * keeper marks its record ended instead, so the call watching it reads the end. The line a stop says names `again`:
 * the caller's own command (with --new when it has it), else this scope's. A pair the exchange got but this machine
 * could not save is revoked, and the wait throws the save's own error as it is, not a plain failed sign-in.
 */
export async function startBrowser(base: string, env: Env, scope: string, label: string, now: number, stops: Stops = PROCESS_STOPS, again: string = startAgain(scope)): Promise<BrowserWait> {
  const pkce = makePkce();
  let waitS = 600;
  let port = 0;
  let server: ReturnType<typeof Bun.serve>;
  let taken = false;
  /** The exchange is under way: a close() now lets it finish, and its answer still ends the wait. */
  let exchanging = false;
  let result: { kind: "creds"; creds: Credentials } | { kind: "outcome"; outcome: BrowserOutcome } | null = null;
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
  const n = pingNonce();
  try {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      reusePort: false,
      async fetch(req) {
        const url = new URL(req.url);
        if (req.method !== "GET" || (req.headers.get("host") ?? "") !== `127.0.0.1:${port}`) return html(PAGES.notThis, 404);
        if (url.pathname === "/ping") return new Response(n, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
        // The page the browser lands on after the callback's 303: drawn only for the outcome this listener reached.
        // Once it is served the listener stops half a second later at most, and the wait it held returns.
        const last = (page: string): Response => {
          stopAfter(0.5);
          return html(page);
        };
        if (url.pathname === "/done") return result?.kind === "creds" ? last(PAGES.done) : html(PAGES.notThis, 404);
        if (url.pathname === "/denied") return result?.kind === "outcome" && result.outcome === "access_denied" ? last(PAGES.denied) : html(PAGES.notThis, 404);
        if (url.pathname === "/failed") return result?.kind === "outcome" && result.outcome === "failed" ? last(PAGES.failed) : html(PAGES.notThis, 404);
        if (url.pathname !== "/callback") return html(PAGES.notThis, 404);
        const state = url.searchParams.get("state") ?? "";
        // Length first, then constant time; a mismatch is ignored and the wait goes on.
        if (state.length !== pkce.state.length || !timingSafeEqual(Buffer.from(state), Buffer.from(pkce.state))) return html(PAGES.notThis, 400);
        if (taken) return html(PAGES.already);
        taken = true;
        const error = url.searchParams.get("error");
        if (error !== null) {
          // error_description is never read: the CLI's own words say what a denial or a failure means.
          const outcome: BrowserOutcome = error === "access_denied" ? "access_denied" : "failed";
          result = { kind: "outcome", outcome };
          stopAfter(2);
          notify?.();
          return see(outcome === "access_denied" ? "/denied" : "/failed");
        }
        const code = url.searchParams.get("code") ?? "";
        if (!AUTH_CODE.test(code)) {
          result = { kind: "outcome", outcome: "failed" };
          stopAfter(2);
          notify?.();
          return see("/failed");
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
          const old = await store.read(env);
          try {
            // Saved with this page's request id (its hash, on disk only): the sign-in names the page it came from.
            await saveIssued(base, creds, env, requestId);
          } catch (e) {
            unsaved = { error: e };
            throw e;
          }
          // Only this keeper's own record goes: a newer page's (a `login --new` since) is not this page's to end.
          const p = store.readPending(env);
          if (p !== null && "method" in p && p.pid === process.pid && p.link === link) store.clearPending(env);
          // The sign-in this one replaced here is ended on RightNow too. The browser is not held for it: the wait
          // returns only once it is answered.
          revoking = revokeReplaced(base, old, creds);
          result = { kind: "creds", creds };
          stopAfter(2);
          notify?.();
          return see("/done");
        } catch {
          // Anything else the exchange answered: the same 303 for the browser, and the wait ends with server.
          result = { kind: "outcome", outcome: "failed" };
          stopAfter(2);
          notify?.();
          return see("/failed");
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
      body: { client_id: CLIENT_ID, redirect_uri, code_challenge: pkce.challenge, code_challenge_method: "S256", state: pkce.state, scope, device_label: label, expires_in: 600 },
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
  const pending: BrowserPending = { method: "browser", api: base, scope, link, port, pid: process.pid, started_utc: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"), expires_utc: expiresUtc };
  store.writePending(pending, env);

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
    if (result?.kind === "creds" || exchanging) {
      close();
      return;
    }
    if (env.RIGHTNOW_LOGIN_KEEPER === "1") {
      // An end the page already gave (a turn-down, a refused exchange) stays the answer.
      if (result === null) mark("failed", env);
    } else {
      const r = store.readPending(env);
      if (r !== null && "method" in r && r.pid === process.pid) store.clearPending(env);
    }
    close();
    stops.say(`${marks(env).going} Sign-in stopped. Run ${again} to start again.`);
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
      // carries the moment.
      while (result === null && !finished) {
        const left = Date.parse(expiresUtc) - Date.now();
        if (left <= 0) break;
        await Promise.race([arrived, Bun.sleep(Math.min(500, left))]);
      }
      if (result === null) {
        close();
        // A stop already left its own end (or none): an expiry is not written over it.
        if (!stopAsked) mark("expired", env);
        throw new BrowserEnded("expired");
      }
      if (result.kind === "outcome") mark(result.outcome, env);
      // The browser follows the callback's 303 a moment later: the listener stays up to serve that page, then stops
      // (2 s at most), and only then does this return.
      await stopped;
      if (result.kind === "outcome") {
        if (unsaved !== null) throw unsaved.error;
        throw new BrowserEnded(result.outcome);
      }
      // A stop came or not, the revoke is answered first: the CLI's exit right after this would cut it off.
      await revoking;
      return result.creds;
    } finally {
      for (const h of held) stops.off(h.signal, h.stop);
    }
  };

  return { link, pending, state: pkce.state, redirect_uri, expires_utc: expiresUtc, wait, close };
}

/** The outcome written on a wait that did not sign in: this process's own record only. */
function mark(outcome: BrowserOutcome, env: Env): void {
  const r = store.readPending(env);
  if (r !== null && "method" in r && r.pid === process.pid) store.writePending({ ...r, outcome }, env);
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
    const p = Bun.spawnSync(["/mnt/c/Windows/System32/curl.exe", "-s", "-m", "2", `http://127.0.0.1:${port}/ping`], { stdout: "pipe", stderr: "ignore" });
    return p.exitCode === 0 && new TextDecoder().decode(p.stdout).trim() === n;
  } catch {
    return false;
  }
}
