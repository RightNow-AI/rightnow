import { CliError, OPTIMIZATIONS_PAGE } from "./core/errors.ts";
import { isModelId, singleName } from "./machine/hf.ts";
import { GPU_KIND } from "./one-job.ts";

export const CALL_TODAY = "A kit runs in a Python program on Linux. Another language, a phone or a browser calls that program on a server.";

// Only the check and order paths accept an unqualified name. No inference from local history.
export { singleName };
export const hubName = (name: string): boolean => isModelId(name) || singleName(name);
/** Only the answer can add an owner. Once named, the owner has to match too. */
export function sameModel(asked: unknown, answer: unknown): answer is string {
  if (typeof asked !== "string" || typeof answer !== "string" || asked.length > 193 || answer.length > 193 || !hubName(asked) || !hubName(answer)) return false;
  const name = asked.toLowerCase(), reply = answer.toLowerCase();
  return reply === name || singleName(asked) && reply.endsWith(`/${name}`);
}
export const hubNameLine = (model: string): string => `On Hugging Face this model is ${model}.`;

export function nameNeeded(_name: string): CliError {
  return new CliError("order_invalid", "RightNow could not check this name without an organization.", "refused",
    "Give the whole name on Hugging Face as ORG/NAME, or use the link to the model's page.", { retry: false });
}

/** Use the submitted fields only. Never forward a link, a code, or words from the refusal. */
export function forOwner(request: unknown): { for_owner: string } | undefined {
  const body = request as { hf_repo?: unknown; gpu_kind?: unknown; gpu_count?: unknown; candidates?: unknown } | null;
  if (typeof body?.hf_repo !== "string" || !hubName(body.hf_repo)) return;
  const rows = body.candidates ?? [body];
  if (!Array.isArray(rows) || !rows.length || rows.length > 4) return;
  const gpus: string[] = [];
  for (const row of rows) {
    if (typeof row?.gpu_kind !== "string" || !GPU_KIND.test(row.gpu_kind) || !Number.isSafeInteger(row.gpu_count) || row.gpu_count < 1) return;
    gpus.push(`${row.gpu_count}x ${row.gpu_kind}`);
  }
  return { for_owner: `Please authorize the RightNow CLI sign-in for orders in our workspace. I want to run ${body.hf_repo} on ${gpus.join(" or ")}. Approval alone costs nothing and starts no run. Review the setup at ${OPTIMIZATIONS_PAGE}/new` };
}
