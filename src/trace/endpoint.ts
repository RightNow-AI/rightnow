/**
 * Only copy conventional loopback addresses into trace progress or runnable examples.
 * Use the original spelling. URL normalization could hide a private prefix, query or fragment.
 * This is an output rule only. The collector and recorder still use the supplied address.
 */
export function showTraceEndpoint(raw: unknown, kind: "url" | "upstream"): boolean {
  if (typeof raw !== "string") return false;
  const address = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?(\/(?:metrics)?)?$/.exec(raw);
  return address !== null && (kind === "url" ? address[1] === "/metrics" : address[1] !== "/metrics");
}
