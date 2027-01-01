import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, unlinkSync, type BigIntStats } from "node:fs";
import { basename, dirname, join, parse, resolve, sep, win32 } from "node:path";
import { DEFAULT_API } from "../api/client.ts";
import { ADDRESSES } from "../core/addresses.ts";
import { askingOf, codeOf } from "../core/asking.ts";
import { CliError, usage } from "../core/errors.ts";
import { freshOut, pathArg, regularFile, sameFile, writeOutFile } from "../core/files.ts";
import { bypassesProxy } from "../core/network-env.ts";
import type { Io, Next, Result } from "../core/output.ts";
import { answeredWith } from "../core/yes.ts";
import { cacheRoot } from "../kit/uk.ts";
import { emptied } from "../own/road.ts";
import { personHere } from "../profiles/profiles.ts";

export const REPLAY_WARNING = "It sends the same request again and again and loads the GPU. Each request can write data, send a message or cost money.";
export const ANSWER_LIMIT = "An answer exceeded 256 MB, so the load stopped.";
const MB = 1024 * 1024;

function plainParents(file: string): boolean {
  const root = parse(file).root;
  let here = root;
  for (const part of file.slice(root.length).split(sep).slice(0, -1)) {
    here = join(here, part);
    const parent = lstatSync(here);
    if (parent.isSymbolicLink() || !parent.isDirectory()) return false;
  }
  return true;
}

/** Open only the file we checked. Bound the read even if the file grows while we read it. */
function bytes(file: string, limit: number, what: string, message: string): Uint8Array<ArrayBuffer> {
  try {
    const { full, size } = regularFile(file, what);
    if (!plainParents(full)) throw usage(message);
    const st = lstatSync(full, { bigint: true });
    if (!st.isFile() || st.nlink !== 1n || size > limit || st.size !== BigInt(size)) throw usage(message);
    const same = (now: BigIntStats) => now.isFile() && now.dev === st.dev && now.ino === st.ino &&
      now.size === st.size && now.nlink === st.nlink && now.ctimeNs === st.ctimeNs && now.mtimeNs === st.mtimeNs;
    const fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!same(fstatSync(fd, { bigint: true }))) throw usage(message);
      const data = new Uint8Array(size);
      for (let at = 0; at < size;) {
        const n = readSync(fd, data, at, size - at, null);
        if (!n) throw usage(message);
        at += n;
      }
      if (!same(fstatSync(fd, { bigint: true })) || !plainParents(full) || !same(lstatSync(full, { bigint: true }))) throw usage(message);
      return data;
    } finally { closeSync(fd); }
  } catch (e) {
    if (e instanceof CliError && e.code === "not_found") throw e;
    throw usage(message);
  }
}

/** The same file with the links above it followed once: macOS has its /tmp, and many a home folder, below one. The file's own link stays. */
function belowLinks(file: string): string {
  try { return join(realpathSync(dirname(file)), basename(file)); } catch { return file; }
}

const BODY = "Use a plain body file of at most 32 MB inside the request folder, without links.";
function bodyPath(folder: string, name: string): string {
  if (!name || win32.isAbsolute(name) || /[:\x00-\x1f\x7f]/.test(name)) throw usage(BODY);
  const parts = name.split(/[\\/]/);
  if (parts.some(p => p === ".." || (process.platform === "win32" && p !== "." && /[. ]$/.test(p)))) throw usage(BODY);
  return join(folder, ...parts);
}

export interface Call {
  url: string;
  method: "POST" | "GET";
  headers: Record<string, string>;
  body?: Uint8Array<ArrayBuffer>;
}

/** Refuses our own service by this program's addresses. Known gap: an older address of ours is in neither list, so it is not refused here. */
function directServer(base: string): void {
  const { hostname, protocol } = new URL(base);
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  const site = new URL(DEFAULT_API).hostname.replace(/^www\./, "");
  if (host === site || host.endsWith("." + site) || ADDRESSES.some(a => a.asked && a.host === host)) {
    throw usage("Use your own server for --request instead of a RightNow service address.");
  }
  const env = process.env, skip = env.NO_PROXY ?? env.no_proxy ?? "";
  const proxy = protocol === "https:" ? env.HTTPS_PROXY || env.https_proxy : env.HTTP_PROXY || env.http_proxy;
  if ((proxy || env.ALL_PROXY || env.all_proxy) && !bypassesProxy(host, skip) &&
      !(host === "[::1]" && skip.split(",").some(entry => entry.trim() === "::1"))) {
    throw usage("Choose a server that this computer reaches without a proxy.");
  }
}

// A media type with simple token parameters. Only Accept can list several types.
function mediaType(value: string): boolean {
  const [type, ...params] = value.split(";");
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(type!.trim()) &&
    params.every(p => /^[a-z0-9!#$%&'*+.^_`|~-]+=(?:[a-z0-9!#$%&'*+.^_`|~-]+|"[a-z0-9!#$%&'*+.^_`|~=-]+")$/i.test(p.trim()));
}

/** No arbitrary fetch options, headers or file contents are copied out of the descriptor. */
export function readCall(file: string, base: string) {
  directServer(base);
  const full = belowLinks(resolve(pathArg(file)));
  const raw = bytes(full, 64 * 1024, "request file", "Use a plain request file of at most 64 KB, not a link to one.");
  const invalid = () => usage("--request takes a rightnow-request.v1 JSON file with a POST or GET path.");
  let doc: Record<string, unknown>;
  try { doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); }
  catch { throw invalid(); }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw invalid();
  const allowed = ["schema", "method", "path", "content_type", "accept", "body_file"];
  const noHeaders = () => usage("Keep keys and extra headers out of the request file and use --api-key-env for the key.");
  if (Object.keys(doc).some(k => !allowed.includes(k))) throw noHeaders();
  const { schema, method, path, content_type, accept, body_file } = doc;
  if (schema !== "rightnow-request.v1" || (method !== "POST" && method !== "GET")) throw invalid();
  if (typeof path === "string" && path.includes("?")) {
    throw usage("Remove the query and put the value in the body or leave it out, using --api-key-env for keys.");
  }
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || /[\\#\x00-\x1f\x7f-\x9f]/.test(path) || /^\/https?:\/\//i.test(path)) {
    throw usage("The request path must start with one slash and have no host, backslash, fragment or control character.");
  }
  const url = base.replace(/\/$/, "") + path;
  const target = new URL(url);
  if (target.origin !== new URL(base).origin) throw invalid();
  const headers: Record<string, string> = {};
  for (const [key, value] of [["content-type", content_type], ["accept", accept]] as const) {
    if (value === undefined) continue;
    if (typeof value !== "string" || /[^\x20-\x7e]/.test(value) ||
        !(key === "accept" ? value.split(",") : [value]).every(mediaType)) throw noHeaders();
    headers[key] = value;
  }
  const call: Call = { url, method, headers }, inputs = [full];
  if (body_file !== undefined) {
    if (method === "GET") throw usage("Leave body_file out of a GET request.");
    if (typeof body_file !== "string") throw usage(BODY);
    const body = bodyPath(dirname(full), body_file);
    call.body = bytes(body, 32 * MB, "body file", BODY);
    inputs.push(body);
  }
  const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
  return { call, inputs, descriptor: hash(raw), body: call.body && hash(call.body) };
}

/** Only a private terminal names the destination. The code still covers the full plan and both files. */
export async function approveCall(io: Io, agreed: string | undefined, request: ReturnType<typeof readCall>,
  again: (code: string) => Next, plan: { base: string; loads: number[]; maxCalls: number; perLoadMs: number; automatic: boolean; keyEnv?: string; out?: string; save?: string; force: boolean }): Promise<Result | null> {
  const seconds = Math.ceil(plan.perLoadMs * plan.loads.length / 1000);
  const count = plan.maxCalls === 1 ? "1 request" : `${plan.maxCalls} requests`;
  const here = personHere(io, process.env);
  const { origin, pathname } = new URL(request.call.url);
  const server = here ? `your engine at ${origin}` : "the server you named";
  const target = here ? `${request.call.method} ${pathname}` : `a ${request.call.method} request`;
  const write = (plan.out === undefined ? "" : plan.force ? " This can replace the output file you named." : " This saves a new output file.") + savesIn(plan.save, plan.force);
  const ask = `May I measure ${server}? ${REPLAY_WARNING} It is ${target}. Loads ${plan.loads.join(", ")}. At most ${count} in all, including warmup. No request starts after ${seconds} seconds.${write}`;
  const { inputs, descriptor, body } = request;
  return approve(io, agreed, ask, { plan, inputs, descriptor, body }, again);
}

export const savesIn = (folder: string | undefined, force: boolean): string => folder === undefined ? "" : ` This ${force ? "can replace" : "saves"} summary.json and results.jsonl in the folder you named.`;

/** The tool takes no --save and no --traffic, so the line of a yes that has one is for the terminal it was typed in. */
export const inTerminal = (step: Next): Next => ({ ...step, tool: null });

/** A yes to exactly this question, once. A person types it. An agent gets the question and a code that only the same call can use. */
export async function approve(io: Io, agreed: string | undefined, ask: string, about: object, again: (code: string) => Next): Promise<Result | null> {
  if (personHere(io, process.env)) {
    io.err(ask);
    let closed = false;
    const ready = await emptied(() => { closed = true; }, io.signal);
    if (!closed && ready === "ready" && await answeredWith("Type yes to proceed. ", "yes", io.signal)) return null;
    return { command: "bench", data: { started: false }, text: "Nothing was sent." };
  }
  try {
    const folder = join(cacheRoot(), "rightnow-bench"), file = join(folder, "asked");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const code = codeOf(askingOf(file), JSON.stringify({ ask, ...about }));
    if (agreed === code) {
      // Only one caller can remove this question. A second attempt needs a fresh yes.
      unlinkSync(file);
      return null;
    }
    return { command: "bench", ifYes: again(code), data: { started: false, ask, agreed: code, next_step: "Show data.ask word for word and wait. Only after a yes run data.if_yes as it stands." },
      text: `${ask}\nNothing was sent. Only after yes, repeat with --agreed ${code}.` };
  } catch { throw new CliError("local_write", "Could not save or confirm the question on this computer.", "machine"); }
}

/** File helpers can normally name an existing file or a saved copy. Here no name may leave. */
export function callOutput(out: string | undefined, force: boolean, inputs: string[]): (data: unknown) => void {
  if (out === undefined) return () => {};
  const refuse = (e: unknown): never => {
    if (e instanceof CliError && e.code === "exists") throw new CliError("exists", "Choose a new output file or use --force on a file other than the inputs.", "refused");
    throw new CliError("out_unusable", "The result could not be written to --out.", "usage");
  };
  try {
    const where = freshOut(out, force);
    if (inputs.some(file => sameFile(file, where))) throw new CliError("exists", "Choose a separate output file.", "refused");
    return data => {
      try { writeOutFile(where, JSON.stringify(data, null, 2), { force }); }
      catch (e) { refuse(e); }
    };
  } catch (e) { return refuse(e); }
}

/** `pieces`: when each part arrived, only of an answer that the server streams as events. */
export type CallAnswer = { kind: "ok"; e2e_ms: number; ttfb_ms: number; bytes: number; pieces?: number[] };

/** Count bytes as they arrive, including the last chunk. Only a complete transfer with data has a time. */
export async function oneCall(call: Call, signal: AbortSignal, idleMs: number, send = fetch): Promise<
  CallAnswer | { kind: "error"; word: string } | { kind: "dropped" }
> {
  if (signal.aborted) return { kind: "dropped" };
  const ac = new AbortController();
  let reader: Pick<ReadableStreamDefaultReader<Uint8Array>, "read" | "cancel" | "releaseLock"> | undefined;
  const stop = () => {
    ac.abort();
    void reader?.cancel().catch(() => {});
  };
  const interrupted = () => signal.aborted ? { kind: "dropped" } as const : { kind: "error", word: "timeout" } as const;
  signal.addEventListener("abort", stop, { once: true });
  let timer = setTimeout(stop, idleMs);
  try {
    const start = performance.now();
    const res = await send(call.url, { method: call.method, body: call.body, headers: call.headers,
      redirect: "manual", verbose: false, signal: ac.signal });
    reader = res.body?.getReader();
    if (ac.signal.aborted) { stop(); return interrupted(); }
    if (!res.ok || res.status === 202 || res.status === 204 || res.status === 206) {
      stop();
      return { kind: "error", word: res.status === 206 ? "stream_cut" : res.ok ? "no_answer" : `http_${Math.floor(res.status / 100)}xx` };
    }
    const length = res.headers.get("content-length");
    if (Number(length) > 256 * MB) {
      stop();
      return { kind: "error", word: "too_large" };
    }
    let first: number | undefined, size = 0;
    const pieces: number[] | undefined = /^\s*text\/event-stream\b/i.test(res.headers.get("content-type") ?? "") ? [] : undefined;
    while (reader) {
      const chunk = await reader.read();
      if (ac.signal.aborted) return interrupted();
      if (chunk.done) break;
      if (!chunk.value.byteLength) continue;
      const now = performance.now();
      first ??= now;
      pieces?.push(now - start);
      size += chunk.value.byteLength;
      if (size > 256 * MB) {
        stop();
        return { kind: "error", word: "too_large" };
      }
      clearTimeout(timer);
      timer = setTimeout(stop, idleMs);
    }
    const encoding = res.headers.get("content-encoding")?.toLowerCase();
    if (length !== null && (!encoding || encoding === "identity") && size !== Number(length)) {
      return { kind: "error", word: "stream_cut" };
    }
    if (first === undefined) return { kind: "error", word: "no_answer" };
    return { kind: "ok", bytes: size, ttfb_ms: first - start, e2e_ms: performance.now() - start, ...(pieces && { pieces }) };
  } catch {
    return ac.signal.aborted ? interrupted() : { kind: "error", word: reader ? "stream_cut" : "network" };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    reader?.releaseLock();
  }
}
