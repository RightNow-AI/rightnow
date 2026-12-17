import { USER_AGENT } from "../api/client.ts";
import { freshen, type Session } from "../auth/session.ts";
import { CliError, reportedHint } from "../core/errors.ts";
import { ID } from "./manifest.ts";

/**
 * A kit refusal told to RightNow (contracts/rightnow-kit-report.v1.schema.json): one closed code and nothing else, so
 * RightNow learns that a kit it delivered was refused, or that its verify program crashed, on a customer's machine. No
 * path, file name, message, log line or exit number is ever sent. Fire and forget: the CLI's own refusal is what the
 * person sees, its exit code and error stay as they are, and nothing is printed whether the report went or not.
 */

/** The refusals of `kit pull` (and `rightnow update`, which pulls) that are reported. */
export const PULL_REPORTS = ["kit_signature_bad", "kit_key_unknown", "kit_manifest_invalid", "kit_archive_invalid"] as const;

/** Every word a report may carry: the pull refusals, and a verify program that crashed under --post. */
export const REPORT_CODES = [...PULL_REPORTS, "kit_verify_failed"] as const;
export type ReportCode = (typeof REPORT_CODES)[number];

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
 * only when the first did not reach RightNow or RightNow answered 5xx. A 4xx is final. The whole, reading the session
 * included (`session` may be the saved sign-in's reader), is bounded by `boundMs` (3 s): past it the request is
 * cancelled and the report counts as not sent. With no session nothing is sent. An access token within a minute of its
 * end is refreshed first, as every call does (a verify can run for hours, and an access token lives one): the bound
 * never cuts that refresh off, it only keeps the report from being sent, and reportsSettled() waits for it. A refresh
 * that fails sends nothing. true only when RightNow took it (2xx). Never throws.
 */
export async function sendReport(session: Session | (() => Promise<Session>), runId: string, code: ReportCode, o: { boundMs?: number } = {}): Promise<boolean> {
  if (!ID.test(runId) || !REPORT_CODES.includes(code)) return false;
  const bound = o.boundMs ?? REPORT_BOUND_MS;
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((done) => {
    timer = setTimeout(() => {
      ctl.abort();
      done(false);
    }, bound);
  });
  let s: Session | null = null;
  const once = async (): Promise<"taken" | "again" | "final"> => {
    try {
      s ??= typeof session === "function" ? await session().catch(() => null) : session;
      if (!s || ctl.signal.aborted) return "final";
      const r = freshen(s).then(
        () => true,
        () => false,
      );
      refreshing.add(r);
      const fresh = await r.finally(() => refreshing.delete(r));
      if (!fresh || ctl.signal.aborted) return "final";
      const res = await fetch(`${s.base}/optimizations/${runId}/kit/report`, {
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
      return res.status >= 500 ? "again" : "final";
    } catch {
      return ctl.signal.aborted ? "final" : "again";
    }
  };
  const tries = (async () => {
    for (let i = 0; i < 2; i++) {
      const r = await once();
      if (r !== "again") return r === "taken";
    }
    return false;
  })();
  try {
    return await Promise.race([tries, late]);
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
}

/**
 * A pull refusal reported, then thrown as it was, with `reported` added to its data. Any other error is returned as it
 * is and nothing is sent, and so is an archive this machine could not write (`local_write`: a full disk, a folder that
 * refuses a file), since the kit RightNow delivered was not at fault.
 */
export async function reportPullRefusal(e: unknown, session: Session, runId: string): Promise<unknown> {
  if (!(e instanceof CliError) || !Object.hasOwn(REPORTED_AS, e.code) || e.data?.local_write === true) return e;
  const reported = await sendReport(session, runId, REPORTED_AS[e.code]!);
  // The hint says rightnow told RightNow only when RightNow took the report: never a report that did not go.
  return new CliError(e.code, e.message, e.exit, reported ? reportedHint(e.hint) : e.hint, { next: e.next, human: e.human, data: { ...e.data, reported } });
}

/**
 * Did the kit's verify program crash: exit with an error, or run past its time limit? A program that could not start
 * at all, or that was stopped from outside, is not a crash of the kit.
 */
export function verifyCrashed(code: string | null | undefined, data?: Record<string, unknown>): boolean {
  if (code === "kit_step_timeout") return true;
  return code === "kit_step_failed" && Array.isArray(data?.log_tail);
}
