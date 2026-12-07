import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUIDE_SHA256, guideUrl, sha256 } from "../src/agent/check.ts";
import { GUIDE, GUIDE_URL } from "../src/agent/text.ts";
import { listsGuide } from "../scripts/fetch-release.ts";
import { distGuideHits } from "../scripts/scan-build.ts";
import { GUIDE_FILE } from "../scripts/targets.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * `rightnow guide --check` (2.1.1): the site's copy of the guide is held to the guide this binary carries, whose sha256
 * the signed SHA256SUMS lists for agent-guide.md. Commands run as the binary runs them (src/main.ts) against the local
 * stand-in of the site.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";
let api: Fake;
let env: Record<string, string>;

interface Doc {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; hint: string | null; data?: Record<string, unknown> };
}

async function check(): Promise<{ code: number; doc: Doc }> {
  const p = Bun.spawn(["bun", MAIN, "guide", "--check", "--json"], { cwd: dir, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const out = await new Response(p.stdout).text();
  return { code: await p.exited, doc: JSON.parse(out.trim()) as Doc };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("rightnow guide --check", () => {
  test("reads the guide at its one address, and on this machine only for a self-test", () => {
    expect(guideUrl({})).toBe(GUIDE_URL);
    expect(guideUrl({ RIGHTNOW_API_URL: "https://www.rightnowai.co/api/cli/v1" })).toBe(GUIDE_URL);
    expect(guideUrl({ RIGHTNOW_API_URL: "https://releases.rightnowai.co/cli/v1" })).toBe(GUIDE_URL);
    expect(guideUrl({ RIGHTNOW_API_URL: api.url })).toBe(`${api.url}/agents/optimize.md`);
  });

  test("the same bytes pass and name the hash the release lists", async () => {
    api.guide = { body: GUIDE };
    const r = await check();
    expect(r.code).toBe(0);
    expect(r.doc.data).toEqual({ guide_url: `${api.url}/agents/optimize.md`, release_sha256: GUIDE_SHA256, web_sha256: GUIDE_SHA256, same: true });
    expect(GUIDE_SHA256).toBe(sha256(GUIDE));
  });

  test("one changed byte is guide_differs, with both hashes and the binary's own guide to follow", async () => {
    const changed = GUIDE.replace("never move their traffic.", "never move their traffic!");
    api.guide = { body: changed };
    const r = await check();
    expect(r.code).toBe(3);
    expect(r.doc.error?.code).toBe("guide_differs");
    expect(r.doc.error?.data).toEqual({ release_sha256: GUIDE_SHA256, web_sha256: sha256(changed) });
    expect(r.doc.error?.hint).toContain("rightnow guide --json");
  });

  test("a missing page, a redirect or an answer larger than any guide is never read as the guide", async () => {
    api.guide = { status: 404 };
    let r = await check();
    expect([r.code, r.doc.error?.code, r.doc.error?.data]).toEqual([7, "server", { status: 404 }]);

    api.guide = { redirect: "https://example.com/agents/optimize.md" };
    r = await check();
    expect([r.code, r.doc.error?.code]).toEqual([7, "network"]);

    api.guide = { body: new Uint8Array(300 * 1024).fill(0x61) };
    r = await check();
    expect([r.code, r.doc.error?.code]).toEqual([7, "server"]);
    expect(r.doc.error?.message).toContain("larger than the guide");
  });

  test("without --check it prints the guide with its hash and sends nothing", async () => {
    const before = api.seen.length;
    const p = Bun.spawn(["bun", MAIN, "guide", "--json"], { cwd: dir, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const doc = JSON.parse((await new Response(p.stdout).text()).trim()) as Doc;
    expect(await p.exited).toBe(0);
    expect(doc.data?.guide).toBe(GUIDE);
    expect(doc.data?.guide_sha256).toBe(GUIDE_SHA256);
    expect(api.seen.length).toBe(before);
  });
});

describe("the guide in the signed release (agent-guide.md)", () => {
  test("the release scan holds dist's guide to the binaries' own, and scans it", () => {
    expect(distGuideHits(GUIDE)).toEqual([]);
    expect(distGuideHits(GUIDE + "\n")).toEqual([`${GUIDE_FILE}: is not the guide the binaries carry (src/agent/text.ts GUIDE)`]);
  });

  test("a SHA256SUMS lists the guide only on a line of its own", () => {
    const h = "a".repeat(64);
    expect(listsGuide(`${h}  rightnow-linux-x64\n${h}  agent-guide.md\n`)).toBe(true);
    expect(listsGuide(`${h}  rightnow-linux-x64\r\n${h}  agent-guide.md\r\n`)).toBe(true);
    expect(listsGuide(`${h}  rightnow-linux-x64\n${h}  THIRD-PARTY-NOTICES.txt\n`)).toBe(false);
    expect(listsGuide(`${h}  agent-guide.md.bak\n`)).toBe(false);
  });

  test("the release check takes a release with the guide listed, and one from before it", async () => {
    const { checkRelease } = await import("../scripts/release-check.ts");
    const { fakeRelease } = await import("./release-fakes.ts");
    const { createHash, generateKeyPairSync, sign } = await import("node:crypto");
    const older = join(dir, "older");
    mkdirSync(older);
    const { installer } = fakeRelease(older, "2.1.1");
    expect(checkRelease(older, installer, "2.1.1").files).not.toContain(GUIDE_FILE);

    const withGuide = join(dir, "with-guide");
    mkdirSync(withGuide);
    const { installer: inst2 } = fakeRelease(withGuide, "2.1.1");
    // Re-sign the same release with the guide listed, under a key the installer text below pins.
    const key = generateKeyPairSync("ed25519");
    const pem = key.publicKey.export({ type: "spki", format: "pem" }).toString().trimEnd();
    const der = key.publicKey.export({ type: "spki", format: "der" });
    const pinned = `RELEASE_KEY_FINGERPRINT="${createHash("sha256").update(der.subarray(der.length - 32)).digest("hex")}"\n\tcat >"$1" <<'RIGHTNOW_RELEASE_KEY'\n${pem}\nRIGHTNOW_RELEASE_KEY\n`;
    writeFileSync(join(withGuide, GUIDE_FILE), GUIDE);
    const sums = Buffer.from(readFileSync(join(withGuide, "SHA256SUMS"), "utf8") + `${sha256(GUIDE)}  ${GUIDE_FILE}\n`);
    writeFileSync(join(withGuide, "SHA256SUMS"), sums);
    writeFileSync(join(withGuide, "SHA256SUMS.sig"), sign(null, sums, key.privateKey));
    expect(inst2).not.toBe(pinned);
    const r = checkRelease(withGuide, pinned, "2.1.1");
    expect(r.files.at(-1)).toBe(GUIDE_FILE);
    expect(r.read(GUIDE_FILE).toString("utf8")).toBe(GUIDE);

    writeFileSync(join(withGuide, GUIDE_FILE), GUIDE + "changed");
    expect(() => checkRelease(withGuide, pinned, "2.1.1")).toThrow(`dist/${GUIDE_FILE} does not match SHA256SUMS`);
  });
});
