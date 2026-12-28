import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathWord } from "./path-word.ts";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { CliError } from "../src/core/errors.ts";
import { errorBody, nextLine, nextStep, resultBody, type Io, type Result } from "../src/core/output.ts";
import { openKit, writeDetached, writeVerifyModel } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { checkKit, verifyKit, warmKit } from "../src/kit/run.ts";
import { ensureVerifyWork } from "../src/kit/uk.ts";
import { updateKit, updateNext, updateText } from "../src/kit/update.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, makeKit, measured, sha, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";
import { withPlan } from "./verify-sample.ts";

/**
 * `next` under --json and over MCP holds only steps an agent runs as they are. A step that still holds a word to fill in
 * (RUN_ID, MODEL_DIR) stays in the person's text. Results are read through
 * resultBody and errorBody, the bodies --json prints and an MCP tool call returns.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const PLACEHOLDER = /^(?:http:\/\/127\.0\.0\.1:)?<[a-z][a-z0-9 ]*>$/;
const keys = testKeys.keys;
const linux = process.platform === "linux";
const io: Io = { out: () => {}, err: () => {}, json: true };
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };

let root = "";
let api: Fake;
let session: Session;
let env: Record<string, string>;
const cacheWas = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  process.env.XDG_CACHE_HOME = join(root, "cache");
  process.env.LOCALAPPDATA = join(root, "cache");
  api = fakeApi();
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
  writeFileSync(
    join(root, "req.jsonl"),
    [
      JSON.stringify({ time: "2026-12-03T10:00:00Z", prompt_tokens: 100, completion_tokens: 10 }),
      JSON.stringify({ time: "2026-12-03T10:00:01Z", prompt_tokens: 200, completion_tokens: 20 }),
    ].join("\n"),
  );
});
afterAll(() => {
  api.stop();
  for (const [k, v] of Object.entries(cacheWas)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(root, { recursive: true, force: true });
});

/** The CLI as a shell runs it, against the local fake API. */
async function cli(...args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: root, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out };
}

/** A kit as the optimization run writes it, with no warm step. */
function files(): KitFile[] {
  const { uk, plan } = withPlan(ukManifest(null));
  return [
    { path: "manifest.json", data: uk },
    plan,
    { path: "serve.sh", data: Buffer.from("#!/bin/sh\necho serve\n"), executable: true },
    { path: "serve-stock.sh", data: Buffer.from("#!/bin/sh\necho stock\n") },
    { path: "verify/verify.py", data: Buffer.from('import shutil; shutil.copy("verify/out.json", "uk-verify-out.v1")\n') },
    { path: "verify/out.json", data: Buffer.from(JSON.stringify(measured(sha(uk)))) },
  ];
}

/** The run's kit, pulled into its own folder as `kit pull` leaves it, and listed by RightNow as the run's newest. */
async function pulled(run: string): Promise<string> {
  api.kits.set(run, makeKit(run, files(), { kitId: `${run}_a` }));
  api.runKits.set(run, { kit_id: `${run}_a`, state: "ready", reason: "first", created_utc: "2026-12-04T01:00:00Z", gain: 1.1 });
  return (await pullKit({ session, id: run, dir: join(root, run), keys })).kit_dir;
}

/** Every argv word and string argument of a body's next steps that is a word still to fill in. */
function unfilled(body: Record<string, unknown>): string[] {
  const steps = (body.next ?? []) as { argv: string[]; arguments: Record<string, unknown> }[];
  return steps.flatMap((n) => [...n.argv, ...Object.values(n.arguments).filter((v): v is string => typeof v === "string")]).filter((w) => PLACEHOLDER.test(w));
}

/** No model's folder known here: no flag, no MODEL, no Hugging Face cache. */
const deps = { keys, machine: () => B200, env: {} };
const bodies: Record<string, unknown>[] = [];
const body = (r: Result) => {
  const b = resultBody(r);
  bodies.push(b);
  return b;
};

describe("next holds only steps an agent runs as they are", () => {
  test("a human template never becomes a runnable action or rewrites a real argument", () => {
    const kit = { name: "dir", value: "kits/a" };
    const revision = "b".repeat(40);
    const cases = [
      [nextStep(["kit", "verify"], kit, { model: "<model folder>" }), "--model MODEL_DIR"],
      [nextStep(["kit", "check"], kit, { model: "<folder of revision " + revision + ">" }), "--model MODEL_DIR"],
      [nextStep(["update"], kit, { model: "<model folder>", "no-send": true }), "--model MODEL_DIR --no-send"],
      [nextStep(["deploy"], { name: "id", value: "run_sample1" }, { port: "<free port>" }), "--port FREE_PORT"],
    ] as const;
    for (const [step, expected] of cases) {
      const original = JSON.stringify(step);
      for (const shell of ["posix", "windows", "git-bash"] as const) {
        expect(nextLine(step, false, shell)).toEndWith(expected);
        expect(nextLine(step, true, shell)).toEndWith(expected + " --json");
      }
      expect(JSON.stringify(step)).toBe(original);
      expect(resultBody({ command: "x", data: {}, next: [step] }).next).toBeUndefined();
      expect(errorBody("x", new CliError("usage", "x", "usage", "y", { next: [step] })).next).toBeUndefined();
    }
    const literal = nextStep(["bench"], null, { model: "<model folder>" });
    expect(nextLine(literal, false, "posix")).toEndWith("--model '<model folder>'");
    expect(nextLine(literal, false, "windows")).toEndWith('--model "<model folder>"');
    const actual = nextStep(["deploy"], { name: "id", value: "run_sample1" }, { model: "models/a", port: 8181, "no-send": true });
    expect(nextLine(actual)).toEndWith("--model models/a --port 8181 --no-send");
    expect(resultBody({ command: "deploy", data: {}, next: [actual] }).next).toEqual([actual]);
  });

  test("a real folder whose name ends in <a word> keeps its step, and the port of a server that runs here does not", () => {
    const kept = (step: ReturnType<typeof nextStep>) => resultBody({ command: "x", data: {}, next: [step] }).next !== undefined;
    for (const model of ["/models/<draft>", "models/<draft>", "D:/models/<draft>"]) {
      expect(kept(nextStep(["kit", "verify"], { name: "dir", value: "kits/a" }, { model }))).toBe(true);
    }
    expect(kept(nextStep(["trace", "show"], { name: "file", value: "/tmp/<draft>" }))).toBe(true);
    expect(kept(nextStep(["kit", "verify"], { name: "dir", value: "kits/a" }, { beside: "http://127.0.0.1:<port>" }))).toBe(false);
  });

  test("trace import --json: next is trace show only, and the person's text ends on the same line", async () => {
    const r = await cli("trace", "import", "req.jsonl", "--out", "t.json", "--json");
    expect(r.code).toBe(0);
    const doc = JSON.parse(r.out);
    bodies.push(doc);
    expect(doc.next).toEqual([{ argv: ["rightnow", "trace", "show", join(root, "t.json"), "--json"], tool: "rightnow_trace_show", arguments: { file: join(root, "t.json") } }]);
    const text = await cli("trace", "import", "req.jsonl", "--out", "t2.json");
    expect(text.code).toBe(0);
    expect(text.out.trimEnd().split(/\r?\n/).slice(-2)).toEqual(["Review a sample", `rightnow trace show ${pathWord(join(root, "t2.json"))}`]);
  });

  test("kit check with no model's folder known: no next, and the text still says to verify with MODEL_DIR", async () => {
    const d = await pulled("run_steps01");
    const r = await checkKit(d, {}, deps);
    expect(body(r).next).toBeUndefined();
    expect(r.text!.split("\n").at(-1)).toBe(`Next: rightnow kit verify ${pathWord(d)} --model MODEL_DIR`);
  });

  test.skipIf(!linux)("kit warm of a kit with no warm step, no model's folder known: no next, the text keeps its line", async () => {
    const d = await pulled("run_steps02");
    const r = await warmKit(d, { io }, deps);
    expect(body(r).next).toBeUndefined();
    expect(r.text).toContain(`Next: rightnow kit verify ${pathWord(d)} --model MODEL_DIR`);
  });

  test("kit verify --last --post, no model's folder known: no serve line names a folder to fill in, so no next", async () => {
    const d = await pulled("run_steps03");
    const k = await openKit(d, keys);
    const work = ensureVerifyWork(k.manifest.kit_id);
    copyFileSync(join(k.dir, "verify", "out.json"), join(work, k.uk.verifyOut));
    // An older foreground check identifies neither folder. Even explicit --post only reads history.
    const history = await verifyKit(d, { post: true, last: true }, io, { ...deps, session: async () => { throw Error("Unexpected sign-in"); } });
    expect(history.exit).toBe("refused");
    expect(history.data).toMatchObject({ verification_issue: "copy_unconfirmed", verified_here: false, posted: false, serve_withheld: null });
    expect(body(history).next).toBeUndefined();

    // An older completed worker identifies the kit copy, but has no model record.
    writeDetached(work, { pid: 2 ** 22 + 4100, start: null, started_ms: Date.now() - 60_000, limit_s: 3600, post: false, kit_dir: k.dir });
    const r = await verifyKit(d, { post: true, last: true }, io, { ...deps, session: async () => session });
    // The kept result names no folder, so the step is a verify of the folder to be served, with that folder to fill in.
    expect(r.next?.map((n) => n.tool)).toEqual(["rightnow_kit_verify"]);
    expect((r.data as { serve_withheld: string }).serve_withheld).toBe("folder_unknown");
    expect(body(r).next).toBeUndefined();
  });

  test("kit verify --last --post with both folders recorded offers that exact pair to serve", async () => {
    const d = await pulled("run_steps05");
    const k = await openKit(d, keys);
    const model = join(root, "model");
    mkdirSync(model, { recursive: true });
    const work = ensureVerifyWork(k.manifest.kit_id);
    writeVerifyModel(work, realpathSync(model), null, Date.now() - 5000, {}, k);
    copyFileSync(join(k.dir, "verify", "out.json"), join(work, k.uk.verifyOut));
    const known = await verifyKit(d, { model, post: true, last: true }, io, { ...deps, session: async () => session });
    expect((body(known).next as { tool: string }[]).map((n) => n.tool)).toEqual(["rightnow_kit_serve"]);
    expect(known.next?.[0]?.arguments).toEqual({ dir: k.dir, model: realpathSync(model) });
  });

  test("update --check with no model folder asks for a new check and withholds the download", async () => {
    const run = "run_steps04";
    const kit = await pulled(run);
    // RightNow lists a newer kit of the run, ready to take.
    api.runKits.set(run, { kit_id: `${run}_b`, state: "ready", reason: "kernels", created_utc: "2026-12-05T01:00:00Z", gain: 1.12 });
    const u = await updateKit(kit, { check: true, back: false, verify: true, post: false }, io, { ...deps, session: async () => session });
    expect(u.state).toBe("available");
    const next = updateNext(u, { detach: false, json: true });
    expect(next).toHaveLength(0);
    expect(u.take).toBeUndefined();
    expect(body({ command: "update", data: u, next }).next).toBeUndefined();
    expect(updateText(u, true)).toContain("Use --check with --model");
  });

  test("an error keeps the steps it can run and drops the rest; none left, no next", () => {
    const show = nextStep(["trace", "show"], { name: "file", value: "/t.json" });
    const deploy = nextStep(["deploy"], { name: "id", value: "run_sample1" }, { port: "<free port>" });
    const both = errorBody("deploy", new CliError("usage", "x", "usage", "y", { next: [show, deploy] }));
    bodies.push(both);
    expect(both.next).toEqual([show]);
    expect(errorBody("deploy", new CliError("usage", "x", "usage", "y", { next: [deploy] })).next).toBeUndefined();
    // A placeholder only in the tool's arguments counts the same.
    const hidden = { ...show, arguments: { file: "<trace file>" } };
    expect(resultBody({ command: "x", data: {}, next: [hidden] }).next).toBeUndefined();
  });

  test("a walk over every next above finds no word still to fill in", () => {
    expect(bodies.length).toBeGreaterThanOrEqual(5);
    for (const b of bodies) expect(unfilled(b), String(b.command)).toEqual([]);
  });
});
