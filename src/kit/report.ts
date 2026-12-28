import { checkedApiBase, retryAfterS, USER_AGENT } from "../api/client.ts";
import { sleep } from "../core/clock.ts";
import { freshen, isKitKey, type Session } from "../auth/session.ts";
import { ERRORS } from "../core/codes.ts";
import { CliError, reportedHint, supportPage } from "../core/errors.ts";
import { ID } from "./manifest.ts";

/**
 * A kit refusal told to RightNow (contracts/rightnow-kit-report.v1.schema.json): one closed code and nothing else, so
 * RightNow learns that a kit it delivered was refused, or that its verify program crashed, on a customer's machine. No
 * path, file name, message, log line or exit number is ever sent. The original refusal and exit stay unchanged.
 * reported is true only on confirmed delivery. False includes skipped, refused and unconfirmed reports.
 */

/** The refusals of `kit pull` (and `rightnow update`, which pulls) that are reported. */
export const PULL_REPORTS = ["kit_signature_bad", "kit_key_unknown", "kit_manifest_invalid", "kit_archive_invalid"] as const;

/** Every word a report may carry: the pull refusals, and a verify program that crashed under --post. */
export const REPORT_CODES = [...PULL_REPORTS, "kit_verify_failed"] as const;
/**
 * The word for a kit that names something later than this CLI. Most often this CLI is only old. Where nothing later exists,
 * RightNow sealed that kit wrongly, and this alone tells it. Shut until RightNow takes the word: it refuses one it does not know.
 */
export const NEWER_REPORT = { open: false, code: "kit_newer_than_cli" as const };
export type ReportCode = (typeof REPORT_CODES)[number] | typeof NEWER_REPORT.code;

/**
 * The CLI's own codes for a refused kit, each with the closed word its report carries. An archive whose sha256 matched
 * but whose files differ from the signed list (kit_content_invalid) is told as kit_archive_invalid, the word RightNow reads.
 */
const REPORTED_AS: Readonly<Record<string, (typeof PULL_REPORTS)[number]>> = {
  kit_signature_bad: "kit_signature_bad",
  kit_key_unknown: "kit_key_unknown",
  kit_manifest_invalid: "kit_manifest_invalid",
  kit_archive_invalid: "kit_archive_invalid",
  kit_content_invalid: "kit_archive_invalid",
};

/** The most a report holds back the CLI's own refusal, over both its tries. */
export const REPORT_BOUND_MS = 3_000;

/** Token refreshes a report started and that may outlive its bound. */
const refreshing = new Set<Promise<boolean>>();

/**
 * Resolves once every token refresh a report started has ended. The CLI waits for it before the process ends: the
 * server rotates the refresh token, so a process that ended first would leave a used one saved and end the sign-in.
 */
export async function reportsSettled(): Promise<void> {
  await Promise.allSettled([...refreshing]);
}

/**
 * POST /optimizations/{run}/kit/report with the session's bearer and exactly {"code": <code>}. One try, and one more
 * only on a network error or 5xx when Retry-After fits the remaining time. A 4xx is final. The whole, reading the session
 * included (`session` may be the saved sign-in's reader), is bounded by `boundMs` (3 s): past it the request is
 * cancelled without confirming delivery. With no session nothing is sent. An access token within a minute of its
 * end is refreshed first, as every call does (a verify can run for hours, and an access token lives one): the bound
 * never cuts that refresh off, it only keeps the report from being sent, and reportsSettled() waits for it. A refresh
 * that fails sends nothing. true only when RightNow took it (2xx). Never throws.
 */
export async function sendReport(session: Session | (() => Promise<Session>), runId: string, code: ReportCode, o: { boundMs?: number; signal?: AbortSignal } = {}): Promise<boolean> {
  if (o.signal?.aborted || !ID.test(runId) || !(code === NEWER_REPORT.code ? NEWER_REPORT.open : REPORT_CODES.includes(code))) return false;
  const bound = o.boundMs ?? REPORT_BOUND_MS;
  const deadline = performance.now() + bound;
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  const stopped = () => ctl.signal.aborted || performance.now() >= deadline;
  const late = new Promise<false>(done => {
    ctl.signal.addEventListener("abort", () => done(false), { once: true });
  });
  const timer = setTimeout(stop, bound);
  o.signal?.addEventListener("abort", stop, { once: true });
  let s: Session | null = null;
  const once = async (first: boolean): Promise<"taken" | "again" | "final"> => {
    try {
      s ??= typeof session === "function" ? await session().catch(() => null) : session;
      if (!s || stopped()) return "final";
      // A kit key downloads and does nothing else: its report would only be refused.
      if (isKitKey(s)) return "final";
      // Reports use their own fetch. Validate the session destination before
      // refreshing and keep that same checked address through the send.
      let base: string;
      try { base = checkedApiBase(s.base); } catch { return "final"; }
      const r = freshen(s).then(
        () => true,
        () => false,
      );
      refreshing.add(r);
      const fresh = await r.finally(() => refreshing.delete(r));
      if (!fresh || stopped()) return "final";
      const res = await fetch(`${base}/optimizations/${runId}/kit/report`, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${s.creds.access_token}` },
        body: JSON.stringify({ code }),
        redirect: "error",
        signal: ctl.signal,
        // The bearer never reaches Bun's request log (as every request rightnow sends: api/client.ts).
        verbose: false,
      });
      await res.body?.cancel().catch(() => {});
      if (res.status >= 200 && res.status < 300) return "taken";
      if (res.status < 500 || !first) return "final";
      // A best-effort report must not retry early or delay the original refusal beyond its bound.
      const retryAt = performance.now() + (retryAfterS(res.headers.get("Retry-After")) ?? 0) * 1000;
      if (retryAt >= deadline) return "final";
      // A timer can wake just before the requested interval. Use the same monotonic clock as the deadline.
      while (!stopped() && performance.now() < retryAt) {
        await sleep(Math.max(1, Math.ceil(retryAt - performance.now())), ctl.signal);
      }
      return stopped() ? "final" : "again";
    } catch {
      return stopped() ? "final" : "again";
    }
  };
  const tries = (async () => {
    for (let i = 0; i < 2; i++) {
      const r = await once(i === 0);
      if (r !== "again") return r === "taken";
    }
    return false;
  })();
  try {
    return await Promise.race([tries, late]);
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", stop);
    ctl.abort();
  }
}

/**
 * A pull refusal reported, then thrown as it was, with `reported` added to its data. Any other error is returned as it
 * is and nothing is sent, and so is an archive this machine could not write (`local_write`: a full disk, a folder that
 * refuses a file), since the kit RightNow delivered was not at fault. One that is only `newer` than this CLI has a word of
 * its own. Only `post` (--post) sends.
 */
export async function reportPullRefusal(e: unknown, session: Session, runId: string, post = false, signal?: AbortSignal): Promise<unknown> {
  if (!(e instanceof CliError) || !Object.hasOwn(REPORTED_AS, e.code) || e.data?.local_write === true) return e;
  const later = e.data?.newer === true;
  if (later && !(post && NEWER_REPORT.open)) return e;
  const code = later ? NEWER_REPORT.code : REPORTED_AS[e.code]!;
  // Without --post the whole report is skipped, including its refresh and retry. Keep the original refusal and exit.
  const reported = post && await sendReport(session, runId, code, { signal });
  const message = post ? e.message : `${e.message} Report code ${code} stayed on this machine.`;
  // An unknown signing key calls for a version check on this copy. Keep help separate from the action.
  const update = code === "kit_key_unknown";
  const step = update ? ERRORS.kit_key_unknown.say : e.hint;
  const hint = reported ? reportedHint(step) : step;
  const page = supportPage(ID.test(runId) ? runId : null);
  const guidance = update ? `${hint}\nOptional help  ${page}` : hint;
  const refusal = new CliError(e.code, message, e.exit, guidance, { next: e.next, human: e.human, data: { ...e.data, reported } });
  // Never split a URL across lines. A long run ID can stand beside the general help link.
  if (update && page.length > 78) Object.assign(refusal, { person: `${hint}\nOptional help  ${supportPage()}\nRun  ${runId}` });
  return refusal;
}

/**
 * Count a program error, an unexpected signal or a timeout. A program that
 * could not start or that the CLI was asked to stop is not a crash.
 */
export function verifyCrashed(code: string | null | undefined, data?: Record<string, unknown>): boolean {
  if (code === "kit_step_timeout") return true;
  // The program ran and ended so when its log goes with the error (a private kit's carries no log_tail).
  return code === "kit_step_failed" && (Array.isArray(data?.log_tail) || typeof data?.log === "string");
}
