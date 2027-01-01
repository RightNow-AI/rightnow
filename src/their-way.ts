/**
 * RightNow's own word beside a model that it may not read: today its owner's computer can bring it. It comes only while such a
 * check is open, so the step is right without the public list. An answer that lacks the word says nothing: the list decides then.
 */
const WORD = "own_computer", ASKS = ["/check", "/look", "/optimizations"];
const member = (v: unknown, name: string): unknown => v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>)[name] : undefined;
let said = false;
/** Whether that word stands at the top of this answer or this row. */
export const saysWay = (row: unknown): boolean => member(row, "way") === WORD;
export const wayOpen = (): boolean => said;
/** Each new answer about a model takes the place of the one before. */
export function hearWay(method: string, path: string, body: unknown): void {
  if (method === "POST" && ASKS.includes(path)) said = saysWay(body) || saysWay(member(member(body, "error"), "data"));
}
