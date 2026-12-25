import { createHash } from "node:crypto";
import { mayHaveReached, repeatKey } from "../api/client.ts";
import { authed, type Session } from "../auth/session.ts";
import { RETRY_MOST_S } from "../core/clock.ts";
import { isErrorCode } from "../core/codes.ts";
import { CliError, isWorkspaceMismatch } from "../core/errors.ts";
import { nextLine, nextStep, type Next } from "../core/output.ts";
import { checkedWorkspaceId, SLUG } from "../core/read-workspace.ts";
import type { VerifyBody } from "../verify/report.ts";
import { ownsVerifyDispatch, readVerifyDispatch, saveVerifyDispatch, verifyMeasurement, verifyOrigin, type detachedEnd, type LocalKit, type PreviousDispatch, type VerifyDispatch } from "./local.ts";

/** A dropped reply must mean the same thing to update, verify --last and deploy.
 * Older children reported interrupted writes as network or server errors. */
export function detachedPostUnknown(end: ReturnType<typeof detachedEnd>, post: boolean): boolean {
  if (!post) return false;
  if (end?.delivery_unknown || end?.code === "idempotency_key_reused") return true;
  if (end?.before_send) return false;
  if (!end || end.ok) return !end?.posted;
  if (!end.code || !isErrorCode(end.code)) return true;
  return end.code === "answer_lost" || end.code === "server" || end.code === "network";
}

export function uncertainPost(delay: unknown) {
  const wait = typeof delay === "number" && Number.isInteger(delay) && delay > 0 && delay <= RETRY_MOST_S;
  return { post_unconfirmed: true as const, ...(wait && { retry_after_s: delay }) };
}

export type ReportWorkspace = { id: string; slug: string };

export const readRun = (id: string, expected?: ReportWorkspace) => nextStep(["run"], { name: "id", value: id },
  expected && { workspace: expected.slug, "workspace-id": expected.id });

export function outstandingWait(previous: PreviousDispatch): number | undefined {
  if (!previous || previous === "blocked") return;
  const seconds = Math.ceil((previous.wait_until - Date.now()) / 1000);
  return seconds > 0 ? seconds : undefined;
}

/** A run read is safe. It does not establish whether this particular report arrived. */
export function lostDelivery(id: string, delay?: number, error?: CliError, expected?: ReportWorkspace): CliError {
  const read = readRun(id, expected);
  const status = uncertainPost(delay);
  const wait = status.retry_after_s ? "Wait " + status.retry_after_s + " s. " : "";
  return new CliError("answer_lost", "RightNow may have received the verification report.", "network",
    wait + "Confirm the original workspace. Read the run with " + nextLine(read, true) + ". The run cannot confirm this report. Review the saved check locally. Never resend automatically.",
    { next: [read], data: { ...error?.data, ...status } });
}

/** The body is always rebuilt from the validated result. Never submit a local
 * cache file. A retry must match both the reviewed digest and the original bytes. */
export function canRepeatReport(previous: PreviousDispatch, body: VerifyBody): previous is VerifyDispatch {
  // A process may have stopped before it could record a refusal, a wait or a
  // successful reply. Only a durably recorded lost reply opens one recovery.
  return !!previous && previous !== "blocked" && !!previous.model && previous.stage === "unknown" &&
    !outstandingWait(previous) && previous.body === JSON.stringify(body) && previous.key === repeatKey("v", previous.body);
}

type Delivery = {
  kit: LocalKit; session: Session; result: string; body: VerifyBody; previous: PreviousDispatch;
  beforeSend: () => void; current: () => boolean; timeoutMs: number;
  expected?: ReportWorkspace;
};

/** Run only inside withVerifySend. The service deduplicates within one workspace
 * and order. A new workspace, API destination or body is never a retry. */
export async function deliverReport(d: Delivery) {
  const { kit, session, result, body, previous, beforeSend, current, expected } = d;
  const id = kit.manifest.run_id;
  const path = `/optimizations/${id}/verify`;
  const lost = () => lostDelivery(id, outstandingWait(previous), undefined, expected);
  if (previous && !canRepeatReport(previous, body)) throw lost();
  const entered = readVerifyDispatch(kit, result);
  if (JSON.stringify(previous) !== JSON.stringify(entered)) throw lostDelivery(id, outstandingWait(entered), undefined, expected);
  let workspace = checkedWorkspaceId(session.creds.workspace.id);
  let identity: Session["creds"] | undefined;
  const workspaceError = (reason: "missing" | "different" | "renewed") => new CliError(
    reason === "different" ? "other_workspace" : "workspace_unverified",
    reason === "different" ? "The report workspace does not match."
      : reason === "renewed" ? "Your sign-in changed. Check the workspace again before sharing the report."
      : "The report workspace could not be confirmed.", "auth",
    "Check the original workspace ID and slug with rightnow whoami --json. Review the saved report again before sharing it.",
    { retry: false, ...(previous && { data: uncertainPost(outstandingWait(previous)) }) });
  if (expected || (!workspace && session.fixed)) {
    // Use the identity that actually made this read. A saved login may refresh
    // before /me, or change again while the reply is in flight.
    const me = await authed<{ workspace?: { id?: unknown; slug?: unknown } }>(session, {
      method: "GET", path: "/me", retry: false, timeoutMs: d.timeoutMs,
      beforeSend: () => { identity = session.creds; },
    }, beforeSend);
    workspace = checkedWorkspaceId(me.body?.workspace?.id);
    if (expected) {
      const slug = me.body?.workspace?.slug;
      if (!workspace || typeof slug !== "string" || !SLUG.test(slug)) throw workspaceError("missing");
      if (workspace !== expected.id || slug !== expected.slug ||
          (!session.fixed && session.creds.workspace.id !== workspace)) throw workspaceError("different");
      if (identity !== session.creds) throw workspaceError("renewed");
    }
  }
  if (!workspace) throw new CliError("other_workspace", "The workspace for this report could not be confirmed.", "auth",
    "Nothing was sent. Check the original workspace and run before continuing.");
  const scope = createHash("sha256").update(JSON.stringify([session.base, workspace])).digest("hex");
  const mismatch = () => new CliError("other_workspace", "This report belongs to a different workspace or API address.", "auth",
    "No report was sent by this command. Confirm the original workspace and API address before continuing.",
    { data: uncertainPost(undefined) });
  if (previous && previous.scope !== scope) throw mismatch();
  const text = JSON.stringify(body);
  const data: VerifyDispatch = {
    result, copy: verifyOrigin(kit), model: verifyMeasurement(kit), scope, body: text, key: previous?.key ?? repeatKey("v", text),
    stage: previous ? "retried" : "sending", wait_until: 0,
  };
  let recorded = false;
  // The session can check readiness more than once before a single POST.
  // Publish only in the transport's last synchronous hook. A refused selection
  // must neither create an outstanding send nor consume an approved retry.
  const recordSend = () => {
    if (expected && identity !== session.creds) {
      if (!session.fixed && session.creds.workspace.id !== workspace) throw workspaceError("different");
      throw workspaceError("renewed");
    }
    if (!session.fixed && session.creds.workspace.id !== workspace) throw mismatch();
    if (!recorded) {
      try {
        recorded = saveVerifyDispatch(kit, data, () => current() &&
          JSON.stringify(readVerifyDispatch(kit, result)) === JSON.stringify(previous));
      } catch (e) {
        if (e instanceof CliError && e.code === "kit_busy") throw e;
        // A failed local write always stops before dispatch.
      }
      if (!recorded) {
        beforeSend();
        throw new CliError("local_write", "This machine could not save the report for recovery.", "machine",
          "Nothing was sent. Check the private cache folder before sharing this report.");
      }
    }
    if (JSON.stringify(readVerifyDispatch(kit, result)) !== JSON.stringify(data)) throw lost();
  };
  try {
    const reply = await authed<Record<string, unknown>>(session, {
      method: "POST", path, body, idempotencyKey: data.key, retry: false, timeoutMs: d.timeoutMs, beforeSend: recordSend,
    }, beforeSend);
    return { reply: reply.body, dispatched: data };
  } catch (e) {
    const conflict = e instanceof CliError && e.code === "idempotency_key_reused";
    const unknown = mayHaveReached(e, path) || !(e instanceof CliError);
    const delay = e instanceof CliError && typeof e.data?.retry_after_s === "number" ? e.data.retry_after_s : undefined;
    if (recorded) {
      const stage = conflict ? "conflict" : previous ? "retried" : "unknown";
      try {
        // A definite refusal of this call cannot resolve an earlier lost reply.
        // A refused second request is still the one allowed replay. Never
        // restore the first unknown or forget a later Retry-After.
        saveVerifyDispatch(kit, conflict || unknown || previous ? { ...data, stage, wait_until: delay ? Date.now() + delay * 1000 : 0 } : null,
          () => ownsVerifyDispatch(kit, data));
      } catch { /* The pre-dispatch record remains. Never infer acceptance. */ }
    }
    if (conflict) {
      const read = readRun(id, expected);
      throw new CliError(e.code, e.message, e.exit, "Do not submit this report again. Check the original workspace and run with " + nextLine(read, true),
        { next: [read], data: uncertainPost(undefined) });
    }
    if (unknown || (previous && e instanceof CliError && !isWorkspaceMismatch(e) && !["verify_not_run", "call_cancelled", "local_write"].includes(e.code))) {
      throw lostDelivery(id, delay, e instanceof CliError ? e : undefined, expected);
    }
    // A refreshed sign-in can enter the guard again after a refused POST.
    // The first request did leave this machine, even if the next one did not.
    if (recorded && !previous && e instanceof CliError && e.code === "call_cancelled") {
      throw new CliError("call_cancelled", "Stopped after the report request was refused.", "stopped",
        "Stopped before another attempt. Review the saved result with kit verify --last before sharing it.", { retry: false });
    }
    throw e;
  }
}

export function unconfirmedReport(read?: Next, delay?: number, recheck = false, review = false): string {
  const when = delay ? "Wait " + delay + " s, then check" : "Check";
  const where = read ? "with " + nextLine(read) : "in the console";
  const retry = recheck ? " To measure again separately, run a foreground check on an idle GPU and keep the report local." : "";
  const choice = review
    ? "Never resend automatically. Review data.body and data.sha256 with --last --json on these folders. Only if you approve one retry, add --retry-report to the original --last --post command with --model and --report-sha256. It reuses the original key and identical bytes."
    : "Do not send it again.";
  return "RightNow may already have received the verification report. " + when + " the run " + where +
    ". The run cannot confirm this report. " + choice + retry;
}

export function reportUnavailable(id: string, delay?: number, localOnly = false): CliError {
  const read = localOnly ? undefined : readRun(id);
  return new CliError("answer_lost", "The verification reply was lost and no current result is available.", "network",
    "Nothing was switched. " + unconfirmedReport(read, delay, true),
    { ...(read && { next: [read] }), data: uncertainPost(delay) });
}
