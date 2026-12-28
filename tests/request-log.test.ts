import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fakeApi, makeKit, stdFiles, type Fake } from "./fake-api.ts";

/**
 * Bun prints every request a program sends when BUN_CONFIG_VERBOSE_FETCH is set in the person's shell: with `curl`,
 * each one whole, its headers and body included, on stderr, where an agent's transcript keeps it. No request rightnow
 * sends is ever printed that way: not a sign-in's tokens, not a device code, not an engine's key, not a kit's signed
 * link, not a prompt the recorder passes on. Under --json, stderr stays JSON lines. Each case runs rightnow in a process
 * of its own with the log on, against stand-ins in this one.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const CHILD = join(import.meta.dir, "request-log-child.ts");
const LOG = { BUN_CONFIG_VERBOSE_FETCH: "curl" };
const KEY_ENV = "RNLOG_ENGINE_KEY";
const engineKey = "ek_" + crypto.randomUUID().replaceAll("-", "");
const token = "at_" + "l0g5r3q7".repeat(6);

let dir = "";
let api: Fake;
let env: Record<string, string>;
/** An engine that refuses every request, at once: each still carries the key, and nothing waits on it. */
let engine: ReturnType<typeof Bun.serve>;
const engineSaw: string[] = [];

async function run(argv: string[], extra: Record<string, string> = {}) {
  const p = Bun.spawn(["bun", ...argv], { cwd: dir, env: { ...process.env, ...env, ...LOG, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out, err };
}
const cli = (args: string[], extra: Record<string, string> = {}) => run([MAIN, ...args], extra);

/** The secrets a run's output shows, by their place in the list (never the values: a failure prints this). */
const shown = (r: { out: string; err: string }, secrets: readonly string[]): number[] => secrets.flatMap((s, i) => (s !== "" && (r.out + r.err).includes(s) ? [i] : []));

/** stderr under --json: JSON lines only. A request Bun's log printed is a line of its own. */
function jsonLines(err: string): boolean {
  return err
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .every((l) => {
      try {
        const v: unknown = JSON.parse(l);
        return typeof v === "object" && v !== null;
      } catch {
        return false;
      }
    });
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1", [KEY_ENV]: engineKey };
  engine = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      engineSaw.push(req.headers.get("authorization") ?? "");
      return new Response('{"error":"no key"}', { status: 401, headers: { "content-type": "application/json" } });
    },
  });
});
afterAll(() => {
  engine.stop(true);
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("Bun's request log never shows what rightnow sends", () => {
  test("a sign-in: its device code, its tokens, a refresh and the sign-out", async () => {
    // An agent gets a new code at once, so that its person sees it. The step in next then waits for Authorize.
    const runs = [await cli(["login", "--device", "--wait", "20", "--json"])];
    const code = JSON.parse(runs[0]!.out);
    expect(code.data).toMatchObject({ state: "pending", method: "device", new_code: true });
    expect(api.seen.filter((s) => s.path === "/device/token")).toHaveLength(0);
    // One poll finds no answer yet, and the next one finds the person's.
    const approver = setInterval(() => {
      if (api.seen.some((s) => s.path === "/device/token")) {
        api.approve();
        clearInterval(approver);
      }
    }, 50);
    runs.push(await cli(code.data.resume.argv.slice(1)));
    clearInterval(approver);
    expect(JSON.parse(runs[1]!.out).data?.state).toBe("signed_in");
    runs.push(await cli(["whoami", "--json"]));
    // Every access token past its end: the next call refreshes the sign-in first, its refresh token in the body.
    for (const t of api.tokens) api.expired.add(t);
    runs.push(await cli(["whoami", "--json"]));
    runs.push(await cli(["logout", "--json"]));
    expect(runs.map((r) => r.code)).toEqual([0, 0, 0, 0, 0]);
    expect(api.seen.filter((s) => s.path === "/device/code")).toHaveLength(1);
    expect(api.refreshes).toBe(1);
    expect(api.revoked.map(t => t.slice(0, 3))).toEqual(["at_", "rt_"]);
    const sent = (path: string, field: string) => api.seen.filter((s) => s.path === path).map((s) => String(JSON.parse(s.body ?? "{}")[field] ?? ""));
    const secrets = [...api.tokens, ...sent("/device/token", "device_code"), ...sent("/token/refresh", "refresh_token"), ...sent("/token/revoke", "token")];
    expect(secrets.length).toBeGreaterThanOrEqual(5);
    for (const r of runs) {
      expect(shown(r, secrets)).toEqual([]);
      expect(jsonLines(r.err)).toBe(true);
    }
  }, 60_000);

  test("an engine's key: detect and bench send it to the engine, and never print it", async () => {
    engineSaw.length = 0;
    const url = `http://127.0.0.1:${engine.port}`;
    const detect = await cli(["detect", "--url", url, "--api-key-env", KEY_ENV, "--json"]);
    const bench = await cli(["bench", "--url", url, "--model", "m", "--loads", "1", "--requests", "1", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10", "--api-key-env", KEY_ENV, "--json"]);
    expect(JSON.parse(detect.out).error?.code).toBe("detect_failed");
    expect(JSON.parse(bench.out).error?.code).toBe("bench_failed");
    // The key went where it was asked to go, every time.
    expect(engineSaw.length).toBeGreaterThanOrEqual(4);
    expect(engineSaw.every((a) => a === `Bearer ${engineKey}`)).toBe(true);
    for (const r of [detect, bench]) {
      expect(shown(r, [engineKey])).toEqual([]);
      expect(jsonLines(r.err)).toBe(true);
    }
  }, 60_000);

  test("a kit pull's read and its report to RightNow carry the sign-in, never printed", async () => {
    // A kit signed by a key this rightnow does not hold: refused, and the refusal reported to RightNow.
    api.kits.set("run_logk01", makeKit("run_logk01", stdFiles()));
    api.tokens.add(token);
    const r = await cli(["kit", "pull", "run_logk01", "--dir", join(dir, "kits"), "--post", "--json"], { RIGHTNOW_TOKEN: token });
    expect(JSON.parse(r.out).error?.code).toBe("kit_key_unknown");
    expect(api.seen.some((s) => s.path === "/optimizations/run_logk01/kit" && s.auth)).toBe(true);
    expect(api.reports.filter((x) => x.id === "run_logk01" && x.auth).length).toBeGreaterThanOrEqual(1);
    expect(shown(r, [token])).toEqual([]);
    expect(jsonLines(r.err)).toBe(true);
  }, 60_000);

  test("a page with nothing secret still keeps --json stderr as JSON lines: trace metrics and the guide check", async () => {
    engineSaw.length = 0;
    const metrics = await cli(["trace", "metrics", "--url", `http://127.0.0.1:${engine.port}/metrics`, "--seconds", "30", "--out", join(dir, "m.json"), "--json"]);
    const guide = await cli(["guide", "--check", "--json"]);
    expect(JSON.parse(metrics.out).error?.code).toBe("metrics_unreachable");
    expect(engineSaw.length).toBeGreaterThanOrEqual(1);
    expect(api.seen.some((s) => s.path === "/agents/optimize.md")).toBe(true);
    expect(JSON.parse(guide.out).error).toBeDefined();
    for (const r of [metrics, guide]) expect(jsonLines(r.err)).toBe(true);
  }, 60_000);

  test("a kit's signed link and a request the recorder passes on: the link's signature, the client's key and its prompt", async () => {
    const r = await run([CHILD, join(dir, "child")]);
    expect(r.code).toBe(0);
    const said = JSON.parse(r.out.trim().split("\n").at(-1)!) as { secrets: string[]; files: number; archive_hits: number; key_reached: boolean; prompt_reached: boolean };
    // Each was sent where it belongs.
    expect(said.files).toBe(5);
    expect(said.archive_hits).toBeGreaterThanOrEqual(1);
    expect(said.key_reached).toBe(true);
    expect(said.prompt_reached).toBe(true);
    expect(shown({ out: "", err: r.err }, said.secrets)).toEqual([]);
  }, 60_000);
});
