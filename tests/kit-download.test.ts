import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { call } from "../src/api/client.ts";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { store } from "../src/auth/store.ts";
import { retrySafe } from "../src/core/codes.ts";
import { CliError, supportPage } from "../src/core/errors.ts";
import { errorBody, type AgentEvent, type Io } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";
import { openKit } from "../src/kit/local.ts";
import type { Manifest } from "../src/kit/manifest.ts";
import { SELF } from "../src/kit/owner.ts";
import { adoptCopy, downloadEvents, freeOf, kitAnswerMax, pullKit, type PullOptions } from "../src/kit/pull.ts";
import { progressSender } from "../src/mcp.ts";
import { fakeApi, makeKit, stdFiles, tarEntry, testKeys, type Fake } from "./fake-api.ts";

/**
 * kit pull's download against download hosts that answer as real networks do: a stored archive of the wrong size, a web
 * filter's page, a redirect, a certificate this machine cannot check, a host that ignores Range, one that stalls or
 * drips, a compressed answer, a disk with too little room. Everything runs on this machine.
 */

let dir = "";
let api: Fake;
let session: Session;
const keys = testKeys.keys;

beforeAll(async () => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  const creds = toCredentials(api.url, t);
  await store.write(creds, env);
  session = { base: api.url, creds, env, fixed: false };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

const out = (name: string) => join(dir, name);
/** What a pull left in its folder, the kit's own pull lock aside. */
const left = (where: string) => (existsSync(out(where)) ? readdirSync(out(where)).sort() : []);

interface Seen {
  range: string | null;
  encoding: string | null;
}

/** A download host on this machine: `answer` gets each request and the count of those before it. */
function host(answer: (req: Request, n: number) => Response | Promise<Response>): { url: string; seen: Seen[]; stop: () => void } {
  const seen: Seen[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 0,
    fetch: (req) => {
      seen.push({ range: req.headers.get("range"), encoding: req.headers.get("accept-encoding") });
      return answer(req, seen.length - 1);
    },
  });
  return { url: `http://127.0.0.1:${server.port}/kit.tar`, seen, stop: () => server.stop(true) };
}

/** The byte a Range request starts at, or 0. */
const rangeFrom = (req: Request) => Number(/^bytes=(\d+)-$/.exec(req.headers.get("range") ?? "")?.[1] ?? 0);

/** A storage host's answer: from the byte a Range asks for (206, with the stored total), or the whole archive (200). */
function storage(archive: Uint8Array, req: Request): Response {
  if (req.headers.get("range") === null) return new Response(archive, { headers: { "Content-Length": String(archive.length) } });
  const from = rangeFrom(req);
  return new Response(archive.subarray(from), { status: 206, headers: { "Content-Range": `bytes ${from}-${archive.length - 1}/${archive.length}` } });
}

/** A web filter's short refusal that is not a web page: 200, 18 bytes of `type`. */
const blockPage = (type: string) => new Response(Buffer.from("Blocked by policy."), { headers: { "Content-Type": type, "Content-Length": "18" } });

/** A body that sends `bytes`, then holds the connection open and sends nothing more. */
const thenHang = (bytes: Uint8Array) => new ReadableStream({ start: (c) => c.enqueue(bytes) });

async function pullErr(o: PullOptions): Promise<CliError> {
  try {
    await pullKit(o);
  } catch (e) {
    if (e instanceof CliError) return e;
    throw e;
  }
  throw new Error("pulled");
}

describe("cancellation before the archive arrives", () => {
  test("a cancelled download requests no link and creates no folder", async () => {
    const before = api.seen.length;
    const id = "run_dlcancel1";
    api.kits.set(id, makeKit(id, stdFiles()));
    const e = await pullErr({ session, id, keys, dir: out("cancel1"), signal: AbortSignal.abort() });
    expect(e.code).toBe("kit_pull_stopped");
    expect(api.seen.length).toBe(before);
    expect(existsSync(out("cancel1"))).toBe(false);
  });

  test("interrupting a stalled link read closes the read before its own timeout", async () => {
    const stop = new AbortController();
    let calls = 0;
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch() {
      calls++;
      setTimeout(() => stop.abort(), 25);
      return new Response(thenHang(Buffer.from("{")));
    } });
    try {
      const start = Date.now();
      const e = await pullErr({ session: { ...session, fixed: true, base: "http://127.0.0.1:" + server.port },
        id: "run_dlcancel2", keys, dir: out("cancel2"), signal: stop.signal, answerMs: 5_000 });
      expect(Date.now() - start).toBeLessThan(3_000);
      expect(e.code).toBe("kit_pull_stopped");
      expect(calls).toBe(1);
      expect(existsSync(out("cancel2"))).toBe(false);
    } finally {
      server.stop(true);
    }
  }, 10_000);

  test("interrupting the archive retry delay makes no second request", async () => {
    const id = "run_dlcancel3";
    const stop = new AbortController();
    const h = host(() => {
      setTimeout(() => stop.abort(), 75);
      return new Response("", { status: 503 });
    });
    try {
      api.kits.set(id, { ...makeKit(id, stdFiles()), url: h.url });
      const start = Date.now();
      const e = await pullErr({ session, id, keys, dir: out("cancel3"), signal: stop.signal, backoffMs: 3_000 });
      expect(Date.now() - start).toBeLessThan(4_000);
      expect(e.code).toBe("kit_pull_stopped");
      expect(h.seen.length).toBe(1);
      expect(left("cancel3")).toEqual([]);
    } finally {
      h.stop();
    }
  }, 10_000);
});

describe("a stored archive that is not its signed size", () => {
  test("shorter: the size the host holds, said at its first answer, is a refused archive, reported, never a loop of downloads", async () => {
    const id = "run_dlshort1";
    const k = makeKit(id, stdFiles());
    const short = k.archive.subarray(0, k.archive.length - 100_000);
    const h = host((req) => {
      const from = rangeFrom(req);
      if (req.headers.get("range") === null) return new Response(short, { headers: { "Content-Length": String(short.length) } });
      if (from >= short.length) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${short.length}` } });
      return new Response(short.subarray(from), { status: 206, headers: { "Content-Range": `bytes ${from}-${short.length - 1}/${short.length}` } });
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const reports = api.reports.length;
      const e = await pullErr({ session, id, dir: out("short1"), keys, post: true, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["kit_archive_invalid", "The kit's stored archive is shorter than its signed size."]);
      expect(e.data).toEqual({ reported: true });
      expect(api.reports.slice(reports).map((r) => r.body)).toEqual(['{"code":"kit_archive_invalid"}']);
      // A download from the start asks from byte 0 too: the host's total says the stored size at the first answer, so
      // one request, and nothing left behind.
      expect(h.seen.map((s) => s.range)).toEqual(["bytes=0-"]);
      expect(left("short1")).toEqual([]);
    } finally {
      h.stop();
    }
  });

  test("a 416 to the byte asked, at the start or after what was kept, is a stored archive shorter than signed: refused and reported", async () => {
    for (const [i, kept] of [0, 100_000].entries()) {
      const id = `run_dl416${i}`;
      const k = makeKit(id, stdFiles());
      const h = host((_req, n) =>
        n === 0 && kept > 0
          ? new Response(thenHang(k.archive.subarray(0, kept)), { status: 206, headers: { "Content-Range": `bytes 0-${k.archive.length - 1}/${k.archive.length}`, "Content-Length": String(k.archive.length) } })
          : new Response(null, { status: 416, headers: { "Content-Range": `bytes */${kept}` } }),
      );
      try {
        api.kits.set(id, { ...k, url: h.url });
        const reports = api.reports.length;
        const e = await pullErr({ session, id, dir: out(`short416${i}`), keys, post: true, idleMs: 300, backoffMs: 1 });
        expect([e.code, e.message]).toEqual(["kit_archive_invalid", "The kit's stored archive is shorter than its signed size."]);
        expect(api.reports.slice(reports).map((r) => r.body)).toEqual(['{"code":"kit_archive_invalid"}']);
        expect(h.seen.map((s) => s.range)).toEqual(kept > 0 ? ["bytes=0-", `bytes=${kept}-`] : ["bytes=0-"]);
        expect(left(`short416${i}`)).toEqual([]);
      } finally {
        h.stop();
      }
    }
  }, 15_000);

  test("a resume whose Content-Range names a total other than the signed size is refused at once, before a byte is written", async () => {
    const id = "run_dlshort2";
    const k = makeKit(id, stdFiles());
    const stored = k.archive.length - 100_000;
    const h = host((req, n) => {
      if (n === 0) return new Response(thenHang(k.archive.subarray(0, 100_000)), { headers: { "Content-Length": String(k.archive.length) } });
      const from = rangeFrom(req);
      return new Response(k.archive.subarray(from, stored), { status: 206, headers: { "Content-Range": `bytes ${from}-${stored - 1}/${stored}` } });
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const e = await pullErr({ session, id, dir: out("short2"), keys, post: true, idleMs: 300, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["kit_archive_invalid", "The kit's stored archive is shorter than its signed size."]);
      expect(h.seen.map((s) => s.range)).toEqual(["bytes=0-", "bytes=100000-"]);
      expect(left("short2")).toEqual([]);
    } finally {
      h.stop();
    }
  });

  test("larger: refused before a byte is written, and the hint says the download was deleted even when the report does not go", async () => {
    const id = "run_dllarge1";
    const k = makeKit(id, stdFiles());
    const big = Buffer.concat([k.archive, Buffer.alloc(100_000)]);
    const h = host((req) => {
      const from = rangeFrom(req);
      return new Response(big.subarray(from), { status: 206, headers: { "Content-Range": `bytes ${from}-${big.length - 1}/${big.length}` } });
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const reports = api.reports.length;
      // RightNow does not take the report: the refusal still says what was done and what is next.
      api.reportAnswers.push(422);
      const e = await pullErr({ session, id, dir: out("large1"), keys, post: true, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["kit_archive_invalid", "The kit archive is larger than its signed size."]);
      expect(e.data).toEqual({ reported: false });
      expect(api.reports.length).toBe(reports + 1);
      expect(e.hint).toBe(`The download was deleted. Run the same kit pull again later. To write to RightNow about it: ${supportPage(id)}`);
      expect(errorBody("kit pull", e).error).toMatchObject({ hint: e.hint });
      expect(h.seen.map((s) => s.range)).toEqual(["bytes=0-"]);
      expect(left("large1")).toEqual([]);
    } finally {
      h.stop();
    }
  });
});

describe("an answer that is not the download host's", () => {
  test("a web filter's 200 page is never written: the host is named, nothing is reported, and once it lifts the kit downloads whole", async () => {
    const id = "run_dlpage01";
    const k = makeKit(id, stdFiles());
    let filtered = true;
    const h = host((req) => {
      if (filtered) return new Response("<html><body>Blocked by policy</body></html>", { headers: { "Content-Type": "text/html; charset=utf-8" } });
      return new Response(k.archive.subarray(rangeFrom(req)), { headers: { "Content-Length": String(k.archive.length) } });
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const reports = api.reports.length;
      const e = await pullErr({ session, id, dir: out("page1"), keys, backoffMs: 1 });
      expect([e.code, e.exit, e.message]).toEqual(["network", "network", "The kit's download host 127.0.0.1 answered with a web page, not the kit."]);
      expect(e.data).toEqual({ host: "127.0.0.1" });
      // Letting the host through is the person's step: an agent tries once more, then hands it on; a person reads the step.
      expect(e.hint).toBe("Nothing was downloaded. Run the same kit pull again once. If it repeats, stop and tell the person: a firewall, proxy or web filter on this network may answer for https://127.0.0.1, and they allow it through, then run the same kit pull again.");
      expect((e as CliError & { person?: string }).person).toBe("Nothing was downloaded. A firewall, proxy or web filter on this network may answer for it: allow https://127.0.0.1 through it, then run the same kit pull again.");
      // Said at the first page: not tried again, nothing written, nothing told to RightNow.
      expect(h.seen.length).toBe(1);
      expect(left("page1")).toEqual([]);
      expect(api.reports.length).toBe(reports);
      filtered = false;
      const pulled = await pullKit({ session, id, dir: out("page1"), keys });
      expect(pulled.files).toBe(5);
      expect(h.seen.slice(1).map((s) => s.range)).toEqual(["bytes=0-"]);
    } finally {
      h.stop();
    }
  });

  test("a filter's 200 answer that is not a web page and not the archive's size is never written nor reported, and once it lifts the kit downloads whole", async () => {
    for (const [i, type] of ["text/plain", "application/octet-stream"].entries()) {
      const id = `run_dlpage3${i}`;
      const k = makeKit(id, stdFiles());
      let filtered = true;
      const h = host((req) => (filtered ? blockPage(type) : storage(k.archive, req)));
      try {
        api.kits.set(id, { ...k, url: h.url });
        const reports = api.reports.length;
        const e = await pullErr({ session, id, dir: out(`page3${i}`), keys, backoffMs: 1 });
        expect([e.code, e.exit, e.message]).toEqual(["network", "network", "The kit's download host 127.0.0.1 answered with a web page, not the kit."]);
        expect(e.data).toEqual({ host: "127.0.0.1" });
        expect(e.hint).toStartWith("Nothing was downloaded. Run the same kit pull again once.");
        expect(h.seen.length).toBe(1);
        expect(left(`page3${i}`)).toEqual([]);
        filtered = false;
        const pulled = await pullKit({ session, id, dir: out(`page3${i}`), keys });
        expect(pulled.files).toBe(5);
        expect(h.seen.slice(1).map((s) => s.range)).toEqual(["bytes=0-"]);
        expect(api.reports.length).toBe(reports);
      } finally {
        h.stop();
      }
    }
  });

  test("a filter's 200 answer to a resume leaves what was kept whole: the next pull resumes from it, finishes, and reports nothing", async () => {
    const id = "run_dlpage04";
    const k = makeKit(id, stdFiles());
    let filtered = true;
    const h = host((req, n) => {
      // The first part of the archive comes, then the connection holds; the resume meets the filter.
      if (n === 0) return new Response(thenHang(k.archive.subarray(0, 100_000)), { status: 206, headers: { "Content-Range": `bytes 0-${k.archive.length - 1}/${k.archive.length}`, "Content-Length": String(k.archive.length) } });
      return filtered ? blockPage("text/plain") : storage(k.archive, req);
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const reports = api.reports.length;
      const e = await pullErr({ session, id, dir: out("page4"), keys, idleMs: 300, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["network", "The kit's download host 127.0.0.1 answered with a web page, not the kit."]);
      expect(e.hint).toStartWith("What was downloaded is kept.");
      expect(h.seen.map((s) => s.range)).toEqual(["bytes=0-", "bytes=100000-"]);
      const partial = readdirSync(out("page4"), { recursive: true }).map(String).find((n) => n.endsWith(".tar.partial"));
      expect(partial).toBeDefined();
      expect(statSync(join(out("page4"), partial!)).size).toBe(100_000);
      filtered = false;
      const pulled = await pullKit({ session, id, dir: out("page4"), keys });
      expect(pulled.files).toBe(5);
      expect(h.seen.slice(2).map((s) => s.range)).toEqual(["bytes=100000-"]);
      expect(api.reports.length).toBe(reports);
      expect(left("page4")).toEqual([`kit-kit_${id}`]);
    } finally {
      h.stop();
    }
  }, 15_000);

  test("a web filter's 403 page is the filter, never an expired link", async () => {
    const id = "run_dlpage02";
    const h = host(() => new Response("<!doctype html><title>Access denied</title>", { status: 403, headers: { "Content-Type": "text/html" } }));
    try {
      api.kits.set(id, { ...makeKit(id, stdFiles()), url: h.url });
      const e = await pullErr({ session, id, dir: out("page2"), keys, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["network", "The kit's download host 127.0.0.1 answered with a web page, not the kit."]);
    } finally {
      h.stop();
    }
  });

  test("a redirect stops the pull at once in its own words, keeps what was downloaded, and leaves no empty download folder", async () => {
    const away = host(() => new Response(null, { status: 302, headers: { Location: "http://127.0.0.1:9/sign-in" } }));
    try {
      const id = "run_dlredir1";
      api.kits.set(id, { ...makeKit(id, stdFiles()), url: away.url });
      const e = await pullErr({ session, id, dir: out("redir1"), keys, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["network", "The kit's download host 127.0.0.1 sent the download somewhere else, such as a proxy's sign-in page."]);
      expect(e.data).toEqual({ host: "127.0.0.1", cause: "redirect" });
      // The proxy's sign-in is the person's step, never an agent's.
      expect(e.hint).toBe("Nothing was downloaded. Stop and tell the person: they sign in to this network's proxy, or allow https://127.0.0.1 through it, then run the same kit pull again.");
      expect((e as CliError & { person?: string }).person).toBe("Nothing was downloaded. Sign in to this network's proxy, or allow https://127.0.0.1 through it, then run the same kit pull again.");
      expect(away.seen.length).toBe(1);
      expect(left("redir1")).toEqual([]);
    } finally {
      away.stop();
    }
    // The first part came, then the network turned the resume away: what came is kept, and no resume is promised.
    const id = "run_dlredir2";
    const k = makeKit(id, stdFiles());
    const h = host((_req, n) =>
      n === 0 ? new Response(thenHang(k.archive.subarray(0, 100_000)), { headers: { "Content-Length": String(k.archive.length) } }) : new Response(null, { status: 307, headers: { Location: "http://127.0.0.1:9/" } }),
    );
    try {
      api.kits.set(id, { ...k, url: h.url });
      const e = await pullErr({ session, id, dir: out("redir2"), keys, idleMs: 300, backoffMs: 1 });
      expect(e.data).toEqual({ host: "127.0.0.1", cause: "redirect" });
      expect(e.hint).toStartWith("What was downloaded is kept.");
      expect(e.hint).not.toContain("resumes");
      expect(h.seen.map((s) => s.range)).toEqual(["bytes=0-", "bytes=100000-"]);
      const partial = readdirSync(out("redir2"), { recursive: true }).map(String).find((n) => n.endsWith(".tar.partial"));
      expect(partial).toBeDefined();
      expect(statSync(join(out("redir2"), partial!)).size).toBe(100_000);
    } finally {
      h.stop();
    }
  });

  test("a certificate this machine cannot check is said at once, and the CA is the person's to give", async () => {
    const id = "run_dltls001";
    api.kits.set(id, { ...makeKit(id, stdFiles()), url: "http://127.0.0.1:9/tls-kit.tar" });
    const real = globalThis.fetch;
    let tries = 0;
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes("/tls-kit.tar")) {
        tries++;
        return Promise.reject(Object.assign(new TypeError("unable to verify the first certificate"), { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }));
      }
      return real(input, init);
    }) as typeof fetch;
    let e: CliError;
    try {
      e = await pullErr({ session, id, dir: out("tls1"), keys, backoffMs: 1 });
    } finally {
      globalThis.fetch = real;
    }
    expect([e.code, e.message]).toEqual(["network", "Could not check the HTTPS certificate of the kit's download host 127.0.0.1."]);
    expect(e.data).toEqual({ host: "127.0.0.1", cause: "tls" });
    expect(e.hint).toContain("Never set it yourself.");
    expect((e as CliError & { person?: string }).person).toBe("Nothing was downloaded. If this network inspects HTTPS, set NODE_EXTRA_CA_CERTS to the CA file your IT team gives, then run the same kit pull again.");
    expect(tries).toBe(1);
    expect(left("tls1")).toEqual([]);
  });

  test("a compressed answer is never inflated nor written: the request asks for the bytes as they are", async () => {
    const id = "run_dlzip001";
    const k = makeKit(id, stdFiles());
    const packed = gzipSync(k.archive);
    const h = host(() => new Response(packed, { headers: { "Content-Encoding": "gzip", "Content-Length": String(packed.length) } }));
    try {
      api.kits.set(id, { ...k, url: h.url });
      const e = await pullErr({ session, id, dir: out("zip1"), keys, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["kit_download_bad", "The kit's download came compressed, and a kit download never is, so nothing of it was written."]);
      expect(e.data).toEqual({ host: "127.0.0.1" });
      expect(h.seen).toEqual([{ range: "bytes=0-", encoding: "identity" }]);
      expect(left("zip1")).toEqual([]);
    } finally {
      h.stop();
    }
  });

  test("a 404 from the download host hands the agent its next step: the same pull asks for a new link", async () => {
    const id = "run_dl404001";
    const h = host(() => new Response("<?xml version='1.0'?><Error><Code>NoSuchKey</Code></Error>", { status: 404, headers: { "Content-Type": "application/xml" } }));
    try {
      api.kits.set(id, { ...makeKit(id, stdFiles()), url: h.url });
      const e = await pullErr({ session, id, dir: out("nf1"), keys, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["kit_download_bad", "The kit's download answered 404."]);
      const body = errorBody("kit pull", e).error as { hint: string | null; retry_safe: boolean };
      expect(body.hint).toStartWith("Nothing was downloaded. Run the same kit pull again: it asks RightNow for a new download link.");
      expect(body.retry_safe).toBe(true);
      expect(left("nf1")).toEqual([]);
    } finally {
      h.stop();
    }
  });
});

describe("a download host busy for a moment", () => {
  test("a 502, 503 or 429 that comes as a web page, or compressed, is tried again, never read as a web filter, and the kit downloads whole", async () => {
    const page = "<!doctype html><title>Error</title><p>Please try again in 30 seconds.</p>";
    const busy: [number, Record<string, string>, string | Uint8Array][] = [
      [502, { "Content-Type": "text/html; charset=UTF-8" }, page],
      [503, { "Content-Type": "text/html; charset=UTF-8" }, page],
      [429, { "Content-Type": "text/html; charset=UTF-8" }, page],
      [503, { "Content-Type": "text/html", "Content-Encoding": "gzip" }, gzipSync(page)],
    ];
    for (const [i, [status, headers, body]] of busy.entries()) {
      const id = `run_dlbusy${i}${status}`;
      const k = makeKit(id, stdFiles());
      const h = host((req, n) =>
        n === 0 ? new Response(body, { status, headers }) : new Response(k.archive.subarray(rangeFrom(req)), { headers: { "Content-Length": String(k.archive.length) } }),
      );
      try {
        api.kits.set(id, { ...k, url: h.url });
        const reports = api.reports.length;
        const pulled = await pullKit({ session, id, dir: out(`busy${i}`), keys, backoffMs: 1 });
        expect(pulled.files).toBe(5);
        // The busy answer, then the archive whole: nothing of the page was written, so nothing is resumed.
        expect(h.seen.map((s) => s.range)).toEqual(["bytes=0-", "bytes=0-"]);
        expect(api.reports.length).toBe(reports);
        expect(left(`busy${i}`)).toEqual([`kit-kit_${id}`]);
      } finally {
        h.stop();
      }
    }
  });

  test("signed storage's Retry-After holds the next Range request, then the same download finishes", async () => {
    for (const status of [429, 503]) {
      const id = `run_dlwait${status}`, k = makeKit(id, stdFiles()), lines: string[] = [];
      const times: number[] = [];
      const h = host((req, n) => {
        times.push(performance.now());
        if (!n) return new Response(k.archive.subarray(0, 8192), { status: 206, headers: { "Content-Range": `bytes 0-8191/${k.archive.length}` } });
        if (n === 1) return new Response(null, { status, headers: { "Retry-After": "1" } });
        return storage(k.archive, req);
      });
      try {
        api.kits.set(id, { ...k, url: h.url });
        const progress = downloadEvents({ json: false, out() {}, err: s => lines.push(s) });
        expect((await pullKit({ session, id, dir: out(id), keys, backoffMs: 1, progress })).files).toBe(5);
        expect(h.seen.map(s => s.range)).toEqual(["bytes=0-", "bytes=8192-", "bytes=8192-"]);
        expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(1_000);
        expect(lines.join("\n")).toMatch(/Waiting until .*Z to resume the kit download where it stopped/);
      } finally { h.stop(); }
    }
  }, 10_000);

  test("Ctrl-C during a two minute storage wait keeps the prefix and makes no early request", async () => {
    const id = "run_dlwaitstop", k = makeKit(id, stdFiles()), stop = new AbortController();
    const h = host((req, n) => n === 0 ? new Response(k.archive.subarray(0, 8192), { status: 206, headers: { "Content-Range": `bytes 0-8191/${k.archive.length}` } })
      : n === 1 ? new Response(null, { status: 429, headers: { "Retry-After": "120" } }) : storage(k.archive, req));
    const events: AgentEvent[] = [];
    const progress = downloadEvents({ json: true, out() {}, err() {}, onEvent(e) {
      if (e.event === "download_wait") { events.push(e); setTimeout(() => stop.abort(), 25); }
    } });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const opts = { session, id, dir: out(id), keys, backoffMs: 1 };
      const before = Date.now(), guard = AbortSignal.timeout(4_000);
      const e = await pullErr({ ...opts, progress, signal: AbortSignal.any([stop.signal, guard]) });
      expect(e.code).toBe("kit_pull_stopped");
      expect(guard.aborted).toBe(false);
      expect(e.hint).toContain("8 kB of the download is kept. Run the same command to resume.");
      expect(Date.parse(String(events[0]?.until_utc))).toBeGreaterThanOrEqual(before + 120_000);
      const messages: any[] = [];
      progressSender("t", m => messages.push(m))(events[0]!);
      expect(messages[0].params.message).toContain(String(events[0]!.until_utc));
      expect(h.seen).toHaveLength(2);
      expect((await pullKit(opts)).files).toBe(5);
      expect(h.seen[2]!.range).toBe("bytes=8192-");
    } finally { h.stop(); }
  });

  test("a wait past the download budget ends with the wait intact", async () => {
    const id = "run_dllongwait";
    const h = host(() => new Response(null, { status: 503, headers: { "Retry-After": "3600" } }));
    try {
      api.kits.set(id, { ...makeKit(id, stdFiles()), url: h.url });
      const e = await pullErr({ session, id, dir: out(id), keys, backoffMs: 1 });
      expect(e.data?.retry_after_s).toBe(3600);
      expect(h.seen).toHaveLength(1);
    } finally { h.stop(); }
  });

  test("a host whose every answer is a busy web page is tried each time, then named as answering with a web page", async () => {
    const id = "run_dlbusyall";
    const h = host(() => new Response("<html><body>Service unavailable</body></html>", { status: 503, headers: { "Content-Type": "text/html" } }));
    try {
      api.kits.set(id, { ...makeKit(id, stdFiles()), url: h.url });
      const reports = api.reports.length;
      const e = await pullErr({ session, id, dir: out("busyall"), keys, backoffMs: 1 });
      expect([e.code, e.message]).toEqual(["network", "The kit's download host 127.0.0.1 answered with a web page, not the kit."]);
      expect(e.data).toEqual({ host: "127.0.0.1" });
      expect(e.hint).toStartWith("Nothing was downloaded.");
      expect(h.seen.length).toBe(5);
      expect(left("busyall")).toEqual([]);
      expect(api.reports.length).toBe(reports);
    } finally {
      h.stop();
    }
  });
});

describe("a host that does not bring the download", () => {
  test("one that ignores Range starts every try from the start, and the pull never promises a resume", async () => {
    const id = "run_dlnorng1";
    const k = makeKit(id, stdFiles());
    const most = Math.floor(k.archive.length * 0.9);
    const h = host(() => new Response(thenHang(k.archive.subarray(0, most)), { headers: { "Content-Length": String(k.archive.length) } }));
    try {
      api.kits.set(id, { ...k, url: h.url });
      const e = await pullErr({ session, id, dir: out("norange"), keys, idleMs: 300, backoffMs: 1 });
      expect(e.code).toBe("kit_download_incomplete");
      expect(e.message).toBe("The kit download did not finish, and its download host 127.0.0.1, or a proxy in front of it, does not resume a download.");
      expect(e.data).toEqual({ resume: false });
      expect(e.hint).toBe("Run the same kit pull again. It downloads the kit from the start.");
      expect(h.seen.length).toBe(5);
      expect(h.seen.slice(1).every((s) => s.range === `bytes=${most}-`)).toBe(true);
    } finally {
      h.stop();
    }
  }, 30_000);

  test("a slow line keeps one download alive across several idle windows", async () => {
    const id = "run_dldrip01", k = makeKit(id, stdFiles());
    let stalls = 0;
    const progress = Object.assign(() => {}, { stalled: () => stalls++ });
    const h = host(() => {
      let at = 0;
      return new Response(new ReadableStream({
        async pull(c) {
          await Bun.sleep(200);
          if (at < 16) { c.enqueue(k.archive.subarray(at, at + 1)); at++; }
          else { c.enqueue(k.archive.subarray(at)); c.close(); }
        },
      }), { headers: { "Content-Length": String(k.archive.length) } });
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      expect((await pullKit({ session, id, dir: out("drip"), keys, idleMs: 1_000, windowBytes: 1, backoffMs: 1, progress })).files).toBe(5);
      expect([h.seen.length, stalls]).toEqual([1, 0]);
    } finally { h.stop(); }
  }, 10_000);

  test("a host that sends a byte now and then holds nobody for ever: each try ends, and what came stays", async () => {
    const id = "run_dldrip02", k = makeKit(id, stdFiles());
    let stalls = 0;
    const progress = Object.assign(() => {}, { stalled: () => stalls++ });
    const h = host(req => {
      let at = Number(/^bytes=(\d+)-/.exec(req.headers.get("range") ?? "")?.[1] ?? 0);
      const from = at;
      return new Response(new ReadableStream({ async pull(c) { await Bun.sleep(50); c.enqueue(k.archive.subarray(at, ++at)); } }),
        { status: 206, headers: { "Content-Range": `bytes ${from}-${k.archive.length - 1}/${k.archive.length}` } });
    });
    try {
      api.kits.set(id, { ...k, url: h.url });
      const e = await pullErr({ session, id, dir: out(id), keys, idleMs: 300, windowBytes: 64, backoffMs: 1, progress });
      expect(e.code).toBe("kit_download_incomplete");
      expect([h.seen.length, stalls]).toEqual([5, 4]);
      expect(Number(/^bytes=(\d+)-/.exec(h.seen[4]!.range!)![1])).toBeGreaterThan(0);
    } finally { h.stop(); }
  }, 10_000);

  test("silence resumes, and a shorter repeat of the whole file cannot erase the saved bytes", async () => {
    const id = "run_dlrepeat", k = makeKit(id, stdFiles());
    let stalls = 0;
    const progress = Object.assign(() => {}, { stalled: () => stalls++ });
    const h = host((req, n) => n < 2
      ? new Response(thenHang(k.archive.subarray(0, n ? 1024 : 8192)), { headers: { "Content-Length": String(k.archive.length) } })
      : storage(k.archive, req));
    try {
      api.kits.set(id, { ...k, url: h.url });
      expect((await pullKit({ session, id, dir: out(id), keys, idleMs: 300, backoffMs: 1, progress })).files).toBe(5);
      expect(h.seen.map(s => s.range)).toEqual(["bytes=0-", "bytes=8192-", "bytes=8192-"]);
      expect(stalls).toBe(2);
    } finally { h.stop(); }
  });
});

describe("the room a kit needs", () => {
  test("the free space statfs reports: root counts the blocks kept back for it, and a disk that says no size or no byte free is not taken at its word", () => {
    const disk = { blocks: 1000, bavail: 0, bfree: 50, bsize: 4096 };
    expect(freeOf(disk, true)).toBe(50 * 4096);
    // No byte free for this user: the download's first write says whether the disk is full, so no pull is refused for good.
    expect(freeOf(disk, false)).toBeNull();
    expect(freeOf({ ...disk, bavail: 10 }, false)).toBe(10 * 4096);
    expect(freeOf({ ...disk, blocks: 0, bavail: 10 }, false)).toBeNull();
    expect(freeOf({ blocks: 1000n, bavail: 3n, bfree: 3n, bsize: 4096n }, false)).toBe(3 * 4096);
  });

  test("a disk with too little room for the download and the kit is refused before a byte downloads, with what it needs", async () => {
    const id = "run_dlroom01";
    const k = makeKit(id, stdFiles());
    api.kits.set(id, k);
    const hits = api.archiveHits;
    const reports = api.reports.length;
    const m = JSON.parse(k.manifest) as Manifest;
    const kitBytes = m.files.reduce((s, f) => s + f.bytes, 0);
    let asked = "";
    const e = await pullErr({ session, id, dir: out("room1"), keys, freeBytes: (f) => ((asked = f), 1000) });
    expect([e.code, e.exit, e.message]).toEqual(["local_write", "machine", "This disk has too little free space for the kit, so nothing was downloaded."]);
    expect(e.data).toEqual({ reason: "disk_full" });
    expect(e.hint).toContain(`: ${Math.round(k.archive.length / 1e3)} kB to download and ${Math.round(kitBytes / 1e3)} kB to unpack. 1 kB is free there.`);
    expect(e.hint).toContain(`free in ${asked}`);
    expect(api.archiveHits).toBe(hits);
    expect(api.reports.length).toBe(reports);
    // Nothing is left behind: no empty download folder of its own (Windows), no file.
    expect(left("room1")).toEqual([]);
    // Room enough: the same pull goes on.
    expect((await pullKit({ session, id, dir: out("room1"), keys, freeBytes: () => 10 * k.archive.length })).files).toBe(5);
  });

  test("a resumed pull clears the stale unpack under lock and reserves only the missing bytes plus the full kit", async () => {
    const id = "run_dlroom03", k = makeKit(id, stdFiles()), dir = out("room3");
    api.kits.set(id, k);
    const m = JSON.parse(k.manifest) as Manifest, prefix = join(dir, ".kit-" + m.kit_id);
    const partial = prefix + "." + m.archive.sha256.slice(0, 16) + ".tar.partial", bytes = 1000;
    const kitBytes = m.files.reduce((sum, f) => sum + f.bytes, 0), rest = m.archive.bytes - bytes;
    mkdirSync(prefix + ".tmp", { recursive: true });
    writeFileSync(partial, k.archive.subarray(0, bytes), { mode: 0o600 });
    const hits = api.archiveHits;
    const e = await pullErr({ session, id, dir, keys, shared: true, freeBytes: () => {
      expect(existsSync(prefix + ".pull.lock")).toBeTrue();
      expect(existsSync(prefix + ".tmp")).toBeFalse();
      return rest + kitBytes - 1;
    } });
    expect(e.data).toEqual({ reason: "disk_full" });
    expect(e.hint).toContain(`${Math.round(rest / 1e3)} kB to download and ${Math.round(kitBytes / 1e3)} kB to unpack`);
    expect([api.archiveHits, statSync(partial).size, existsSync(prefix + ".pull.lock")]).toEqual([hits, bytes, false]);
    expect((await pullKit({ session, id, dir, keys, shared: true, freeBytes: () => rest + kitBytes })).files).toBe(5);
  });

  test("a disk that fills up as the kit is unpacked keeps the checked download, says the room the kit needs, and the next pull downloads nothing again", async () => {
    const id = "run_dlroom02";
    const k = makeKit(id, stdFiles());
    api.kits.set(id, k);
    const kitBytes = (JSON.parse(k.manifest) as Manifest).files.reduce((s, f) => s + f.bytes, 0);
    const full = () => {
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", syscall: "write" });
    };
    const reports = api.reports.length;
    const e = await pullErr({ session, id, dir: out("room2"), keys, unpackWrite: full });
    expect([e.code, e.message]).toEqual(["local_write", "The disk filled up while the kit was unpacked."]);
    expect(e.data).toEqual({ reason: "disk_full" });
    expect(e.hint).toBe(`The checked download is kept, so the next pull downloads nothing again. Free ${Math.round(kitBytes / 1e3)} kB in ${out("room2")} to unpack it, then run the same command again.`);
    expect(api.reports.length).toBe(reports);
    const hits = api.archiveHits;
    const stop = new AbortController();
    const stopped = await pullErr({ session, id, dir: out("room2"), keys, signal: stop.signal, unpackWrite(fd, bytes) {
      stop.abort();
      return writeSync(fd, bytes);
    } });
    expect(stopped.code).toBe("kit_pull_stopped");
    expect(existsSync(join(out("room2"), "kit-kit_" + id))).toBe(false);
    expect(api.archiveHits).toBe(hits);
    const pulled = await pullKit({ session, id, dir: out("room2"), keys });
    expect([pulled.already, pulled.files]).toEqual([false, 5]);
    expect(api.archiveHits).toBe(hits);
    expect((await openKit(pulled.kit_dir, keys)).files).toBe(5);
    expect(left("room2")).toEqual([`kit-kit_${id}`]);
  });
});

describe("an archive whose sha256 matched but whose files differ from the signed list", () => {
  test("is refused as not worth pulling again now, reported as a bad archive, and leaves nothing", async () => {
    const id = "run_dlcont01";
    const files = stdFiles();
    api.kits.set(id, makeKit(id, files, { entries: [...files.map((f) => tarEntry(f.path, f.data)), tarEntry("extra.sh", Buffer.from("x"))] }));
    const reports = api.reports.length;
    const e = await pullErr({ session, id, dir: out("content1"), keys, post: true });
    expect([e.code, e.exit, e.message]).toEqual(["kit_content_invalid", "refused", "The kit archive is not valid: it holds a file the signed list does not name."]);
    expect(retrySafe(e.code)).toBe(false);
    expect(e.data).toEqual({ reported: true });
    expect(e.hint).toStartWith("Nothing of the kit was installed, and its download was deleted. Pulling it again now gets the same archive, so pull it again later.");
    expect(api.reports.slice(reports).map((r) => r.body)).toEqual(['{"code":"kit_archive_invalid"}']);
    expect(left("content1")).toEqual([]);
  });
});

describe.skipIf(process.platform !== "win32")("on Windows, a download kept with and without --shared", () => {
  /** A pull stopped as soon as its first bytes are written: its download is kept for the next pull. */
  async function stopEarly(id: string, where: string, shared: boolean): Promise<void> {
    const stop = new AbortController();
    const progress = () => stop.abort();
    const e = await pullErr({ session, id, dir: out(where), keys, signal: stop.signal, progress, ...(shared ? { shared: true } : {}) });
    expect(e.code).toBe("kit_pull_stopped");
  }

  test("a download kept by a pull with --shared resumes without it, and the reverse, and only the kit is left", async () => {
    for (const [i, first] of [true, false].entries()) {
      const id = `run_dllay0${i}`;
      // The first answer sends part of the archive, then holds: the pull stopped then keeps only that part.
      api.kits.set(id, { ...makeKit(id, stdFiles()), dropAfter: 100_000 });
      await stopEarly(id, `layout${i}`, first);
      const before = api.seen.length;
      const pulled = await pullKit({ session, id, dir: out(`layout${i}`), keys, ...(first ? {} : { shared: true }) });
      expect(pulled.files).toBe(5);
      const ranges = api.seen.slice(before).filter((x) => x.path === `/archive/${id}`).map((x) => x.range);
      expect(ranges).toHaveLength(1);
      expect(ranges[0]).toMatch(/^bytes=[1-9]\d*-$/);
      expect(left(`layout${i}`)).toEqual([`kit-kit_${id}`]);
    }
  });
});

describe("a download kept under the other layout's name", () => {
  test("is copied only when the file opened is a plain file of this user's with one name: a second name of another file is never copied nor removed", () => {
    const d = out("adopt");
    mkdirSync(d, { recursive: true });
    const from = join(d, "from.tar.partial");
    const to = join(d, "to.tar.partial");
    writeFileSync(from, "kept bytes", { mode: 0o600 });
    // Another name of the same file, as another account could make between a check of the name and its open.
    linkSync(from, join(d, "theirs"));
    adoptCopy(from, to, SELF);
    expect(existsSync(to)).toBe(false);
    expect(readFileSync(from, "utf8")).toBe("kept bytes");
    rmSync(join(d, "theirs"));
    adoptCopy(from, to, SELF);
    expect(readFileSync(to, "utf8")).toBe("kept bytes");
    expect(existsSync(from)).toBe(false);
  });
});

describe("a stalled download, as a person and an agent read it", () => {
  test("under --json an event says it; a person reads one line, never printed onto the progress line", () => {
    const events: AgentEvent[] = [];
    const io: Io = { out: () => {}, err: () => {}, json: true, onEvent: (e) => events.push(e) };
    const agent = downloadEvents(io);
    agent.stalled();
    agent.stalled();
    expect(events).toEqual([{ event: "download_stalled", stalls: 1 }, { event: "download_stalled", stalls: 2 }]);
    const errs: string[] = [];
    const raw: string[] = [], env = { WT_SESSION: "1", NO_COLOR: "1" };
    const on = downloadEvents({ out: () => {}, err: (s) => errs.push(s), json: false, tty: { out: true, err: true } }, { write: (s) => raw.push(s), columns: () => 120, tty: () => true }, { env });
    on(1_000_000, 3_000_000);
    on.stalled();
    on(2_000_000, 3_000_000);
    // What moved is erased and stays as a line of its own above the stall's line, and the next try has one of its own.
    expect(errs).toEqual([`${marks(env).going} Downloading the kit  33%  1.0 MB of 3.0 MB`, `${marks(env).going} The kit download stalled, so it is tried again.`]);
    expect(raw[1]).toBe("\r\u001b[2K");
    expect(raw[2]).toContain("Downloading the kit  66%");
    on.end();
  });

  test("over MCP each stall is a progress notification of its own, and progress only grows", () => {
    const events: AgentEvent[] = [];
    const on = downloadEvents({ out: () => {}, err: () => {}, json: true, onEvent: (e) => events.push(e) });
    on(40, 100);
    on.stalled();
    on.stalled();
    on(50, 100);
    const sent: any[] = [];
    const notify = progressSender("t", (m) => sent.push(m));
    for (const e of events) notify(e);
    expect(sent.map((m) => [m.params.progress, m.params.total ?? null, m.params.message])).toEqual([
      [40, 100, "Downloaded 40%."],
      [41, null, "The kit download stalled, so it is tried again."],
      [42, null, "The kit download stalled, so it is tried again."],
      [93, 143, "Downloaded 50%."],
    ]);
  });
});

describe("a large answer from RightNow (the kit's signed list)", () => {
  /** An API on this machine that sends `parts` of a JSON body `gapMs` apart, then ends it, or holds it open (`hang`). */
  function slowApi(body: string, parts: number, gapMs: number, hang = false): { base: string; hits: () => number; stop: () => void } {
    let hits = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const bytes = Buffer.from(body);
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      idleTimeout: 0,
      fetch: () => {
        hits++;
        const size = Math.ceil(bytes.length / parts);
        const stream = new ReadableStream({
          start: (c) => {
            for (let i = 0; i < parts; i++) {
              const t = setTimeout(() => {
                try {
                  if (hang && i > 0) return;
                  c.enqueue(bytes.subarray(i * size, (i + 1) * size));
                  if (i === parts - 1) c.close();
                } catch {
                  // the client went away
                }
              }, i * gapMs);
              timers.add(t);
            }
          },
        });
        return new Response(stream, { headers: { "Content-Type": "application/json" } });
      },
    });
    return { base: `http://127.0.0.1:${server.port}`, hits: () => hits, stop: () => { for (const t of timers) clearTimeout(t); server.stop(true); } };
  }

  test("a body that keeps coming is read whole, however long past the time for its headers", async () => {
    const body = JSON.stringify({ manifest: "x".repeat(200_000), signature: "s", key_id: "k", url: "u" });
    const a = slowApi(body, 10, 100);
    try {
      const r = await call<{ manifest: string }>(a.base, { method: "GET", path: "/optimizations/run_x/kit", timeoutMs: 300, large: { idleMs: 300, maxBytes: 1 << 20 } });
      expect(r.body.manifest.length).toBe(200_000);
      expect(a.hits()).toBe(1);
    } finally {
      a.stop();
    }
  });

  test("a body that stops coming is said in words of its own, read once more as a timeout is", async () => {
    const body = JSON.stringify({ manifest: "x".repeat(200_000) });
    const a = slowApi(body, 10, 100, true);
    try {
      const e = await call(a.base, { method: "GET", path: "/optimizations/run_x/kit", timeoutMs: 300, large: { idleMs: 300, maxBytes: 1 << 20 } }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect([e.code, e.exit, e.message]).toEqual(["network", "network", "RightNow's answer stopped arriving: nothing more of it came for 1 s."]);
      expect(e.data).toEqual({ cause: "timeout" });
      expect(a.hits()).toBe(2);
    } finally {
      a.stop();
    }
  }, 15_000);

  test("the kit answer's bound takes the largest signed list whatever its characters, each written as JSON may write it", () => {
    const chars = 1 << 20;
    for (const c of ["x", '"', "\u00e9", "\u20ac", "\u0001", "\ud83d\ude00"]) {
      const manifest = c.repeat(Math.floor(chars / c.length));
      const answer = JSON.stringify({ manifest, signature: "s".repeat(128), key_id: "k".repeat(64), url: `https://kits.rightnowai.co/${"a".repeat(2000)}` });
      expect(Buffer.byteLength(answer)).toBeLessThanOrEqual(kitAnswerMax(manifest.length));
    }
  });

  test("a body past its bound is refused before it is held whole", async () => {
    const a = slowApi(JSON.stringify({ manifest: "x".repeat(300_000) }), 3, 10);
    try {
      const e = await call(a.base, { method: "GET", path: "/optimizations/run_x/kit", large: { idleMs: 5_000, maxBytes: 100_000 } }).catch((x) => x);
      expect([e.code, e.message]).toEqual(["server", "RightNow's answer is larger than this CLI reads."]);
    } finally {
      a.stop();
    }
  });

  test("kit pull reads the kit answer that way: one sent slowly in parts past its time for headers still pulls", async () => {
    const id = "run_dlans001";
    const k = makeKit(id, stdFiles());
    api.kits.set(id, k);
    const answer = JSON.stringify({ manifest: k.manifest, signature: k.signature, key_id: k.key_id, url: `${api.url}/archive/${id}` });
    const a = slowApi(answer, 8, 100);
    try {
      const slow: Session = { ...session, base: a.base };
      const pulled = await pullKit({ session: slow, id, dir: out("answer1"), keys, answerMs: 300 });
      expect(pulled.files).toBe(5);
    } finally {
      a.stop();
    }
  });
});
