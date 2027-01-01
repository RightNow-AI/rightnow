import { causeOf, neverSent } from "../api/client.ts";
import { hfRoots } from "../machine/hf.ts";
import { readModel } from "../machine/setup-model.ts";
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

type Ask = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "headers"> & { body?: Response["body"] | null }>;
interface Target { model: string; revision?: string }
/** One file as the Hub's list names it: its size, and the digest that Hugging Face's own tools keep it by. */
export interface HubFile { path: string; bytes: number; sha256?: string; git_blob?: string }
export interface HubList { revision: string; files: HubFile[] }
export interface Looks { signal?: AbortSignal; target?: Target; /** What the Hub's list says of the target's files, where that list was read. */ sized?: (list: HubList) => void; /** Tests alone. */ ask?: Ask; timeoutMs?: number; env?: Record<string, string | undefined> }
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
const HUB = "huggingface.co";
/** The Hub hands a file on to hosts that it names itself, so while it is shut nobody here knows them. */
const MORE_HOSTS = [`A model's files can come from more addresses, which ${HUB} names.`, "Once it answers, look again: rightnow doctor --network --for ORG/NAME"];
const FIRST_ONLY = "Only the first model host was checked. Add --for ORG/NAME to check a file.";
export const NO_FILE = "Hugging Face answered, but the download of a model file could not be checked.";
export const FILE_SIGN_IN = "huggingface.co answered, but the model file could not be checked without a sign-in.";
const modelHost = (u: URL) => u.protocol === "https:" && !u.port && !u.username && !u.password && u.hostname.length <= 253 &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*(?:huggingface|hf)\.co$/.test(u.hostname);

const WEIGHTS = /\.(?:safetensors|bin|pt|pth|ckpt|gguf|onnx|h5|msgpack)$/i;
const HEX = (v: unknown, length: number): boolean => typeof v === "string" && v.length === length && /^[a-f0-9]+$/.test(v);
/** A bounded file list. Even when main was requested, resolve the file at the commit in this answer. */
async function weight(body: Response["body"] | null, target: Target, sized?: Looks["sized"]): Promise<URL | null> {
  if (!body) return null;
  const reader = body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 4 * 1024 * 1024) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => undefined); }
  const list = JSON.parse(text + decoder.decode());
  if (typeof list?.sha !== "string" || !/^[a-f0-9]{40}$/.test(list.sha) || (target.revision && list.sha !== target.revision) || !Array.isArray(list.siblings)) return null;
  let path: string | undefined, smallest = Infinity, known = false;
  const files: HubFile[] = [];
  for (const file of list.siblings) {
    const name = file?.rfilename, bytes = file?.size ?? file?.lfs?.size;
    if (typeof name !== "string" || name.length > 1024 || /[\\:\x00-\x1f]/.test(name) ||
        name.split("/").some(s => !s || s === "." || s === "..") || !Number.isSafeInteger(bytes) || bytes <= 0) continue;
    files.push({ path: name, bytes, ...(HEX(file.lfs?.sha256, 64) ? { sha256: file.lfs.sha256 } : !file.lfs && HEX(file.blobId, 40) && { git_blob: file.blobId }) });
    // Any other file that the Hub keeps as a large one comes from the same hosts. It stands in where no name says that it is a model file.
    const named = WEIGHTS.test(name);
    if (named ? known && bytes >= smallest : known || !file.lfs || bytes >= smallest) continue;
    known = named;
    path = name;
    smallest = bytes;
  }
  sized?.({ revision: list.sha, files });
  return path ? new URL(`https://${HUB}/${target.model}/resolve/${list.sha}/${path.split("/").map(encodeURIComponent).join("/")}`) : null;
}

/** All hops and the two independent ways to get the same file share one deadline. */
async function modelAddresses(a: Address, target: Target, ask: Ask, signal: AbortSignal, env: Looks["env"], failed: (host: string, e: unknown) => Blocked, sized?: Looks["sized"]): Promise<Looked[]> {
  const results = new Map<string, Looked>();
  let hops = 0, askedParts = false;
  const visit = async (url: URL, kind: "list" | "file" | "parts"): Promise<void> => {
    const host = url.hostname;
    const record = (blocked: Blocked | null, why = a.why) => {
      if (!results.get(host)?.blocked) results.set(host, { ...a, host, blocked, why });
    };
    let r: Awaited<ReturnType<Ask>>;
    try {
      r = await ask(url.href, { method: "GET", credentials: "omit", redirect: "manual", signal,
        ...(kind !== "list" && { headers: { Range: "bytes=0-0", "Accept-Encoding": "identity" } }) });
    } catch (e) { return record(failed(host, e)); }
    const location = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
    const blocked = location ? null : inItsPlace(r.status, r.headers, host, env);
    if (kind === "list" && !blocked && r.status === 200) {
      const file = await weight(r.body ?? null, target, sized).catch(() => null);
      if (signal.aborted) return record("no_answer");
      if (!file) return record(null, NO_FILE);
      record(null);
      return visit(file, "file");
    }
    await r.body?.cancel().catch(() => undefined);
    // Only the Hub asks for a sign-in, and names its reason. A page that a network's own filter puts there is no answer of the Hub.
    if (kind !== "parts" && host === HUB && (r.status === 401 || r.status === 403) &&
        (blocked === null || (blocked === "another_page" && r.headers.has("x-error-code"))))
      return record(null, FILE_SIGN_IN);
    if (blocked || r.status >= 500) return record(blocked ?? "no_answer");
    if (r.status >= 400) return record(null, kind === "parts" ? a.why : NO_FILE);
    const next: [string, typeof kind][] = [];
    if (location) next.push([location, kind]);
    if (kind === "file" && host === HUB && !askedParts) {
      const parts = /<([^<>]+)>\s*;\s*rel="?xet-reconstruction-info"?(?:\s*[,;]|$)/i.exec(r.headers.get("link") ?? "")?.[1] ?? r.headers.get("x-xet-cas-url");
      if (parts) {
        askedParts = true;
        next.push([parts, "parts"]);
      }
    }
    const routes: [URL, typeof kind][] = [];
    for (const [path, purpose] of next) {
      let to: URL;
      try { to = new URL(path, url); } catch { return record("another_page"); }
      if (++hops > 5 || !modelHost(to) || (kind === "list" && to.hostname !== HUB)) return record("another_page");
      routes.push([to, purpose]);
    }
    record(null);
    await Promise.all(routes.map(([to, purpose]) => visit(to, purpose)));
  };
  await visit(new URL(`https://${HUB}/api/models/${target.model}/revision/${target.revision ?? "main"}?blobs=true`), "list");
  return [...results.values()];
}

/** A second try before one is called blocked. Only the Hub gets the requested model name. */
export async function lookAt(list: readonly Address[], o: Looks = {}): Promise<Looked[]> {
  const ask: Ask = o.ask ?? ((url, init) => fetch(url, init));
  // No network at all is every host refused or unknown at once, twice, and not ours alone. One slow failure, one answer or
  // one other error rules it out. So does a proxy on the way: then it is the proxy that refused.
  const began = performance.now();
  let refused = 0;
  if (o.target && list.some(a => a.host === HUB)) {
    const { weights, facts, files } = readModel(o.target.model, hfRoots(o.env ?? process.env), o.target.revision);
    if (weights.config && weights.safetensors && !facts.partial && !weights.dangling && !weights.incomplete && !weights.missing_shards &&
        files.every(f => f.bytes || !f.name.endsWith(".safetensors"))) list = list.filter(a => a.host !== HUB);
  }
  const once = async (a: Address): Promise<Looked[]> => {
    const timer = AbortSignal.timeout(o.timeoutMs ?? 8_000);
    const signal = o.signal ? AbortSignal.any([o.signal, timer]) : timer;
    const failed = (host: string, e: unknown): Blocked => {
      const why = causeOf(e, timer);
      if (neverSent(why, e, "GET") && !throughProxy(host, o.env)) refused++;
      return why === "dns" ? "not_found" : why === "tls" ? "certificate" : "no_answer";
    };
    const host = a.host;
    if (host === HUB && o.target) return modelAddresses(a, o.target, ask, signal, o.env, failed, o.sized);
    if (host === HUB) a = { ...a, why: `${a.why}. ${FIRST_ONLY}` };
    try {
      const r = await ask(`https://${host}/`, { method: "HEAD", redirect: "manual", signal });
      await r.body?.cancel().catch(() => undefined);
      const other = inItsPlace(r.status, r.headers, host, o.env);
      // From 500 on it can be that host's own fault as well as this network's, so nobody is named for it.
      return [{ ...a, blocked: other ?? (r.status >= 500 ? "no_answer" : null) }];
    } catch (e) { return [{ ...a, blocked: failed(host, e) }]; }
  };
  const looked = (await Promise.all(list.map(async a => {
    const first = await once(a);
    if (a.host === HUB && o.target && first.some(r => r.blocked === "another_page")) return first;
    return first.every(r => !r.blocked) || o.signal?.aborted ? first : once(a);
  }))).flat();
  // Whoever stops it reads that, and never that the network blocks something.
  if (o.signal?.aborted) throw new CliError("call_cancelled", "Stopped before every address had answered.", "stopped", "Nothing was sent, offered or changed.", { retry: false });
  if (refused === 2 * list.length && looked.length === list.length && performance.now() - began < 1_000 &&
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
const besides = (shut: readonly Looked[]): string[] => [...(shut.some(a => a.host === HUB) ? MORE_HOSTS : []), ...(shut.some(a => a.blocked === "certificate") ? [CERTIFICATE_STEP] : []), ...(shut.some(a => a.blocked === "proxy_sign_in") ? [PROXY_STEP] : [])];
const modelAdvice = (a: Looked) => a.blocked && !a.why.endsWith(FIRST_ONLY) && modelHost(new URL(`https://${a.host}/`))
  ? `${a.host} can't be reached from this computer. The model's files come from there. Ask whoever runs your network to allow it.` : "";

const listed = (looked: readonly Looked[]) => looked.map(a => ({ host: a.host, port: 443, why: a.blocked && a.host === HUB ? `${(modelAdvice(a) || a.why).replace(` ${FIRST_ONLY}`, "")} ${MORE_HOSTS.join(" ")}` : modelAdvice(a) || a.why, blocked: a.blocked }));
/** Before the question of a lend: which addresses this network blocks, as one list for whoever can open them. */
export function addressesBlocked(shut: readonly Looked[]): CliError {
  const check = "To check the model's download addresses, run rightnow doctor --network --for ORG/NAME.";
  if (shut.length && shut.every(a => a.offline)) {
    const e = blockedHere("network");
    return new CliError(e.code, e.message + " Nothing was offered and nothing is paid.", e.exit, `${e.hint}\n${check}`, { retry: false, data: { ...e.data, blocked: listed(shut) } });
  }
  const one = shut.length === 1;
  return new CliError("addresses_blocked", `This network blocks ${one ? "an address" : `${shut.length} addresses`} that a run on this computer needs. Nothing was offered and nothing is paid.`, "network",
    [...shut.map(modelAdvice).filter(Boolean), TEAM, ...shut.map(a => `${a.host}  ${a.why.replace(`. ${FIRST_ONLY}`, "")} (${blockedWords(a)})`), ...besides(shut), "Then run the same line again.", ...(shut.some(a => a.host === HUB) ? [] : [check])].join("\n"), { retry: false, data: { blocked: listed(shut) } });
}

/** `rightnow doctor --network`: every address, whether it answers here, and the list to hand on. */
export async function networkHere(o: Looks & { side?: () => Promise<Side> } = {}): Promise<{ data: { addresses: object[]; blocked: object[]; rightnow: { fault: boolean | null; since_utc?: string }; cause?: "offline" }; text: string; open: boolean }> {
  const [looked, side] = await Promise.all([lookAt(ADDRESSES.filter(a => a.asked), o), (o.side ?? (() => sideNow({ signal: o.signal })))()]), shut = blockedOf(looked), rest = ADDRESSES.filter(a => !a.asked), wide = Math.max(...ADDRESSES.map(a => a.host.length)) + 2;
  const row = (a: Address, word: string): string => `  ${a.host.padEnd(Math.max(wide, a.host.length + 2))}${word}`;
  const advice = shut.map(modelAdvice).filter(Boolean);
  const offline = side.fault === null && looked.every(a => a.offline) ? blockedHere("network", o.env) : null;
  return { data: { addresses: [...listed(looked).map((a, i) => ({ ...a, asked: true, open: looked[i]!.blocked === null })), ...rest.map(a => ({ host: a.host, port: 443, why: a.why, asked: false }))], blocked: listed(shut), rightnow: side, ...(offline && { cause: "offline" as const }) }, open: shut.every(a => a.optional),
    text: [...(offline ? [`${offline.message} ${offline.hint}`, ""] : []), "Addresses that rightnow needs, HTTPS on port 443, outbound only", ...looked.flatMap(a => [row(a, a.blocked === null ? "answers" : `BLOCKED: ${blockedWords(a)}`), `    ${a.why.replace(" " + FIRST_ONLY, "\n    " + FIRST_ONLY)}`]), "",
      "Not asked, since they are not ours:", ...rest.map(a => `  ${a.host}`), `    ${PYTHON}`, "",
      ...(side.fault === true ? [faultSays(side), ""] : []),
      ...(shut.length === 0 ? ["All that were asked answer from this computer."] : [...advice, "For your network team:", TEAM, ...addressLines(shut.map(a => ({ ...a, why: a.why.replace(`. ${FIRST_ONLY}`, "") }))).map(l => `  ${l}`), ...besides(shut)])].join("\n") };
}
