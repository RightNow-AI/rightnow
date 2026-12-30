import { readFileSync, statSync } from "node:fs";

type Env = Record<string, string | undefined>;
const LOCAL = ["127.0.0.1", "localhost", "::1"] as const;

/**
 * Settle the network settings of the shell before the first request. Returns true when a setting that turns off
 * certificate checks was dropped, so the caller can say it.
 *
 * - A request to this machine never goes through a proxy. fetch hands even a loopback address to the one HTTP_PROXY
 *   names, and then an engine's key and its prompts would leave the machine. The person's own NO_PROXY list stays.
 * - NODE_TLS_REJECT_UNAUTHORIZED=0 would let anyone on the way read a sign-in. NODE_EXTRA_CA_CERTS is the way to
 *   trust a company's own certificate.
 */
export function settleNetwork(env: Env = process.env): boolean {
  // A practice API on this machine is asked the way the real site is, through the proxy too. No release names one.
  const practice = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(env.RIGHTNOW_API_URL ?? "");
  const named = (env.NO_PROXY ?? env.no_proxy ?? "").split(",").map(s => s.trim()).filter(Boolean);
  if (!practice && !named.includes("*")) {
    const list = [...named, ...LOCAL.filter(h => !named.includes(h))].join(",");
    env.NO_PROXY = list;
    env.no_proxy = list;
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED !== "0") return false;
  delete env.NODE_TLS_REJECT_UNAUTHORIZED;
  return true;
}

/**
 * Whether NO_PROXY sends `host` past the proxy, as curl and Bun read it: a comma list of names, each the host itself or
 * a domain it sits under (a leading dot or none), with any port ignored; "*" for every host.
 */
export function bypassesProxy(host: string, noProxy: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return noProxy.split(",").map((e) => e.trim().toLowerCase().replace(/:\d+$/, "").replace(/^\*?\./, "")).some((e) => e === "*" || (e !== "" && (h === e || h.endsWith(`.${e}`))));
}

/** Whether an HTTPS request to `host` leaves this computer through a proxy. */
export const throughProxy = (host: string, env: Env = process.env): boolean => !!(env.HTTPS_PROXY || env.https_proxy) && !bypassesProxy(host, env.NO_PROXY ?? env.no_proxy ?? "");

/** Diagnose only a failed connection. Never include a value, a path or a runtime error in the answer. */
export function networkProblem(url: URL, env: Env = process.env): string {
  const problems: string[] = [];
  const https = url.protocol === "https:";
  if (!bypassesProxy(url.hostname, env.NO_PROXY ?? env.no_proxy ?? "")) {
    const variable = https ? "HTTPS_PROXY" : "HTTP_PROXY";
    const name = [variable, variable.toLowerCase(), "ALL_PROXY", "all_proxy"].find(key => env[key]?.trim());
    if (name) {
      const socks = /^socks(?:4a?|5h?)?:/i.test(env[name]!.trim());
      const all = name.toUpperCase() === "ALL_PROXY";
      if (socks || all) problems.push(`${name} ${socks ? "names a SOCKS proxy, which rightnow cannot use" : "alone does not set the proxy for rightnow"}. Use an HTTP proxy in ${variable}.`);
    }
  }
  const ca = env.NODE_EXTRA_CA_CERTS;
  if (https && ca) {
    const step = "Set NODE_EXTRA_CA_CERTS to a CA file from your IT team.";
    try {
      // Never start a connection to a Windows share to diagnose a failed request.
      if (process.platform === "win32" && /^[\\/]{2}/.test(ca)) return problems.join(" ");
      const st = statSync(ca);
      if (!st.isFile()) problems.push(`NODE_EXTRA_CA_CERTS names ${st.isDirectory() ? "a folder" : "something other than a file"}. ${step}`);
    } catch {
      problems.push(`The file named by NODE_EXTRA_CA_CERTS is missing or cannot be read. ${step}`);
    }
  }
  return problems.join(" ");
}

/**
 * The user behind an open loopback connection of this machine, read by its port on Linux: `closed` when the table was
 * read and holds no open one, null when it cannot be read. Only state 01 (established) counts: Linux shows user 0 for a
 * connection its owner already closed, and one that was reset is gone, so another account could send and leave. A
 * browser waits for its page, so its connection is open while this looks.
 */
export function loopbackUser(port: number, read: (path: string) => string = path => readFileSync(path, "utf8")): number | "closed" | null {
  const at = ":" + port.toString(16).toUpperCase().padStart(4, "0");
  let looked = false;
  for (const path of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let table: string;
    try {
      table = read(path);
    } catch {
      continue;
    }
    looked = true;
    for (const line of table.split("\n").slice(1)) {
      // number, local address:port, remote address:port, state, queues, timer, retransmits, user
      const f = line.trim().split(/\s+/);
      if (f[3] === "01" && f[1]?.endsWith("0100007F" + at) && /^\d+$/.test(f[7] ?? "")) return Number(f[7]);
    }
  }
  // In WSL the browser is a Windows program, and its connection is in no Linux table.
  return looked && !windowsBehind(read) ? "closed" : null;
}

function windowsBehind(read: (path: string) => string): boolean {
  try {
    return /microsoft/i.test(read("/proc/sys/kernel/osrelease"));
  } catch {
    return false;
  }
}

/** Whether a browser that runs as `uid` can be this person's: their own, root's, or the one that called sudo. */
export function sameUser(uid: number | "closed" | null, env: Env = process.env, own: number | null = process.getuid?.() ?? null): boolean {
  if (uid === "closed") return false;
  return uid === null || own === null || uid === own || uid === 0 || String(uid) === env.SUDO_UID;
}
