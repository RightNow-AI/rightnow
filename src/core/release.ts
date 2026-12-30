import { verify, type KeyObject } from "node:crypto";
import { newerThan } from "../newer.ts";

export const DAY = 86_400_000;
export const RELEASE_FILE = "RELEASE.json";
export const RELEASE_SIG = RELEASE_FILE + ".sig";
export const FIRST_SHARE = 5;
export type Channel = "latest" | "stable";
export interface Release {
  schema: "rightnow-release.v1";
  version: string;
  channel: Channel;
  /** UTC day of this decision. Wider offers also name the original publication day. */
  day: string;
  published_day?: string;
  minimum?: string;
  share: number;
  stopped: boolean;
}

export const releaseNumber = (v: unknown): v is string =>
  typeof v === "string" && /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/.test(v);
export const releaseDay = (now: number): string => new Date(now).toISOString().slice(0, 10);
export const realDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && releaseDay(Date.parse(v)) === v;

// One spelling, including the newline. Duplicate members and extra fields have no spelling here.
export function releaseBytes({ schema, version, channel, day, published_day, minimum, share, stopped }: Release): Buffer {
  return Buffer.from(JSON.stringify({ schema, version, channel, day, published_day, minimum, share, stopped }) + "\n");
}

export function firstRelease(version: string, now = Date.now()): Buffer {
  if (!releaseNumber(version)) throw new Error("Invalid release version.");
  return releaseBytes({ schema: "rightnow-release.v1", version, channel: "latest", day: releaseDay(now), share: FIRST_SHARE, stopped: false });
}

// The separate signature binds the announcement to the very same list as the installers.
// Its share can change while the release artifacts and their signature stay the same.
export const releaseMessage = (bytes: Uint8Array, sums: Uint8Array): Buffer => Buffer.concat([bytes, sums]);

export function readRelease(bytes: Uint8Array, signature: Uint8Array, sums: Uint8Array, key: KeyObject,
  requested: string, lastDay: string, signingTime?: number): Release | null {
  try {
    if (bytes.length > 1024 || signature.length !== 64 || !releaseNumber(requested) ||
        !verify(null, releaseMessage(bytes, sums), key, signature)) return null;
    const r: Release = JSON.parse(Buffer.from(bytes).toString("utf8"));
    if (r.schema !== "rightnow-release.v1" || r.version !== requested ||
        (r.channel !== "latest" && r.channel !== "stable") || typeof r.stopped !== "boolean" ||
        !Number.isInteger(r.share) || r.share < 0 || r.share > 100 ||
        !realDay(r.day) || r.day < lastDay || (signingTime !== undefined && r.day > releaseDay(signingTime)) ||
        (r.published_day !== undefined && (!realDay(r.published_day) || r.published_day > r.day)) ||
        (r.minimum !== undefined && !releaseNumber(r.minimum)) ||
        !releaseBytes(r).equals(bytes)) return null;
    return r;
  } catch { return null; }
}

/** Compare two signed decisions. A stop outranks every offer for that version on the same day. */
export function advanceOffer(r: Release, last: Release | null): Release | null {
  if (!last) return r;
  if (!realDay(last.day) || !releaseNumber(last.version) || last.day > r.day || newerThan(last.version, r.version) ||
      (last.minimum !== undefined && !releaseNumber(last.minimum))) return null;
  if (last.version === r.version && last.day === r.day && !r.stopped &&
      (last.stopped || last.share < r.share || (last.channel === "latest" && r.channel === "stable"))) return null;
  return last.minimum && (!r.minimum || newerThan(last.minimum, r.minimum)) ? { ...r, minimum: last.minimum } : r;
}

export function offered(r: Release, channel: Channel, number: number): boolean {
  if (!Number.isInteger(number) || number < 0 || number >= r.share || r.stopped) return false;
  if (r.minimum && newerThan(r.minimum, r.version)) return false;
  // Only the signer can widen the offer. A day gives no hour, so count from its end.
  const age = Date.parse(r.day) - Date.parse(r.published_day ?? r.day) - DAY;
  if (r.channel === "stable" ? age < 7 * DAY : r.share > FIRST_SHARE && age < DAY) return false;
  return channel === "latest" || r.channel === "stable";
}
