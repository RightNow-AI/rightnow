import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repeatKey } from "../api/client.ts";
import { authed, type Session } from "../auth/session.ts";
import { CliError, usage } from "../core/errors.ts";
import { checkedWorkspaceId } from "../core/read-workspace.ts";
import { VERSION } from "../core/version.ts";
import type { Report } from "../machine/doctor.ts";
import type { StepKit } from "./local.ts";
import { answerFile, type StepAnswer, type StepVerdict } from "./step-check.ts";

/**
 * The result of a step kit's check as RightNow gets it, after the person saw this very body and said yes to it
 * (rightnow-step-verify.v1). It is built anew each time from the answer read member by member: closed words, figures and
 * digests, and what the CLI itself read of the GPUs. No path, no name of a computer or a person, no verdict of this CLI.
 * RightNow judges.
 */
export const REPORT_SCHEMA = "rightnow-step-verify.v1";
const ON = "step-check-on.json", SENT = "step-check-sent.json";

export interface StepMachine { maker: string | null; name: string | null; count: number | null; memory_gb: number | null; driver: string | null }
const plain = (v: string | null | undefined): string | null => (v ?? "").replace(/[^A-Za-z0-9 ._+()-]/g, " ").replace(/ +/g, " ").trim().slice(0, 64) || null;
const whole = (v: unknown, most: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= most ? Math.round(v) : null);
/** The GPUs as this CLI read them at the start of the check. What was not read is null. */
export function machineOfReport(m: Report): StepMachine {
  const g = m.gpu;
  return { maker: plain(g?.vendor), name: g?.name === "unknown" ? null : plain(g?.name), count: whole(g?.count, 1024), memory_gb: whole(g?.memory_gb, 1e6), driver: g?.driver === "unknown" ? null : plain(g?.driver) };
}
/** Written before the check starts, so that a result read later still says where it was measured. */
export function keepMachine(work: string, m: StepMachine, asRoot = false): void {
  for (const f of [ON, SENT]) rmSync(join(work, f), { force: true });
  writeFileSync(join(work, ON), JSON.stringify({ ...m, ...(asRoot && { as_root: true }) }), { mode: 0o600 });
}
/** Whether the person had the last check here run as root. It stays on this machine: the report has no member for it. */
export const ranAsRoot = (work: string): boolean => { try { return (JSON.parse(readFileSync(join(work, ON), "utf8")) as { as_root?: unknown }).as_root === true; } catch { return false; } };

export interface StepReport { body: Record<string, unknown>; sha256: string }
/** The GPUs the last check here ran on, as they were kept at its start. */
export function machineAt(work: string): StepMachine {
  try {
    const v = JSON.parse(readFileSync(join(work, ON), "utf8")) as Record<string, unknown>;
    const text = (x: unknown) => plain(typeof x === "string" ? x : null);
    return { maker: text(v.maker), name: text(v.name), count: whole(v.count, 1024), memory_gb: whole(v.memory_gb, 1e6), driver: text(v.driver) };
  } catch {
    return { maker: null, name: null, count: null, memory_gb: null, driver: null };
  }
}

/** The body, or null for a result that says nothing to RightNow: a word this CLI does not know, or a check that was cut short. */
export function reportOf(kit: StepKit, a: StepAnswer, work: string): StepReport | null {
  if (a.word === "unknown" || a.quick) return null;
  const on = machineAt(work);
  const own = kit.manifest.files.find(f => f.path === "manifest.json")!.sha256;
  const body = { schema: REPORT_SCHEMA, run_id: kit.manifest.run_id, kit: { sha256: kit.manifest.archive.sha256, manifest_sha256: kit.manifest_sha256, kit_manifest_sha256: own }, machine: on, check: answerFile(a), cli_version: VERSION };
  return { body, sha256: createHash("sha256").update(JSON.stringify(body)).digest("hex") };
}

const VERDICTS = ["verified", "below_our_measure", "failed", "not_comparable"] as const;
/** RightNow's verdict on this very report, once it answered. */
export function sentVerdict(work: string, r: StepReport | null): StepVerdict | null {
  if (r === null || !existsSync(join(work, SENT))) return null;
  try {
    const v = JSON.parse(readFileSync(join(work, SENT), "utf8")) as { sha256?: unknown; verdict?: unknown };
    return v.sha256 === r.sha256 ? VERDICTS.find(x => x === v.verdict) ?? null : null;
  } catch {
    return null;
  }
}

/** Only the exact report that the person reviewed is ever sent, and only by a command of its own. */
export function checkSend(o: { last?: boolean; post?: boolean; reportSha256?: string; retryReport?: boolean; reportWorkspace?: unknown }): void {
  if (o.retryReport) throw usage("This kind of kit needs no --retry-report: the same report sent twice counts once.", "Nothing was sent. Leave it out.");
  if (!o.post && o.reportSha256 === undefined && !o.reportWorkspace) return;
  if (!o.last || !o.post || !/^[a-f0-9]{64}$/.test(o.reportSha256 ?? "")) {
    throw usage("Review this result first. It is sent only with --last, --post and --report-sha256 from data.sha256.", "Nothing was sent. Read it with --last --json, show the person data.body, and send it only with their yes to that exact report.");
  }
}

/**
 * Send it once. The key is made of the body alone, so the same report after a lost answer is the same report to RightNow.
 * A session of another workspace is refused before anything leaves.
 */
export async function sendStepReport(kit: StepKit, r: StepReport, work: string, o: { reviewed: string; session: Session; workspace?: { id: string; slug: string }; still: () => boolean; timeoutMs?: number; signal?: AbortSignal }): Promise<StepVerdict> {
  if (r.sha256 !== o.reviewed || !o.still()) throw new CliError("verify_not_run", "The saved result is not the one that was reviewed.", "not_found", "Nothing was sent. Read it again with --last --json and show the person the new data.body.");
  if (o.workspace) {
    const me = await authed<{ workspace?: { id?: unknown; slug?: unknown } }>(o.session, { method: "GET", path: "/me", retry: false });
    if (checkedWorkspaceId(me.body?.workspace?.id) !== o.workspace.id || me.body?.workspace?.slug !== o.workspace.slug) {
      throw new CliError("other_workspace", "The report workspace does not match.", "auth", "Nothing was sent. Check the original workspace ID and slug with rightnow whoami --json.", { retry: false });
    }
  }
  const text = JSON.stringify(r.body);
  const answer = await authed<{ verdict?: unknown }>(o.session, { method: "POST", path: `/optimizations/${kit.manifest.run_id}/verify`, body: r.body, idempotencyKey: repeatKey("v", text), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) },
    () => { if (!o.still()) throw new CliError("verify_not_run", "The saved result changed before it was sent.", "not_found", "Nothing was sent. Read it again with --last --json."); });
  const verdict = VERDICTS.find(v => v === answer.body?.verdict);
  if (!verdict) throw new CliError("answer_lost", "RightNow took the report and its answer could not be read.", "network", "The same line, with the person's yes, asks for the answer once more. The same report counts once.", { retry: false });
  try { writeFileSync(join(work, SENT), JSON.stringify({ sha256: r.sha256, verdict }), { mode: 0o600 }); } catch { /* The answer stands. Only this machine's note of it is missing. */ }
  return verdict;
}
