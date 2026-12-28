import { causeOf, neverSent } from "../api/client.ts";
import { blockedHere, CliError } from "./errors.ts";
import { throughProxy } from "./network-env.ts";
import { faultSays, sideNow, type Side } from "./whose-side.ts";

/**
 * Every address outside the computer that this command needs, and what for: one list for the person's network team, for
 * docs/addresses.json and for the table in the README. `asked`: `rightnow doctor --network` and the look before a lend ask it.
 * The others belong to makers of the Python that a yes of its own lets this command lay, and are only named.
 */
export interface Address { readonly host: string; readonly why: string; readonly asked: boolean; /** Nothing stops without it. */ readonly optional?: true; /** A run on the person's own GPU needs it once it is paid. */ readonly run?: true }
const PYTHON = "RightNow's own Python for a run on your GPU, only after your yes to it";
export const ADDRESSES: readonly Address[] = [
  { host: "www.rightnowai.co", why: "The installer, your sign-in, checks and runs", asked: true },
  { host: "releases.rightnowai.co", why: "The program and its signed release files, also for rightnow kit pack", asked: true },
  { host: "kits.rightnowai.co", why: "A finished kit", asked: true, run: true },
  { host: "storage.googleapis.com", why: "The versions that a run tests on your GPU, and a kit's second address", asked: true, run: true },
  { host: "huggingface.co", why: "The model's files, by Hugging Face's own tool", asked: true },
  { host: "status.rightnowai.co", why: "Whether RightNow has a fault, read only when something did not answer", asked: true, optional: true },
  { host: "github.com", why: PYTHON, asked: false }, { host: "release-assets.githubusercontent.com", why: PYTHON, asked: false }, { host: "objects.githubusercontent.com", why: PYTHON, asked: false },
  { host: "download.pytorch.org", why: PYTHON, asked: false }, { host: "download-r2.pytorch.org", why: PYTHON, asked: false }, { host: "files.pythonhosted.org", why: PYTHON, asked: false },
  { host: "stable.repo.amd.com", why: PYTHON, asked: false },
];

/** Why an address did not answer, in this command's own words. What the network said instead is never repeated. */
export type Blocked = "no_answer" | "not_found" | "certificate" | "another_page" | "proxy_refused" | "proxy_sign_in";
const SAYS: Readonly<Record<Blocked, string>> = { no_answer: "no answer", not_found: "its name was not found", certificate: "its certificate could not be checked", another_page: "the network answered in its place",
  proxy_refused: "the proxy refused it", proxy_sign_in: "the proxy asks for its own sign-in" };
export interface Looked extends Address { /** Null: it answered itself. */ readonly blocked: Blocked | null; readonly offline?: true }

type Ask = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "headers"> & { body?: { cancel(): Promise<void> } | null }>;
export interface Looks { signal?: AbortSignal; /** Tests alone. */ ask?: Ask; timeoutMs?: number; /** Tests alone: where the proxy is named. */ env?: Record<string, string | undefined> }
/**
 * A proxy that wants a sign-in or refuses the way to a host, a page of the network's own, or its page with a refusal. Bun gives a
 * proxy's refusal back as if the host had said it. So behind a proxy a refusal without a type, or a 403 in plain words, is the
 * proxy's: every address above that refuses its first page names a type, and none says 403 in plain words.
 */
const inItsPlace = (status: number, headers: Headers, host: string, env?: Looks["env"]): Blocked | null => {
  const to = headers.get("location"), type = headers.get("content-type") ?? "";
  if (status === 407 || headers.has("proxy-authenticate")) return "proxy_sign_in";
  if (status === 511) return "another_page";
  if (status >= 300 && status < 400 && to !== null) { try { return new URL(to, `https://${host}/`).hostname !== host ? "another_page" : null; } catch { return "another_page"; } }
  if (status < 400 || status >= 500) return null;
  if (throughProxy(host, env) && (type === "" || status === 403 && /^\s*text\/(plain|html)\b/i.test(type))) return "proxy_refused";
  return /^\s*text\/html\b/i.test(type) ? "another_page" : null;
};
/** Asks each for its first page, with nothing of this computer, no sign-in and no name in the question. A second try before one is called blocked. */
export async function lookAt(list: readonly Address[], o: Looks = {}): Promise<Looked[]> {
  const ask: Ask = o.ask ?? ((url, init) => fetch(url, init));
  // No network at all is every host refused or unknown at once, twice, and not ours alone. One slow failure, one answer or
  // one other error rules it out. So does a proxy on the way: then it is the proxy that refused.
  const began = performance.now();
  let refused = 0;
  const once = async (host: string): Promise<Blocked | null> => {
    const timer = AbortSignal.timeout(o.timeoutMs ?? 8_000);
    try {
      const r = await ask(`https://${host}/`, { method: "HEAD", redirect: "manual", signal: o.signal ? AbortSignal.any([o.signal, timer]) : timer });
      await r.body?.cancel().catch(() => undefined);
      const other = inItsPlace(r.status, r.headers, host, o.env);
      if (other) return other;
      // From 500 on it can be that host's own fault as well as this network's, so nobody is named for it.
      return r.status >= 500 ? "no_answer" : null;
    } catch (e) {
      const why = causeOf(e, timer);
      if (neverSent(why, e, "GET") && !throughProxy(host, o.env)) refused++;
      return why === "dns" ? "not_found" : why === "tls" ? "certificate" : "no_answer";
    }
  };
  const looked = await Promise.all(list.map(async a => { const first = await once(a.host); return { ...a, blocked: first === null || o.signal?.aborted ? first : await once(a.host) }; }));
  // Whoever stops it reads that, and never that the network blocks something.
  if (o.signal?.aborted) throw new CliError("call_cancelled", "Stopped before every address had answered.", "stopped", "Nothing was sent, offered or changed.", { retry: false });
  if (refused === 2 * list.length && performance.now() - began < 1_000 &&
      list.some(a => a.host.endsWith(".rightnowai.co")) && list.some(a => !a.host.endsWith(".rightnowai.co"))) {
    return looked.map(a => ({ ...a, offline: true }));
  }
  return looked;
}

export const blockedOf = (looked: readonly Looked[]): Looked[] => looked.filter(a => a.blocked !== null);
/** One line for each, for whoever lets addresses through. */
export const addressLines = (list: readonly Address[]): string[] => list.map(a => `${a.host}  ${a.why}`);
export const blockedWords = (a: Looked): string => SAYS[a.blocked!];
/** What a network team needs: the port, the direction and each address with what it is for. */
export const TEAM = "Let these addresses through, HTTPS on port 443, outbound only:";
export const CERTIFICATE_STEP = "Where this network inspects HTTPS, set NODE_EXTRA_CA_CERTS to the CA file that your IT team gives.";
export const PROXY_STEP = "The person puts the proxy's user and password into HTTPS_PROXY by hand, and never tells an agent.";
/** What may be left to do beside letting the addresses through. */
const besides = (shut: readonly Looked[]): string[] => [...(shut.some(a => a.blocked === "certificate") ? [CERTIFICATE_STEP] : []), ...(shut.some(a => a.blocked === "proxy_sign_in") ? [PROXY_STEP] : [])];

const listed = (looked: readonly Looked[]) => looked.map(a => ({ host: a.host, port: 443, why: a.why, blocked: a.blocked }));
/** Before the question of a lend: which addresses this network blocks, as one list for whoever can open them. */
export function addressesBlocked(shut: readonly Looked[]): CliError {
  if (shut.length && shut.every(a => a.offline)) {
    const e = blockedHere("network");
    return new CliError(e.code, e.message + " Nothing was offered and nothing is paid.", e.exit, `${e.hint}\nrightnow doctor --network lists every address.`, { retry: false, data: { ...e.data, blocked: listed(shut) } });
  }
  const one = shut.length === 1;
  return new CliError("addresses_blocked", `This network blocks ${one ? "an address" : `${shut.length} addresses`} that a run on this computer needs. Nothing was offered and nothing is paid.`, "network",
    [TEAM, ...shut.map(a => `${a.host}  ${a.why} (${blockedWords(a)})`), ...besides(shut), "Then run the same line again. rightnow doctor --network lists every address."].join("\n"), { retry: false, data: { blocked: listed(shut) } });
}

/** `rightnow doctor --network`: every address, whether it answers here, and the list to hand on. */
export async function networkHere(o: Looks & { side?: () => Promise<Side> } = {}): Promise<{ data: { addresses: object[]; blocked: object[]; rightnow: { fault: boolean | null; since_utc?: string }; cause?: "offline" }; text: string; open: boolean }> {
  const [looked, side] = await Promise.all([lookAt(ADDRESSES.filter(a => a.asked), o), (o.side ?? (() => sideNow({ signal: o.signal })))()]), shut = blockedOf(looked), rest = ADDRESSES.filter(a => !a.asked), wide = Math.max(...ADDRESSES.map(a => a.host.length)) + 2;
  const row = (a: Address, word: string): string => `  ${a.host.padEnd(wide)}${word}`;
  const offline = side.fault === null && looked.every(a => a.offline) ? blockedHere("network", o.env) : null;
  return { data: { addresses: [...listed(looked).map((a, i) => ({ ...a, asked: true, open: looked[i]!.blocked === null })), ...rest.map(a => ({ host: a.host, port: 443, why: a.why, asked: false }))], blocked: listed(shut), rightnow: side, ...(offline && { cause: "offline" as const }) }, open: shut.every(a => a.optional),
    text: [...(offline ? [`${offline.message} ${offline.hint}`, ""] : []), "Addresses that rightnow needs, HTTPS on port 443, outbound only", ...looked.flatMap(a => [row(a, a.blocked === null ? "answers" : `BLOCKED: ${blockedWords(a)}`), `    ${a.why}`]), "",
      "Not asked, since they are not ours:", ...rest.map(a => `  ${a.host}`), `    ${PYTHON}`, "",
      ...(side.fault === true ? [faultSays(side), ""] : []),
      ...(shut.length === 0 ? ["All that were asked answer from this computer."] : ["For your network team:", TEAM, ...addressLines(shut).map(l => `  ${l}`), ...besides(shut)])].join("\n") };
}
