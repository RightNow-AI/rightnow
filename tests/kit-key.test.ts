import { inlineCli } from "./cli-rows.ts";
import { withRetrySleep } from "../src/api/client.ts";
import { withBackground } from "./deploy-background.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { current, kitKeySet } from "../src/auth/session.ts";
import { servesKits } from "../src/core/agent.ts";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import type { Result } from "../src/core/output.ts";
import { deploy, type DeploySteps } from "../src/kit/deploy.ts";
import { REAL_SYSTEM } from "../src/kit/deploy-start.ts";
import { readHome } from "../src/kit/home.ts";
import { maskSecrets, openKit, requireLinux } from "../src/kit/local.ts";
import { MANIFEST_FILE } from "../src/kit/pull.ts";
import { verifyCommand } from "../src/kit/run.ts";
import { callTool } from "../src/mcp.ts";
import { kitPullCommand, pullCommand, type PulledHere } from "../src/remote.ts";
import { makeKit, stdFiles, testKeys } from "./fake-api.ts";

/**
 * A kit key on a deploy server: RIGHTNOW_TOKEN holds it, `kit pull` downloads with it, whoami says whose it is, and
 * everything else is refused here, before a request goes: RightNow would refuse it too, and count the refusal against
 * the company's own address. The stand-in answers the two doors a key has, and keeps every path that reached it.
 */
const MAIN = join(import.meta.dir, "../src/main.ts");
const KEY = `rnkit_${"k".repeat(43)}`;
const RUN = "6f1c2b9a-8e4d-4f30-82ab-45cd6f1c2b9a";
const kit = makeKit(RUN, stdFiles(RUN));
let offered = kit;
let archiveGets = 0;
let dir = "";
let server: ReturnType<typeof Bun.serve>;
const reached: string[] = [];
let me: Record<string, unknown> = {};
let refuse: { status: number; code: string; data?: object; after?: number } | null = null;

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/archive") { archiveGets++; return new Response(offered.archive); }
      reached.push(`${req.method} ${path}`);
      if (req.headers.get("authorization") !== `Bearer ${KEY}`) return Response.json({ error: { code: "unauthorized" } }, { status: 401 });
      if (refuse) return Response.json({ error: { code: refuse.code, data: refuse.data } }, { status: refuse.status, headers: refuse.after ? { "Retry-After": String(refuse.after) } : {} });
      if (path === "/me") return Response.json(me);
      if (path === `/optimizations/${RUN}/kit`) {
        return Response.json({ manifest: offered.manifest, signature: offered.signature, key_id: offered.key_id, url: `http://127.0.0.1:${server.port}/archive`, expires_utc: new Date(Date.now() + 600_000).toISOString() });
      }
      return Response.json({ error: { code: "unauthorized" } }, { status: 401 });
    },
  });
});
afterAll(() => {
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

const env = (token = KEY) => ({ RIGHTNOW_API_URL: `http://127.0.0.1:${server.port}`, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: token, RIGHTNOW_NO_BROWSER: "1" });
async function cli(args: string[], token = KEY) {
  reached.length = 0;
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env(token) }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, text: out + err, doc: args.includes("--json") ? JSON.parse(out) : null };
}
const pull = async (to: string) => {
  reached.length = 0;
  return pullCommand({ id: RUN, dir: join(dir, to), io: { out: () => {}, err: () => {}, json: true }, keys: testKeys.keys, session: await current(env()) });
};

describe("a kit key in RIGHTNOW_TOKEN", () => {
  test("kit pull downloads the kit and asks RightNow for nothing but the kit", async () => {
    const r = await pull("pulled");
    expect((r.data as { kit_id: string }).kit_id).toBe(JSON.parse(kit.manifest).kit_id);
    const folder = (r.data as { kit_dir: string }).kit_dir;
    expect(r.next).toMatchObject([{ tool: "rightnow_kit_check", arguments: { dir: folder } }]);
    expect(r.text).toContain(folder);
    expect(r.text).toContain("--no-send");
    expect(r.text).not.toMatch(/--post|rightnow update|rightnow login/);
    expect(reached).toEqual([`GET /optimizations/${RUN}/kit`]);
  });

  test("whoami says whose key it is, what it opens and when it ends", async () => {
    me = { workspace: { id: "ws_1", name: "Acme" }, scope: "kit", expires_utc: "2027-03-01T00:00:00Z", kit_key: { name: "eu deploy", run: RUN } };
    const one = await cli(["whoami", "--json"]);
    expect(one.doc.data).toMatchObject({ kit_key: { name: "eu deploy", run: RUN }, role: null, can_request: false, expires_utc: "2027-03-01T00:00:00Z" });
    // The step of the text, in data too: a server without a browser is where a script reads it.
    const step = [{ argv: ["rightnow", "kit", "pull", RUN, "--no-send", "--json"], tool: "rightnow_kit_pull", arguments: { id: RUN, "no-send": true } }];
    expect(one.doc.next).toEqual(step);
    expect((await cli(["login", "--json"])).doc.next).toEqual(step);
    const text = (await cli(["whoami"])).text;
    for (const part of ["a key for a server of Acme: eu deploy", `the kit of run ${RUN}`, "2027-03-01T00:00:00Z", `rightnow kit pull ${RUN}`]) expect(text).toContain(part);
    expect(text).not.toContain("can order");
    const before = process.env.AI_AGENT;
    try {
      process.env.AI_AGENT = "simulated";
      const human = await cli(["whoami", "--human"]);
      expect(human.text).toContain(`rightnow kit pull ${RUN} --no-send --human`);
    } finally {
      if (before === undefined) delete process.env.AI_AGENT; else process.env.AI_AGENT = before;
    }
    me = { ...me, kit_key: { name: "all of them", run: null } };
    expect((await cli(["whoami"])).text).toContain("every paid kit of this workspace");
  });

  test("login with a key for a server answers for the key, so `rightnow login && ...` goes on, and sends only /me", async () => {
    me = { workspace: { id: "ws_1", name: "Acme", slug: "acme" }, scope: "kit", expires_utc: "2027-03-01T00:00:00Z", kit_key: { name: "eu deploy", run: RUN } };
    const json = await cli(["login", "--json"]);
    expect([json.code, json.doc.ok, json.doc.data.state, json.doc.data.kit_key]).toEqual([0, true, "kit_key", { name: "eu deploy", run: RUN }]);
    expect(reached).toEqual(["GET /me"]);
    const text = (await cli(["login"])).text;
    expect(text).toContain("No sign-in is needed on this machine: it downloads with its key for a server.");
    expect(text).not.toMatch(/Authorize|Unset it first|rnkit_/);
    expect((await cli(["login", "--workspace", "acme", "--json"])).code).toBe(0);
  });

  test("a server key from a file can have whitespace around it, never inside it", async () => {
    me = { workspace: { id: "ws_1", name: "Acme", slug: "acme" }, scope: "kit", kit_key: { name: "eu deploy", run: RUN } };
    for (const wrapped of [KEY + "\n", KEY + "\r", " \t" + KEY + " \r\n"]) {
      expect(kitKeySet(env(wrapped))).toBe(true);
      const r = await cli(["login", "--json"], wrapped);
      expect([r.code, r.doc.data?.state, reached]).toEqual([0, "kit_key", ["GET /me"]]);
      expect(r.text).not.toContain("rnkit_k");
    }
  });

  test("login with a key never signs in, orders or changes workspace, and an ended key says to ask an owner", async () => {
    me = { workspace: { id: "ws_1", name: "Acme", slug: "acme" }, scope: "kit", kit_key: { name: "eu deploy", run: RUN } };
    for (const flag of ["--request", "--new"]) {
      const r = await cli(["login", flag, "--json"]);
      expect([r.code, r.doc.error.code, reached]).toEqual([2, "usage", []]);
      expect(r.doc.error.message).toBe("RIGHTNOW_TOKEN holds a key for a server, which never signs in or orders.");
    }
    const other = await cli(["login", "--workspace", "elsewhere", "--json"]);
    expect([other.code, other.doc.error.code]).toEqual([4, "other_workspace"]);
    refuse = { status: 401, code: "unauthorized" };
    try {
      const ended = await cli(["login", "--json"]);
      expect([ended.code, ended.doc.error.code]).toEqual([4, "signed_out"]);
      expect(ended.doc.error.hint).toContain("Ask an owner of the workspace for a new one");
      expect(ended.text).not.toMatch(/Unset it first|rightnow login/);
    } finally {
      refuse = null;
    }
    for (const cut of [KEY.slice(0, -3), KEY.slice(0, 12) + "\n" + KEY.slice(12), KEY.slice(0, 12) + " " + KEY.slice(12)]) {
      const r = await cli(["login", "--json"], cut);
      expect([r.code, r.doc.error.code, r.doc.error.message, reached]).toEqual([2, "usage", "RIGHTNOW_TOKEN starts like a key for a server and is not a whole one.", []]);
      expect(r.text).not.toContain("rnkit_k");
    }
    me = { workspace: { id: "ws_1", name: "Acme" }, scope: "kit", kit_key: { name: "eu deploy", run: RUN } };
    const unnamed = await cli(["login", "--workspace", "acme", "--json"]);
    expect([unnamed.code, unnamed.doc.error.code, reached]).toEqual([4, "workspace_unverified", ["GET /me"]]);
    me = { workspace: { id: "ws_1", name: "Acme", slug: "acme" }, scope: "kit", kit_key: { name: "eu deploy", run: RUN } };
    const elsewhere = await cli(["login", "--workspace", "elsewhere", "--json"]);
    expect([elsewhere.code, elsewhere.doc.error.code, reached]).toEqual([4, "other_workspace", ["GET /me"]]);
    expect(elsewhere.text).not.toContain(KEY);
    const human = await cli(["login"]);
    expect(human.code).toBe(0);
    const plain = await cli(["login", "--json"], "a-plain-access-token-0123456789");
    expect([plain.code, plain.doc.error.message, plain.doc.error.hint, reached]).toEqual([2, "RIGHTNOW_TOKEN is set, so a sign-in here would not be used.", "Unset it first.", []]);
  });

  test("whoami keeps a missing kit restriction unknown through the command", async () => {
    me = { workspace: { id: "ws_1", name: "Example" }, scope: "kit", kit_key: { name: "Deploy" } };
    const status = await cli(["whoami", "--json"]);
    expect(status.code).toBe(0);
    expect(status.doc.data.kit_key).toEqual({ name: "Deploy", run_scope: "unknown" });
    expect(status.doc.next).toBeUndefined();
    expect(status.text).not.toContain(KEY);
    expect(reached).toEqual(["GET /me"]);
    const terminal = await cli(["whoami"]);
    expect(terminal.text).toContain("unconfirmed");
    expect(terminal.text).not.toMatch(/every paid kit|kit pull/);
    expect(reached).toEqual(["GET /me"]);
  });

  test("a key never suggests a run list or different sign-in for a placeholder or a short ID", async () => {
    for (const args of [["logs"], ["run"], ["kit", "pull"], ["deploy"]]) {
      for (const id of ["RUN_ID", "short"]) {
        const human = await cli([...args, id, "--human"]);
        expect(human.code).toBe(2);
        expect(human.text).toContain("exact run ID");
        expect(human.text).not.toMatch(/rightnow runs|listing runs|rightnow login|unset/i);
        expect(reached).toEqual([]);
      }
    }
  });

  test("everything else is refused here, with nothing sent", async () => {
    for (const args of [["runs"], ["run", RUN], ["optimize", "org/model", "--gpu", "b200", "--count", "1", "--ours"], ["logs", RUN]]) {
      const r = await cli([...args, "--json"]);
      expect([args[0], r.doc.error?.code, r.code]).toEqual([args[0], "kit_key_only", 3]);
      expect(reached).toEqual([]);
      expect(r.text).not.toContain(KEY);
    }
    const said = (await cli(["runs"])).text;
    expect(said).toContain("that key only downloads kits");
    expect(said).toContain("Keep the key for a server in place");
    expect(said).not.toMatch(/unset|rightnow login/i);
  });

  test("a verify that would send is refused before it measures anything", async () => {
    reached.length = 0;
    const gpu = { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" };
    const machine = async () => ({ os: "linux", gpu, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [] }) as never;
    const opened = await openKit(join(dir, "pulled"), testKeys.keys);
    for (const last of [false, true]) {
      const e = await verifyCommand(opened.dir, { model: dir, post: true, last }, { out: () => {}, err: () => {}, json: true }, { keys: testKeys.keys, env: env(), platform: "linux", machine }).catch((x) => x);
      expect([last, (e as CliError).code]).toEqual([last, "kit_key_only"]);
    }
    expect(reached).toEqual([]);
  });

  test("an ended key, another run, an unpaid kit and the day's limit each say what to do, and never to sign in or to pay", async () => {
    const said = async (r: typeof refuse) => {
      refuse = r;
      try {
        return (await pull("refused").catch((e) => e)) as CliError;
      } finally {
        refuse = null;
      }
    };
    const ended = await said({ status: 401, code: "unauthorized" });
    expect([ended.code, ended.exit]).toEqual(["signed_out", "auth"]);
    expect(ended.message).toContain("it was ended, it ran out, or RightNow knows no such key");
    expect(ended.hint).toContain("Ask an owner of the workspace for a new one");
    const other = await said({ status: 404, code: "not_found" });
    expect([other.code, other.message]).toEqual(["not_found", "This key for a server opens no such kit."]);
    const unpaid = await said({ status: 402, code: "kit_not_bought", data: { owner_only: "true" } });
    expect(unpaid.message).toBe("The kit is not open yet.");
    expect(unpaid.hint).toContain("Ask whoever pays for this workspace to check kit access.");
    expect(unpaid.next).toBeUndefined();
    expect(unpaid.human).toBeUndefined();
    const often = await said({ status: 429, code: "rate_limited", after: 5400 });
    expect(often.hint).toBe("Nothing was done. Wait about 90 minutes, then run the same command again.");
    const early = await said({ status: 409, code: "kit_not_ready" });
    expect([early.code, early.next ?? null]).toEqual(["kit_not_ready", null]);
    expect(early.hint).toContain("Run the same kit pull again in a few minutes.");
    const closed = await said({ status: 409, code: "kit_not_ready", data: { kit_lock: "sale_not_open" } });
    expect([closed.code, closed.retry, closed.next ?? null]).toEqual(["kit_not_ready", false, null]);
    expect(closed.message).toContain("not for sale");
    expect(closed.hint).not.toMatch(/retry|again|wait|buy|pay/i);
    const returned = await said({ status: 409, code: "no_kit", data: { kit_lock: "returned" } });
    expect(returned.code).toBe("no_kit");
    expect([returned.next, returned.human, returned.data]).toEqual([undefined, undefined, undefined]);
    expect(returned.message + returned.hint).not.toMatch(/balance|return|refund|pay|https?:|rightnow run/i);
    const none = await said({ status: 409, code: "no_kit" });
    expect([none.code, none.next ?? null]).toEqual(["no_kit", null]);
    expect(none.hint).toContain("An owner of the workspace can see on the run's page how it ended.");
    const allDay = await said({ status: 429, code: "rate_limited", after: 80_000 });
    expect([allDay.hint, allDay.data?.retry_after_s]).toEqual(["Nothing was done. Wait about 23 hours, then run the same command again.", 80_000]);
    for (const e of [ended, other, unpaid, early, closed, none, often, allDay]) {
      expect(e.human).toBeUndefined();
      expect(JSON.stringify([e.message, e.hint, e.data ?? null])).not.toMatch(/rightnow login|https?:|rnkit_/);
    }
    expect(existsSync(join(dir, "refused", `kit-${JSON.parse(kit.manifest).kit_id}`))).toBe(false);
  });

  test("a kit read at the fleet limit explains the wait without changing the pull or claiming a purchase", async () => {
    const before = archiveGets;
    const dest = join(dir, "waiting");
    const words = [
      "Too many kit download requests. Your kit and access are unchanged.",
      "A kit folder that rightnow kit check finds whole needs no new download.",
      "For many machines, pull once into a private image or a protected shared volume.",
      "Verify a local copy on each node. Reuse it for restarts.",
    ];
    try {
      for (const [after, wait] of [[120, "120 s"], [121, "about 3 minutes"], [900, "about 15 minutes"], [3600, "about 60 minutes"], [7200, "about 120 minutes"], [7201, "about 3 hours"], [86400, "about 24 hours"]] as const) {
        refuse = { status: 429, code: "rate_limited", after };
        const e = await pull("waiting").catch((e: unknown) => e);
        expect(e).toMatchObject({ message: words.join("\n"), code: "rate_limited", exit: "network", data: { retry_after_s: after },
          hint: `Nothing was done. Wait ${wait}, then run the same command again.` });
        expect(reached).toEqual([`GET /optimizations/${RUN}/kit`]);
      }
      const args = ["kit", "pull", RUN, "--dir", dest, "--gpu", "sample", "--no-send"];
      refuse = { status: 429, code: "rate_limited", after: 900 };
      for (const mode of ["--json", "--human"]) {
        const r = await cli([...args, mode]);
        expect(reached).toEqual([`GET /optimizations/${RUN}/kit`]);
        expect(r.code).toBe(7);
        // A person's screen folds a long line; the words and their order are the same.
        for (const word of words) expect(r.text.replace(/\n? +/g, " ")).toContain(word);
        expect(r.text).toContain("Wait about 15 minutes, then run the same command again.");
        expect(r.text).not.toMatch(/rightnow (login|kit pull|deploy)|rnkit_|https?:|buy|pay for/i);
        if (mode === "--json") {
          expect(r.doc.error).toMatchObject({ retry_safe: true, data: { retry_after_s: 900 } });
          expect(r.doc.next).toBeUndefined();
          expect(r.doc.human).toBeUndefined();
        }
      }
      const identity = await cli(["whoami", "--json"]);
      expect(reached).toEqual(["GET /me"]);
      expect(identity.doc.error.message).not.toContain("kit");
      refuse = { status: 503, code: "server", after: 900 };
      const busy = await cli([...args, "--json"]);
      expect(busy.doc.error).toMatchObject({ code: "server", data: { retry_after_s: 900 } });
      expect(busy.doc.error.message).not.toContain("kit");
      expect(archiveGets).toBe(before);
      expect(existsSync(dest)).toBe(false);
    } finally {
      refuse = null;
    }
  });

  test("the local fleet guide keeps credentials and check results off the shared copy", async () => {
    const r = await cli(["guide", "--step", "8", "--all", "--json"]);
    expect(r.code).toBe(0);
    expect(r.doc.data.guide).toContain("private image or a protected shared volume");
    expect(r.doc.data.guide).toContain("Keep keys, sign-in files, logs and reports out");
    expect(r.doc.data.guide).toContain("Keep model weights separate");
    expect(r.doc.data.guide).toContain("Verify each local copy");
    expect(r.doc.data.guide).toContain("Restart from that copy");
    expect(reached).toEqual([]);
  });

  test("a kit limit without Retry-After never invents a server delay", async () => {
    refuse = { status: 429, code: "rate_limited" };
    try {
      const args = ["kit", "pull", RUN, "--dir", join(dir, "later"), "--no-send", "--json"];
      const pauses: number[] = [];
      reached.length = 0;
      const { out } = await withRetrySleep(() => inlineCli(args, dir, env()), async ms => { pauses.push(ms); });
      const r = { doc: JSON.parse(out) };
      expect(pauses).toEqual([1000, 2000, 4000]);
      expect(r.doc.error).toMatchObject({ code: "rate_limited", exit: 7, retry_safe: true });
      expect(r.doc.error.message).toContain("kit");
      expect(r.doc.error.data?.retry_after_s).toBeUndefined();
      expect(reached).toEqual(Array(4).fill(`GET /optimizations/${RUN}/kit`));
    } finally {
      refuse = null;
    }
  }, 20_000);

  test("a key cut short by a copy is told here, and no key is ever shown", async () => {
    const cut = await cli(["kit", "pull", RUN, "--json"], KEY.slice(0, -3));
    expect([cut.doc.error.code, cut.code, reached]).toEqual(["usage", 2, []]);
    expect(cut.doc.error.message).toBe("RIGHTNOW_TOKEN starts like a key for a server and is not a whole one.");
    expect(cut.doc.error.hint).toContain("on the run's Kit page: Key for a server.");
    expect(cut.text).not.toContain("rnkit_k");
    expect(maskSecrets(`the server said: ${KEY} is unknown`)).toBe("the server said: *** is unknown");
  });
});

describe("kit-key pull and deploy", () => {
  const order = JSON.parse(kit.manifest).order;
  const gpu = order.gpu_name.split(" ").at(-1).toLowerCase() as string;
  const io = { out: () => {}, err: () => {}, json: true };
  const sys = { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true, isRoot: () => false, readRecord: () => null, portFree: async () => true };
  const ok = (data: unknown): Result => ({ command: "step", data });

  test("pull --gpu uses only the kit, and the signed GPU rejects a mismatch before the archive", async () => {
    const cmd = kitPullCommand({ keys: testKeys.keys, session: () => current(env()) });
    const run = (kind: string) => cmd.run(parse(["kit", "pull", RUN, "--gpu", kind, "--dir", join(dir, "gpu-" + kind)]), io);
    reached.length = 0;
    archiveGets = 0;
    const mismatch = await run(gpu + "x").catch((e: unknown) => e);
    if (!(mismatch instanceof CliError)) throw new Error("Expected a GPU refusal");
    expect(mismatch).toMatchObject({ code: "kit_not_offered", exit: "refused" });
    expect(mismatch.next).toBeUndefined();
    expect(mismatch.hint).toContain("--no-send");
    expect(mismatch.hint).toContain("--dir");
    expect(mismatch.hint).toContain("--gpu");
    expect(mismatch.hint).not.toContain(dir);
    expect(mismatch.hint).not.toMatch(/rightnow (kit pull|deploy|login)/);
    expect(reached).toEqual(["GET /optimizations/" + RUN + "/kit"]);
    expect(archiveGets).toBe(0);
    reached.length = 0;
    expect((await run(gpu)).data).toMatchObject({ order });
    expect(reached).toEqual(["GET /optimizations/" + RUN + "/kit"]);
    expect(archiveGets).toBe(1);
  });

  test("a scoped pull checks the kit key's workspace before downloading the signed copy", async () => {
    const cmd = kitPullCommand({ keys: testKeys.keys, session: () => current(env()) });
    const destination = join(dir, "checked-copy");
    const read = () => cmd.run(parse(["kit", "pull", RUN, "--dir", destination, "--gpu", gpu,
      "--workspace", "sample", "--workspace-id", "ws_sample", "--no-send"], new Set(cmd.booleans)), io);
    const previous = me;
    try {
      for (const workspace of [{ id: "ws_sample" }, { id: "ws_else", slug: "sample" }, { id: "ws_sample", slug: "else" }]) {
        reached.length = archiveGets = 0;
        me = { workspace, scope: "kit", kit_key: { run: RUN } };
        await expect(read()).rejects.toMatchObject({ code: workspace.slug ? "other_workspace" : "workspace_unverified" });
        expect(reached).toEqual(["GET /me"]);
        expect(archiveGets).toBe(0);
        expect(existsSync(destination)).toBe(false);
      }
      me = { workspace: { id: "ws_sample", slug: "sample" }, scope: "kit", kit_key: { run: RUN } };
      for (const already of [false, true]) {
        reached.length = 0;
        const result = await read();
        expect(result.data).toMatchObject({ run_id: RUN, kit_id: JSON.parse(kit.manifest).kit_id, already });
        expect(reached).toEqual(["GET /me", "GET /optimizations/" + RUN + "/kit"]);
        expect(archiveGets).toBe(1);
        expect(result.next?.[0]?.arguments).toEqual({ dir: (result.data as { kit_dir: string }).kit_dir });
      }
    } finally {
      me = previous;
    }
  });

  test("a server can pull a replacement without switching the original selection or reading the run", async () => {
    const cmd = kitPullCommand({ keys: testKeys.keys, session: () => current(env()) });
    const home = join(dir, "replacement");
    const scope = { workspace: "sample", "workspace-id": "ws_sample", "no-send": true };
    const args = { id: RUN, dir: home, gpu, ...scope };
    const terminal = () => cmd.run(parse(["kit", "pull", RUN, "--dir", home, "--gpu", gpu, "--workspace",
      scope.workspace, "--workspace-id", scope["workspace-id"], "--no-send"], new Set(cmd.booleans)), { ...io, json: false });
    const prior = me;
    try {
      me = { workspace: { id: "ws_sample", slug: "sample" }, scope: "kit", kit_key: { run: RUN } };
      reached.length = archiveGets = 0;
      const first = (await terminal()).data as PulledHere;
      const selection = readHome(home);
      expect(selection?.current).toBe(basename(first.kit_dir));
      const copies = stdFiles(RUN);
      copies.push({ path: "revision.txt", data: Buffer.from("second") });
      offered = makeKit(RUN, copies, { kitId: "replacement2", signed: { created_utc: "2026-12-04T22:00:00Z" } });
      const reply = await callTool(cmd, args);
      const repeated = await terminal();
      const second = repeated.data as PulledHere;
      expect(second.kit_dir).not.toBe(first.kit_dir);
      expect(second).toMatchObject({ already: true, kit_id: "replacement2", home_current: basename(first.kit_dir) });
      expect(reply).toMatchObject({ isError: false, structuredContent: {
        data: { kit_id: "replacement2", already: false, run_id: RUN, kit_dir: second.kit_dir,
          home: first.home, home_current: basename(first.kit_dir) },
        next: [servesKits() ? { tool: "rightnow_kit_check", arguments: { dir: second.kit_dir } }
          : { tool: "rightnow_deploy", arguments: { id: RUN, "expect-kit": "replacement2" } },
          ...(servesKits() ? [] : [{ tool: "rightnow_kit_pack", arguments: { kit: second.kit_dir } }])],
      } });
      expect(repeated.text).toContain(second.kit_dir);
      expect(repeated.text).toContain("still selects " + basename(first.kit_dir));
      expect(repeated.text).toContain("Verify this copy separately");
      expect(repeated.text).not.toMatch(/rightnow update|--post|rightnow login/);
      expect(readHome(home)).toEqual(selection);
      expect((await openKit(first.kit_dir, testKeys.keys)).manifest.kit_id).toBe(first.kit_id);
      expect((await openKit(second.kit_dir, testKeys.keys)).manifest.kit_id).toBe(second.kit_id);
      expect(archiveGets).toBe(2);
      const paths = ["GET /me", "GET /optimizations/" + RUN + "/kit"];
      expect(reached).toEqual([...paths, ...paths, ...paths]);
      // The saved copies never replace a fresh workspace check.
      me = { workspace: { id: "ws_other", slug: "sample" }, scope: "kit", kit_key: { run: RUN } };
      reached.length = 0;
      const changed = await callTool(cmd, args);
      expect(changed).toMatchObject({ isError: true, structuredContent: { error: { code: "other_workspace" } } });
      expect(reached).toEqual(["GET /me"]);
      expect(archiveGets).toBe(2);
      expect(readHome(home)).toEqual(selection);
    } finally {
      me = prior;
      offered = kit;
    }
  });

  async function runKey<T>(fn: () => Promise<T>): Promise<T> {
    const old = process.env.RIGHTNOW_TOKEN;
    process.env.RIGHTNOW_TOKEN = KEY;
    try {
      return await fn();
    } finally {
      if (old === undefined) delete process.env.RIGHTNOW_TOKEN;
      else process.env.RIGHTNOW_TOKEN = old;
    }
  }
  function fixture() {
    const calls: string[] = [];
    const steps: DeploySteps = {
      pull: async (_run, kit_dir, _io, kind) => { calls.push("pull " + kind); return ok({ kit_dir }); },
      check: async () => { calls.push("check"); return ok({ run_id: RUN, order, fits: { gpu: "true", engine: "true" }, warm: true, model_folder: "/model" }); },
      verifyLast: async () => { calls.push("last"); throw new CliError("verify_not_run", "No result.", "not_found"); },
      warm: async () => { calls.push("warm"); return ok({}); },
      verifyStart: async (_kit, _model, _io, _allow, send) => { calls.push("verify " + send); return ok({}); },
      line: async (name) => ok({ line: "rightnow kit " + name, port: 8123 }),
    };
    const run = (extra = {}) => runKey(() => deploy({ id: RUN, gpu, dir: join(dir, "key-deploy"), io, ...extra }, withBackground(steps), sys));
    return { run, calls, steps };
  }

  test("a key on the wrong machine stays a key through Linux instructions", async () => {
    const s = fixture();
    reached.length = 0;
    await runKey(async () => {
      const errors = [
        await Promise.resolve().then(() => requireLinux({ run_id: RUN, kit_id: "11111111-2222-4333-8444-555555555555", files: [] }, "win32")).catch((e: unknown) => e),
        await deploy({ id: RUN, gpu, io }, s.steps, { ...sys, platform: "win32" }).catch((e: unknown) => e),
      ];
      for (const e of errors) {
        if (!(e instanceof CliError)) throw new Error("Expected Linux guidance");
        expect(e.code).toBe("kit_os");
        expect(e.hint).toContain("rightnow whoami --json");
        expect(e.hint).toContain("--no-send");
        expect(e.hint).toContain(RUN);
        expect(e.hint).not.toMatch(/rightnow login|--post|sent from|unset|rnkit_/);
      }
    });
    expect(s.calls).toEqual([]);
    expect(reached).toEqual([]);
  });

  test("deploy starts a local verify and carries --no-send through retries and ready", async () => {
    const s = fixture();
    const start = await s.run();
    expect(s.calls).toEqual(["pull " + gpu, "check", "last", "warm", "verify false"]);
    expect(start.data).toMatchObject({ state: "verifying" });
    expect(start.next?.[0]?.arguments).toMatchObject({ "no-send": true, gpu });
    expect(start.text).toContain("A key for a server cannot send results.");
    expect(start.text).not.toContain("sends its numbers");
    s.steps.verifyLast = async () => ok({ state: "running", post: false });
    const running = await s.run();
    expect(running.next?.[0]?.argv).toContain("--no-send");
    s.steps.verifyLast = async (kit_dir, verified_folder) => ok({ run_id: RUN, kit_dir, verified_folder, program: { verdict: "verified" }, posted: false });
    const ready = await s.run();
    expect(ready.data).toMatchObject({ state: "ready", posted: false });
    expect(ready.next ?? []).toEqual([]);
    expect(ready.text).toContain("--no-send");
    expect(JSON.stringify(ready)).not.toContain("--post");
    expect(JSON.stringify(ready)).not.toContain(KEY);
    expect(s.calls.filter((v) => v === "warm")).toHaveLength(1);
    expect(s.calls.filter((v) => v.startsWith("verify "))).toEqual(["verify false"]);
  });
  test("a wrong signed GPU in a direct kit folder is refused before any warm or verify", async () => {
    const s = fixture();
    const here = join(dir, "direct-kit");
    mkdirSync(here);
    writeFileSync(join(here, MANIFEST_FILE), kit.manifest);
    await expect(s.run({ gpu: gpu + "x", dir: here })).rejects.toMatchObject({ code: "kit_not_offered", exit: "refused" });
    expect(s.calls).toEqual(["check"]);
  });
  test("a missing signed GPU or an incompatible machine never reaches a warm", async () => {
    const s = fixture();
    s.steps.check = async () => ok({ run_id: RUN, fits: { gpu: "true" }, warm: true });
    await expect(s.run()).rejects.toMatchObject({ code: "kit_not_offered" });
    s.steps.check = async () => ok({ run_id: RUN, order, fits: { gpu: "false" }, warm: true });
    await expect(s.run()).rejects.toMatchObject({ code: "kit_does_not_fit", exit: "machine" });
    expect(s.calls).toEqual(["pull " + gpu, "pull " + gpu]);
  });
  test("no --gpu uses the same local-only policy and a start cannot silently measure", async () => {
    const s = fixture();
    await s.run({ gpu: undefined });
    expect(s.calls).toContain("verify false");
    s.calls.length = 0;
    // A lost reviewed directory must stop before even trying to check, pull or measure.
    await expect(s.run({ start: true, yes: true, gpu: undefined })).rejects.toMatchObject({ code: "start_refused", next: undefined });
    expect(s.calls).toEqual([]);
    // The pull stub returns a path only. Start needs an existing kit to check for a kept verify.
    const here = join(dir, "local-only-start");
    mkdirSync(here);
    writeFileSync(join(here, MANIFEST_FILE), kit.manifest);
    await expect(s.run({ dir: here, start: true, yes: true, gpu: undefined })).rejects.toMatchObject({
      code: "start_refused", next: [{ arguments: { dir: here, "no-send": true } }],
    });
    expect(s.calls).toEqual(["check", "last"]);
  });
});
