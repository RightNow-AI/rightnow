import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { pullKit } from "../src/kit/pull.ts";
import { fakeApi, makeKit, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";

/**
 * Stress on fixtures: pulls of a kit in a row (200 by hand with RIGHTNOW_STRESS_PULLS=200; 20 in the normal suite, which
 * shares one CI runner), as a customer's script or a fleet's setup would run them, against
 * the fake API. Fresh pulls (each a whole download, its signed checks and its unpack) and pulls into a folder that
 * already holds the kit. Each must end with the kit folder alone (no download, unpack folder or lock left), with the
 * same answer every time, and the process must not grow: memory after the last pull stays near memory after the
 * twentieth, and on Linux the count of open files does not climb.
 */

const keys = testKeys.keys;
const RUN = "run_stress01";
const KIT = `kit-kit_${RUN}`;
const N = Math.max(20, Number(process.env.RIGHTNOW_STRESS_PULLS ?? 20) || 20);
// A payload of 128 KiB: every fresh pull downloads, hashes and unpacks real bytes.
const payload = Buffer.alloc(128 * 1024, 7);
const FILES: KitFile[] = [
  { path: "manifest.json", data: ukManifest(RUN) },
  { path: "serve.sh", data: Buffer.from("#!/bin/sh\nexec sleep 1\n") },
  { path: "serve-stock.sh", data: Buffer.from("#!/bin/sh\nexec sleep 1\n") },
  { path: "verify/verify.py", data: Buffer.from("print('verify')\n") },
  { path: "ops/op_0001.bin", data: payload },
];

let dir = "";
let api: Fake;
let session: Session;

beforeAll(async () => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
  api.kits.set(RUN, makeKit(RUN, FILES));
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

/** The heap after a full collection, in bytes. */
const heap = (): number => {
  Bun.gc(true);
  return process.memoryUsage().heapUsed;
};
/** Open file descriptors of this process, where the system says (Linux); null elsewhere. */
const openFiles = (): number | null => (existsSync("/proc/self/fd") ? readdirSync("/proc/self/fd").length : null);

test(`${N} fresh pulls in a row: each the whole kit, nothing left beside it, and no growth`, async () => {
  // The baseline after a fifth of the pulls (the twentieth of 200, the fourth of 20): nothing kept per pull grows past it.
  const base = Math.max(4, Math.floor(N / 10));
  let at20 = 0;
  let fds20: number | null = null;
  const started = Date.now();
  for (let i = 1; i <= N; i++) {
    const out = join(dir, `fresh-${i}`);
    const k = await pullKit({ session, id: RUN, dir: out, keys });
    expect(k.already, `pull ${i}`).toBe(false);
    expect(readFileSync(join(k.kit_dir, "ops/op_0001.bin")).equals(payload), `pull ${i}`).toBe(true);
    // The kit folder alone: no download, unpack folder, part file or lock is left beside it.
    expect(readdirSync(out), `pull ${i}`).toEqual([KIT]);
    rmSync(out, { recursive: true, force: true });
    if (i === base) {
      at20 = heap();
      fds20 = openFiles();
    }
  }
  // Memory and open files stay where they were after the twentieth pull: nothing is kept per pull.
  expect(heap() - at20).toBeLessThan(32 * 1024 * 1024);
  const fds = openFiles();
  if (fds !== null && fds20 !== null) expect(fds - fds20).toBeLessThan(8);
  console.log(`${N} fresh pulls in ${Date.now() - started} ms`);
}, 600_000);

test(`${N} pulls into a folder that holds the kit: answered from it, with nothing downloaded or written`, async () => {
  const out = join(dir, "kept");
  const first = await pullKit({ session, id: RUN, dir: out, keys });
  expect(first.already).toBe(false);
  const downloads = api.seen.length;
  let at20 = 0;
  for (let i = 1; i <= N; i++) {
    const k = await pullKit({ session, id: RUN, dir: out, keys });
    expect(k.already, `pull ${i}`).toBe(true);
    expect(k.kit_dir, `pull ${i}`).toBe(first.kit_dir);
    expect(readdirSync(out), `pull ${i}`).toEqual([KIT]);
    if (i === Math.max(4, Math.floor(N / 10))) at20 = heap();
  }
  // No archive was asked for again: the kit in place answered every time.
  expect(api.seen.slice(downloads).filter((s) => /archive|download/i.test(s.path))).toEqual([]);
  expect(heap() - at20).toBeLessThan(32 * 1024 * 1024);
}, 600_000);
