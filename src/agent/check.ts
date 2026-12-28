import { createHash } from "node:crypto";
import { apiBase, causeOf, isLoopback, refusedOnTheWay, retryAfterS, unreachable, USER_AGENT, type NetCause } from "../api/client.ts";
import { CliError } from "../core/errors.ts";
import { GUIDE, GUIDE_URL, WEB_GUIDE } from "./text.ts";

/**
 * `rightnow guide --check`: whether the guide RightNow's site serves is this release's guide, byte for byte. The binary
 * carries that page too (WEB_GUIDE), the installer checked the binary against the signed SHA256SUMS, and that file also lists the
 * guide (dist/agent-guide.md), so the hash below is the one the release key signed. Nothing about this machine is sent.
 */

/** The guide is a few KB. An answer larger than this is not it, and is not read further. */
const MAX_GUIDE = 256 * 1024;

const FOLLOW_LOCAL = "Follow this binary's own guide instead: rightnow guide --json.";

export function sha256(s: string | Uint8Array): string {
  return createHash("sha256").update(s).digest("hex");
}

/** The sha256 of the steps that this binary carries: an agent that reads one in parts sees by it that they belong together. */
export const GUIDE_SHA256: string = sha256(GUIDE);
/** The sha256 of the page for the site, as SHA256SUMS lists it for agent-guide.md. */
export const WEB_GUIDE_SHA256: string = sha256(WEB_GUIDE);

/** Where the check reads the guide: always GUIDE_URL, except the same path on a loopback RIGHTNOW_API_URL, for a self-test. */
export function guideUrl(env: Record<string, string | undefined> = process.env): string {
  const base = new URL(apiBase(env));
  return isLoopback(base.hostname) ? `${base.origin}/agents/optimize.md` : GUIDE_URL;
}

export interface GuideCheck {
  guide_url: string;
  release_sha256: string;
  web_sha256: string;
  same: true;
}

/** An answer read in pieces, and no further than the most that it can be. Null: it is longer. */
export async function capped(res: Pick<Response, "body">, most = MAX_GUIDE): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** The whole check's bound: its one try again and the pause before it included. */
const GUIDE_BOUND_MS = 20_000;

/**
 * The guide's page not read: the client's own words for why (api/client.ts unreachable or refusedOnTheWay, its cause in
 * error.data.cause, and the person's own step for a certificate or a proxy), then the binary's own guide to follow
 * meanwhile.
 */
function followLocal(u: CliError): CliError {
  const person = (u as CliError & { person?: string }).person;
  return Object.assign(new CliError(u.code, u.message, u.exit, `${u.hint} ${FOLLOW_LOCAL}`, u.data ? { data: u.data } : {}), person ? { person } : {});
}

const unread = (cause: NetCause | undefined, waitedMs: number): CliError => followLocal(unreachable(cause, waitedMs));

export async function checkGuide(env: Record<string, string | undefined> = process.env, signal?: AbortSignal, sleep?: (ms: number, signal: AbortSignal) => Promise<void>): Promise<GuideCheck> {
  const url = guideUrl(env);
  const started = Date.now();
  const timeout = AbortSignal.timeout(GUIDE_BOUND_MS);
  const stop = signal ? AbortSignal.any([timeout, signal]) : timeout;
  // One try again, after a broken connection, a body that did not arrive whole, or a 503 or a 429, when its pause (the
  // wait the site asked for, else 1 s) still fits the bound. A check its caller stopped tries no more.
  const tryAgain = async (attempt: number, s: number | null): Promise<boolean> => {
    const ms = (s ?? 1) * 1000;
    if (attempt > 0 || stop.aborted || Date.now() - started + ms >= GUIDE_BOUND_MS) return false;
    if (sleep) await sleep(ms, stop);
    else await new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer);
        stop.removeEventListener("abort", end);
        done();
      };
      const timer = setTimeout(end, ms);
      stop.addEventListener("abort", end, { once: true });
    });
    return !stop.aborted;
  };
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      // Never in Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
      res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/markdown, text/plain" }, redirect: "error", signal: stop, verbose: false });
    } catch (e) {
      const cause = signal?.aborted ? undefined : causeOf(e, timeout);
      if (cause === "reset" && (await tryAgain(attempt, null))) continue;
      throw unread(cause, Date.now() - started);
    }
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {});
      // The retry has a 20 s budget. If it cannot fit, pass the full requested wait to the caller.
      const busy = res.status === 503 || res.status === 429;
      const pause = busy
        ? retryAfterS(res.headers.get("Retry-After"), Number.MAX_SAFE_INTEGER)
        : null;
      if (busy && (await tryAgain(attempt, pause))) continue;
      // A proxy's or a firewall's refusal never reached the site: the step is the person's, as for any call.
      const way = refusedOnTheWay(res, null);
      if (way) throw followLocal(way);
      const hint = pause === null ? FOLLOW_LOCAL : `${FOLLOW_LOCAL} Wait ${pause} ${pause === 1 ? "second" : "seconds"} before checking the website again.`;
      const data = pause === null ? { status: res.status } : { status: res.status, retry_after_s: pause };
      throw new CliError("server", "RightNow's site did not serve the guide.", "network", hint, { data });
    }
    let bytes: Uint8Array | null;
    try {
      bytes = await capped(res);
    } catch (e) {
      const cause = signal?.aborted ? undefined : causeOf(e, timeout);
      if (cause === "reset" && (await tryAgain(attempt, null))) continue;
      throw unread(cause, Date.now() - started);
    }
    if (bytes === null) throw new CliError("server", "RightNow's site served something larger than the guide.", "network", FOLLOW_LOCAL);
    // An empty page, or one shorter than the length it named, did not arrive whole: it is no guide that differs. As any
    // read whose answer was not complete, it is server.
    const length = Number(res.headers.get("Content-Length"));
    if (bytes.byteLength === 0 || (Number.isFinite(length) && length > bytes.byteLength)) {
      if (await tryAgain(attempt, null)) continue;
      throw new CliError("server", "The guide did not arrive whole from RightNow's site.", "network", `Run rightnow guide --check --json again. ${FOLLOW_LOCAL}`);
    }
    const web = sha256(bytes);
    if (web !== WEB_GUIDE_SHA256) {
      throw new CliError("guide_differs", "The guide on RightNow's site is not this release's guide.", "refused", `${FOLLOW_LOCAL} A newer or older rightnow differs too: rightnow version --json names this one.`, {
        data: { release_sha256: WEB_GUIDE_SHA256, web_sha256: web },
      });
    }
    return { guide_url: url, release_sha256: WEB_GUIDE_SHA256, web_sha256: web, same: true };
  }
}
