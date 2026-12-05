import { arch, platform } from "node:os";
import { SIGN_IN_HINT, type ErrorCode } from "../core/codes.ts";
import { CliError, runPage, tellPerson } from "../core/errors.ts";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE } from "../core/packages.ts";
import { VERSION } from "../core/version.ts";
import { ID } from "../kit/manifest.ts";

/**
 * The one host the CLI talks to (contracts/cli-api.md). HTTPS always; plain HTTP only to this machine's loopback, for
 * a self-test. The user agent names the CLI, its version and the OS family; never the host name or the user.
 */

/** The console's own host, behind its sign-in rules and edge protections. */
export const DEFAULT_API = "https://www.rightnowai.co/api/cli/v1";

export function apiBase(env: Record<string, string | undefined> = process.env): string {
  const raw = env.RIGHTNOW_API_URL ?? DEFAULT_API;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new CliError("config", "RIGHTNOW_API_URL is not an address.", "usage");
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(u.hostname))) {
    throw new CliError("config", "RIGHTNOW_API_URL must be https (plain http only to this machine).", "usage");
  }
  // A sign-in is only ever sent to RightNow or to this machine: no setting can point the CLI at another host.
  if (!isLoopback(u.hostname) && !isRightNowHost(u.hostname)) {
    throw new CliError("config", "RIGHTNOW_API_URL must be a rightnowai.co address (or this machine, for a self-test).", "usage");
  }
  if (u.username || u.password || u.search || u.hash) throw new CliError("config", "RIGHTNOW_API_URL must be a plain address.", "usage");
  return u.origin + u.pathname.replace(/\/+$/, "");
}

export const USER_AGENT = `rightnow-cli/${VERSION} (${platform()}; ${arch()})`;

export interface Call {
  method: "GET" | "POST" | "PUT";
  path: string;
  token?: string;
  body?: unknown;
  /** A raw body already encoded (a gzip trace). */
  raw?: { bytes: Uint8Array; type: string; encoding?: string };
  timeoutMs?: number;
  /** Statuses returned to the caller instead of thrown (the device-token poll reads its 400s). */
  pass?: readonly number[];
}

export interface Answer<T> {
  status: number;
  body: T;
  headers: Headers;
}

const RETRYABLE = new Set([429, 502, 503, 504]);
/** A POST is retried only when the server said it did not take it (429, 503), so a verify is never posted twice. */
const RETRYABLE_POST = new Set([429, 503]);

export function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

export function isRightNowHost(host: string): boolean {
  return host === "rightnowai.co" || host.endsWith(".rightnowai.co");
}

/** The run a route is about, when it is one: the id after /optimizations/ (an ID, never anything else). */
function runOf(path: string): string | null {
  const id = /^\/optimizations\/([^/?#]+)/.exec(path)?.[1];
  return id && ID.test(id) ? id : null;
}

/**
 * The installer line for this machine, as its own shell takes it (Git Bash on Windows takes the sh one). An npm copy
 * updates under the name it was installed by: both names put the same `rightnow` command on the path, so the other
 * name's line would stop on that command's link (npm EEXIST). A global rightnow-cli holds the binary in its own
 * node_modules.
 */
export function installCommand(platform: string = process.platform, env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): string {
  const parts = execPath.split(/[\\/]/);
  if (parts.some((p, i) => p === NPM_PLAIN_PACKAGE && parts[i - 1] === "node_modules")) return `npm i -g ${NPM_PLAIN_PACKAGE}@latest`;
  if (parts.includes("node_modules")) return `npm i -g ${NPM_PACKAGE}@latest`;
  return platform === "win32" && !env.MSYSTEM ? "irm https://www.rightnowai.co/cli/install.ps1 | iex (in PowerShell)" : "curl -fsSL https://www.rightnowai.co/cli/install.sh | sh";
}

/** The refusals a 409 or 422 may carry, each in the CLI's own words. Any other code reads as `refused`. */
const REFUSALS = {
  trace_invalid: "RightNow refused the trace: it does not meet the contract.",
  run_started: "The run has started, so it takes no trace now.",
  verify_invalid: "RightNow refused the verify: it does not meet the contract.",
  kit_not_ready: "The kit is not ready yet.",
  no_kit: "This run has no kit: it found no gain, or it failed.",
  kit_not_delivered: "This kit has not been delivered to your workspace yet, so it takes no verify.",
} as const satisfies Partial<Record<ErrorCode, string>>;

function refusalHint(code: keyof typeof REFUSALS, id: string | null): string {
  const run = id ?? "<run id>";
  switch (code) {
    case "trace_invalid":
      return "Nothing was taken. Check it with rightnow trace check <file> --json.";
    case "run_started":
      return `Nothing was sent: the run already measures (rightnow run ${run} --json).`;
    case "verify_invalid":
      return `Nothing was recorded. Update the CLI (${installCommand()}), then send the kept numbers. ${tellPerson(id, "If it repeats")}`;
    case "kit_not_ready":
      // A delivered kit not in place yet answers this too, while data.kit_state already reads ready: waiting will not end that.
      return `Nothing was downloaded. Run rightnow run ${run} --json until data.kit_state reads ready. ${tellPerson(id, "If it already reads ready")}`;
    case "no_kit":
      return `Nothing was downloaded, and there is no kit to pull. Show the person data.state from rightnow run ${run} --json (no_gain or failed).`;
    case "kit_not_delivered":
      return `Pull it first: rightnow kit pull ${run} --dir <folder> --json.`;
  }
}

/**
 * Errors the API answers with, as the CLI's own closed codes (core/codes.ts) and its own fixed sentences. No sentence
 * or word the server wrote is ever printed or handed to an agent over MCP (the security rule: no free text that
 * could steer an agent), so a code outside the CLI's list reads as `refused`. `path` is the route called: a run's id
 * in it is the CLI's own (checked before the call), so a hint may name it.
 */
export function toError(status: number, body: unknown, path = ""): CliError {
  const e = (body as { error?: unknown })?.error;
  const raw = typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
  const id = runOf(path);
  if (status === 401) return new CliError(raw === "token_expired" ? "token_expired" : "signed_out", "You are not signed in, or the sign-in ended.", "auth", SIGN_IN_HINT);
  if (status === 402) {
    // When the kit opens, if the API says it: a UTC time in one fixed form, never a sentence (anything else is dropped).
    const opens = (e as { data?: { opens_utc?: unknown } } | undefined)?.data?.opens_utc;
    const opensUtc = typeof opens === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?Z$/.test(opens) ? opens : null;
    return new CliError("payment_not_cleared", `The kit opens once its payment has fully cleared${opensUtc ? `, by ${opensUtc}` : ""}.`, "payment",
      `Nothing was downloaded. Run the same kit pull again ${opensUtc ? `after ${opensUtc}` : "once it has cleared"}. Tell the person to check the payment on ${id ? runPage(id) : "the run's page in the console"}.`,
      opensUtc ? { data: { opens_utc: opensUtc } } : {});
  }
  if (status === 403) return new CliError("forbidden", "This sign-in cannot do that.", "auth", "Run `rightnow whoami --json`. If the workspace is wrong or the scope is not optimizations, run `rightnow login --new --json`.");
  if (status === 404) return new CliError("not_found", "Not found, or not in your workspace.", "not_found", id ? "Check the run id: `rightnow runs --json` lists yours (data.items[].id)." : tellPerson(null, "If it repeats"));
  if (status === 409 || status === 422) {
    if (Object.hasOwn(REFUSALS, raw)) {
      const code = raw as keyof typeof REFUSALS;
      return new CliError(code, REFUSALS[code], "refused", refusalHint(code, id));
    }
    return new CliError("refused", "RightNow refused it.", "refused", tellPerson(id));
  }
  if (status === 410) {
    if (raw === "cli_outdated") return new CliError("cli_outdated", "RightNow no longer answers this version of the CLI.", "refused", `Update the CLI: ${installCommand()}, then run this command again.`);
    return new CliError("not_open", "RightNow has not opened Optimizations yet, so its API answers no command.", "refused", "Stop and tell the person: Optimizations are not open yet. Retrying or reinstalling will not help.");
  }
  // Keyed on the status: the edge's own 413 may carry no JSON at all.
  if (status === 413) return new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (4.5 MB packed).", "refused", "Sending it again will not help: make it smaller.");
  if (status === 429) return new CliError("rate_limited", "Too many requests. RightNow asked this machine to wait.", "network", "Nothing was done. Wait a minute, then run the same command again.");
  return new CliError("server", `RightNow answered ${status}.`, "network", `Try again in a minute. ${tellPerson(null, "If it repeats")}`);
}

/** The most a command waits on Retry-After by itself, over all its tries. Past it, the wait is the agent's to make. */
const MAX_WAIT_S = 15;

export async function call<T>(base: string, c: Call, attempt = 0, slept = 0): Promise<Answer<T>> {
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  let body: Uint8Array | string | undefined;
  if (c.raw) {
    headers["Content-Type"] = c.raw.type;
    if (c.raw.encoding) headers["Content-Encoding"] = c.raw.encoding;
    body = c.raw.bytes;
  } else if (c.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(c.body);
  }
  let res: Response;
  try {
    res = await fetch(base + c.path, { method: c.method, headers, body, redirect: "error", signal: AbortSignal.timeout(c.timeoutMs ?? 30_000) });
  } catch {
    if (c.method === "GET" && attempt < 2) {
      await Bun.sleep(1000 * 2 ** attempt);
      return call(base, c, attempt + 1, slept + 2 ** attempt);
    }
    throw new CliError("network", "Could not reach RightNow.", "network", "Check this machine can open https://www.rightnowai.co, then run the command again.");
  }
  if ((c.method === "POST" ? RETRYABLE_POST : RETRYABLE).has(res.status)) {
    const after = Number(res.headers.get("Retry-After"));
    // A whole number of seconds the CLI parsed and bounded itself, never the server's text.
    const s = Number.isFinite(after) && after > 0 ? Math.min(3600, Math.ceil(after)) : 2 ** attempt;
    if (attempt < 3 && slept + s <= MAX_WAIT_S) {
      await res.body?.cancel().catch(() => {});
      await Bun.sleep(s * 1000);
      return call(base, c, attempt + 1, slept + s);
    }
    if (res.status === 429 || res.status === 503) {
      await res.body?.cancel().catch(() => {});
      const words = res.status === 429 ? "Too many requests. RightNow asked this machine to wait." : "RightNow is busy and asked this machine to wait.";
      throw new CliError(res.status === 429 ? "rate_limited" : "server", words, "network", `Nothing was done. Wait ${s} s, then run the same command again.`, { data: { retry_after_s: s } });
    }
  }
  const text = await res.text();
  let parsed: unknown = null;
  if (text !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (res.ok) throw new CliError("server", "RightNow's answer was not JSON.", "network", tellPerson(null, "If it repeats"));
    }
  }
  if (!res.ok && !c.pass?.includes(res.status)) throw toError(res.status, parsed, c.path);
  return { status: res.status, body: parsed as T, headers: res.headers };
}
