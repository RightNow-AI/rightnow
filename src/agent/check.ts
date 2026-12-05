import { createHash } from "node:crypto";
import { apiBase, isLoopback, USER_AGENT } from "../api/client.ts";
import { CliError } from "../core/errors.ts";
import { GUIDE, GUIDE_URL } from "./text.ts";

/**
 * `rightnow guide --check`: whether the guide RightNow's site serves is this release's guide, byte for byte. The binary
 * carries its own guide, the installer checked the binary against the signed SHA256SUMS, and that file also lists the
 * guide (dist/agent-guide.md), so the hash below is the one the release key signed. Nothing about this machine is sent.
 */

/** The guide is a few KB. An answer larger than this is not it, and is not read further. */
const MAX_GUIDE = 256 * 1024;

const FOLLOW_LOCAL = "Follow this binary's own guide instead: rightnow guide --json.";

export function sha256(s: string | Uint8Array): string {
  return createHash("sha256").update(s).digest("hex");
}

/** The sha256 of this release's guide, as SHA256SUMS lists it for agent-guide.md. */
export const GUIDE_SHA256: string = sha256(GUIDE);

/** Where the check reads the guide: always GUIDE_URL, except the same path on a loopback RIGHTNOW_API_URL, for a self-test. */
export function guideUrl(env: Record<string, string | undefined> = process.env): string {
  const base = new URL(apiBase(env));
  return isLoopback(base.hostname) ? `${base.origin}/agents/optimize.md` : GUIDE_URL;
}

export interface GuideCheck {
  guide_url: string;
  release_sha256: string;
  web_sha256: string;
  same: true;
}

async function capped(res: Response): Promise<Uint8Array | null> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_GUIDE) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

export async function checkGuide(env: Record<string, string | undefined> = process.env, signal?: AbortSignal): Promise<GuideCheck> {
  const url = guideUrl(env);
  const timeout = AbortSignal.timeout(20_000);
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/markdown, text/plain" }, redirect: "error", signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
  } catch {
    throw new CliError("network", "Could not read the guide from RightNow's site.", "network", `Check this machine can open ${GUIDE_URL}, then run rightnow guide --check --json again. ${FOLLOW_LOCAL}`);
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
    throw new CliError("server", "RightNow's site did not serve the guide.", "network", FOLLOW_LOCAL, { data: { status: res.status } });
  }
  let bytes: Uint8Array | null;
  try {
    bytes = await capped(res);
  } catch {
    throw new CliError("network", "The guide stopped arriving before its end.", "network", `Run rightnow guide --check --json again. ${FOLLOW_LOCAL}`);
  }
  if (bytes === null) throw new CliError("server", "RightNow's site served something larger than the guide.", "network", FOLLOW_LOCAL);
  const web = sha256(bytes);
  if (web !== GUIDE_SHA256) {
    throw new CliError("guide_differs", "The guide on RightNow's site is not this release's guide.", "refused", `${FOLLOW_LOCAL} A newer or older rightnow differs too: rightnow version --json names this one.`, {
      data: { release_sha256: GUIDE_SHA256, web_sha256: web },
    });
  }
  return { guide_url: url, release_sha256: GUIDE_SHA256, web_sha256: web, same: true };
}
