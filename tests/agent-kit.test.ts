import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { homedir } from "node:os";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { CliError, EXIT, forRun, SUPPORT_URL, tellPerson } from "../src/core/errors.ts";
import { homeFolder, pathArg } from "../src/core/files.ts";
import { emit, emitError, event, nextStep, selfBin, shellQuote, type AgentEvent, type Io } from "../src/core/output.ts";
import { gpuGuard, LOCK, logTail, maskSecrets, modelFolder, openKit, processStart } from "../src/kit/local.ts";
import { doctor, runLocal } from "../src/machine/doctor.ts";
import { parse } from "../src/core/args.ts";
import { RECORD_COMMAND } from "../src/trace/record.ts";
import { pullKit } from "../src/kit/pull.ts";
import { writeHome } from "../src/kit/home.ts";
import { checkKit, serverKit, verifyCommand, verifyKit, verifyText, warmKit, type Verified } from "../src/kit/run.ts";
import { ensureVerifyWork } from "../src/kit/uk.ts";
/** The test kits name the ids a kit made before 0.1.4 names (tests/fake-api.ts ukManifest). */
const VERIFY_OUT = "uk-verify-out.v1";
import { updateKit, updateText } from "../src/kit/update.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, makeKit, measured, sha, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";

/**
 * What a coding agent reads from the CLI to finish the kit's road on its own: the shapes every command shares (a next
 * step, an error's data, progress events, a quoted line it can run), then each kit step's answer.
 */

function capture(json: boolean, onEvent?: (e: AgentEvent) => void): Io & { outs: string[]; errs: string[] } {
  const outs: string[] = [];
  const errs: string[] = [];
  return { out: (s) => outs.push(s), err: (s) => errs.push(s), json, outs, errs, ...(onEvent ? { onEvent } : {}) };
}

describe("the shapes every command shares", () => {
  test("a result prints its next steps beside data under --json, and only when it has some", () => {
    const next = [nextStep(["kit", "verify"], { name: "dir", value: "/k" }, { model: "/m", last: true, post: undefined })];
    const a = capture(true);
    expect(emit(a, { command: "kit warm", data: { x: 1 }, next })).toBe(0);
    expect(JSON.parse(a.outs[0]!)).toEqual({ ok: true, command: "kit warm", data: { x: 1 }, next });
    const b = capture(true);
    emit(b, { command: "version", data: {} });
    expect(Object.keys(JSON.parse(b.outs[0]!))).toEqual(["ok", "command", "data"]);
  });

  test("a next step is the command line and the same MCP tool call", () => {
    const n = nextStep(["kit", "verify"], { name: "dir", value: "/kits/kit-a" }, { model: "/m", last: true, post: true });
    expect(n).toEqual({
      argv: ["rightnow", "kit", "verify", "/kits/kit-a", "--model", "/m", "--last", "--post", "--json"],
      tool: "rightnow_kit_verify",
      arguments: { dir: "/kits/kit-a", model: "/m", last: true, post: true },
    });
  });

  test("an error prints its data and its next steps under --json; a person reads the sentence and the hint", () => {
    const next = [nextStep(["kit", "verify"], { name: "dir", value: "/k" }, { last: true })];
    const e = new CliError("kit_step_failed", "The kit's verify program stopped with code 3.", "machine", "Its log: /k/.rightnow-verify.log", { next, data: { log_tail: ["boom"] } });
    const a = capture(true);
    expect(emitError(a, "kit verify", e)).toBe(8);
    expect(JSON.parse(a.outs[0]!)).toEqual({ ok: false, command: "kit verify", error: { code: "kit_step_failed", message: e.message, hint: e.hint, exit: 8, data: { log_tail: ["boom"] } }, next });
    const b = capture(true);
    emitError(b, "kit check", new CliError("kit_not_found", "That folder is not a kit folder.", "not_found"));
    const plain = JSON.parse(b.outs[0]!);
    expect(plain.next).toBeUndefined();
    expect(plain.error.data).toBeUndefined();
    const c = capture(false);
    emitError(c, "kit verify", e);
    expect(c.outs).toEqual([]);
    expect(c.errs).toEqual([`rightnow: ${e.message}`, `  ${e.hint}`]);
  });

  test("an event goes to onEvent when set, else one JSON line on stderr under --json, else nowhere", () => {
    const seen: AgentEvent[] = [];
    const a = capture(true, (e) => seen.push(e));
    event(a, { event: "started", step: "verify" });
    expect(seen).toEqual([{ event: "started", step: "verify" }]);
    expect(a.errs).toEqual([]);
    const b = capture(true);
    event(b, { event: "running", seconds: 30 });
    expect(b.errs.map((l) => JSON.parse(l))).toEqual([{ event: "running", seconds: 30 }]);
    expect(b.outs).toEqual([]);
    const c = capture(false);
    event(c, { event: "running", seconds: 30 });
    expect(c.errs).toEqual([]);
  });

  test("a word is quoted for a POSIX shell only when it needs it", () => {
    expect(shellQuote("/srv/kits/kit-abc_1")).toBe("/srv/kits/kit-abc_1");
    expect(shellQuote("/srv/my kits")).toBe("'/srv/my kits'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote("")).toBe("''");
  });

  test("the CLI's own binary is named by its full path only when this process is the installed rightnow binary", () => {
    expect(selfBin("/home/u/.local/bin/rightnow")).toBe("/home/u/.local/bin/rightnow");
    expect(selfBin("C:\\Users\\u\\AppData\\Local\\rightnow\\rightnow.exe")).toBe("C:\\Users\\u\\AppData\\Local\\rightnow\\rightnow.exe");
    // npm's binary (npx's cache, a Node version's folder, pnpm's store) is named by the command npm installs.
    expect(selfBin("/home/u/.npm/_npx/0a1b/node_modules/@rightnowai/cli-linux-x64/bin/rightnow")).toBe("rightnow");
    expect(selfBin("/home/u/.nvm/versions/node/v22.11.0/lib/node_modules/@rightnowai/cli/node_modules/@rightnowai/cli-linux-x64/bin/rightnow")).toBe("rightnow");
    expect(selfBin("C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@rightnowai\\cli-windows-x64\\bin\\rightnow.exe")).toBe("rightnow");
    expect(selfBin("/usr/local/bin/bun")).toBe("rightnow");
    expect(selfBin("/usr/bin/node")).toBe("rightnow");
    expect(selfBin()).toBe("rightnow"); // these tests run under bun
  });

  test("~ is HOME as it is now (USERPROFILE on Windows), as a shell reads it; a HOME that is not absolute is not read", () => {
    expect(homeFolder({ HOME: "/srv/home/u" }, "linux")).toBe("/srv/home/u");
    expect(homeFolder({ HOME: "/srv/home/u", USERPROFILE: "C:\\Users\\u" }, "win32")).toBe("C:\\Users\\u");
    expect(homeFolder({ HOME: "relative/home" }, "linux")).toBe(homedir());
    expect(homeFolder({}, "linux")).toBe(homedir());
  });

  test("~ in a path is this user's home folder; ~user is refused", () => {
    expect(pathArg("~")).toBe(homeFolder());
    expect(pathArg("~/models/q")).toBe(join(homeFolder(), "models/q"));
    expect(pathArg("~\\models")).toBe(join(homeFolder(), "models"));
    expect(pathArg("/srv/~x")).toBe("/srv/~x");
    expect(pathArg("relative/dir")).toBe("relative/dir");
    let code = "";
    try {
      pathArg("~bob/x");
    } catch (e) {
      code = (e as CliError).code;
    }
    expect(code).toBe("usage");
  });

  test("a fault that is RightNow's to fix asks the agent to stop and the person to report it", () => {
    expect(tellPerson("run_abc123")).toBe(`Stop and tell the person: report run run_abc123 to RightNow (${SUPPORT_URL}).`);
    expect(tellPerson()).toContain(SUPPORT_URL);
    expect(SUPPORT_URL).toBe("https://www.rightnowai.co/docs/open-models/support");
  });
});

// ---- a pulled kit, as `rightnow kit pull` leaves it, signed with the test key ----

const keys = testKeys.keys;
const linux = process.platform === "linux";
const io: Io = { out: () => {}, err: () => {}, json: true };
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [] };
const MAC: Report = { ...B200, os: "darwin", gpu: null, engine: null };
let root = "";
let model = "";
let api: Fake;
let session: Session;
const envWas = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  process.env.XDG_CACHE_HOME = join(root, "cache");
  process.env.LOCALAPPDATA = join(root, "cache");
  model = join(root, "model");
  mkdirSync(model);
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
});
afterAll(() => {
  api.stop();
  for (const [k, v] of Object.entries(envWas)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(root, { recursive: true, force: true });
});

/** The kit's manifest.json with some members changed (`null` removes one). */
function uk(run: string, over: Record<string, unknown> = {}, fitOver: Record<string, unknown> = {}): Buffer {
  const m = JSON.parse(ukManifest(run, { warm: over.warm === true }).toString());
  const fit = { ...m.fit, ...fitOver };
  for (const [k, v] of Object.entries(fitOver)) if (v === null) delete fit[k];
  const out = { ...m, ...over, fit, warm: over.warm === true ? m.warm : null };
  for (const [k, v] of Object.entries(over)) if (v === null && k !== "warm") delete out[k];
  return Buffer.from(JSON.stringify(out));
}

interface KitOpts { uk?: Buffer; warm?: boolean; verify?: string; serve?: string; out?: Record<string, unknown>; dir?: string }

const lines = (...l: string[]) => Buffer.from(l.join("\n") + "\n");

/** Pull a kit for `run` into <root>/<run> (or `dir`) and return its folder. */
async function kit(run: string, o: KitOpts = {}): Promise<string> {
  const manifest = o.uk ?? uk(run, { warm: o.warm === true });
  const files: KitFile[] = [
    { path: "manifest.json", data: manifest },
    { path: "serve.sh", data: lines("#!/bin/sh", o.serve ?? "echo serving") },
    { path: "serve-stock.sh", data: lines("#!/bin/sh", "echo stock") },
    { path: "verify/verify.py", data: lines(o.verify ?? 'import shutil; shutil.copy("verify/out.json", "uk-verify-out.v1")') },
    { path: "verify/out.json", data: Buffer.from(JSON.stringify(o.out ?? measured(sha(manifest)))) },
    ...(o.warm ? [{ path: "nvcache-warm.py", data: lines("print('warm')") }] : []),
  ];
  api.kits.set(run, makeKit(run, files));
  return (await pullKit({ session, id: run, dir: o.dir ?? join(root, run), keys })).kit_dir;
}

async function failure(p: Promise<unknown>): Promise<CliError | null> {
  try {
    await p;
  } catch (e) {
    return e as CliError;
  }
  return null;
}

describe("a path given with ~ (over MCP, or as --dir=~/x) is the home folder, never a folder named ~", () => {
  test("kit pull --dir=~/x, a kit folder and --model under ~ all read the home folder", async () => {
    const home = join(root, "home");
    mkdirSync(join(home, "models", "q"), { recursive: true });
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    try {
      // ~ must read the HOME set here before anything is pulled, so no run of this test writes into the real home.
      expect(pathArg("~")).toBe(home);
      const pulled = await kit("run_tilde1", { dir: "~/rightnow/x" });
      expect(pulled.startsWith(join(home, "rightnow", "x"))).toBe(true);
      expect(existsSync(join(process.cwd(), "~"))).toBe(false);
      expect((await openKit("~/rightnow/x/kit-kit_run_tilde1", keys)).manifest.run_id).toBe("run_tilde1");
      expect(modelFolder("~/models/q", {})).toBe(realpathSync(join(home, "models", "q")));
      expect((await failure(Promise.resolve().then(() => modelFolder("~bob/q", {}))))?.code).toBe("usage");
    } finally {
      process.env.HOME = envWas.HOME;
      process.env.USERPROFILE = envWas.USERPROFILE;
      if (envWas.HOME === undefined) delete process.env.HOME;
      if (envWas.USERPROFILE === undefined) delete process.env.USERPROFILE;
    }
  });
});

describe("a machine that is not Linux: refused first, with the way to the machine with the GPUs", () => {
  test.skipIf(linux)("kit serve --json and kit warm are refused before the model folder is read", async () => {
    const d = await kit("run_os01");
    const e = await failure(serverKit("serve", d, { model, io }, { keys }));
    expect(e?.code).toBe("kit_os");
    expect(e?.exit).toBe("machine");
    expect(e?.hint).toContain("rightnow kit pull run_os01 --dir");
    expect((await failure(warmKit(d, { io }, { keys, env: {} })))?.code).toBe("kit_os");
  });

  test("kit check says the kit cannot run on a machine that is not Linux", async () => {
    const d = await kit("run_os02");
    const r = await checkKit(d, {}, { keys, machine: () => MAC, env: {} });
    expect(r.data).toMatchObject({ fits: { gpu: "false" }, runs_here: false });
    expect(r.text).toContain("A kit runs only on Linux with the GPUs, so it cannot run on this machine.");
    const here = await checkKit(d, {}, { keys, machine: () => ({ ...B200, gpu: null }), env: {} });
    expect(here.data).toMatchObject({ fits: { gpu: "unknown" }, runs_here: true });
    expect(here.text).toContain("(nvidia-smi and rocm-smi gave nothing)");
  });

  test("rightnow update pulls nothing on a machine that is not Linux", async () => {
    const d = await kit("run_os03");
    api.runKits.set("run_os03", { kit_id: "kit_run_os03_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.1 });
    const hits = api.archiveHits;
    const e = await failure(updateKit(d, { check: false, back: false, verify: false, post: false }, io, { keys, session: async () => session, machine: () => MAC }));
    expect(e?.code).toBe("kit_os");
    expect(api.archiveHits).toBe(hits);
  });
});

describe("kit check names the model and its local weights, and the unit of the kit's numbers", () => {
  const REV = "0123456789abcdef0123456789abcdef01234567";
  const OTHER = "fedcba9876543210fedcba9876543210fedcba98";
  const pinned = { repo: "Qwen/Qwen3-4B", revision: REV, architecture: "Qwen3ForCausalLM", numbers: "bf16" };
  const hub = () => join(root, "hub");
  const snapshot = (rev: string) => join(hub(), "models--Qwen--Qwen3-4B", "snapshots", rev);

  beforeAll(() => {
    mkdirSync(snapshot(REV), { recursive: true });
    mkdirSync(snapshot(OTHER), { recursive: true });
  });

  test("the pinned revision's snapshot is found in the Hugging Face cache and matches", async () => {
    const d = await kit("run_model01", { uk: uk("run_model01", {}, { model: pinned }) });
    const r = await checkKit(d, {}, { keys, machine: () => B200, env: { HF_HUB_CACHE: hub() } });
    expect(r.data).toMatchObject({ model: { repo: "Qwen/Qwen3-4B", revision: REV }, model_folder: realpathSync(snapshot(REV)), model_from: "hf_cache", model_matches: "true" });
    expect(r.text).toContain(`Made for Qwen/Qwen3-4B at revision ${REV}.`);
    // HF_HOME/hub is read the same way.
    const home = await checkKit(d, {}, { keys, machine: () => B200, env: { HF_HOME: root } });
    expect((home.data as { model_folder: string }).model_folder).toBe(realpathSync(snapshot(REV)));
  });

  test("--model on another snapshot does not match; a plain folder cannot be told; none found asks for --model", async () => {
    const d = await kit("run_model02", { uk: uk("run_model02", {}, { model: pinned }) });
    const deps = { keys, machine: () => B200, env: {} };
    expect((await checkKit(d, { model: snapshot(OTHER) }, deps)).data).toMatchObject({ model_from: "flag", model_matches: "false" });
    expect((await checkKit(d, { model }, deps)).data).toMatchObject({ model_folder: realpathSync(model), model_matches: "unknown" });
    const none = await checkKit(d, {}, deps);
    expect(none.data).toMatchObject({ model_folder: null, model_from: null, model_matches: "unknown" });
    expect(none.text).toContain("Pass --model <its local snapshot folder>.");
    expect((await failure(checkKit(d, { model: join(root, "nope") }, deps)))?.code).toBe("model_folder_missing");
  });

  test("MODEL that is not a folder here (a repo id) is said, not refused; an explicit --model that is not one is refused", async () => {
    const d = await kit("run_model07");
    const deps = (env: Record<string, string>) => ({ keys, machine: () => B200, env });
    const r = await checkKit(d, {}, deps({ MODEL: "some-org/some-model" }));
    expect(r.data).toMatchObject({ model_folder: null, model_from: null, model_env: "not_a_folder" });
    expect(r.text).toContain("MODEL in this environment is not a folder on this machine, so each step needs --model.");
    expect(r.text).not.toContain("some-org/some-model");
    expect(r.next?.[0]?.argv).toContain("<model folder>");
    // --model wins over MODEL, as in every step.
    expect((await checkKit(d, { model }, deps({ MODEL: "some-org/some-model" }))).data).toMatchObject({ model_folder: realpathSync(model), model_from: "flag", model_env: "not_a_folder" });
    expect((await checkKit(d, {}, deps({ MODEL: model }))).data).toMatchObject({ model_folder: realpathSync(model), model_from: "env", model_env: "folder" });
    expect((await checkKit(d, {}, deps({}))).data).toMatchObject({ model_env: "unset" });
    expect((await failure(checkKit(d, { model: "some-org/some-model" }, deps({}))))?.code).toBe("model_folder_missing");
  });

  test("a kit that names no model, or names it oddly, still checks", async () => {
    const none = await kit("run_model03", { uk: uk("run_model03", {}, { model: null }) });
    expect((await checkKit(none, {}, { keys, machine: () => B200, env: {} })).data).toMatchObject({ model: null, model_matches: "unknown" });
    const odd = await kit("run_model04", { uk: uk("run_model04", {}, { model: { repo: "../etc", revision: REV } }) });
    expect((await checkKit(odd, {}, { keys, machine: () => B200, env: {} })).data).toMatchObject({ model: null });
    // The kit format gives a 40-hex revision or null: anything else reads as no revision.
    const short = await kit("run_model05", { uk: uk("run_model05", {}, { model: { ...pinned, revision: "main" } }) });
    expect((await checkKit(short, {}, { keys, machine: () => B200, env: { HF_HUB_CACHE: hub() } })).data).toMatchObject({ model: { repo: "Qwen/Qwen3-4B", revision: null }, model_folder: null });
  });

  test.skipIf(!linux)("a step with no --model and no MODEL takes the pinned snapshot", async () => {
    const d = await kit("run_model06", { uk: uk("run_model06", {}, { model: pinned }) });
    const r = await serverKit("serve", d, { io }, { keys, machine: () => B200, env: { HF_HUB_CACHE: hub() } });
    expect((r.data as { model_from: string }).model_from).toBe("hf_cache");
  });

  test("the loads' unit is named and each load says its requests at once as verify does", async () => {
    const d = await kit("run_metric01");
    const r = (await checkKit(d, {}, { keys, machine: () => B200, env: {} })).data as { metric: string; loads: { n: number; in_flight: number }[] };
    expect(r.metric).toBe("tok_s_per_user");
    expect(r.loads[0]!.in_flight).toBe(r.loads[0]!.n);
    expect(r.loads.map((l) => l.in_flight)).toEqual([1, 32]);
    const figures = JSON.parse(ukManifest("x").toString()).figures;
    const unsaid = await kit("run_metric02", { uk: uk("run_metric02", { figures: { ...figures, metric: undefined } }) });
    expect(((await checkKit(unsaid, {}, { keys, machine: () => B200, env: {} })).data as { metric: unknown }).metric).toBeNull();
    const other = await kit("run_metric03", { uk: uk("run_metric03", { figures: { ...figures, metric: "joules_per_token" } }) });
    expect((await failure(checkKit(other, {}, { keys, machine: () => B200, env: {} })))?.code).toBe("kit_manifest_invalid");
  });

  test("figures.metric_id names the unit, and figures.metric beside it is a phrase the CLI does not read", async () => {
    const figures = JSON.parse(ukManifest("x").toString()).figures;
    const metric = async (run: string, f: Record<string, unknown>) => ((await checkKit(await kit(run, { uk: uk(run, { figures: { ...figures, ...f } }) }), {}, { keys, machine: () => B200, env: {} })).data as { metric: unknown }).metric;
    expect(await metric("run_metric04", { metric_id: "tok_s_per_user", metric: "output tokens per second per user" })).toBe("tok_s_per_user");
    expect(await metric("run_metric05", { metric: "output tokens per second per user" })).toBeNull();
    const other = await kit("run_metric06", { uk: uk("run_metric06", { figures: { ...figures, metric_id: "joules_per_token", metric: "joules" } }) });
    expect((await failure(checkKit(other, {}, { keys, machine: () => B200, env: {} })))?.code).toBe("kit_manifest_invalid");
  });
});

describe.skipIf(!linux)("kit serve --json gives a line ready for a process manager", () => {
  test("the line names the kit, the model's real folder and the words after --; the engine line is beside it", async () => {
    const d = await kit("run_line01");
    const r = await serverKit("serve", d, { model: relative(process.cwd(), model), extra: ["--max-model-len", "8192"], io }, { keys, machine: () => B200, env: {} });
    const data = r.data as Record<string, unknown>;
    const m = realpathSync(model);
    expect(data.line).toBe(`rightnow kit serve ${shellQuote(d)} --model ${shellQuote(m)} -- --max-model-len 8192`);
    expect(data.home).toBe(d);
    expect(data.env).toEqual({ MODEL: m });
    expect(String(data.engine_line).startsWith(`cd ${shellQuote(d)} && MODEL=${shellQuote(m)} sh serve.sh --max-model-len 8192`)).toBe(true);
    expect(data.health_url).toBe("http://127.0.0.1:8000/health");
    expect(r.text).toContain(String(data.line));
  });

  test("a kit that its home names in use is served through the home, so an update takes effect at the next restart", async () => {
    const d = await kit("run_line02");
    writeHome(dirname(d), { run_id: "run_line02", current: "kit-kit_run_line02", previous: null });
    const deps = { keys, machine: () => B200, env: {} };
    for (const given of [d, dirname(d)]) {
      const data = (await serverKit("rollback", given, { model, io }, deps)).data as Record<string, unknown>;
      expect(data.home).toBe(dirname(d));
      expect(data.line).toBe(`rightnow kit rollback ${shellQuote(dirname(d))} --model ${shellQuote(realpathSync(model))}`);
    }
  });
});

describe("each step says what to run next, as a command line and as the MCP tool call", () => {
  const deps = { keys, machine: () => B200, env: {} };
  const dirOf = (r: { data: unknown }) => (r.data as { kit_dir: string }).kit_dir;

  test("kit check: a kit with a warm step is warmed next, with the model's folder; one with none is verified next", async () => {
    const warm = await kit("run_next01", { warm: true });
    const r = await checkKit(warm, { model }, deps);
    const m = realpathSync(model);
    expect(r.next?.[0]).toEqual({ argv: ["rightnow", "kit", "warm", dirOf(r), "--model", m, "--json"], tool: "rightnow_kit_warm", arguments: { dir: dirOf(r), model: m } });
    expect(r.text).toContain(`Before traffic, once: rightnow kit warm ${shellQuote(dirOf(r))} --model ${shellQuote(m)}`);
    const plain = await kit("run_next02");
    const p = await checkKit(plain, {}, deps);
    expect(p.next?.[0]?.tool).toBe("rightnow_kit_verify");
    expect(p.next?.[0]?.arguments).toEqual({ dir: dirOf(p), model: "<model folder>" });
    expect(p.text).toContain("--model <model folder>. Serve only after it says verified.");
    // Nothing of a kit runs on a machine that is not Linux: no next step there.
    expect((await checkKit(plain, {}, { ...deps, machine: () => MAC })).next).toBeUndefined();
  });

  test.skipIf(!linux)("kit warm on a kit with no warm step runs nothing and gives verify next", async () => {
    const d = await kit("run_next03");
    const r = await warmKit(d, { model, io }, deps);
    expect(r.data).toMatchObject({ warmed: false, reason: "no_warm_step", step: null });
    expect(r.next?.[0]?.tool).toBe("rightnow_kit_verify");
    expect(r.next?.[0]?.arguments).toMatchObject({ model: realpathSync(model) });
  });

  test("kit verify --last: the post step while nothing was sent, and the serve line once the kit's verify says verified", async () => {
    const d = await kit("run_next04");
    const k = await openKit(d, keys);
    copyFileSync(join(k.dir, "verify", "out.json"), join(ensureVerifyWork(k.manifest.kit_id), VERIFY_OUT));
    const withApi = { ...deps, session: async () => session };
    const r = await verifyKit(d, { model, post: false, last: true }, io, withApi);
    expect((r.data as Verified).program.verdict).toBe("verified");
    expect(r.next?.map((n) => n.tool)).toEqual(["rightnow_kit_verify", "rightnow_kit_serve"]);
    expect(r.next?.[0]?.arguments).toEqual({ dir: k.dir, last: true, post: true });
    expect(r.next?.[1]?.argv).toEqual(["rightnow", "kit", "serve", k.dir, "--model", realpathSync(model), "--json"]);
    expect(r.text).toContain(`rightnow kit verify ${shellQuote(k.dir)} --last --post`);
    expect(r.text).toContain(`Serve it: rightnow kit serve ${shellQuote(k.dir)} --model`);
    const posted = await verifyKit(d, { post: true, last: true }, io, withApi);
    expect(posted.next?.map((n) => n.tool)).toEqual(["rightnow_kit_serve"]);
    expect(posted.next?.[0]?.arguments).toMatchObject({ model: "<model folder>" });
  });

  test("a fault that is RightNow's to fix says to stop and have the person report the run", async () => {
    const e = forRun(new CliError("kit_archive_invalid", "x", "refused", `Nothing was installed. ${tellPerson()}`), "run_abc123") as CliError;
    expect(e.hint).toBe(`Nothing was installed. Stop and tell the person: report run run_abc123 to RightNow (${SUPPORT_URL}).`);
    expect(e.code).toBe("kit_archive_invalid");
    expect(tellPerson("run_abc123", "If it repeats")).toBe(`If it repeats, stop and tell the person: report run run_abc123 to RightNow (${SUPPORT_URL}).`);
    // A hint that is the person's own to act on is left as it is.
    const own = new CliError("usage", "x", "usage", "Give the folder.");
    expect(forRun(own, "run_abc123")).toBe(own);
  });
});

describe("a GPU in use is told from a free one before warm or verify", () => {
  type Ran = { ok: boolean; out: string };
  const nvidia = (argv: string[]): Ran => {
    const k = argv.join(" ");
    if (k.startsWith("nvidia-smi --query-gpu=name")) return { ok: true, out: "NVIDIA B200, 183359, 580.65.06\nNVIDIA B200, 183359, 580.65.06\n" };
    if (k.startsWith("nvidia-smi --query-gpu=index,uuid,memory.used")) return { ok: true, out: "0, GPU-a, 40000\n1, GPU-b, 200\n" };
    if (k.startsWith("nvidia-smi --query-compute-apps")) return { ok: true, out: "GPU-a, 1234\n" };
    return { ok: false, out: "" };
  };
  const again = nextStep(["kit", "verify"], { name: "dir", value: "/kits/kit-a" }, { model: "/m" });
  const refused = (f: () => void): CliError | null => {
    try {
      f();
    } catch (e) {
      return e as CliError;
    }
    return null;
  };

  test("doctor reads each GPU's use by index, and no GPU id or process id reaches the report", () => {
    const r = doctor(nvidia);
    expect(r.gpus).toEqual([{ index: 0, memory_used_mib: 40000, busy: true }, { index: 1, memory_used_mib: 200, busy: false }]);
    expect(r.free_gpus).toEqual([1]);
    expect(JSON.stringify(r)).not.toContain("GPU-a");
    expect(JSON.stringify(r)).not.toContain("1234");
    expect(r.checks.find((c) => c.id === "gpu")?.why).toContain("In use (it may be serving): GPU 0.");
  });

  test("an engine is not started on a GPU in use: the free ones are named, with the line to run on them", () => {
    const m = doctor(nvidia);
    const e = refused(() => gpuGuard(m, 1, {}, again));
    expect(e?.code).toBe("gpu_busy");
    expect(e?.exit).toBe("machine");
    expect(e?.hint).toContain("CUDA_VISIBLE_DEVICES=1 rightnow kit verify /kits/kit-a --model /m --json");
    expect(e?.data).toEqual({ free_gpus: [1], busy_gpus: [0], needs: 1 });
    expect(refused(() => gpuGuard(m, 1, { CUDA_VISIBLE_DEVICES: "1" }, again))).toBeNull();
    expect(refused(() => gpuGuard(m, 1, { CUDA_VISIBLE_DEVICES: "0" }, again))?.code).toBe("gpu_busy");
    expect(refused(() => gpuGuard(m, 2, {}, again))?.hint).toBe("The kit needs 2 free GPUs and 1 is free. Run it when enough are free, or ask the person.");
    // Not read: nothing is refused.
    expect(refused(() => gpuGuard({ ...m, gpus: null }, 1, {}, again))).toBeNull();
  });

  test("on AMD, the memory in use decides, and HIP_VISIBLE_DEVICES names the GPUs", () => {
    const amd = (argv: string[]): Ran => {
      const k = argv.join(" ");
      if (k.startsWith("rocm-smi --showproductname")) return { ok: true, out: JSON.stringify({ card0: { "Card Series": "MI355X", "VRAM Total Memory (B)": String(288 * 1024 ** 3) }, card1: { "Card Series": "MI355X" }, system: { "Driver version": "6.12.12" } }) };
      if (k === "rocm-smi --showmeminfo vram --json") return { ok: true, out: JSON.stringify({ card1: { "VRAM Total Used Memory (B)": String(10 * 1024 ** 2) }, card0: { "VRAM Total Used Memory (B)": String(200 * 1024 ** 3) } }) };
      return { ok: false, out: "" };
    };
    const m = doctor(amd);
    expect(m.gpus?.map((g) => [g.index, g.busy])).toEqual([[0, true], [1, false]]);
    expect(refused(() => gpuGuard(m, 1, {}, again))?.hint).toContain("HIP_VISIBLE_DEVICES=1 rightnow kit verify");
    expect(refused(() => gpuGuard(m, 1, { HIP_VISIBLE_DEVICES: "1" }, again))).toBeNull();
  });
});

describe("kit verify --last reads a kept result only when one was written and no verify is writing it", () => {
  test("before any verify it says so with the verify step next; while a verify runs it waits; with a result it reads it", async () => {
    const d = await kit("run_last01");
    const k = await openKit(d, keys);
    const deps = { keys, machine: () => B200, env: {} };
    const none = await failure(verifyKit(d, { model, post: false, last: true }, io, deps));
    expect(none?.code).toBe("verify_not_run");
    expect(EXIT[none!.exit]).toBe(5);
    expect(none?.next?.[0]).toMatchObject({ tool: "rightnow_kit_verify", arguments: { dir: k.dir, model: realpathSync(model) } });
    expect(none?.hint).not.toContain("--last");
    // A lock held by a live process that is not this one.
    const start = processStart(process.ppid);
    const held = start ? `${process.ppid} ${start}` : String(process.ppid);
    const work = ensureVerifyWork(k.manifest.kit_id);
    copyFileSync(join(k.dir, "verify", "out.json"), join(work, VERIFY_OUT));
    // The kit serves (serve holds the kit's own lock until the engine exits): the kept result is still read.
    writeFileSync(join(k.dir, LOCK), held);
    expect(((await verifyKit(d, { post: false, last: true }, io, deps)).data as Verified).program.verdict).toBe("verified");
    rmSync(join(k.dir, LOCK));
    // A verify runs (only verify holds the work folder's lock): it may be writing the result, so --last waits.
    writeFileSync(join(work, LOCK), held);
    const busy = await failure(verifyKit(d, { post: false, last: true }, io, deps));
    expect(busy?.code).toBe("kit_busy");
    expect(busy?.hint).toContain(join(k.dir, ".rightnow-verify.log"));
    rmSync(join(work, LOCK));
    expect(((await verifyKit(d, { post: false, last: true }, io, deps)).data as Verified).program.verdict).toBe("verified");
  });
});

describe("measured numbers are never lost to a post that fails, or measured where no GPU was read", () => {
  /** An API that refuses every verify (422 verify_invalid, or the status given) and counts the posts. */
  function refusingApi(status = 422, code = status === 422 ? "verify_invalid" : "not_open"): { session: Session; posts: () => number; stop: () => void } {
    let posts = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        if (req.method === "POST" && new URL(req.url).pathname.endsWith("/verify")) posts++;
        return Response.json({ error: { code } }, { status });
      },
    });
    return { session: { ...session, base: `http://127.0.0.1:${server.port}` }, posts: () => posts, stop: () => server.stop(true) };
  }

  async function kept(run: string): Promise<string> {
    const d = await kit(run);
    const k = await openKit(d, keys);
    copyFileSync(join(k.dir, "verify", "out.json"), join(ensureVerifyWork(k.manifest.kit_id), VERIFY_OUT));
    return k.dir;
  }

  test("a refused post keeps the numbers and gives the line to send them later, without measuring again", async () => {
    const d = await kept("run_post01");
    const api2 = refusingApi();
    try {
      const deps = { keys, machine: () => B200, env: {}, session: async () => api2.session };
      const e = await failure(verifyCommand(d, { post: true, last: true }, io, deps));
      expect(e?.code).toBe("verify_invalid");
      expect(e?.exit).toBe("refused");
      expect(e?.hint).toContain(`Send them later without measuring again: rightnow kit verify ${shellQuote(d)} --last --post --json.`);
      expect(e?.next).toEqual([{ argv: ["rightnow", "kit", "verify", d, "--last", "--post", "--json"], tool: "rightnow_kit_verify", arguments: { dir: d, last: true, post: true } }]);
      expect(api2.posts()).toBe(1);
      const again = await verifyCommand(d, { post: false, last: true }, io, deps);
      expect(again.program.verdict).toBe("verified");
    } finally {
      api2.stop();
    }
  });

  test("a post the server does not answer yet (410) says to send the kept numbers later, never to measure again", async () => {
    const d = await kept("run_post03");
    const api2 = refusingApi(410);
    try {
      const deps = { keys, machine: () => B200, env: {}, session: async () => api2.session };
      const e = await failure(verifyCommand(d, { post: true, last: true }, io, deps));
      expect(e?.code).toBe("not_open");
      expect(e?.hint?.startsWith("Nothing was sent. The measured numbers are kept.")).toBe(true);
      expect(e?.hint).not.toContain("same command again");
      expect(e?.hint?.endsWith("Optimizations are not open yet: tell the person, and send them once they are.")).toBe(true);
      expect(e?.next?.[0]?.arguments).toEqual({ dir: d, last: true, post: true });
      expect(api2.posts()).toBe(1);
    } finally {
      api2.stop();
    }
  });

  test("a post from a retired CLI version says to update the CLI, then send the kept numbers", async () => {
    const d = await kept("run_post04");
    const api2 = refusingApi(410, "cli_outdated");
    try {
      const deps = { keys, machine: () => B200, env: {}, session: async () => api2.session };
      const e = await failure(verifyCommand(d, { post: true, last: true }, io, deps));
      expect(e?.code).toBe("cli_outdated");
      expect(e?.exit).toBe("refused");
      expect(e?.hint).toContain("Send them later without measuring again:");
      expect(e?.hint).toContain("Update the CLI first (");
      expect(e?.hint).not.toContain("same command again");
    } finally {
      api2.stop();
    }
  });

  test("with no GPU read, kept numbers are shown with no machine, and --post is refused before anything is sent", async () => {
    const d = await kept("run_post02");
    const api2 = refusingApi();
    try {
      const deps = { keys, machine: () => ({ ...B200, gpu: null }), env: {}, session: async () => api2.session };
      const shown = await verifyCommand(d, { post: false, last: true }, io, deps);
      expect(shown.body.machine).toBeNull();
      expect(verifyText(shown)).toContain("Measured on this machine (its GPU was not read)");
      const e = await failure(verifyCommand(d, { post: true, last: true }, io, deps));
      expect(e?.code).toBe("no_gpu");
      expect(e?.hint).toContain("Nothing was measured or sent.");
      expect(api2.posts()).toBe(0);
    } finally {
      api2.stop();
    }
  });
});

describe("a long step says it runs, can be stopped from outside, and a failure carries the log's last lines", () => {
  test("kit check names verify's limit here and the log it writes as it runs", async () => {
    const d = await kit("run_long01");
    const k = await openKit(d, keys);
    const data = (await checkKit(d, {}, { keys, machine: () => B200, env: {} })).data as { verify_limit_s: number; verify_log: string };
    expect(data.verify_limit_s).toBe(Math.min(21600, Math.ceil(2 * k.uk.serve.ready_s + 3600)));
    expect(data.verify_log).toBe(join(k.dir, ".rightnow-verify.log"));
  });

  test("the log's tail keeps the last 40 lines, at most 4096 bytes, with control characters replaced", () => {
    const t = logTail();
    for (let i = 0; i < 100; i++) t.add(Buffer.from(`line ${i}\n`));
    t.add(Buffer.from("\u001b[31mboom-line\u001b[0m\r\npartial"));
    const lines = t.lines();
    expect(lines.length).toBe(40);
    expect(lines.at(-2)).toBe("?[31mboom-line?[0m");
    expect(lines.at(-1)).toBe("partial");
    const wide = logTail();
    for (let i = 0; i < 40; i++) wide.add(Buffer.from("x".repeat(500) + "\n"));
    const kept = wide.lines();
    expect(kept.every((l) => l.length === 200)).toBe(true);
    expect(Buffer.byteLength(kept.join("\n"))).toBeLessThanOrEqual(4096);
  });

  test("a key the person passed to the engine never reaches the tail, and the engine's other words stay", () => {
    const cases: [string, string][] = [
      ["vllm serve /m --api-key sk-live-123 --port 8000", "vllm serve /m --api-key *** --port 8000"],
      ["vllm serve /m --api-key=sk-a,sk-b", "vllm serve /m --api-key=***"],
      ["--hf-token hf_abc --token 'two words'", "--hf-token *** --token ***"],
      ["non-default args: {'model': '/m', 'api_key': ['k1', 'k2'], 'port': 8000}", "non-default args: {'model': '/m', 'api_key': ***, 'port': 8000}"],
      ['{"token": "abc", "n": 1}', '{"token": ***, "n": 1}'],
      ["HF_TOKEN=hf_abc ACCESS_TOKEN: xyz", "HF_TOKEN=*** ACCESS_TOKEN: ***"],
      ["Authorization: Bearer abc.def", "Authorization: Bearer ***"],
      ["max_num_batched_tokens=8192 bos_token_id=1 Avg generation throughput: 50.0 tokens/s", "max_num_batched_tokens=8192 bos_token_id=1 Avg generation throughput: 50.0 tokens/s"],
    ];
    for (const [line, want] of cases) expect(maskSecrets(line)).toBe(want);
    const t = logTail();
    t.add(Buffer.from("starting --api-key sk-live-123\n"));
    expect(t.lines()).toEqual(["starting --api-key ***"]);
  });

  test("a kit pull stopped from outside ends at once and keeps what it downloaded", async () => {
    const run = "run_long02";
    api.kits.set(run, makeKit(run, [{ path: "manifest.json", data: uk(run) }]));
    const e = await failure(pullKit({ session, id: run, dir: join(root, run), keys, signal: AbortSignal.abort() }));
    expect(e?.code).toBe("kit_pull_stopped");
    expect(e?.hint).toBe("Run the same command again. It resumes where it stopped.");
  });

  test("trace record says where it listens as an event, and a stop from outside ends the recording", async () => {
    const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
    const port = probe.port;
    probe.stop(true);
    const ctl = new AbortController();
    const events: AgentEvent[] = [];
    const quiet: Io = { out: () => {}, err: () => {}, json: true, signal: ctl.signal, onEvent: (ev) => (events.push(ev), ctl.abort()) };
    const out = join(root, "rec-long.json");
    const started = Date.now();
    const e = await failure(RECORD_COMMAND.run(parse(["trace", "record", "--upstream", "http://127.0.0.1:9", "--listen", `127.0.0.1:${port}`, "--out", out], new Set(["force"])), quiet));
    expect(e?.code).toBe("trace_empty");
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(events).toEqual([{ event: "recording", listen: `http://127.0.0.1:${port}`, seconds: 3600, out }]);
  });
});

describe("doctor's words say what the kit needs, and no more", () => {
  const bare = (): { ok: boolean; out: string } => ({ ok: false, out: "" });

  test("no systemd is a fact, and not needed: the serve line runs under any process manager", () => {
    const sd = doctor(bare, () => false).checks.find((c) => c.id === "systemd")!;
    expect(sd.state).toBe("false");
    expect(sd.why).toContain("Not needed");
    expect(sd.why).not.toContain("needs it");
    const user = doctor(bare).checks.find((c) => c.id === "user")!;
    expect(user.state).toBe("true");
    expect(user.why).not.toContain("sudo");
  });

  test("the engine is read from its own command on PATH (what a kit's serve.sh runs), then from the python3 import", () => {
    const cmd = (argv: string[]) => (argv.join(" ") === "vllm --version" ? { ok: true, out: "INFO 12-04 loading\n0.11.0\n" } : { ok: false, out: "" });
    const viaCommand = doctor(cmd, () => false);
    expect(viaCommand.engine).toEqual({ name: "vllm", version: "0.11.0" });
    expect(viaCommand.checks.find((c) => c.id === "engine")?.why).toContain("vllm --version");
    // The container read on 2026-12-04: python3 on PATH had no vllm, and the engine's own command did.
    const py = (argv: string[]) => (argv[0] === "python3" && argv.join(" ").includes("import sglang") ? { ok: true, out: "0.5.2" } : { ok: false, out: "" });
    expect(doctor(py, () => false).engine).toEqual({ name: "sglang", version: "0.5.2" });
    expect(doctor(bare, () => false).checks.find((c) => c.id === "engine")?.state).toBe("unknown");
  });

  test("systemd reads true only when it runs this machine, and no word says serve needs it or asks for sudo", () => {
    const installed = (argv: string[]) => (argv.join(" ") === "systemctl --version" ? { ok: true, out: "systemd 255 (255.4-1ubuntu8)\n+PAM" } : { ok: false, out: "" });
    const container = doctor(installed, () => false).checks.find((c) => c.id === "systemd")!;
    expect(container.state).toBe("false");
    expect(container.value).toBeNull();
    expect(container.why).toContain("installed");
    const host = doctor(installed, () => true).checks.find((c) => c.id === "systemd")!;
    expect(host.state).toBe(process.platform === "linux" ? "true" : "false");
    for (const r of [doctor(installed, () => false), doctor(installed, () => true), doctor(bare, () => false)]) {
      for (const c of r.checks) {
        expect(c.why).not.toContain("sudo");
        expect(c.why).not.toMatch(/serve needs systemd|needs systemd/);
        expect(c.why).not.toMatch(/[;–—]/);
      }
    }
  });

  test.skipIf(process.platform !== "win32")("on Windows the vendor's tool gets ProgramFiles, which nvidia-smi needs to find its library", () => {
    const out = runLocal(["cmd", "/c", "echo %ProgramFiles%"], 5000).out.trim();
    expect(out).toBe(process.env.ProgramFiles!);
  });
});

describe("kit check and update --check name what they mean", () => {
  test("kit check gives made_for beside fit, and this_machine beside fits", async () => {
    const d = await kit("run_names01");
    const data = (await checkKit(d, {}, { keys, machine: () => B200, env: {} })).data as Record<string, unknown>;
    expect(data.made_for).toEqual(data.fit);
    expect(data.this_machine).toEqual(data.fits);
  });

  test("update --check on a newer kit that is not paid: not ready to take, with the run's page", async () => {
    const d = await kit("run_names02");
    api.runKits.set("run_names02", { kit_id: "kit_run_names02_b", state: "payment_pending", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.1 });
    const u = await updateKit(d, { check: true, back: false, verify: true, post: false }, io, { keys, session: async () => session, machine: () => B200, env: {} });
    expect(u.state).toBe("available");
    expect(u.ready_to_take).toBe(false);
    expect(u.run_page).toBe("https://www.rightnowai.co/dashboard/optimizations/run_names02");
    expect(updateText(u, true)).toContain("It opens once it is paid: https://www.rightnowai.co/dashboard/optimizations/run_names02");
    expect(updateText(u, true)).not.toContain("Take it");
    api.runKits.set("run_names02", { kit_id: "kit_run_names02_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.1 });
    const ready = await updateKit(d, { check: true, back: false, verify: true, post: false }, io, { keys, session: async () => session, machine: () => B200, env: {} });
    expect(ready.ready_to_take).toBe(true);
    expect(ready.run_page).toBeUndefined();
  });
});
