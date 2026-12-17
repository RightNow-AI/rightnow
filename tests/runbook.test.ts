import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fakeApi, type Fake } from "./fake-api.ts";
import { servesKits } from "../src/core/agent.ts";

/**
 * The first real run, rehearsed: the exact commands an agent runs, in order (hand the person the old order's page to
 * withdraw it there, read the catalog, check the ask, ask for the optimization, follow the run to its kit), each one's
 * JSON answer handing on the next command of the runbook, and a settling run never asking the person for payment.
 * Commands run as the binary runs them (src/main.ts) against the local stand-in of the API; nothing is written outside a
 * temp dir and nothing leaves 127.0.0.1.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "r1u2n3b4".repeat(6);
const ORDER_ID = "8a088181-0000-4000-8000-000000000001";
const RUN_ID = "8a088181-0000-4000-8000-000000000002";
const RUN_PAGE = `https://www.rightnowai.co/dashboard/optimizations/${RUN_ID}`;
let dir = "";
let api: Fake;
let env: Record<string, string>;

interface Doc {
  ok: boolean;
  command: string;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; exit: number; hint: string | null };
  human?: Record<string, unknown>;
  next?: { argv: string[]; tool: string; arguments: Record<string, unknown> }[];
}

async function cli(extra: Record<string, string>, args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, doc: (args.includes("--json") ? JSON.parse(out.trim()) : null) as Doc };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  api.tokens.add(TOKEN);
  // The token here may order: stop and withdraw read that first (S3), as RightNow names it for a sign-in made with --request.
  api.meScope = "optimizations optimizations:request";
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "" };
});
afterAll(() => {
  api.runAnswers.delete(RUN_ID);
  api.checkAnswer = null;
  api.orderAnswer = null;
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the first real run, rehearsed against the fake API", () => {
  test("each answer hands the agent the runbook's next command, and a settling run never asks for payment", async () => {
    try {
      // 1. The old order: only the person withdraws it, on its run page. The agent, in its own shell, gets
      // end_needs_person and the human block with that page to show them, and the stand-in sees no withdrawal.
      const wd = await cli({ RIGHTNOW_TOKEN: TOKEN, CLAUDECODE: "1" }, ["withdraw", ORDER_ID, "--json"]);
      expect(wd.code).toBe(3);
      expect(wd.doc.ok).toBe(false);
      expect(wd.doc.command).toBe("withdraw");
      expect(wd.doc.error?.code).toBe("end_needs_person");
      expect(wd.doc.human).toMatchObject({ action: "end_run", run: ORDER_ID, link: `https://www.rightnowai.co/dashboard/optimizations/${ORDER_ID}` });
      expect(wd.doc.human?.say).toContain("Press Withdraw on the run's page");
      expect(api.withdrawals).toEqual([]);
      expect(api.seen).toEqual([]);

      // 2. The catalog names the GPU the ask is about.
      const cat = await cli({ RIGHTNOW_TOKEN: TOKEN }, ["catalog", "--json"]);
      expect(cat.code).toBe(0);
      expect(cat.doc.ok).toBe(true);
      expect(cat.doc.command).toBe("catalog");
      const gpus = (cat.doc.data?.gpus ?? []) as Array<Record<string, unknown>>;
      expect(gpus.some((g) => g.kind === "b200" && g.name === "B200")).toBe(true);

      // 3. The check answers quoted at once (its step arrives as a bare code) and hands on the optimize ask.
      api.checkAnswer = { status: 200, body: { model: "Qwen/Qwen3-4B", gpu: "b200", count: 1, reach: "quote_at_once", why: null, declined_reason: null,
        quote: { run_cents: 100000, kit_cents: 100000, kit_less_run_cents: 0, run_minutes: 120 }, unquoted: null, gain_state: "measured", step: "pay_run" } };
      const ck = await cli({ RIGHTNOW_TOKEN: TOKEN }, ["check", "Qwen/Qwen3-4B", "--gpu", "b200", "--count", "1", "--json"]);
      expect(ck.code).toBe(0);
      expect(ck.doc.ok).toBe(true);
      expect(ck.doc.command).toBe("check");
      expect(ck.doc.data).toEqual({ model: "Qwen/Qwen3-4B", gpu: "b200", count: 1, reach: "quote_at_once", why: null, declined_reason: null,
        unquoted: null, gain_state: "measured", step: { code: "pay_run", who: "owner", until_utc: null }, at_most_cents: 100000 });
      expect(ck.doc.next?.[0]?.argv).toEqual(["rightnow", "optimize", "Qwen/Qwen3-4B", "--gpu", "b200", "--count", "1", "--json"]);

      // 4. The ask goes out exactly as the last answer named it, under an idempotency key, and the person is handed the pay step.
      api.orderAnswer = { status: 201, body: { id: RUN_ID, state: "quoted", unquoted: null, gain_state: "measured", waiting_on: "payment", run_minutes: 120,
        pay_url: RUN_PAGE, run_url: RUN_PAGE, step: { code: "pay_run", who: "owner", until_utc: null } } };
      const or = await cli({ RIGHTNOW_TOKEN: TOKEN }, ck.doc.next![0]!.argv.slice(1));
      expect(or.code).toBe(0);
      expect(or.doc.ok).toBe(true);
      expect(or.doc.command).toBe("optimize");
      expect(or.doc.data?.id).toBe(RUN_ID);
      expect(or.doc.data?.state).toBe("quoted");
      expect(or.doc.data?.step).toEqual({ code: "pay_run", who: "owner", until_utc: null });
      expect(or.doc.data?.run_url).toBe(RUN_PAGE);
      expect(or.doc.human?.action).toBe("pay");
      expect(or.doc.human?.link).toBe(RUN_PAGE);
      // The one wait line: the same as the pay block's wait_command.
      expect(or.doc.next?.[0]?.argv).toEqual(["rightnow", "run", RUN_ID, "--wait", "--until", "done", "--json"]);
      expect(or.doc.human?.wait_command).toBe(`rightnow run ${RUN_ID} --wait --until done --json`);
      const post = api.seen.find((x) => x.path === "/optimizations" && x.method === "POST");
      expect(post).toBeDefined();
      expect(post!.key).toMatch(/^o[0-9a-f]{40}$/);

      // 5. While the run measures there is nothing for the person to do.
      api.runAnswers.set(RUN_ID, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "timer", until_utc: null } });
      const m = await cli({ RIGHTNOW_TOKEN: TOKEN }, ["run", RUN_ID, "--json"]);
      expect(m.code).toBe(0);
      expect(m.doc.ok).toBe(true);
      expect(m.doc.command).toBe("run");
      expect(m.doc.human).toBeUndefined();

      // 6. Once the kit is ready, the pull is the next command on a machine that serves kits, and the deploy for the
      // Linux machine with the GPUs anywhere else (the binary reads the machine the tests run on).
      api.runAnswers.set(RUN_ID, { state: "confirmed", kit_state: "ready", step: { code: "pull_kit", who: "customer", until_utc: null } });
      const rdy = await cli({ RIGHTNOW_TOKEN: TOKEN }, ["run", RUN_ID, "--json"]);
      expect(rdy.code).toBe(0);
      expect(rdy.doc.ok).toBe(true);
      expect(rdy.doc.human).toBeUndefined();
      expect(rdy.doc.next?.[0]?.argv.slice(0, 4)).toEqual(servesKits() ? ["rightnow", "kit", "pull", RUN_ID] : ["rightnow", "deploy", RUN_ID, "--json"]);

      // 7. A settling run (RightNow settles its own result) never asks for payment, whatever waiting_on reads: the step decides.
      api.runAnswers.set(RUN_ID, { state: "confirmed", kit_state: "locked", waiting_on: "payment", step: { code: "settling", who: "us", until_utc: null } });
      const st = await cli({ RIGHTNOW_TOKEN: TOKEN }, ["run", RUN_ID, "--json"]);
      expect(st.code).toBe(0);
      expect(st.doc.ok).toBe(true);
      expect(st.doc.human).toBeUndefined();
    } finally {
      api.runAnswers.delete(RUN_ID);
      api.checkAnswer = null;
      api.orderAnswer = null;
    }
  }, 60_000);
});
