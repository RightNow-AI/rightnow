import { createHash, createPublicKey, verify } from "node:crypto";
import { USER_AGENT } from "../api/client.ts";
import { VERSION } from "../core/version.ts";
import { RELEASE_KEY } from "./release-key.ts";

/**
 * This rightnow's own program for another computer, as RightNow released it, to lie beside a kit that goes where no
 * internet is. The release's list of sums is held to the pinned key, and the program and its notices to that list, as the
 * installer does. The list names no version, and an older one is signed as well: the notices say which release it is, as our
 * own publishing reads it (scripts/publish.ts). A program that fails one of these is never handed on.
 */
export const RELEASES = "https://releases.rightnowai.co/rightnow-cli";
export const NOTICES = "THIRD-PARTY-NOTICES.txt";
const SUMS = "SHA256SUMS", SIG = "SHA256SUMS.sig", MB = 1e6, MOST = 400 * MB;
/** Why it is not there: no way to that place, no release of this version, one that is not as signed, or not in time. */
export type NoProgram = "not_reached" | "not_released" | "not_as_signed" | "too_slow";
export interface Program { name: string; bytes: Buffer; sums: Buffer; signature: Buffer; notices: Buffer }
export interface ProgramOptions { signal?: AbortSignal; /** How long all of it may take. */ withinMs: number; /** Tests alone: another place, another key, another version. */ from?: string; key?: string; version?: string }

export const programUrl = (name: string, o: Pick<ProgramOptions, "from" | "version"> = {}): string => `${o.from ?? RELEASES}/${o.version ?? VERSION}/${name}`;

class Not extends Error { constructor(readonly why: NoProgram) { super(why); } }
async function get(name: string, most: number, o: ProgramOptions, stop: AbortSignal): Promise<Buffer> {
  const res = await fetch(programUrl(name, o), { headers: { "User-Agent": USER_AGENT, "Accept-Encoding": "identity" }, redirect: "error", signal: stop, verbose: false } as RequestInit);
  if (!res.ok || res.body === null) { await res.body?.cancel().catch(() => undefined); throw new Not(res.status === 404 ? "not_released" : "not_reached"); }
  const parts: Uint8Array[] = [];
  let have = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    if ((have += part.length) > most) throw new Not("not_as_signed");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** `target`: as a release names it, linux-x64. The person's own stop is thrown on, and everything else is a word. */
export async function signedProgram(target: string, o: ProgramOptions): Promise<Program | NoProgram> {
  const late = AbortSignal.timeout(o.withinMs), stop = o.signal ? AbortSignal.any([o.signal, late]) : late, name = `rightnow-${target}${target.startsWith("windows") ? ".exe" : ""}`;
  try {
    const [sums, signature] = [await get(SUMS, MB, o, stop), await get(SIG, 64 * 1024, o, stop)];
    if (!verify(null, sums, createPublicKey({ key: Buffer.from(o.key ?? RELEASE_KEY, "base64"), format: "der", type: "spki" }), signature)) return "not_as_signed";
    const listed = new Map(sums.toString("utf8").split("\n").flatMap(l => { const m = /^([0-9a-f]{64}) [ *](\S+)$/.exec(l); return m ? [[m[2]!, m[1]!] as const] : []; }));
    const held = async (file: string, most: number): Promise<Buffer> => {
      if (!listed.has(file)) throw new Not("not_released");
      const bytes = await get(file, most, o, stop);
      if (createHash("sha256").update(bytes).digest("hex") !== listed.get(file)) throw new Not("not_as_signed");
      return bytes;
    };
    const notices = await held(NOTICES, 8 * MB);
    if (!notices.toString("utf8").startsWith(`rightnow ${o.version ?? VERSION}: `)) return "not_released";
    return { name, bytes: await held(name, MOST), sums, signature, notices };
  } catch (e) {
    if (o.signal?.aborted) throw e;
    return e instanceof Not ? e.why : late.aborted ? "too_slow" : "not_reached";
  }
}
