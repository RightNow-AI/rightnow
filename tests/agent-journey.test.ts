import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { GUIDE } from "../src/agent/text.ts";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { find } from "../src/commands.ts";
import { bool, parse, str, type Parsed } from "../src/core/args.ts";
import { CliError, EXIT } from "../src/core/errors.ts";
import { positional } from "../src/core/files.ts";
import { emit, errorBody, type Io, type Next, type Result } from "../src/core/output.ts";
import { downloadCommand } from "../src/core/read-workspace.ts";
import { deploy, type DeploySteps } from "../src/kit/deploy.ts";
import { REAL_SYSTEM, type StartSystem } from "../src/kit/deploy-start.ts";
import { checkKit } from "../src/kit/run.ts";
import type { Report } from "../src/machine/doctor.ts";
import { kitPullCommand } from "../src/remote.ts";
import { servesKits } from "../src/core/agent.ts";
import { fakeApi, makeKit, stdFiles, testKeys, type Fake } from "./fake-api.ts";
import { personWait } from "./person-wait.ts";

/**
 * An agent's whole journey, as one that trusts nothing but the answers would take it: a check with two GPU types and a
 * target, then only the step each answer names (human.after_they_pressed beside a page to show, else next[0]), until a ready kit names its step: the pull on a machine that serves kits,
 * else the deploy for the Linux machine with the GPUs, which is the guide's own line. Then that deploy line on machines
 * that cannot serve the kit, which must end with exit 8 and name nothing to
 * run again. Everything runs against tests/fake-api.ts: the commands that only talk to RightNow as the binary runs them
 * (src/main.ts, --json), the kit's own steps in process, since only the test key signs the stand-in's kit and the
 * machine they read is given here.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
/** The id the stand-in gives every order. */
const ID = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f";
const keys = testKeys.keys;
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const H100: Report = { ...B200, gpu: { vendor: "nvidia", name: "NVIDIA H100 80GB HBM3", count: 1, memory_gb: 80, driver: "580.65.06", runtime: "13.0" } };
const LAPTOP: Report = { ...B200, os: "win32", gpu: null, engine: null };
const WINDOWS: StartSystem = { ...REAL_SYSTEM, platform: "win32" };
const LINUX: StartSystem = { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true };

interface Doc {
  ok: boolean;
  command: string;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; hint: string | null; exit: number; retry_safe: boolean; data?: Record<string, unknown> };
  next?: { argv: string[]; tool: string; arguments: Record<string, unknown>; run_on?: string }[];
  human?: { action: string; run?: string; link?: string; say: string; after_they_pressed?: { command: string; tool?: string; arguments?: Record<string, unknown> } };
}

let root = "";
let home = "";
let api: Fake;
let session: Session;
let env: Record<string, string>;
const homeWas = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-journey-"));
  // ~ is this folder for every step, in process and in the binary: nothing of the journey lands in the real home.
  home = join(root, "home");
  mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  api = fakeApi();
  api.meSlug = "studio";
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = (await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json()) as { access_token: string };
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", RIGHTNOW_TOKEN: t.access_token, HOME: home, USERPROFILE: home };
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
});
afterAll(() => {
  api.stop();
  for (const [k, v] of Object.entries(homeWas)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(root, { recursive: true, force: true });
});

/** deploy's own steps on `machine`: the real kit pull and kit check. Anything past the check must not run there. */
function deploySteps(machine: Report, calls: string[]): DeploySteps {
  const pull = kitPullCommand({ keys, session: async () => session });
  const never = (name: string) => async () => {
    calls.push(name);
    throw new Error(`${name} must not run on a machine that cannot serve the kit`);
  };
  return {
    pull: async (id, dir, io, gpu, noSend, _existing, selected) => {
      expect(selected).toBe("kit_" + ID);
      expect(noSend).toBe(true);
      calls.push("pull");
      return pull.run(parse(["kit", "pull", id, "--dir", dir, "--expect-kit", selected!, ...(gpu === undefined ? [] : ["--gpu", gpu]), "--no-send"],
        new Set(["no-send"])), io);
    },
    check: async (dir, model) => {
      calls.push("check");
      return checkKit(dir, { model }, { keys, machine: () => machine, env: {} });
    },
    warm: never("warm"),
    verifyLast: never("verifyLast"),
    verifyStart: never("verifyStart"),
    line: never("line"),
  };
}

/**
 * One command line as the agent runs it, under --json: its exit code and the document it printed. kit pull, kit check
 * and deploy run in process on `machine`, the rest as the binary.
 */
async function runLine(argv: readonly string[], machine: Report, system: StartSystem, calls: string[] = []): Promise<{ code: number; doc: Doc }> {
  expect(argv[0]).toBe("rightnow");
  const args = argv.slice(1);
  const hit = find(args.filter((a) => !a.startsWith("-")));
  expect(hit, argv.join(" ")).not.toBeNull();
  const name = hit!.cmd.words.join(" ");
  const pull = kitPullCommand({ keys, session: async () => session });
  const local: Record<string, (p: Parsed, io: Io) => Promise<Result>> = {
    "kit pull": (p, io) => pull.run(p, io),
    "kit check": (p) => checkKit(positional(p, 2, "kit folder"), { model: str(p, "model") }, { keys, machine: () => machine, env: {} }),
    deploy: downloadCommand((p, io) => deploy({ id: positional(p, 1, "run id"), dir: str(p, "dir"), model: str(p, "model"), gpu: str(p, "gpu"),
      expectKit: str(p, "expect-kit"), noSend: bool(p, "no-send"), io }, deploySteps(machine, calls), system), 1),
  };
  const here = local[name];
  if (!here) {
    const p = Bun.spawn(["bun", MAIN, ...args], { cwd: root, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const [out] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    return { code: await p.exited, doc: JSON.parse(out.trim()) as Doc };
  }
  let out = "";
  const io: Io = { out: (s) => void (out += s), err: () => {}, json: true };
  const p = parse(args, new Set(["json", ...(hit!.cmd.booleans ?? [])]));
  p.flags.delete("json");
  try {
    const code = emit(io, await here(p, io));
    return { code, doc: JSON.parse(out) as Doc };
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    return { code: EXIT[e.exit], doc: errorBody(name, e) as unknown as Doc };
  }
}

/** The run as RightNow answers it, read after read: the person's payment, then the run, then its kit ready to pull. */
const PAY = { state: "waiting", waiting_on: "payment", kit_state: "locked", step: { code: "pay_run", who: "owner", until_utc: null } };
const MEASURING = { state: "measuring", waiting_on: "none", kit_state: "locked", step: { code: "measuring", who: "timer", until_utc: null } };
const READY = { state: "confirmed", waiting_on: "none", kit_state: "payment_pending",
  kit: { kit_id: "kit_" + ID, state: "payment_pending" }, step: { code: "pull_kit", who: "customer", until_utc: null } };

describe("an agent that follows only next[] (check to a ready kit, then deploy where it cannot serve)", () => {
  test("every next runs as it is, the order is the body checked, a ready kit names deploy for the GPU machine, and deploy ends with exit 8 and nothing to run again", async () => {
    // The binary reads the machine the tests run on: the step that takes a ready kit is its pull on a Linux machine with
    // a GPU, and anywhere else the deploy for the Linux machine with the GPUs (src/core/agent.ts servesKits).
    const gpuHere = servesKits();
    api.kits.set(ID, makeKit(ID, stdFiles(ID)));
    const answers = [PAY, MEASURING, MEASURING, READY];
    let reads = 0;
    // The one wait (until done) starts on the person's payment, reads the run through its measuring, and ends when its kit is ready.
    api.runAnswers = new (class extends Map<string, Record<string, unknown>> {
      override get(k: string) {
        if (k !== ID) return super.get(k);
        const answer = answers[Math.min(reads++, answers.length - 1)];
        if (answer === READY) api.detailAnswers.set(ID, { target: { metric: "ms_per_token", value: 12, at_load: 8 },
          candidates: (api.orders.at(-1) as { candidates: unknown[] }).candidates,
          kits: [{ gpu_kind: "b200", kit_id: "kit_" + ID, state: "ready" }] });
        return answer;
      }
    })();

    const ran: { tool: string; code: number; doc: Doc }[] = [];
    const step = async (argv: readonly string[]) => {
      const r = await runLine(argv, LAPTOP, WINDOWS);
      ran.push({ tool: `rightnow_${find(argv.slice(1).filter((a) => !a.startsWith("-")))!.cmd.words.join("_")}`, ...r });
      expect(r.code, argv.join(" ")).toBe(0);
      expect(r.doc.ok, argv.join(" ")).toBe(true);
      return r.doc;
    };
    const first = api.seen.length;
    let doc = await step(["rightnow", "check", "Qwen/Qwen3-8B", "--gpu", "b200,h200", "--count", "1", "--target-ms", "12", "--at-load", "8", "--workspace", "studio", "--json"]);
    expect(api.seen.slice(first).map(r => [r.method, r.path])).toEqual([["GET", "/me"], ["POST", "/check"]]);
    expect(doc.next?.[0]?.arguments).toMatchObject({ "workspace-id": "ws_test01" });
    expect(doc.next?.[0]?.arguments["check-sha256"]).toMatch(/^[a-f0-9]{64}$/);
    let deployNext: Next | null = null;
    // A step the person has to see something for first stands in the human block, any other in next.
    const following = (doc: Doc) => doc.human?.after_they_pressed ? personWait(doc) : doc.next?.[0];
    for (let n = following(doc); n; n = following(doc)) {
      // A ready kit on a machine that cannot serve it: the next step is deploy, stated for the Linux machine with the
      // GPUs (the run's text says so). The agent stops here and goes there.
      if (n.tool === "rightnow_deploy") {
        deployNext = n;
        break;
      }
      // Each next runs as it is: the binary's own name first, --json last, no placeholder, and its MCP tool the same command.
      expect(n.argv[0]).toBe("rightnow");
      expect(n.argv.at(-1)).toBe("--json");
      expect(n.argv.filter((w) => /^<.*>$/.test(w))).toEqual([]);
      expect(n.tool).toBe(`rightnow_${find(n.argv.slice(1).filter((a) => !a.startsWith("-")))!.cmd.words.join("_")}`);
      // The order is the person's to pay: the agent shows its human block, and the person pays while the agent waits.
      if (doc.command === "optimize") expect(doc.human?.action).toBe("pay");
      const before = api.seen.length;
      doc = await step(n.argv);
      if (n.tool === "rightnow_optimize") {
        expect(api.seen.slice(before, before + 2).map(r => [r.method, r.path])).toEqual([["GET", "/me"], ["POST", "/optimizations"]]);
      }
      expect(ran.length).toBeLessThan(10);
    }
    // The order names the one wait line, until done: one wait follows the run from the person's payment to its ready kit.
    expect(ran.map((r) => r.tool)).toEqual(["rightnow_check", "rightnow_optimize", "rightnow_run", ...(gpuHere ? ["rightnow_kit_pull", "rightnow_kit_check"] : [])]);
    expect(ran[1]!.doc.next).toBeUndefined();
    const view = "https://www.rightnowai.co/dashboard/ws_console1/optimizations/" + ID;
    expect(ran[1]!.doc.human?.link).toBe(view);
    const wait = personWait(ran[1]!.doc);
    const settings = String(wait.arguments["run-settings"]);
    expect(settings).toMatch(/^v2\.[0-7][0-3](?:\.[\w-]{43}){3}$/);
    const page = createHash("sha256").update(view).digest("hex");
    expect(wait.arguments).toEqual({ id: ID, wait: true, until: "done", "workspace-id": "ws_test01",
      "run-page-sha256": page, "run-settings": settings });
    expect(wait.argv).toEqual(["rightnow", "run", ID, "--wait", "--until", "done",
      "--workspace-id", "ws_test01", "--run-page-sha256", page, "--run-settings", settings, "--news-exit", "0", "--json"]);
    for (const { doc } of ran) for (const next of doc.next ?? []) {
      if (next.tool === "rightnow_run") continue;
      expect(next.argv).not.toContain("--run-settings");
      expect(next.arguments).not.toHaveProperty("run-settings");
    }
    expect(reads).toBe(4);

    // The order sent is the very body the check sent: both GPU types and the target, nothing dropped or added.
    expect(api.checks).toHaveLength(1);
    expect(api.orders).toEqual([api.checks[0]]);
    expect(JSON.stringify(api.checks[0])).toContain("h200");
    expect(JSON.stringify(api.checks[0])).toContain("target");

    const kitDir = join(home, "rightnow", ID);
    expect(ran[2]!.doc.data).toMatchObject({ kit_state: "ready", settled: true, outcome: "kit_ready" });
    // The guide's one line for steps 8 to 10, run as an agent runs it: again and again until something ends it.
    const line = GUIDE.match(/`(rightnow deploy RUN --expect-kit KIT_ID --no-send --workspace-id WORKSPACE_ID --json)`/)![1]!
      .replace("RUN", ID).replace("KIT_ID", "kit_" + ID).replace("SLUG", "studio").replace("WORKSPACE_ID", "ws_test01").split(" ");
    const download = { id: ID, "expect-kit": "kit_" + ID, "no-send": true, "workspace-id": "ws_test01" };
    expect(ran[2]!.doc.next?.[0]?.arguments).toMatchObject(download);
    expect(ran[2]!.doc.next?.[0]?.argv.slice(-6)).toEqual(line.slice(-6));
    if (gpuHere) {
      // A ready kit, pulled into ~/rightnow/RUN and checked as signed. The check's machine cannot run it, so kit check
      // names the one step on the machine that can.
      expect(ran[3]!.doc.data).toMatchObject({ run_id: ID });
      expect(existsSync(kitDir)).toBe(true);
      expect(doc.data).toMatchObject({ run_id: ID, runs_here: false });
      expect(doc.next?.map((n) => [n.tool, n.run_on])).toEqual([["rightnow_deploy", "the Linux machine with the GPUs"]]);
    } else {
      // Nothing was pulled into this machine: the ready kit's next is the guide's own deploy line, for the GPU machine.
      expect(deployNext).toEqual({ argv: line, tool: "rightnow_deploy", arguments: download, run_on: "the Linux machine with the GPUs" });
      expect(existsSync(kitDir)).toBe(false);
    }
    const asked = api.seen.length;
    const hits = api.archiveHits;
    // On this laptop: kit_os at once, every time, before anything is read or downloaded.
    const off: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await runLine(line, LAPTOP, WINDOWS, off);
      expect(r.code).toBe(8);
      expect([r.doc.ok, r.doc.error?.code, r.doc.error?.exit, r.doc.error?.retry_safe]).toEqual([false, "kit_os", 8, false]);
      expect(r.doc.next).toBeUndefined();
    }
    expect(off).toEqual([]);
    expect(api.seen.length).toBe(asked);
    expect(api.archiveHits).toBe(hits);
    // On a Linux machine with another GPU: the kit is pulled once (unless it is already there), then checked, then
    // kit_does_not_fit, every time.
    const other: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await runLine(line, H100, LINUX, other);
      expect(r.code, JSON.stringify(r.doc).slice(0, 600)).toBe(8);
      expect([r.doc.ok, r.doc.error?.code, r.doc.error?.exit, r.doc.error?.retry_safe]).toEqual([false, "kit_does_not_fit", 8, false]);
      expect(r.doc.error?.hint).not.toContain("--gpu");
      expect(r.doc.next).toBeUndefined();
    }
    expect(other).toEqual(["pull", "check", "pull", "check", "pull", "check"]);
    expect(api.archiveHits).toBe(gpuHere ? hits : hits + 1);
  }, 60_000);
});
