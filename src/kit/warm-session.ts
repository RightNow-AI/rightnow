import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { CliError, describeUnexpected, usage } from "../core/errors.ts";
import type { Result } from "../core/output.ts";

interface Attempt {
  dir: string;
  model: string;
  id: string;
  started: string;
  ended?: string;
  stop: AbortController;
  done?: Promise<void>;
  outcome?: { warmed: boolean; run: string } | { error: Pick<CliError, "code" | "exit"> };
}

const missing = () => new CliError("not_found", "This connection has no matching warm-up.",
  "not_found", "Check the original machine and connection. Do not start another warm-up to read its status.", { retry: false });
const busy = () => new CliError("call_running", "A warm-up is already in progress on this connection.",
  "refused", "Use only its original rightnow_kit_status poll. Never start a second warm-up to check progress.", { retry: false });

/**
 * One standalone warm-up belongs to one stdio session. It has no detached
 * verifier, no report, no persistent record and no permission to start a
 * service. A status read cannot invoke a program, even after a reconnect.
 */
export class WarmSession {
  private current?: Attempt;
  private closed = false;

  private state(job: Attempt, command: "kit warm" | "kit status", existing = false): Result {
    const base = { warm_id: job.id, started_utc: job.started, ...(job.ended && { ended_utc: job.ended }),
      kit_dir: job.dir, model_dir: job.model, fresh_verification: false, ...(existing && { reused: true }) };
    if (!job.outcome) return {
      command,
      data: { ...base, state: "running", poll_after_s: 5,
        poll: { tool: "rightnow_kit_status", arguments: { dir: job.dir, "warm-id": job.id } } },
    };
    if ("error" in job.outcome) {
      const e = job.outcome.error;
      // The program's text, logs and possible retry command do not belong
      // in a read-only status response.
      throw new CliError(e.code, "The standalone warm-up did not finish successfully.", e.exit,
        "Check the original kit and model folders. Do not retry automatically.",
        { data: { ...base, state: "failed" }, retry: false });
    }
    return { command, data: { ...base, state: "finished", run_id: job.outcome.run, warmed: job.outcome.warmed,
      reason: job.outcome.warmed ? null : "no_warm_step" } };
  }

  read(dir: string, id: string): Result {
    const job = this.current;
    if (this.closed || !job || job.id !== id || job.dir !== dir) throw missing();
    return this.state(job, "kit status");
  }

  beforeForeground(): void {
    if (this.current && !this.current.outcome) throw busy();
  }

  start(dir: string, model: string, run: (signal: AbortSignal) => Promise<Result>, signal?: AbortSignal): Result {
    if (!isAbsolute(dir) || !isAbsolute(model)) throw usage("Use the exact absolute kit and model folders for a session warm-up.");
    if (this.closed || signal?.aborted) throw missing();
    const previous = this.current;
    // Repeating a lost response for this pair is a read, even if it just ended.
    if (previous && previous.dir === dir && previous.model === model) return this.state(previous, "kit warm", true);
    this.beforeForeground();
    const job: Attempt = { dir, model, id: randomUUID(), started: new Date().toISOString(), stop: new AbortController() };
    this.current = job;
    const cancel = () => job.stop.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    job.done = (async () => {
      try {
        const answer = await run(job.stop.signal);
        const data = answer.data as { run_id?: unknown; kit_dir?: unknown; warmed?: unknown; reason?: unknown };
        if (job.stop.signal.aborted || data.kit_dir !== dir || typeof data.run_id !== "string" || !data.run_id ||
            !(data.warmed === true || (data.warmed === false && data.reason === "no_warm_step"))) throw missing();
        job.outcome = { warmed: data.warmed, run: data.run_id };
      } catch (error) {
        const { code, exit } = describeUnexpected(error);
        job.outcome = { error: { code, exit } };
      } finally {
        job.ended = new Date().toISOString();
        signal?.removeEventListener("abort", cancel);
      }
    })();
    return this.state(job, "kit warm");
  }

  async close(): Promise<void> {
    this.closed = true;
    const job = this.current;
    job?.stop.abort();
    await job?.done;
    this.current = undefined;
  }
}
