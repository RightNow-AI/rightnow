import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { find } from "../src/commands.ts";
import { parse, str, type Parsed } from "../src/core/args.ts";
import { CliError, EXIT } from "../src/core/errors.ts";
import { positional } from "../src/core/files.ts";
import { emit, errorBody, type Io, type Result } from "../src/core/output.ts";
import { checkKit } from "../src/kit/run.ts";
import type { Report } from "../src/machine/doctor.ts";
import { readyFor, readyText } from "../src/machine/ready.ts";
import { kitPullCommand } from "../src/remote.ts";
import { fakeApi, makeKit, stdFiles, testKeys, ukManifest, type Fake } from "./fake-api.ts";

/**
 * A clean Linux box, as a newcomer meets it: the GPU the kit was made for, no engine, no model in any cache, an empty
 * home and no config. The chain a person takes from the kit page, `doctor --for`, then `kit pull`, then `kit check`,
 * each step read as they read it, and every next step checked: a command the CLI knows, with nothing in it the person
 * cannot fill in, or the person's own step said in words. The machine is given (a test cannot install a GPU); the
 * commands run in process against tests/fake-api.ts, as tests/agent-journey.test.ts runs the kit's steps.
 */

const RUN = "run_clean01";
const MODEL = "Qwen/Qwen3-4B";
/** The revision a real kit pins: 40 hex. */
const REVISION = "0123456789abcdef0123456789abcdef01234567";
const keys = testKeys.keys;
/** The kit's GPU, and nothing else: no engine read, no free disk worry. */
const CLEAN: Report = {
  os: "linux",
  gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" },
  engine: null,
  checks: [],
  gpus: [{ index: 0, memory_used_mib: 0, busy: false }],
};

let root = "";
let home = "";
let api: Fake;
let session: Session;
const homeWas = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, HF_HOME: process.env.HF_HOME, HF_HUB_CACHE: process.env.HF_HUB_CACHE };

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-clean-"));
  home = join(root, "home");
  mkdirSync(home);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.XDG_CACHE_HOME = join(home, ".cache");
  delete process.env.HF_HOME;
  delete process.env.HF_HUB_CACHE;
  api = fakeApi();
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = (await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json()) as { access_token: string };
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off", HOME: home, USERPROFILE: home };
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
  // The kit as a real one is written: the model it was made for, at its pinned revision.
  const manifest = ukManifest(RUN, { more: { fit: { model: { repo: MODEL, revision: REVISION, architecture: "Qwen3ForCausalLM", numbers: "bf16" }, gpu: "sm_100", engine: "0.11.0", kv_cache_dtype: "auto" } } });
  api.kits.set(RUN, makeKit(RUN, stdFiles(RUN).map((f) => (f.path === "manifest.json" ? { ...f, data: manifest } : f))));
});
afterAll(() => {
  api.stop();
  for (const [k, v] of Object.entries(homeWas)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(root, { recursive: true, force: true });
});

type Doc = { ok: boolean; data?: Record<string, unknown>; error?: { code: string; hint?: string }; next?: { argv: string[] }[]; human?: Record<string, unknown>; text?: string };

/** One kit step in process, on the clean machine, under --json and as text: its document and what a person reads. */
async function step(args: string[]): Promise<{ code: number; doc: Doc; text: string }> {
  const hit = find(args.filter((a) => !a.startsWith("-")));
  expect(hit, args.join(" ")).not.toBeNull();
  const name = hit!.cmd.words.join(" ");
  const pull = kitPullCommand({ keys, session: async () => session });
  const run: Record<string, (p: Parsed, io: Io) => Promise<Result>> = {
    "kit pull": (p, io) => pull.run(p, io),
    "kit check": (p) => checkKit(positional(p, 2, "kit folder"), { model: str(p, "model") }, { keys, machine: () => CLEAN, env: { HOME: home } }),
  };
  const once = async (json: boolean): Promise<{ code: number; out: string }> => {
    let out = "";
    const io: Io = { out: (s) => void (out += s), err: () => {}, json };
    const p = parse(args, new Set(["json", ...(hit!.cmd.booleans ?? [])]));
    p.flags.delete("json");
    try {
      return { code: emit(io, await run[name]!(p, io)), out };
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      if (json) return { code: EXIT[e.exit], out: JSON.stringify(errorBody(name, e)) };
      return { code: EXIT[e.exit], out: `${e.message}\n${e.hint ?? ""}` };
    }
  };
  const j = await once(true);
  const t = await once(false);
  return { code: j.code, doc: JSON.parse(j.out) as Doc, text: t.out };
}

/** A next step a person or an agent can take as it is: a command the CLI knows, with no <placeholder> in it. */
function runnable(argv: readonly string[]): boolean {
  if (argv[0] !== "rightnow") return false;
  if (find(argv.slice(1).filter((a) => !a.startsWith("-"))) === null) return false;
  return !argv.some((a) => /^<[^>]+>$/.test(a));
}

test("a clean Linux box from doctor to kit check: each step names the next one the person can take", async () => {
  // doctor --for: the first thing to fix, one plain sentence, and a way to fix it.
  const ready = readyFor(MODEL, CLEAN, { env: { HOME: home, XDG_CACHE_HOME: join(home, ".cache") } });
  const said = readyText(ready);
  // The first thing to fix on a clean box, and the line that fixes it.
  expect(said).toContain(`Not ready for ${MODEL}: its weights are not on this machine.`);
  expect(said).toContain(`Next: hf download ${MODEL}`);

  // kit pull: the kit lands alone, beside its home file, and names its next step.
  const dir = join(home, "kits");
  const pulled = await step(["kit", "pull", RUN, "--dir", dir, "--json"]);
  expect(pulled.code).toBe(0);
  // Follow the exact kit from this pull, even if the home changes before the check.
  const kitDir = String(pulled.doc.data!.kit_dir);
  expect(pulled.text).toContain(`Use ${kitDir} to keep working with this kit.`);
  expect(pulled.doc.next?.[0]?.argv.slice(0, 4)).toEqual(["rightnow", "kit", "check", kitDir]);
  expect(readdirSync(dir).sort()).toEqual([`kit-kit_${RUN}`, "rightnow-kit.json"]);
  for (const n of pulled.doc.next ?? []) expect(runnable(n.argv), n.argv.join(" ")).toBe(true);

  // kit check on the clean box: what it says to install, and the model folder still to give.
  const checked = await step(["kit", "check", kitDir, "--json"]);
  expect(checked.code).toBe(0);
  for (const n of checked.doc.next ?? []) expect(runnable(n.argv), n.argv.join(" ")).toBe(true);
  const rows = checked.text.replace(/\s+/g, " ");
  // The build the kit runs on, said before anything is installed, and that this machine's engine was not read.
  expect(rows).toContain("made for 1x NVIDIA B200 (sm_100), vllm 0.11.0");
  expect(rows).toContain("engine build only vllm 0.11.0: on any other build, stock serves");
  expect(rows).toContain("its GPU fits, its engine could not be read");
  // No weights here: the exact line that gets the pinned revision, and that it prints the folder to give with --model.
  expect(rows).toContain(`not found here. This kit needs ${MODEL} at revision ${REVISION}.`);
  expect(rows).toContain(`hf download ${MODEL} --revision ${REVISION}`);
  expect(checked.doc.data!.download_line).toBe(`hf download ${MODEL} --revision ${REVISION}`);
});
