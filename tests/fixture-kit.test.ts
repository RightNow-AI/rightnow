import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { RAW_KIT_KEYS } from "../src/kit/keys.ts";
import { openKit } from "../src/kit/local.ts";
import type { Manifest } from "../src/kit/manifest.ts";
import { pullKit } from "../src/kit/pull.ts";
import { checkKit, verifyKit } from "../src/kit/run.ts";
import { ensureVerifyWork } from "../src/kit/uk.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * Stage F, tested from the outside: a kit the kit writer packed and signed with a throwaway test key, taken through the
 * CLI's own pull, open and check, and its verify result read with --last, with no help. Point RIGHTNOW_FIXTURE_DIR at
 * the writer's folder for one run:
 *   customer-kit.tar     the archive as the packer writes it
 *   kit-answer.json      {manifest, signature, key_id, url}, as GET /optimizations/{run}/kit answers (url is replaced)
 *   test-key.json        {key_id, public_key}: the throwaway key's PUBLIC half (raw 32-byte Ed25519, base64)
 *   uk-verify-out.v1.json  (optional) a verify result the kit's own program wrote, read back with --last
 * The test key is passed in process, as every kit test passes its key: no released CLI trusts it, and nothing here is
 * in src/. Skipped when the folder is not set.
 */

const FIXTURE = process.env.RIGHTNOW_FIXTURE_DIR;
const io = { out: () => {}, err: () => {}, json: true };

let root = "";
let api: Fake;
let session: Session;
const cacheWas = process.env.XDG_CACHE_HOME;

beforeAll(async () => {
  if (!FIXTURE) return;
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-fixture-"));
  process.env.XDG_CACHE_HOME = join(root, "cache");
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
});
afterAll(() => {
  if (!FIXTURE) return;
  api.stop();
  if (cacheWas === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = cacheWas;
  rmSync(root, { recursive: true, force: true });
});

test.skipIf(!FIXTURE)("the kit writer's signed fixture: pull, open and check with no help, and its verify result read back", async () => {
  const read = (name: string) => readFileSync(join(FIXTURE!, name));
  const answer = JSON.parse(read("kit-answer.json").toString("utf8")) as { manifest: string; signature: string; key_id: string };
  const key = JSON.parse(read("test-key.json").toString("utf8")) as { key_id: string; public_key: string };
  expect(key.key_id).toBe(answer.key_id);
  // The writer signs the list itself, as today's key does, and its key's name is outside that signature: so it is read under that key's name.
  const key_id = RAW_KIT_KEYS[0]!, keys = { [key_id]: key.public_key };
  const signed = JSON.parse(answer.manifest) as Manifest;
  const run = signed.run_id;
  // The fake API answers the writer's own signed list and archive, the archive from its own loopback address.
  api.kits.set(run, { manifest: answer.manifest, signature: answer.signature, key_id, archive: read("customer-kit.tar") });

  // A machine that matches the kit's own order, so check reads what fits and what does not from the kit alone.
  const o = signed.order;
  const machine: Report = {
    os: "linux",
    gpu: { vendor: o.gpu_vendor, name: o.gpu_name, count: o.gpu_count, memory_gb: 180, driver: "580.65.06", runtime: "13.0" },
    engine: { name: o.engine, version: o.engine_version },
    checks: [],
    gpus: Array.from({ length: o.gpu_count }, (_, index) => ({ index, memory_used_mib: 0, busy: false })),
  } as Report;

  // Pull: the signature, every file and the unpack, then the kit folder alone beside its home file.
  const dir = join(root, "kits", run);
  const pulled = await pullKit({ session, id: run, dir, keys });
  expect(pulled.files).toBe(signed.files.length);
  expect(readdirSync(dir).filter((n) => !n.startsWith("."))).toEqual([`kit-${signed.kit_id}`]);

  // Open: the kit's own manifest.json read as every kit step reads it.
  const kit = await openKit(pulled.kit_dir, keys);
  expect(kit.manifest.run_id).toBe(run);
  expect(kit.uk.verifyOut).toBeString();

  // Check: it answers whole on the machine it was made for.
  const checked = await checkKit(pulled.kit_dir, {}, { keys, machine: () => machine, env: {} });
  const data = checked.data as Record<string, unknown>;
  expect(data.fits).toMatchObject({ engine: "true" });
  console.log(`fixture ${run}: ${signed.files.length} files, check:\n${checked.text}`);

  // The kit's own verify result, when the writer gave one: read back with --last as a buyer's machine keeps it.
  if (existsSync(join(FIXTURE!, "uk-verify-out.v1.json"))) {
    copyFileSync(join(FIXTURE!, "uk-verify-out.v1.json"), join(ensureVerifyWork(kit.manifest.kit_id), kit.uk.verifyOut));
    const last = await verifyKit(pulled.kit_dir, { post: false, last: true }, io, { keys, machine: () => machine, env: {} });
    console.log(`verify --last:\n${last.text}`);
    expect((last.data as { program: { verdict: string } }).program.verdict).toMatch(/^(verified|not_comparable|failed|below_our_measure)$/);
  }
}, 120_000);
