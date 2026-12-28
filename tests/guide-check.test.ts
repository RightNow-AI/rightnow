import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkGuide, GUIDE_SHA256, WEB_GUIDE_SHA256, guideUrl, sha256 } from "../src/agent/check.ts";
import type { CliError } from "../src/core/errors.ts";
import { WEB_GUIDE, PAGE, GUIDE_URL } from "../src/agent/text.ts";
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
    expect(() => guideUrl({ RIGHTNOW_API_URL: "https://releases.rightnowai.co/cli/v1" })).toThrow("Use https://www.rightnowai.co");
    expect(guideUrl({ RIGHTNOW_API_URL: api.url })).toBe(`${api.url}/agents/optimize.md`);
  });

  test("the same bytes pass and name the hash the release lists", async () => {
    api.guide = { body: WEB_GUIDE };
    const r = await check();
    expect(r.code).toBe(0);
    expect(r.doc.data).toEqual({ guide_url: `${api.url}/agents/optimize.md`, release_sha256: WEB_GUIDE_SHA256, web_sha256: WEB_GUIDE_SHA256, same: true });
    expect(WEB_GUIDE_SHA256).toBe(sha256(WEB_GUIDE));
  });

  test("one changed byte is guide_differs, with both hashes and the binary's own guide to follow", async () => {
    const changed = WEB_GUIDE.replace(/[a-z]/, "!");
    expect(changed).not.toBe(WEB_GUIDE);
    api.guide = { body: changed };
    const r = await check();
    expect(r.code).toBe(3);
    expect(r.doc.error?.code).toBe("guide_differs");
    expect(r.doc.error?.data).toEqual({ release_sha256: WEB_GUIDE_SHA256, web_sha256: sha256(changed) });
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

  test("without --check it prints the one page with the hash of the whole guide and sends nothing", async () => {
    const before = api.seen.length;
    const p = Bun.spawn(["bun", MAIN, "guide", "--json"], { cwd: dir, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const doc = JSON.parse((await new Response(p.stdout).text()).trim()) as Doc;
    expect(await p.exited).toBe(0);
    expect(doc.data?.guide).toBe(PAGE);
    expect(doc.data?.guide_sha256).toBe(GUIDE_SHA256);
    expect(api.seen.length).toBe(before);
  });
});

describe("rightnow guide --check on a network that drops, is busy or inspects HTTPS", () => {
  /** The site as a loopback stand-in: its n-th answer (from 0), or "reset" to end the connection with no answer. */
  function site(answer: (n: number) => Response | "reset"): { env: Record<string, string>; hits: () => number; stop: () => void } {
    let n = 0;
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(_req, srv) {
        const a = answer(n++);
        if (a !== "reset") return a;
        // A connection that ends before any answer: a dropped link, as the client meets it.
        srv.timeout(_req, 1);
        return new Promise<Response>(() => {});
      },
    });
    return { env: { RIGHTNOW_API_URL: `http://127.0.0.1:${server.port}` }, hits: () => n, stop: () => server.stop(true) };
  }
  const skipSecond = async (ms: number) => { expect(ms).toBe(1000); };
  const failed = (p: Promise<unknown>): Promise<CliError> => p.then(() => { throw new Error("it did not fail"); }, (e: unknown) => e as CliError);

  test("an empty page is a guide that did not arrive, never a guide that differs, after one try again", async () => {
    const s = site(() => new Response("", { status: 200 }));
    try {
      const e = await failed(checkGuide(s.env, undefined, skipSecond));
      // As any read whose answer was not complete (server, no cause): answer_lost is a change whose answer was cut off.
      expect([e.code, e.exit, e.data]).toEqual(["server", "network", undefined]);
      expect(e.message).toBe("The guide did not arrive whole from RightNow's site.");
      expect(e.hint).toContain("rightnow guide --json");
      expect(s.hits()).toBe(2);
    } finally {
      s.stop();
    }
  });

  test("a busy site (503 or 429) and a dropped connection are tried once more within the check's bound, and the guide then passes", async () => {
    for (const first of [new Response(null, { status: 503 }), new Response(null, { status: 429, headers: { "Retry-After": "1" } }), "reset" as const]) {
      const s = site((n) => (n === 0 ? first : new Response(WEB_GUIDE, { status: 200 })));
      try {
        const r = await checkGuide(s.env, undefined, skipSecond);
        expect(r.same).toBe(true);
        expect(s.hits()).toBe(2);
      } finally {
        s.stop();
      }
    }
    // Busy every time: one try again, then the site's status, never a guide that differs.
    const s = site(() => new Response(null, { status: 503 }));
    try {
      const e = await failed(checkGuide(s.env, undefined, skipSecond));
      expect([e.code, e.data]).toEqual(["server", { status: 503 }]);
      expect(s.hits()).toBe(2);
    } finally {
      s.stop();
    }
  });

  test("a busy site's wait given as an HTTP date is kept: one past the check's bound is not tried again", async () => {
    const later = new Date(Date.now() + 60_000).toUTCString();
    const s = site(() => new Response(null, { status: 503, headers: { "Retry-After": later } }));
    try {
      const e = await failed(checkGuide(s.env));
      expect([e.code, e.exit, e.data?.status]).toEqual(["server", "network", 503]);
      const seconds = e.data?.retry_after_s;
      expect(typeof seconds).toBe("number");
      expect(Number(seconds)).toBeGreaterThan(20);
      expect(Number(seconds)).toBeLessThanOrEqual(60);
      expect(e.hint).toContain(`Wait ${seconds} seconds before checking the website again.`);
      expect(e.hint).toContain("rightnow guide --json");
      expect(s.hits()).toBe(1);
    } finally {
      s.stop();
    }
  });

  test("a busy guide reports the site's remaining wait, including on the last try, and keeps the local guide available", async () => {
    for (const [before, after, delay] of [[null, 429, 7201], [503, 429, 1], [429, 503, 90]] as const) {
      const s = site(n => n === 0 && before !== null
        ? new Response(null, { status: before, headers: { "Retry-After": "1" } })
        : new Response(null, { status: after, headers: { "Retry-After": String(delay) } }));
      try {
        const e = await failed(checkGuide(s.env, undefined, skipSecond));
        expect([e.code, e.exit, e.data]).toEqual(["server", "network", { status: after, retry_after_s: delay }]);
        expect(e.hint).toContain(`Wait ${delay} ${delay === 1 ? "second" : "seconds"} before checking the website again.`);
        expect(e.hint).toContain("rightnow guide --json");
        expect(s.hits()).toBe(before === null ? 1 : 2);
      } finally {
        s.stop();
      }
    }
  });

  test("a proxy or a firewall that refuses the guide's page is the person's step, never a site that did not serve it", async () => {
    const asks = site(() => new Response("<html>Proxy sign-in</html>", { status: 407, headers: { "Proxy-Authenticate": 'Basic realm="corp"', "Content-Type": "text/html" } }));
    try {
      const e = await failed(checkGuide(asks.env));
      expect([e.code, e.exit, e.data]).toEqual(["network", "network", { cause: "proxy" }]);
      expect(e.message).toBe("This network's proxy asks for its own sign-in, so the request never reached RightNow.");
      expect(e.hint?.startsWith("Stop and tell the person")).toBe(true);
      expect(e.hint).toContain("rightnow guide --json");
      expect((e as CliError & { person?: string }).person).toContain("HTTPS_PROXY");
      expect(asks.hits()).toBe(1);
    } finally {
      asks.stop();
    }
    const wall = site(() => new Response("<html>Site blocked.</html>", { status: 403, headers: { "Content-Type": "text/html" } }));
    try {
      const e = await failed(checkGuide(wall.env));
      expect([e.code, e.data]).toEqual(["network", { cause: "proxy" }]);
      expect(e.message).toBe("A proxy or firewall on the way refused the request, so it never reached RightNow.");
      expect(e.hint).toContain("rightnow guide --json");
      expect((e as CliError & { person?: string }).person).toContain("IT team");
    } finally {
      wall.stop();
    }
  });

  test("a certificate that cannot be checked names the person's NODE_EXTRA_CA_CERTS step, and a closed port says refused", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw Object.assign(new TypeError("self signed certificate in certificate chain"), { code: "SELF_SIGNED_CERT_IN_CHAIN" });
    }) as unknown as typeof fetch;
    try {
      const e = await failed(checkGuide({ RIGHTNOW_API_URL: "http://127.0.0.1:9" }));
      expect([e.code, e.data]).toEqual(["network", { cause: "tls" }]);
      expect(e.hint).toContain("they set NODE_EXTRA_CA_CERTS to the CA file their IT team gives");
      expect(e.hint).toContain("Never set it yourself.");
      expect(e.hint).toContain("rightnow guide --json");
      expect((e as CliError & { person?: string }).person).toContain("NODE_EXTRA_CA_CERTS");
    } finally {
      globalThis.fetch = real;
    }
    const s = site(() => new Response(WEB_GUIDE));
    const env = s.env;
    s.stop();
    const e = await failed(checkGuide(env));
    expect([e.code, e.data]).toEqual(["network", { cause: "refused" }]);
  });
});

describe("the guide in the signed release (agent-guide.md)", () => {
  test("the release scan holds dist's guide to the binaries' own, and scans it", () => {
    expect(distGuideHits(WEB_GUIDE)).toEqual([]);
    expect(distGuideHits(WEB_GUIDE + "\n")).toEqual([`${GUIDE_FILE}: is not the guide the binaries carry (src/agent/text.ts WEB_GUIDE)`]);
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
    writeFileSync(join(withGuide, GUIDE_FILE), WEB_GUIDE);
    const sums = Buffer.from(readFileSync(join(withGuide, "SHA256SUMS"), "utf8") + `${sha256(WEB_GUIDE)}  ${GUIDE_FILE}\n`);
    writeFileSync(join(withGuide, "SHA256SUMS"), sums);
    writeFileSync(join(withGuide, "SHA256SUMS.sig"), sign(null, sums, key.privateKey));
    expect(inst2).not.toBe(pinned);
    const r = checkRelease(withGuide, pinned, "2.1.1");
    expect(r.files.at(-1)).toBe(GUIDE_FILE);
    expect(r.read(GUIDE_FILE).toString("utf8")).toBe(WEB_GUIDE);

    writeFileSync(join(withGuide, GUIDE_FILE), WEB_GUIDE + "changed");
    expect(() => checkRelease(withGuide, pinned, "2.1.1")).toThrow(`dist/${GUIDE_FILE} does not match SHA256SUMS`);
  });
});
