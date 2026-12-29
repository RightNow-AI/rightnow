import { sessionDates, signInTime } from "./api/client.ts";
import type { Command } from "./commands.ts";
import type { Result } from "./core/output.ts";

export const RENEWS = "This sign-in renews by itself. Nobody has to sign in again because of expires_utc.";

/**
 * A short access pass and the end of a renewable sign-in can be different dates. The pass renews by itself, so its own hour is
 * never told as an end. Where RightNow names the end of the sign-in, that day is told, and an end that cannot be read is no promise.
 */
export function signInDay(body: Record<string, unknown>, ordinary: boolean): { session_expires_utc?: string; expires_note?: string } {
  const named = body.session_expires_utc ?? body.sign_in_expires_utc ?? body.refresh_expires_utc, end = signInTime(named);
  if (end) return { session_expires_utc: end, expires_note: `This sign-in ends on ${end.slice(0, 10)} UTC.` };
  return ordinary && named == null ? { expires_note: RENEWS } : {};
}

export function datedResult(result: Result, dates: Record<string, unknown> = {}): Result {
  const body = result.data as Record<string, unknown> | null;
  if (result.command !== "login" || body?.state !== "signed_in") return result;
  const { expires_note, ...rest } = body;
  const day = signInDay({ ...dates, ...rest }, expires_note === RENEWS);
  return { ...result, data: { ...rest, ...day }, text: result.text && day.session_expires_utc ? result.text + "\n" + day.expires_note : result.text };
}

/** Decorate the completed result only. Pending browser and device handoffs pass through unchanged. */
export const withSignInDay = (c: Command): Command => c.words.join(" ") !== "login" ? c
  : { ...c, run: async (p, io) => {
    const dates = {};
    return sessionDates.run(dates, async () => datedResult(await c.run(p, io), dates));
  } };
