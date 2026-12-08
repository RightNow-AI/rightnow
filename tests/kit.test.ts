import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { current, toCredentials, type Session } from "../src/auth/session.ts";
import { store } from "../src/auth/store.ts";
import { KIT_KEYS, verifyManifest } from "../src/kit/keys.ts";
import { openKit } from "../src/kit/local.ts";
import { archiveUrl, downloadEvents, pullKit, MANIFEST_FILE } from "../src/kit/pull.ts";
import type { Io } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";
import type { Manifest } from "../src/kit/manifest.ts";
import { reportPullRefusal, reportsSettled, sendReport } from "../src/kit/report.ts";
import { unpack } from "../src/kit/tar.ts";
import { CliError } from "../src/core/errors.ts";
import { fakeApi, makeKit, paxEntry, stdFiles, tarEntry, testKeys, type Fake } from "./fake-api.ts";

/** kit pull in process, with a test key passed as a parameter (there is no other way to add one). */

let dir = "";
let api: Fake;
let session: Session;
const keys = testKeys.keys;

/** A sign-in through the fake's own device flow, saved (when it is saved) under its own config folder. */
async function signedIn(config: string): Promise<Session> {
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, config), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  return { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
}

beforeAll(async () => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  session = await signedIn("config");
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

/** A real python3 (on Windows the name can be a store stub that only prints a hint and exits 49). */
const hasPython3 = (() => {
  try {
    return Bun.spawnSync(["python3", "-c", "print(1)"]).exitCode === 0;
  } catch {
    return false;
  }
})();
const out = (name: string) => join(dir, name);
async function refused(id: string, where: string) {
  try {
    await pullKit({ session, id, dir: out(where), keys });
  } catch (e) {
    return (e as { code: string }).code;
  }
  return "pulled";
}

describe("kit pull", () => {
  test("checks the signature, every file and unpacks into kit-<id>", async () => {
    api.kits.set("run_good01", makeKit("run_good01", stdFiles()));
    const k = await pullKit({ session, id: "run_good01", dir: out("good"), keys });
    expect(k.files).toBe(5);
    expect(k.already).toBe(false);
    expect(readFileSync(join(k.kit_dir, "serve.sh"), "utf8")).toContain("echo serve");
    expect(readFileSync(join(k.kit_dir, MANIFEST_FILE), "utf8")).toBe((api.kits.get("run_good01") as { manifest: string }).manifest);
    if (process.platform !== "win32") {
      expect(statSync(join(k.kit_dir, "serve.sh")).mode & 0o777).toBe(0o755);
      expect(statSync(join(k.kit_dir, "ops/op_0001.cubin")).mode & 0o777).toBe(0o644);
    }
    expect(readdirSync(out("good")).sort()).toEqual(["kit-kit_run_good01"]);
    const again = await pullKit({ session, id: "run_good01", dir: out("good"), keys });
    expect(again.already).toBe(true);
  });

  test("a dropped download resumes with Range", async () => {
    api.kits.set("run_drop01", { ...makeKit("run_drop01", stdFiles()), dropAfter: 100_000 });
    const before = api.archiveHits;
    const k = await pullKit({ session, id: "run_drop01", dir: out("drop"), keys, idleMs: 300 });
    expect(k.files).toBe(5);
    expect(api.archiveHits - before).toBe(2);
    expect(api.seen.filter((x) => x.path === "/archive/run_drop01").map((x) => x.range)).toEqual([null, "bytes=100000-"]);
  });

  test("a changed manifest fails the signature and nothing is downloaded", async () => {
    const k = makeKit("run_tamp01", stdFiles());
    api.kits.set("run_tamp01", { ...k, manifest: k.manifest.replace('"gpu_count":1', '"gpu_count":2') });
    const hits = api.archiveHits;
    expect(await refused("run_tamp01", "tamp")).toBe("kit_signature_bad");
    expect(api.archiveHits).toBe(hits);
  });

  test("a signed purchase id is carried; a malformed one is refused before any download", async () => {
    api.kits.set("run_buy001", makeKit("run_buy001", stdFiles(), { purchaseId: "pur_2026_12_03_a" }));
    const k = await pullKit({ session, id: "run_buy001", dir: out("buy"), keys });
    expect(JSON.parse(readFileSync(join(k.kit_dir, MANIFEST_FILE), "utf8")).purchase_id).toBe("pur_2026_12_03_a");
    api.kits.set("run_buy002", makeKit("run_buy002", stdFiles(), { purchaseId: "../x" }));
    const hits = api.archiveHits;
    expect(await refused("run_buy002", "buy2")).toBe("kit_manifest_invalid");
    expect(api.archiveHits).toBe(hits);
  });

  test("the pinned keys are Ed25519 keys, and a pinned id signed by another key is refused", async () => {
    expect(Object.keys(KIT_KEYS).sort()).toEqual(["kit-2026-12-a", "kit-2026-12-b"]);
    for (const b64 of Object.values(KIT_KEYS)) expect(Buffer.from(b64, "base64").length).toBe(32);
    const k = makeKit("run_pin001", stdFiles(), { keyId: "kit-2026-12-a" });
    expect(() => verifyManifest(Buffer.from(k.manifest, "utf8"), k.signature, k.key_id)).toThrow("does not verify");
  });

  test("an unknown key id is refused", async () => {
    api.kits.set("run_key001", makeKit("run_key001", stdFiles(), { keyId: "rn-kit-9" }));
    expect(await refused("run_key001", "key")).toBe("kit_key_unknown");
  });

  test("a kit for another run is refused", async () => {
    api.kits.set("run_other1", makeKit("run_other1", stdFiles(), { manifestRunId: "run_someone" }));
    expect(await refused("run_other1", "other")).toBe("kit_manifest_invalid");
  });

  test("an archive whose sha256 differs is refused and deleted", async () => {
    api.kits.set("run_sha001", makeKit("run_sha001", stdFiles(), { archiveSha: "0".repeat(64) }));
    expect(await refused("run_sha001", "sha")).toBe("kit_archive_invalid");
    expect(readdirSync(out("sha"))).toEqual([]);
  });

  test("a plain-http archive address off this machine is refused", async () => {
    api.kits.set("run_http01", { ...makeKit("run_http01", stdFiles()), url: "http://example.com/kit.tar" });
    expect(await refused("run_http01", "http")).toBe("kit_url_refused");
  });

  test("the archive comes only from RightNow's kit storage over HTTPS, or this machine for a self-test", async () => {
    const prod = "https://www.rightnowai.co/api/cli/v1";
    const code = (raw: string, base = prod) => {
      try {
        archiveUrl(raw, base, "run_url001");
        return "ok";
      } catch (e) {
        return (e as { code: string }).code;
      }
    };
    expect(code("https://storage.googleapis.com/rn-kits/kit.tar?X-Goog-Signature=ab")).toBe("ok");
    expect(code("https://kits.rightnowai.co/kit.tar?X-Goog-Signature=ab")).toBe("ok");
    expect(code("https://KITS.rightnowai.co/kit.tar")).toBe("ok"); // a URL's host is read in lower case
    for (const raw of ["https://kits.rightnowai.co.evil.com/kit.tar", "https://evil.kits.rightnowai.co/kit.tar", "https://rightnowai.co/kit.tar", "https://releases.rightnowai.co/kit.tar", "http://kits.rightnowai.co/kit.tar", "https://kits.rightnowai.co:8443/kit.tar", "https://u:p@kits.rightnowai.co/kit.tar"]) {
      expect(code(raw)).toBe("kit_url_refused");
    }
    for (const raw of ["https://example.com/kit.tar", "https://storage.googleapis.com.evil.com/kit.tar", "https://evil.storage.googleapis.com/kit.tar", "http://storage.googleapis.com/kit.tar", "https://u:p@storage.googleapis.com/kit.tar", "https://storage.googleapis.com:8443/kit.tar", "not a link", "http://127.0.0.1:9/kit.tar"]) {
      expect(code(raw)).toBe("kit_url_refused");
    }
    expect(code("http://127.0.0.1:9/kit.tar", "http://127.0.0.1:8/api")).toBe("ok");
    api.kits.set("run_url002", { ...makeKit("run_url002", stdFiles()), url: "https://example.com/kit.tar" });
    const hits = api.archiveHits;
    expect(await refused("run_url002", "url2")).toBe("kit_url_refused");
    expect(api.archiveHits).toBe(hits);
  });

  test("an expired signed link (Cloud Storage answers 400) reads as expired, and a pull again resumes", async () => {
    api.kits.set("run_exp001", { ...makeKit("run_exp001", stdFiles()), status: 400 });
    expect(await refused("run_exp001", "exp")).toBe("kit_url_expired");
    api.kits.set("run_exp001", makeKit("run_exp001", stdFiles()));
    expect((await pullKit({ session, id: "run_exp001", dir: out("exp"), keys })).files).toBe(5);
  });

  test("a full disk stops the pull at once with the machine's own error, and the next pull resumes once there is room", async () => {
    api.kits.set("run_disk01", makeKit("run_disk01", stdFiles()));
    const full = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", errno: -28, syscall: "write" });
    const before = api.archiveHits;
    const e = await pullKit({ session, id: "run_disk01", dir: out("disk"), keys, writeChunk: () => { throw full; } }).catch((x) => x);
    expect(e).toBe(full);
    // One request: a full disk is not a dropped download, so it is not tried again.
    expect(api.archiveHits - before).toBe(1);
    expect(existsSync(join(out("disk"), ".kit-kit_run_disk01.tar.partial"))).toBe(true);
    const k = await pullKit({ session, id: "run_disk01", dir: out("disk"), keys });
    expect(k.files).toBe(5);
    expect(readdirSync(out("disk"))).toEqual(["kit-kit_run_disk01"]);
  });

  test("a download host this machine cannot reach is named, and no resume is promised", async () => {
    // A port that was open a moment ago and is closed now: every try is refused before any answer.
    const gone = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
    const port = gone.port;
    gone.stop(true);
    api.kits.set("run_host01", { ...makeKit("run_host01", stdFiles()), url: `http://127.0.0.1:${port}/kit.tar` });
    const before = api.archiveHits;
    const e = await pullKit({ session, id: "run_host01", dir: out("host"), keys, backoffMs: 1 }).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect([e.code, e.exit, e.message]).toEqual(["network", "network", "Could not reach the kit's download host 127.0.0.1."]);
    expect(e.data).toEqual({ host: "127.0.0.1" });
    expect(e.hint).toStartWith("Nothing was downloaded.");
    expect(e.hint).not.toContain("resumes");
    expect(api.archiveHits).toBe(before);
  });

  test("two pulls of one kit into one folder at once: one pulls it, the other is told a pull is running, and a third finds it", async () => {
    // The first download stalls after a few bytes, so the pull that holds the folder still holds it when the other asks.
    api.kits.set("run_two001", { ...makeKit("run_two001", stdFiles()), dropAfter: 1000 });
    const o = { session, id: "run_two001", dir: out("two"), keys, idleMs: 300, backoffMs: 50 };
    const both = await Promise.allSettled([pullKit(o), pullKit(o)]);
    const pulled = both.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const refusals = both.flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));
    expect(pulled.map((k) => k.already)).toEqual([false]);
    expect(refusals.length).toBe(1);
    expect(refusals[0]).toBeInstanceOf(CliError);
    expect((refusals[0] as CliError).code).toBe("kit_busy");
    expect((refusals[0] as CliError).hint).toContain("finds the kit in place");
    // A pull stopped hard leaves its lock, so the refusal names the file that ends the wait.
    const lock = join(out("two"), ".kit-kit_run_two001.pull.lock");
    expect((refusals[0] as CliError).hint).toContain(`If no pull is running, remove ${lock}.`);
    expect((refusals[0] as CliError).data).toEqual({ lock });
    expect((await pullKit(o)).already).toBe(true);
    // The pull's lock is gone with it: only the kit is left in the folder.
    expect(readdirSync(out("two"))).toEqual(["kit-kit_run_two001"]);
  });

  // A folder this user can read but not write. Root writes anywhere, and Windows reads no mode bits.
  const root = process.platform !== "win32" && process.getuid?.() === 0;
  test.skipIf(process.platform === "win32" || root)("an unpack into a folder this user cannot write fails with the machine's own error, not as a fault of the kit", () => {
    const k = makeKit("run_ro0001", stdFiles());
    mkdirSync(out("ro"), { recursive: true });
    const tar = join(out("ro"), "kit.tar");
    writeFileSync(tar, k.archive);
    const locked = join(out("ro"), "locked");
    mkdirSync(locked);
    chmodSync(locked, 0o500);
    let e: unknown = null;
    try {
      unpack(tar, join(locked, "kit"), JSON.parse(k.manifest) as Manifest);
    } catch (x) {
      e = x;
    } finally {
      chmodSync(locked, 0o700);
    }
    expect(e).not.toBeInstanceOf(CliError);
    expect((e as { code?: string }).code).toBe("EACCES");
  });

  test("a kit already in place is answered without its pull lock; a pull that must write is refused and told which lock to remove", async () => {
    const o = { session, id: "run_held01", dir: out("held"), keys };
    api.kits.set("run_held01", makeKit("run_held01", stdFiles()));
    const first = await pullKit(o);
    // A lock that a live process holds: a pull stopped hard whose pid now belongs to another program.
    const holder = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 60000)"]);
    const lock = join(out("held"), ".kit-kit_run_held01.pull.lock");
    try {
      writeFileSync(lock, String(holder.pid));
      expect((await pullKit(o)).already).toBe(true);
      rmSync(first.kit_dir, { recursive: true, force: true });
      const e = await pullKit(o).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect(e.code).toBe("kit_busy");
      expect(e.hint).toContain(`If no pull is running, remove ${lock}.`);
      expect(e.data).toEqual({ lock });
    } finally {
      holder.kill();
      await holder.exited;
    }
    rmSync(lock, { force: true });
    expect((await pullKit(o)).already).toBe(false);
  });

  test.skipIf(process.platform === "win32" || root)("a pull again into a folder this user cannot write finds the kit in place and writes nothing", async () => {
    const o = { session, id: "run_rodir1", dir: out("rodir"), keys };
    api.kits.set("run_rodir1", makeKit("run_rodir1", stdFiles()));
    await pullKit(o);
    chmodSync(out("rodir"), 0o500);
    try {
      expect((await pullKit(o)).already).toBe(true);
    } finally {
      chmodSync(out("rodir"), 0o700);
    }
    expect(readdirSync(out("rodir"))).toEqual(["kit-kit_run_rodir1"]);
  });

  test("a kit that changed since it was pulled: its hint is the pull that mends it, and that pull ends the loop", async () => {
    api.kits.set("run_chg001", makeKit("run_chg001", stdFiles()));
    const first = await pullKit({ session, id: "run_chg001", dir: out("chg"), keys });
    appendFileSync(join(first.kit_dir, "serve.sh"), "x");
    let hint = "";
    try {
      await openKit(first.kit_dir, keys);
    } catch (e) {
      expect((e as { code: string }).code).toBe("kit_changed");
      hint = (e as { hint: string }).hint;
    }
    expect(hint).toContain("rightnow kit pull run_chg001 --dir");
    expect(hint).toContain("--json");
    const again = await pullKit({ session, id: "run_chg001", dir: out("chg"), keys });
    expect(again.already).toBe(false);
    expect(again.moved_aside).not.toBeNull();
    expect(existsSync(again.moved_aside!)).toBe(true);
    expect((await openKit(again.kit_dir, keys)).manifest.run_id).toBe("run_chg001");
    // A kit that still matches its list is left as it is.
    expect((await pullKit({ session, id: "run_chg001", dir: out("chg"), keys })).already).toBe(true);
  });

  const files = stdFiles();
  const good = files.map((x) => tarEntry(x.path, x.data));
  const cases: [string, Buffer[]][] = [
    ["a path with ..", [...good, tarEntry("../evil.sh", Buffer.from("x"))]],
    ["an absolute path", [...good, tarEntry("/etc/evil", Buffer.from("x"))]],
    ["a symbolic link", [tarEntry("serve.sh", Buffer.alloc(0), "2", "/etc/passwd"), ...good.slice(1)]],
    ["a hard link", [...good, tarEntry("x", Buffer.alloc(0), "1", "serve.sh")]],
    ["a device", [...good, tarEntry("dev", Buffer.alloc(0), "3")]],
    ["a file the list does not name", [...good, tarEntry("extra.sh", Buffer.from("x"))]],
    ["a file twice", [...good, good[0]!]],
    ["a missing file", good.slice(0, 3)],
    ["a pax path that escapes", [paxEntry({ path: "../../escape" }), tarEntry("serve.sh", files[0]!.data), ...good.slice(1)]],
    ["a file whose bytes differ", [tarEntry("serve.sh", Buffer.from("#!/bin/sh\necho evil\n")), ...good.slice(1)]],
    // The packer's form (kit/manifest.json first): every member must sit under kit/.
    ["a file outside its kit/ folder", [tarEntry("kit/manifest.json", files[0]!.data), tarEntry("serve.sh", files[1]!.data), ...files.slice(2).map((x) => tarEntry(`kit/${x.path}`, x.data))]],
    ["a kit/ path that escapes", [tarEntry("kit/manifest.json", files[0]!.data), ...files.slice(1).map((x) => tarEntry(`kit/${x.path}`, x.data)), tarEntry("kit/../evil.sh", Buffer.from("x"))]],
  ];
  for (const [i, [what, entries]] of cases.entries()) {
    test(`an archive with ${what} is refused and leaves nothing`, async () => {
      const id = `run_bad${String(i).padStart(3, "0")}`;
      api.kits.set(id, makeKit(id, files, { entries }));
      expect(await refused(id, `bad${i}`)).toBe("kit_archive_invalid");
      expect(readdirSync(out(`bad${i}`))).toEqual([]);
      expect(existsSync(join(dir, "evil.sh"))).toBe(false);
      expect(existsSync(join(dir, "escape"))).toBe(false);
    });
  }

  // The kit packer: one ustar archive, manifest.json first, every file under one folder
  // kit/; the signed list names the files without it.
  test("the packer's archive, every file under kit/, unpacks with its files at the top of the kit folder", async () => {
    api.kits.set("run_ukpk01", makeKit("run_ukpk01", files, { entries: files.map((x) => tarEntry(`kit/${x.path}`, x.data)) }));
    const k = await pullKit({ session, id: "run_ukpk01", dir: out("ukpk"), keys });
    expect(k.files).toBe(files.length);
    expect(readFileSync(join(k.kit_dir, "serve.sh"), "utf8")).toContain("echo serve");
    expect(existsSync(join(k.kit_dir, "kit"))).toBe(false);
  });

  // The same archive as Python's tarfile writes it with pack.py's settings (USTAR, mode by suffix, owner 0:0, one time),
  // where a long name goes into ustar's prefix field.
  test.skipIf(!hasPython3)("an archive written by Python's tarfile as the kit packer writes it unpacks", async () => {
    const long = "ops/" + "d".repeat(70) + "/" + "k".repeat(60) + ".cubin"; // over 100 bytes: ustar splits it at a /
    const f = [...files, { path: long, data: Buffer.from("long kernel") }];
    const src = join(dir, "ukpack-src");
    for (const x of f) {
      mkdirSync(dirname(join(src, x.path)), { recursive: true });
      writeFileSync(join(src, x.path), x.data);
    }
    const tarPath = join(dir, "ukpack.tar");
    const py = [
      "import io, sys, tarfile",
      "src, out, names = sys.argv[1], sys.argv[2], sys.argv[3:]",
      "with tarfile.open(out, mode='w', format=tarfile.USTAR_FORMAT) as tar:",
      "    for rel in names:",
      "        body = open(src + '/' + rel, 'rb').read()",
      "        info = tarfile.TarInfo('kit/' + rel)",
      "        info.size, info.mtime, info.type = len(body), 1767225600, tarfile.REGTYPE",
      "        info.mode = 0o755 if rel.endswith('.sh') else 0o644",
      "        info.uid, info.gid, info.uname, info.gname = 0, 0, '', ''",
      "        tar.addfile(info, io.BytesIO(body))",
    ].join("\n");
    const names = ["manifest.json", ...f.map((x) => x.path).filter((n) => n !== "manifest.json").sort()];
    const r = Bun.spawnSync(["python3", "-I", "-B", "-c", py, src, tarPath, ...names]);
    expect(r.exitCode).toBe(0);
    const archive = readFileSync(tarPath);
    api.kits.set("run_ukpk02", makeKit("run_ukpk02", f, { archive }));
    const k = await pullKit({ session, id: "run_ukpk02", dir: out("ukpk2"), keys });
    expect(readFileSync(join(k.kit_dir, long), "utf8")).toBe("long kernel");
    expect(readFileSync(join(k.kit_dir, "manifest.json")).equals(files[0]!.data)).toBe(true);
  });

  test("a long path given by pax is read", async () => {
    const long = "kernels/" + "a".repeat(150) + ".bin";
    const f = [...files, { path: long, data: Buffer.from("long") }];
    const entries = [...good, paxEntry({ path: long }), tarEntry("short-name-ignored", Buffer.from("long"))];
    api.kits.set("run_pax001", makeKit("run_pax001", f, { entries }));
    const k = await pullKit({ session, id: "run_pax001", dir: out("pax"), keys });
    expect(readFileSync(join(k.kit_dir, long), "utf8")).toBe("long");
  });
});

describe("kit pull's progress line, as a person reads it", () => {
  const MB3 = 3_000_000;
  const REDRAW = "\r\u001b[2K";
  /** Runs `f` with TERM set to `value`, then puts TERM back. */
  async function withTerm<T>(value: string, f: () => T | Promise<T>): Promise<T> {
    const was = process.env.TERM;
    process.env.TERM = value;
    try {
      return await f();
    } finally {
      if (was === undefined) delete process.env.TERM;
      else process.env.TERM = was;
    }
  }
  const ttyIo = (errs: string[], tty: boolean): Io => ({ out: (s) => errs.push(`out:${s}`), err: (s) => errs.push(s), json: false, tty: { out: tty, err: tty } });

  test("stderr that is not a terminal (a pipe, or TERM=dumb) gets one plain line and no escape code", async () => {
    for (const [tty, name] of [[false, "xterm"], [true, "dumb"]] as const) {
      const errs: string[] = [];
      const raw: string[] = [];
      await withTerm(name, () => {
        const on = downloadEvents(ttyIo(errs, tty), { write: (s) => raw.push(s), columns: () => 80 });
        for (const done of [0, MB3 / 3, MB3 / 2, MB3]) on(done, MB3);
        on.end();
      });
      expect(errs).toEqual([`${marks().going} Downloading the kit, 3.0 MB`]);
      expect(raw).toEqual([]);
      expect(errs.join("")).not.toMatch(/[\u001b\r]/);
    }
  });

  test("on a narrow terminal the line is cut under its width, so it never wraps onto a second row", async () => {
    const raw: string[] = [];
    await withTerm("xterm", () => {
      const on = downloadEvents(ttyIo([], true), { write: (s) => raw.push(s), columns: () => 30 });
      on(MB3 / 3, MB3);
      on(MB3 / 2, MB3);
    });
    expect(raw).toHaveLength(2);
    expect(raw[1]!.startsWith(REDRAW)).toBe(true);
    for (const s of raw) expect(s.replace(REDRAW, "").length).toBe(29);
    expect(raw.join("")).not.toContain("\u001b[1A");
  });

  test("a download stopped half way finishes its progress line with a newline before the error is printed", async () => {
    api.kits.set("run_line01", { ...makeKit("run_line01", stdFiles()), dropAfter: 100_000 });
    const stop = new AbortController();
    const screen: string[] = [];
    const e = await withTerm("xterm", async () => {
      const line = downloadEvents(ttyIo(screen, true), { write: (s) => screen.push(s), columns: () => 120 });
      const progress = Object.assign((done: number, total: number) => {
        line(done, total);
        stop.abort();
      }, { end: line.end });
      return pullKit({ session, id: "run_line01", dir: out("line"), keys, signal: stop.signal, progress, idleMs: 300 }).catch((x) => x);
    });
    expect((e as CliError).code).toBe("kit_pull_stopped");
    // A partial line drawn on the terminal, then its newline: the error that follows starts on a line of its own.
    expect(screen.length).toBeGreaterThanOrEqual(2);
    expect(screen[0]).toMatch(new RegExp(`^${marks().going} Downloading the kit  \\d+%  `));
    expect(screen.slice(0, -1).some((s) => s.endsWith("\n"))).toBe(false);
    expect(screen.at(-1)).toBe("\n");
    expect(screen.join("")).not.toContain("\u001b[1A");
  });
});

/** A pull that refuses, with its error as thrown. */
async function pullError(id: string, where: string): Promise<CliError> {
  try {
    await pullKit({ session, id, dir: out(where), keys });
  } catch (e) {
    if (e instanceof CliError) return e;
    throw e;
  }
  throw new Error("pulled");
}

describe("a refused kit is told to RightNow", () => {
  const tampered = (id: string) => {
    const k = makeKit(id, stdFiles());
    api.kits.set(id, { ...k, manifest: k.manifest.replace('"gpu_count":1', '"gpu_count":2') });
  };
  const reportsOf = (id: string) => api.reports.filter((r) => r.id === id);

  test("one report with exactly its code and the bearer, and the refusal stays as it was", async () => {
    tampered("run_rep001");
    const e = await pullError("run_rep001", "rep1");
    expect(reportsOf("run_rep001")).toEqual([{ id: "run_rep001", body: '{"code":"kit_signature_bad"}', auth: true }]);
    expect(e.code).toBe("kit_signature_bad");
    expect(e.exit).toBe("refused");
    expect(e.data).toEqual({ reported: true });
    // The same refusal when RightNow refuses the report: only `reported` differs.
    api.reportAnswers.push(422);
    tampered("run_rep002");
    const again = await pullError("run_rep002", "rep2");
    expect([again.code, again.exit, again.message, again.hint?.replaceAll("run_rep002", "run_rep001")]).toEqual([e.code, e.exit, e.message, e.hint]);
    expect(again.data).toEqual({ reported: false });
  });

  test("every refusal of a delivered kit is reported with its own code", async () => {
    api.kits.set("run_rep003", makeKit("run_rep003", stdFiles(), { keyId: "rn-kit-9" }));
    api.kits.set("run_rep004", makeKit("run_rep004", stdFiles(), { manifestRunId: "run_someone" }));
    api.kits.set("run_rep005", makeKit("run_rep005", stdFiles(), { archiveSha: "0".repeat(64) }));
    expect((await pullError("run_rep003", "rep3")).code).toBe("kit_key_unknown");
    expect((await pullError("run_rep004", "rep4")).code).toBe("kit_manifest_invalid");
    expect((await pullError("run_rep005", "rep5")).code).toBe("kit_archive_invalid");
    expect(reportsOf("run_rep003").map((r) => r.body)).toEqual(['{"code":"kit_key_unknown"}']);
    expect(reportsOf("run_rep004").map((r) => r.body)).toEqual(['{"code":"kit_manifest_invalid"}']);
    expect(reportsOf("run_rep005").map((r) => r.body)).toEqual(['{"code":"kit_archive_invalid"}']);
  });

  test("a 4xx is not sent again, a 5xx is sent once more, and never a third time", async () => {
    api.reportAnswers.push(409);
    tampered("run_rep006");
    expect((await pullError("run_rep006", "rep6")).data).toEqual({ reported: false });
    expect(reportsOf("run_rep006")).toHaveLength(1);
    api.reportAnswers.push(503);
    tampered("run_rep007");
    expect((await pullError("run_rep007", "rep7")).data).toEqual({ reported: true });
    expect(reportsOf("run_rep007")).toHaveLength(2);
    api.reportAnswers.push(500, 502);
    tampered("run_rep008");
    expect((await pullError("run_rep008", "rep8")).data).toEqual({ reported: false });
    expect(reportsOf("run_rep008")).toHaveLength(2);
  });

  test("a server that never answers holds the refusal back at most 3 s", async () => {
    api.reportAnswers.push("hang");
    tampered("run_rep009");
    const t0 = performance.now();
    const e = await pullError("run_rep009", "rep9");
    expect(performance.now() - t0).toBeLessThan(4_500);
    expect(e.code).toBe("kit_signature_bad");
    expect(e.data).toEqual({ reported: false });
    expect(reportsOf("run_rep009")).toHaveLength(1);
    api.reportAnswers.push("hang", "hang");
    const t1 = performance.now();
    expect(await sendReport(session, "run_rep010", "kit_verify_failed", { boundMs: 300 })).toBe(false);
    expect(performance.now() - t1).toBeLessThan(1_500);
    api.reportAnswers.length = 0;
  });

  test("a refusal that is not about the delivered kit sends nothing", async () => {
    api.kits.set("run_rep011", "unpaid");
    const e = await pullError("run_rep011", "rep11");
    expect(e.code).toBe("payment_not_cleared");
    expect(reportsOf("run_rep011")).toEqual([]);
  });

  test("a network error is tried once more, then the report gives up quietly", async () => {
    const closed = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(null) });
    const base = `http://127.0.0.1:${closed.port}`;
    closed.stop(true);
    expect(await sendReport({ ...session, base }, "run_rep012", "kit_signature_bad")).toBe(false);
    // An id or a word outside the contract never leaves the machine.
    const before = api.reports.length;
    expect(await sendReport(session, "../x", "kit_signature_bad")).toBe(false);
    expect(await sendReport(session, "run_rep013", "kit_step_failed" as never)).toBe(false);
    expect(api.reports.length).toBe(before);
  });

  test("an archive this machine could not write is not reported, and its refusal stays as it was", async () => {
    const k = makeKit("run_rep014", stdFiles());
    mkdirSync(out("rep14"), { recursive: true });
    const tar = join(out("rep14"), "kit.tar");
    writeFileSync(tar, k.archive);
    // The folder to unpack into sits under a plain file, so this machine refuses every write there.
    const blocker = join(out("rep14"), "a-plain-file");
    writeFileSync(blocker, "not a folder");
    let e: unknown = null;
    try {
      unpack(tar, join(blocker, "kit"), JSON.parse(k.manifest) as Manifest);
    } catch (x) {
      e = x;
    }
    // The machine's own error, never a fault of the kit.
    expect(e).not.toBeInstanceOf(CliError);
    expect((e as { code?: string }).code).toBe("ENOTDIR");
    const before = api.reports.length;
    expect(await reportPullRefusal(e, session, "run_rep014")).toBe(e);
    // Any other write or read this machine refused keeps the kit's code, marked local_write, and is not reported either.
    const local = new CliError("kit_archive_invalid", "The kit archive is not valid: a file could not be written.", "refused", undefined, { data: { local_write: true } });
    expect(await reportPullRefusal(local, session, "run_rep014")).toBe(local);
    expect(api.reports.length).toBe(before);
    // The same code for a fault of the archive itself is reported.
    const own = await reportPullRefusal(new CliError("kit_archive_invalid", "The kit archive is not valid: it ends early.", "refused"), session, "run_rep014");
    expect((own as CliError).data).toEqual({ reported: true });
    expect(reportsOf("run_rep014").map((r) => r.body)).toEqual(['{"code":"kit_archive_invalid"}']);
  });

  test("an access token at its end is refreshed first, so a report after hours still reaches RightNow", async () => {
    // A verify that ran past its access token's hour, then reported through the saved sign-in (as --last --post does).
    const s = await signedIn("config-rep15");
    api.expired.add(s.creds.access_token);
    await store.write({ ...s.creds, expires_utc: "2026-01-01T00:00:00Z" }, s.env);
    const refreshes = api.refreshes;
    expect(await sendReport(() => current(s.env), "run_rep015", "kit_verify_failed")).toBe(true);
    expect(api.refreshes).toBe(refreshes + 1);
    expect(reportsOf("run_rep015")).toEqual([{ id: "run_rep015", body: '{"code":"kit_verify_failed"}', auth: true }]);
    const saved = await store.read(s.env);
    expect(saved?.access_token).not.toBe(s.creds.access_token);
    expect(api.expired.has(saved!.access_token)).toBe(false);
    // The pull's own session, held in memory, is refreshed the same way.
    const held = await signedIn("config-rep15b");
    const old = held.creds.access_token;
    api.expired.add(old);
    held.creds.expires_utc = "2026-01-01T00:00:00Z";
    expect(await sendReport(held, "run_rep015", "kit_signature_bad")).toBe(true);
    expect(held.creds.access_token).not.toBe(old);
    expect(reportsOf("run_rep015").map((r) => r.body)).toEqual(['{"code":"kit_verify_failed"}', '{"code":"kit_signature_bad"}']);
  });

  test("a refresh slower than the bound is never cut off: it is saved, and only the report is given up", async () => {
    const s = await signedIn("config-rep16");
    const used = s.creds.refresh_token;
    api.expired.add(s.creds.access_token);
    s.creds.expires_utc = "2026-01-01T00:00:00Z";
    api.refreshDelayMs = 800;
    try {
      const t0 = performance.now();
      expect(await sendReport(s, "run_rep016", "kit_verify_failed", { boundMs: 200 })).toBe(false);
      expect(performance.now() - t0).toBeLessThan(700);
      // What the CLI waits for before it ends.
      await reportsSettled();
    } finally {
      api.refreshDelayMs = 0;
    }
    const saved = await store.read(s.env);
    expect(saved).not.toBeNull();
    expect(saved!.refresh_token).not.toBe(used);
    expect(saved!.access_token).toBe(s.creds.access_token);
    expect(reportsOf("run_rep016")).toEqual([]);
  });
});
