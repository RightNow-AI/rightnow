// CSV carries codes as strings. Restrict them to the HTTP error ranges.
const httpFailure = (value: unknown) => typeof value === "number"
  ? Number.isInteger(value) && value >= 400 && value < 600
  : typeof value === "string" && /^[45][0-9]{2}$/.test(value.trim());
const failedStatus = (value: unknown) => typeof value === "string" &&
  /^(failure|failed|error|cancelled|canceled|timeout|timed[_ -]out|incomplete)$/i.test(value.trim());

type Failure = "error" | "content_filter" | null;

function finishFailure(reason: unknown): Failure {
  if (typeof reason === "string" && /^content_filter$/i.test(reason.trim())) return "content_filter";
  return failedStatus(reason) ? "error" : null;
}

/** Only read explicit response metadata. Never interpret the generated text. */
function reportedFailure(row: Record<string, unknown>): Failure {
  if (httpFailure(row.status) || httpFailure(row.status_code) || failedStatus(row.status)) return "error";
  if (typeof row.type === "string" && /^error$/i.test(row.type.trim())) return "error";
  if (typeof row.object === "string" && /^error$/i.test(row.object.trim())) return "error";
  // Some exports include an empty error column on every successful row.
  if (row.error === true || (typeof row.error === "number" && row.error !== 0) ||
      (row.error !== null && typeof row.error === "object") ||
      (typeof row.error === "string" && !/^(|false|0|no|none|null)$/i.test(row.error.trim()))) return "error";
  return finishFailure(row.finish_reason);
}

/** A failed response may still carry aggregate usage, including from a failed choice. */
export function completionFailure(row: Record<string, unknown>): Failure {
  const top = reportedFailure(row);
  if (top || !Array.isArray(row.choices)) return top;
  for (const choice of row.choices) {
    if (!choice || typeof choice !== "object" || Array.isArray(choice)) return "error";
    const failure = reportedFailure(choice);
    if (failure) return failure;
  }
  return null;
}
