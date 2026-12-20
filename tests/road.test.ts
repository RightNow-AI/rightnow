import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fakeApi, makeKit, ukManifest, type Fake } from "./fake-api.ts";
import { VERSION } from "../src/core/version.ts";

/**
 * The customer road through the CLI's own entry (src/main.ts, the code the release binary is built from), the way a
 * coding agent runs it: one process per command, --json, the real argument parser and the real config folder, against
 * the local stand-in of /api/cli/v1 (tests/fake-api.ts, built from contracts/cli-api.md). Sign in with a device code,
 * read the runs, make a trace from a request log, check it, send it, try to pull the kit, sign out. Then it reads every
 * request that reached the server and proves what left this machine: the trace's numbers, and nothing of the log's
 * prompts, this machine's name or its folders.
 *
 * What this road cannot prove, and where it is proved instead:
 * - a kit pulled through the entry. The entry trusts only the pinned release keys (src/kit/keys.ts), no setting can add
 *   one, and no test holds their private half, so the stand-in's kit must be refused here (asserted below). Pull,
 *   check, serve, verify --post, rollback, update and --back run with test keys in tests/flow.test.ts.
 * - the real server, a real GPU, a real kit's verify.
 *
 * RIGHTNOW_BIN=<a built or published binary> runs the same road through that binary instead of the source, as a
 * buyer runs it (how a Windows build is proved).
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const CMD = process.env.RIGHTNOW_BIN ? [process.env.RIGHTNOW_BIN] : ["bun", MAIN];
const SECRET = "Our secret system prompt for ACME";
const RUN = "run_road01";

let dir = "";
let api: Fake;
let env: Record<string, string> = {};

interface Ran {
  code: number;
  doc: { ok: boolean; command: string; data?: Record<string, unknown>; error?: { code: string; exit: number } };
}

/** One command in its own process. Async: the stand-in server runs in this process and must keep answering. */
async function rightnow(...args: string[]): Promise<Ran> {
  const p = Bun.spawn([...CMD, ...args, "--json"], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
  const [out, code] = await Promise.all([new Response(p.stdout).text(), p.exited]);
  return { code, doc: JSON.parse(out.trim()) };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("RIGHTNOW_")) base[k] = v;
  env = { ...base, HOME: dir, USERPROFILE: dir, RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1" };
  api.kits.set(RUN, makeKit(RUN, [{ path: "manifest.json", data: ukManifest(RUN) }]));
  const log = [
    { time: "2026-12-03T10:00:00.000Z", usage: { prompt_tokens: 1200, completion_tokens: 80 }, stream: true, session: "user-42", messages: [{ role: "system", content: SECRET }] },
    { time: "2026-12-03T10:00:01.500Z", usage: { prompt_tokens: 300, completion_tokens: 40 }, stream: true, session: "user-42", messages: [{ role: "user", content: SECRET }] },
    { time: "2026-12-03T10:00:04.000Z", usage: { prompt_tokens: 5000, completion_tokens: 200 }, stream: false, session: "user-7" },
  ];
  writeFileSync(join(dir, "requests.jsonl"), log.map((l) => JSON.stringify(l)).join("\n") + "\n");
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

test("--version --json names the version this build is (docs/commands.json carries the same one)", async () => {
  const r = await rightnow("--version");
  expect(r.code).toBe(0);
  expect(r.doc.data?.version).toBe(VERSION);
});

test("sign in, runs, trace import, check, upload, kit pull refused, sign out: through the CLI's entry", async () => {
  // Sign in as an agent does: the first call returns the code at once, the person approves, the second call finishes.
  const started = await rightnow("login", "--wait", "0");
  expect(started.doc.ok).toBe(true);
  expect(JSON.stringify(started.doc.data)).toContain("BCDF-GHJK");
  expect((await rightnow("whoami")).code).not.toBe(0);
  api.approve();
  const done = await rightnow("login", "--wait", "0");
  expect(done.code).toBe(0);
  const me = await rightnow("whoami");
  expect(me.code).toBe(0);
  expect(JSON.stringify(me.doc.data)).toContain("ws_test01");

  expect((await rightnow("runs")).code).toBe(0);
  const run = await rightnow("run", RUN);
  expect(run.code).toBe(0);
  expect(JSON.stringify(run.doc.data)).toContain(RUN);

  // A trace from their own request log: made, checked and sent; the log's prompts never leave.
  const trace = join(dir, "trace.json");
  expect((await rightnow("trace", "import", join(dir, "requests.jsonl"), "--out", trace, "--engine", "vllm")).code).toBe(0);
  expect(readFileSync(trace, "utf8")).not.toContain(SECRET);
  expect((await rightnow("trace", "check", trace)).code).toBe(0);
  const dry = await rightnow("trace", "upload", trace, "--run", RUN, "--dry-run");
  expect(dry.code).toBe(0);
  expect(api.traces.has(RUN)).toBe(false);
  const sent = await rightnow("trace", "upload", trace, "--run", RUN);
  expect(sent.code).toBe(0);
  expect(JSON.parse(api.traces.get(RUN)!.toString("utf8"))).toEqual(JSON.parse(readFileSync(trace, "utf8")));

  // The stand-in signs its kit with a test key the release does not pin, so the entry refuses it and unpacks nothing.
  const kits = join(dir, "kits");
  mkdirSync(kits);
  const pull = await rightnow("kit", "pull", RUN, "--dir", kits);
  expect(pull.doc.error?.code).toBe("kit_key_unknown");
  expect(pull.code).toBe(3);
  // Claiming a pinned key's name does not help: the signature is checked against the pinned key itself.
  api.kits.set(RUN, makeKit(RUN, [{ path: "manifest.json", data: ukManifest(RUN) }], { keyId: "kit-2026-12-a" }));
  const forged = await rightnow("kit", "pull", RUN, "--dir", kits);
  expect(forged.doc.error?.code).toBe("kit_signature_bad");
  expect(forged.code).toBe(3);
  expect(api.archiveHits).toBe(0);
  expect(existsSync(join(kits, `kit-kit_${RUN}`))).toBe(false);
  // Each refusal told RightNow its closed code, and nothing else.
  expect(api.reports.map((r) => r.body)).toEqual(['{"code":"kit_key_unknown"}', '{"code":"kit_signature_bad"}']);

  expect((await rightnow("logout")).code).toBe(0);
  expect(api.revoked.map(t => t.slice(0, 3))).toEqual(["at_", "rt_"]);
  expect((await rightnow("whoami")).code).not.toBe(0);

  // What reached the server: only the contract's paths, and no prompt, host name, user or folder in any body.
  const paths = [...new Set(api.seen.map((s) => `${s.method} ${s.path.replace(RUN, "{id}")}`))].sort();
  expect(paths).toEqual([
    "GET /me",
    "GET /optimizations",
    "GET /optimizations/{id}",
    "GET /optimizations/{id}/detail",
    "GET /optimizations/{id}/kit",
    "POST /device/code",
    "POST /device/token",
    "POST /optimizations/{id}/kit/report",
    "POST /token/revoke",
    "PUT /optimizations/{id}/trace",
  ]);
  const host = (process.env.COMPUTERNAME ?? process.env.HOSTNAME ?? "").toLowerCase();
  const user = (process.env.USERNAME ?? process.env.USER ?? "").toLowerCase();
  for (const s of api.seen) {
    const body = (s.body ?? "").toLowerCase();
    expect(body).not.toContain(SECRET.toLowerCase());
    expect(body).not.toContain(dir.toLowerCase().replace(/\\/g, "\\\\"));
    if (host.length > 2) expect(body).not.toContain(host);
    if (user.length > 2) expect(body).not.toContain(user);
  }
  expect(api.seen.every((s) => s.path.startsWith("/device/") || s.path === "/token/revoke" || s.auth)).toBe(true);
}, 60_000);
