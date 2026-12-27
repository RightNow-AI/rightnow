import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import { openKit } from "../src/kit/local.ts";
import { bypassesProxy } from "../src/core/network-env.ts";
import { fakeApi, makeKit, stdFiles, testKeys, type Fake } from "./fake-api.ts";

const id = "run_proxy01";
const host = "kits.rightnowai.co";
const local = "127.0.0.1";
const kit = makeKit(id, stdFiles());
const token = "at_" + "test".repeat(12);
let root: string;
let api: Fake;

beforeAll(() => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  api.tokens.add(token);
  api.kits.set(id, { ...kit, url: `https://${host}/kit.tar` });
});
afterAll(() => {
  api.stop();
  rmSync(root, { recursive: true, force: true });
});

test("the suite clears the shell's proxy and bypass settings before a loopback fetch", async () => {
  const names = ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY"].flatMap((name) => [name, name.toLowerCase()]);
  const inherited = Object.fromEntries(names.map((name) => [name, name.toUpperCase() === "NO_PROXY" ? "localhost" : `http://${local}:9`]));
  const code = `
    console.log(JSON.stringify(${JSON.stringify(names)}.filter(name => process.env[name])));
    await fetch("${api.url}/").catch(() => { process.exitCode = 1; });
  `;
  const child = Bun.spawn([process.execPath, "--preload", "./tests/setup-env.ts", "-e", code], {
    env: { ...process.env, ...inherited }, stdout: "pipe", stderr: "inherit",
  });
  expect(await child.exited).toBe(0);
  expect(JSON.parse(await new Response(child.stdout).text())).toEqual([]);
});

// Only the archive uses HTTPS. Run the command with the fixture's public key in a fresh process for each proxy.
async function pull(dir: string, proxy: string, cert?: string, run = id, extra: Record<string, string> = {}) {
  const code = `
    import { parse } from "./src/core/args.ts";
    import { emit, emitError, processIo } from "./src/core/output.ts";
    import { kitPullCommand } from "./src/remote.ts";
    const pull = kitPullCommand({ keys: ${JSON.stringify(testKeys.keys)} });
    const io = processIo(true);
    const args = parse(["kit", "pull", "${run}", "--dir", process.env.KIT_DIR, "--json"], new Set(pull.booleans));
    try { process.exitCode = emit(io, await pull.run(args, io)); }
    catch (e) {
      process.exitCode = emitError(io, "kit pull", e);
      emitError(processIo(false), "kit pull", e);
    }
  `;
  const child = Bun.spawn([process.execPath, "--no-env-file", "-e", code], {
    env: {
      ...process.env, HTTPS_PROXY: proxy, KIT_DIR: dir, RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: token,
      RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off", ...(cert && { NODE_EXTRA_CA_CERTS: cert }), ...extra,
    },
    stdout: "pipe", stderr: "pipe",
  });
  const [out, err, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(out, err).not.toBe("");
  return { exit, doc: JSON.parse(out), text: err.replace(/\s+/g, " "), printed: out + err };
}

for (const [status, type] of [[403, "text/html"], [403, "text/plain"], [407, "text/html"]] as const) {
  test(`CONNECT refused with ${status} (${type}) stops for the person and leaves no kit`, async () => {
    const asks = status === 407;
    const requests: [string, string, boolean][] = [];
    const proxy = Bun.serve({
      hostname: local, port: 0,
      fetch(req) {
        requests.push([req.method, req.url, req.headers.has("Authorization")]);
        return new Response(asks ? "<html>Sign in</html>" : "Blocked", {
          status, headers: { "Content-Type": type, ...(asks && { "Proxy-Authenticate": 'Basic realm="corp"' }) },
        });
      },
    });
    const dir = join(root, `refused-${status}-${type.split("/")[1]}`);
    try {
      const { exit, doc, text } = await pull(dir, proxy.url.href);
      expect(requests).toEqual([["CONNECT", `${host}:443`, false]]);
      expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
      expect(exit).toBe(7);
      expect(doc).toMatchObject({ ok: false, error: { code: "network", data: { cause: "proxy" }, retry_safe: false } });
      expect(doc.human).toBeUndefined();
      expect(doc.error.hint).toStartWith("Stop and tell the person:");
      expect(doc.error.hint).toContain(asks ? "HTTPS_PROXY" : `https://${host}`);
      expect(doc.error.hint).toContain("Never change the proxy settings yourself.");
      expect(text).toContain(asks ? "user and password in HTTPS_PROXY" : `Ask your IT team to allow https://${host}`);
      expect(text).not.toMatch(/tell the person|expired|sign-in cannot do that/);
    } finally {
      proxy.stop(true);
    }
  });
}

test("a CONNECT tunnel carries the signed kit and the storage host's own expired link response", async () => {
  // Trust this local server only in the child. The temporary private key stays in memory.
  const cert = join(root, "server.crt");
  const pair = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
    "-nodes", "-keyout", "-", "-out", cert, "-days", "1", "-subj", `/CN=${host}`, "-addext", `subjectAltName=DNS:${host}`]);
  expect(pair.exitCode).toBe(0);
  const downloads: string[] = [];
  const storage = Bun.serve({
    hostname: local, port: 0, tls: { key: pair.stdout, cert: readFileSync(cert) },
    fetch(req) {
      downloads.push(new URL(req.url).pathname);
      if (downloads.length > 1) return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403, headers: { "Content-Type": "application/xml" } });
      return new Response(kit.archive);
    },
  });
  // CONNECT switches to a byte stream. Forward only to the loopback server, regardless of the requested host.
  const proxy = createServer();
  const tunnels: string[] = [];
  proxy.on("connect", (req, client) => {
    tunnels.push(req.url!);
    const upstream = connect(storage.port!, local, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      client.pipe(upstream).pipe(client);
    });
    client.on("close", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
  });
  try {
    await new Promise<void>((resolve) => proxy.listen(0, local, resolve));
    const via = `http://${local}:${(proxy.address() as { port: number }).port}`;
    const dir = join(root, "passed");
    const { exit, doc } = await pull(dir, via, cert);
    expect(doc).toMatchObject({ ok: true, data: { already: false } });
    expect(exit).toBe(0);
    expect((await openKit(dir, testKeys.keys)).manifest).toEqual(JSON.parse(kit.manifest));
    const expired = await pull(join(root, "expired"), via, cert);
    expect(expired.doc.error.code).toBe("kit_url_expired");
    expect(tunnels).toEqual([`${host}:443`, `${host}:443`]);
    expect(downloads).toEqual(["/kit.tar", "/kit.tar"]);
  } finally {
    proxy.close();
    storage.stop(true);
  }
});

test("a pull link's token crosses the proxy inside the tunnel to our own name, and reaches nobody else", async () => {
  const store = "storage.googleapis.com";
  const cert = join(root, "two-names.crt");
  const pair = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1",
    "-nodes", "-keyout", "-", "-out", cert, "-days", "1", "-subj", `/CN=${host}`, "-addext", `subjectAltName=DNS:${host},DNS:${store}`]);
  expect(pair.exitCode).toBe(0);
  const run = "run_proxy02";
  const own = makeKit(run, stdFiles());
  const bearer = `rnpull_1.test-key.${Buffer.from("claims").toString("base64url")}.${"s".repeat(86)}`;
  const path = `/kits/${run}/kit-1.tar`;
  api.kits.set(run, { ...own, url: `https://${store}/signed.tar`, answer: { pull_link: { url: `https://${host}${path}`, token: bearer, expires_utc: new Date(Date.now() + 300_000).toISOString() } } });
  // One machine answers for both names, over TLS: the kit under our own, or that the link is over.
  let over = false;
  const got: [string | null, string, string | null][] = [];
  const both = Bun.serve({
    hostname: local, port: 0, tls: { key: pair.stdout, cert: readFileSync(cert) },
    fetch(req) {
      got.push([req.headers.get("host"), new URL(req.url).pathname, req.headers.get("authorization")]);
      return over && req.headers.get("host") === host ? Response.json({ error: { code: "link_over", message: "x" } }, { status: 410 }) : new Response(own.archive);
    },
  });
  const proxy = createServer();
  const tunnels: string[] = [];
  let clear = "";
  proxy.on("connect", (req, client) => {
    tunnels.push(req.url!);
    clear += JSON.stringify(req.rawHeaders);
    const upstream = connect(both.port!, local, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      client.on("data", (part) => (clear += part.toString("latin1")));
      client.pipe(upstream).pipe(client);
    });
    client.on("close", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
  });
  try {
    await new Promise<void>((resolve) => proxy.listen(0, local, resolve));
    const via = `http://${local}:${(proxy.address() as { port: number }).port}`;
    // Bun's own request log is on in the person's shell: it shows neither the token nor the header that carries it.
    const log = { BUN_CONFIG_VERBOSE_FETCH: "curl" };
    const first = await pull(join(root, "linked"), via, cert, run, log);
    expect(first.doc).toMatchObject({ ok: true, data: { already: false } });
    expect(tunnels).toEqual([`${host}:443`]);
    expect(got).toEqual([[host, path, `Bearer ${bearer}`]]);
    over = true;
    const second = await pull(join(root, "linked-over"), via, cert, run, log);
    expect(second.doc).toMatchObject({ ok: true, data: { already: false } });
    expect(tunnels).toEqual([`${host}:443`, `${host}:443`, `${store}:443`]);
    expect(got.slice(1)).toEqual([[host, path, `Bearer ${bearer}`], [store, "/signed.tar", null]]);
    // What the proxy could read of it all, and what either run printed.
    expect(clear + first.printed + second.printed).not.toContain("rnpull_");
  } finally {
    proxy.close();
    both.stop(true);
  }
});

test("answers reaches 127.0.0.1 with both proxies on a closed port", async () => {
  let hits = 0;
  const engine = Bun.serve({ hostname: local, port: 0, fetch() { hits++; return new Response("ok"); } });
  const dead = `http://${local}:9`;
  try {
    const child = Bun.spawn([process.execPath, "-e", `import { answers } from "./src/kit/on.ts"; console.log(await answers("${engine.url}health"));`], {
      env: { ...process.env, HTTP_PROXY: dead, HTTPS_PROXY: dead }, stdout: "pipe", stderr: "inherit",
    });
    expect((await new Response(child.stdout).text()).trim()).toBe("true");
    expect(await child.exited).toBe(0);
    expect(hits).toBe(1);
  } finally {
    engine.stop(true);
  }
});

test("a host NO_PROXY sends past the proxy is never read as the proxy's refusal", () => {
  // As curl and Bun read NO_PROXY: the host, a domain it sits under (with or without its leading dot), any port, or *.
  for (const list of ["storage.example", ".example", "example", "other.test, storage.example:443", "*"]) expect(bypassesProxy("storage.example", list), list).toBe(true);
  expect(bypassesProxy("bucket.storage.example", "storage.example")).toBe(true);
  for (const list of ["", "other.example", "torage.example", "example.org"]) expect(bypassesProxy("storage.example", list), list).toBe(false);
});
