import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { createHash, generateKeyPairSync } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { current, toCredentials, type Session } from "../src/auth/session.ts";
import { ownerOnlyFolder, ownerOnlyProfilePath, store } from "../src/auth/store.ts";
import { brokenHomeHint, createHome, locate, readHome, writeHome } from "../src/kit/home.ts";
import { KIT_KEYS, RAW_KIT_KEYS, verifyManifest } from "../src/kit/keys.ts";
import { openKit } from "../src/kit/local.ts";
import type { Owner } from "../src/kit/owner.ts";
import { archiveUrl, asideName, downloadEvents, pullKit, MANIFEST_FILE, shareLines, gpuNamed } from "../src/kit/pull.ts";
import { prepareWindowsPullFolder } from "../src/kit/windows-folder.ts";
import * as windowsFolder from "../src/kit/windows-folder.ts";
import { parse } from "../src/core/args.ts";
import { kitPullCommand } from "../src/remote.ts";
import { emit, emitError, type Io } from "../src/core/output.ts";
import { callTool } from "../src/mcp.ts";
import { marks } from "../src/core/style.ts";
import { checkManifest, type Manifest } from "../src/kit/manifest.ts";
import { NEWER_REPORT, reportPullRefusal, reportsSettled, sendReport } from "../src/kit/report.ts";
import { unpack } from "../src/kit/tar.ts";
import { CliError, describeUnexpected, EXIT } from "../src/core/errors.ts";
import { fakeApi, makeKit, paxEntry, signKit, stdFiles, tarEntry, tarOf, testKeys, type Fake, type KitFixture } from "./fake-api.ts";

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
  // Saved as the CLI saves it: a real session is always read from the store, and a refresh saves only over the
  // sign-in it spent (session.ts rotate).
  const creds = toCredentials(api.url, t);
  await store.write(creds, env);
  return { base: api.url, creds, env, fixed: false };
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
/** Where a pull keeps its download until it is whole: the folder, and on Windows a private one of its own in it. */
const heldIn = (where: string, id: string) => (process.platform === "win32" ? join(out(where), `.kit-kit_${id}.part`) : out(where));
/** The download's own name for run `id`'s kit: keyed by its archive's signed sha256. */
const partialOf = (id: string) => `.kit-kit_${id}.${(JSON.parse((api.kits.get(id) as KitFixture).manifest) as Manifest).archive.sha256.slice(0, 16)}.tar.partial`;
async function refused(id: string, where: string) {
  try {
    await pullKit({ session, id, dir: out(where), keys });
  } catch (e) {
    return (e as { code: string }).code;
  }
  return "pulled";
}

describe("kit pull", () => {
  test("a fresh pull reads the kit's own manifest.json as every kit step does: one this CLI cannot run never lands, and the next pull says the same", async () => {
    // Signed and whole, but its manifest.json names programs the kit does not hold (no serve-stock.sh, no verify.py).
    const files = stdFiles().filter((f) => f.path !== "serve-stock.sh" && f.path !== "verify/verify.py");
    api.kits.set("run_prog01", makeKit("run_prog01", files));
    const before = api.reports.length;
    expect(await refused("run_prog01", "prog")).toBe("kit_manifest_invalid");
    // Nothing of it is in place: no kit folder, no download kept, no unpack folder.
    expect(existsSync(out("prog")) ? readdirSync(out("prog")).filter((n) => !n.startsWith(".pull")) : []).toEqual([]);
    // The second pull reads the same, never "pulled" once and refused after.
    expect(await refused("run_prog01", "prog")).toBe("kit_manifest_invalid");
    expect(api.reports.length).toBe(before);
  });

  test("checks the signature, every file and unpacks into kit-<id>", async () => {
    api.kits.set("run_good01", makeKit("run_good01", stdFiles()));
    const k = await pullKit({ session, id: "run_good01", dir: out("good"), keys });
    expect(k.files).toBe(5);
    expect(k.already).toBe(false);
    expect(readFileSync(join(k.kit_dir, "serve.sh"), "utf8")).toContain("echo serve");
    expect(readFileSync(join(k.kit_dir, MANIFEST_FILE), "utf8")).toBe((api.kits.get("run_good01") as { manifest: string }).manifest);
    if (process.platform !== "win32") {
      // Private by default (O5): this user's alone, a program keeping its run permission.
      expect(statSync(k.kit_dir).mode & 0o777).toBe(0o700);
      expect(statSync(join(k.kit_dir, "serve.sh")).mode & 0o777).toBe(0o700);
      expect(statSync(join(k.kit_dir, "ops")).mode & 0o777).toBe(0o700);
      expect(statSync(join(k.kit_dir, "ops/op_0001.cubin")).mode & 0o777).toBe(0o600);
      expect(statSync(join(k.kit_dir, MANIFEST_FILE)).mode & 0o777).toBe(0o600);
      expect(statSync(out("good")).mode & 0o777).toBe(0o700);
    }
    expect(readdirSync(out("good")).sort()).toEqual(["kit-kit_run_good01"]);
    // The file's host is a store, not RightNow: the link is all it is given. No token, in any header, under any name.
    expect(api.archiveHeaders.length).toBeGreaterThan(0);
    expect(api.tokens.size).toBeGreaterThan(0);
    for (const sent of api.archiveHeaders) {
      expect(Object.keys(sent)).not.toContain("authorization");
      expect(Object.keys(sent)).not.toContain("cookie");
      for (const token of api.tokens) expect(JSON.stringify(sent)).not.toContain(token);
    }
    const again = await pullKit({ session, id: "run_good01", dir: out("good"), keys });
    expect(again.already).toBe(true);
  });

  test.skipIf(process.platform === "win32")("--shared leaves the kit readable by other users, as a pull did before; the default never does, whatever the umask", async () => {
    api.kits.set("run_shar01", makeKit("run_shar01", stdFiles()));
    const k = await pullKit({ session, id: "run_shar01", dir: out("shared"), keys, shared: true });
    expect(statSync(k.kit_dir).mode & 0o777).toBe(0o755);
    expect(statSync(join(k.kit_dir, "serve.sh")).mode & 0o777).toBe(0o755);
    expect(statSync(join(k.kit_dir, "ops/op_0001.cubin")).mode & 0o777).toBe(0o644);
    expect((await openKit(k.kit_dir, keys)).manifest.run_id).toBe("run_shar01");
    const before = process.umask(0);
    try {
      api.kits.set("run_priv01", makeKit("run_priv01", stdFiles()));
      const p = await pullKit({ session, id: "run_priv01", dir: out("private"), keys });
      expect(statSync(p.kit_dir).mode & 0o077).toBe(0);
      expect(statSync(join(p.kit_dir, "verify")).mode & 0o077).toBe(0);
      expect(statSync(join(p.kit_dir, "verify/verify.py")).mode & 0o077).toBe(0);
    } finally {
      process.umask(before);
    }
  });

  /** Whether only this user may read `path`: by its mode, and on Windows by an access list whose every entry is this user's (Get-Acl's SDDL, never a localized name). */
  function privateHere(path: string): boolean {
    if (process.platform !== "win32") return (statSync(path).mode & 0o077) === 0;
    const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
    const me = /"(S-1-[0-9-]+)"/.exec(Bun.spawnSync([join(system, "whoami.exe"), "/user", "/fo", "csv", "/nh"]).stdout.toString())![1]!;
    // A parent running PowerShell 7 can point Windows PowerShell 5.1 at incompatible modules.
    // Use the matching built-in Get-Acl in this child only.
    const ps = join(system, "WindowsPowerShell", "v1.0");
    const p = Bun.spawnSync([join(ps, "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", "(Get-Acl -LiteralPath $env:RN_ACL_OF).Sddl"], {
      env: { ...process.env, PSModulePath: join(ps, "Modules"), RN_ACL_OF: path },
    });
    const dacl = /D:[A-Z]*((?:\([^()]*\))*)/.exec(p.stdout.toString().trim());
    if (dacl === null) throw new Error(`no access list read for ${path}`);
    const sids = dacl[1]!.slice(1, -1).split(")(").map((ace) => ace.split(";")[5]);
    return sids.length > 0 && sids.every((x) => x === me);
  }
  /** A folder other users of this machine read: on Windows with an entry for Everyone that what it holds inherits. */
  function openFolder(path: string): string {
    mkdirSync(path, { recursive: true });
    if (process.platform === "win32") Bun.spawnSync([join(process.env.SystemRoot ?? "C:\\Windows", "System32", "icacls.exe"), path, "/grant", "*S-1-1-0:(OI)(CI)RX", "/q"]);
    else chmodSync(path, 0o755);
    return path;
  }
  const pullCli = (flags: string[]) => {
    const pull = kitPullCommand({ keys, session: async () => session });
    return pull.run(parse(["kit", "pull", ...flags], new Set(pull.booleans)), { out: () => {}, err: () => {}, json: true });
  };

  test("a fresh private pull names the same pull with --shared for another account", async () => {
    const id = "run_read01", folder = out("private home");
    api.kits.set(id, makeKit(id, stdFiles()));
    const cmd = kitPullCommand({ keys, session: async () => session });
    const lines: string[] = [];
    const io: Io = { json: false, out: s => lines.push(s), err: s => lines.push(s) };
    const read = async (dir: string, ...flags: string[]) => {
      lines.length = 0;
      const args = ["kit", "pull", id, "--dir", dir, "--no-send", ...flags];
      const result = await cmd.run(parse(args, new Set(cmd.booleans)), io);
      expect(emit(io, result)).toBe(0);
      return result.data as { kit_dir: string; access_note?: string };
    };
    const data = await read(folder);
    expect(data.access_note).toContain("Only this user can open this copy.");
    // Its own folder: a pull never changes the permissions of a kit that it finds.
    expect(data.access_note).toContain(`kit pull ${id} --dir SHARED_DIR`);
    expect(data.access_note).not.toContain(folder);
    expect(data.access_note).toContain("--no-send --shared");
    expect(lines.join("\n")).toContain(data.access_note!);
    expect(privateHere(data.kit_dir)).toBe(true);
    expect(await read(out("shared home"), "--shared")).not.toHaveProperty("access_note");
    expect(lines.join("\n")).not.toContain("Only this user");
  });

  test("a kit pulled into a folder other users read is this user's alone, its download too; --shared leaves it to the folder", async () => {
    const open = openFolder(out("open-to-all"));
    expect(privateHere(open)).toBe(false);
    api.kits.set("run_own001", makeKit("run_own001", stdFiles()));
    // Stopped after its first bytes, the download stays for the next pull, and no other user reads it.
    let parts = 0;
    const writeChunk = (fd: number, part: Uint8Array): number => {
      if (parts++ > 0) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
      writeSync(fd, part.subarray(0, 1000));
      throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    };
    expect((await pullKit({ session, id: "run_own001", dir: open, keys, writeChunk }).catch((x) => x)).code).toBe("local_write");
    const held = join(heldIn("open-to-all", "run_own001"), partialOf("run_own001"));
    expect(statSync(held).size).toBeGreaterThan(0);
    expect(privateHere(held)).toBe(true);
    const own = (await pullCli(["run_own001", "--dir", open])).data as { kit_dir: string; access_note?: string };
    expect(own.access_note).toContain("Only this user can open this copy.");
    for (const path of [own.kit_dir, join(own.kit_dir, "ops"), join(own.kit_dir, "ops", "op_0001.cubin"), join(own.kit_dir, MANIFEST_FILE)]) expect(privateHere(path), path).toBe(true);
    api.kits.set("run_own002", makeKit("run_own002", stdFiles()));
    const shared = (await pullCli(["run_own002", "--dir", open, "--shared"])).data as { kit_dir: string };
    for (const path of [shared.kit_dir, join(shared.kit_dir, "ops", "op_0001.cubin")]) expect(privateHere(path), path).toBe(false);
    // Nothing of a download stays, the folder keeps the access it had, and both kits open.
    expect(readdirSync(open).sort()).toEqual(["kit-kit_run_own001", "kit-kit_run_own002", "rightnow-kit.json"]);
    expect(privateHere(open)).toBe(false);
    for (const k of [own, shared]) expect((await openKit(k.kit_dir, keys)).files).toBe(5);
  }, 60_000);

  test("a folder the pull makes is this user's alone, and with --shared it is not", async () => {
    api.kits.set("run_own003", makeKit("run_own003", stdFiles()));
    api.kits.set("run_own004", makeKit("run_own004", stdFiles()));
    const open = openFolder(out("makes"));
    await pullCli(["run_own003", "--dir", join(open, "own", "deep")]);
    await pullCli(["run_own004", "--dir", join(open, "shared", "deep"), "--shared"]);
    expect(privateHere(join(open, "own"))).toBe(true);
    expect(privateHere(join(open, "own", "deep"))).toBe(true);
    expect(privateHere(join(open, "shared"))).toBe(false);
    expect(privateHere(join(open, "shared", "deep"))).toBe(false);
  }, 60_000);

  test.skipIf(process.platform !== "win32")("a link left where the download goes is refused, and what it names keeps its access", async () => {
    const open = openFolder(out("linked"));
    const other = openFolder(out("other-folder"));
    symlinkSync(other, join(open, ".kit-kit_run_own005.part"), "junction");
    api.kits.set("run_own005", makeKit("run_own005", stdFiles()));
    expect(await refused("run_own005", "linked")).toBe("kit_folder_unsafe");
    expect(privateHere(other)).toBe(false);
    expect(readdirSync(other)).toEqual([]);
  }, 60_000);

  test("Windows cloud tags stop at the synced parent, without guessing from names or other reparse tags", () => {
    const base = out("not-a-provider-name"), target = join(base, "missing", "new");
    const cloud = Array.from({ length: 16 }, (_, i) => 0x9000001a + i * 0x1000);
    for (const tag of [...cloud, 0x80000021, 0x80000015]) {
      const seen: string[] = [];
      expect(() => windowsFolder.checkWindowsPullLocation(target, path => {
        seen.push(path);
        return path === base ? tag : null;
      })).toThrow("cloud sync");
      expect(seen.at(-1)).toBe(base);
    }
    for (const tag of [null, 0xa0000003, 0xa000000c, 0x9001001a, 0x9000001b]) {
      expect(() => windowsFolder.checkWindowsPullLocation(out("OneDrive"), () => tag)).not.toThrow();
    }
  });

  test.skipIf(process.platform !== "win32")("synced destinations stop CLI and MCP before any local write or download, even with --shared", async () => {
    const id = "run_sync01", parent = out("private-name"), dir = join(parent, "new");
    mkdirSync(parent);
    api.kits.set(id, makeKit(id, stdFiles()));
    const hits = api.archiveHits, reports = api.reports.length;
    const check = windowsFolder.checkWindowsPullLocation;
    // Substitute the Windows tag only. The test uses a plain temporary directory.
    const tags = spyOn(windowsFolder, "checkWindowsPullLocation").mockImplementation(path =>
      check(path, at => at === parent ? 0x9000f01a : null));
    try {
      const cmd = kitPullCommand({ keys, session: async () => session });
      for (const shared of [false, true]) {
        const tool = await callTool(cmd, { id, dir, shared, refresh: true });
        expect(tool).toMatchObject({ isError: true, structuredContent: { error: {
          code: "kit_folder_synced", exit: 3, retry_safe: false, hint: expect.stringContaining("--dir ~/rightnow/RUN_ID"),
        } } });
        expect(tool).not.toHaveProperty("structuredContent.next");
        expect(JSON.stringify(tool)).not.toContain("private-name");
        for (const json of [false, true]) {
          const lines: string[] = [];
          const io = { out: (s: string) => lines.push(s), err: (s: string) => lines.push(s), json };
          const args = parse(["kit", "pull", id, "--dir", dir, ...(shared ? ["--shared"] : [])], new Set(cmd.booleans));
          const status = await cmd.run(args, io).then(() => 0, e => emitError(io, "kit pull", e));
          expect(status).toBe(3);
          const text = lines.join(" ");
          expect(text).not.toContain("private-name");
          expect(text).toContain("cloud sync");
          expect(text).toContain("~/rightnow/RUN_ID");
          if (json) {
            const refusal = JSON.parse(text);
            expect(tool).toHaveProperty("structuredContent", refusal);
            for (const flag of ["--workspace", "--workspace-id", "--gpu", "--no-send"]) expect(refusal.error.hint).toContain(flag);
          }
        }
      }
      expect(readdirSync(parent)).toEqual([]);
      expect(api.archiveHits).toBe(hits);
      expect(api.reports.length).toBe(reports);
    } finally {
      tags.mockRestore();
    }
    let synced = false;
    const changed = spyOn(windowsFolder, "checkWindowsPullLocation").mockImplementation(path =>
      check(path, at => synced && at === dir ? 0x80000021 : null));
    try {
      const error = await pullKit({ id, dir, session, keys, shared: true, checkUpdate: () => { synced = true; } })
        .then(() => null, (e: CliError) => e);
      expect(error?.code).toBe("kit_folder_synced");
      expect(readdirSync(parent)).toEqual([]);
      expect(api.archiveHits).toBe(hits);
      expect(api.reports.length).toBe(reports);
    } finally {
      changed.mockRestore();
    }
    const installed = await pullKit({ id, dir, session, keys });
    expect(installed.already).toBe(false);
    const blocked = spyOn(windowsFolder, "checkWindowsPullLocation").mockImplementation(() => { throw new Error("unexpected write check"); });
    try {
      const copy = await pullKit({ id, dir, session, keys, existingOnly: true });
      expect(copy.kit_dir).toBe(installed.kit_dir);
      expect(api.archiveHits).toBe(hits + 1);
    } finally {
      blocked.mockRestore();
    }
  });

  test.skipIf(process.platform !== "win32")("a concurrent pull sees only an already-private new folder and keeps the winner", () => {
    const parent = openFolder(out("win-race")), target = join(parent, "new");
    const mark = join(target, "winner");
    prepareWindowsPullFolder(target, stage => {
      expect(dirname(stage)).toBe(parent);
      expect(readdirSync(stage)).toEqual([]);
      expect(existsSync(target)).toBe(false);
      expect(ownerOnlyFolder(stage)).toBe(true);
      // A second pull publishes the folder before the first one renames its copy.
      prepareWindowsPullFolder(target, other => {
        expect(other).not.toBe(stage);
        expect(existsSync(target)).toBe(false);
        expect(ownerOnlyFolder(other)).toBe(true);
      });
      expect(ownerOnlyProfilePath(target, true, true)).toBe(true);
      writeFileSync(mark, "first");
    });
    expect(readFileSync(mark, "utf8")).toBe("first");
    expect(readdirSync(parent)).toEqual(["new"]);
  });

  test.skipIf(process.platform !== "win32")("a wider folder or junction that appears during creation is refused untouched", () => {
    const parent = openFolder(out("win-changed")), other = openFolder(out("win-other"));
    for (const name of ["wide", "link"]) {
      const target = join(parent, name);
      expect(() => prepareWindowsPullFolder(target, stage => {
        expect(ownerOnlyFolder(stage)).toBe(true);
        if (name === "link") symlinkSync(other, target, "junction");
        else openFolder(target);
      })).toThrow(CliError);
      expect(lstatSync(target).isSymbolicLink()).toBe(name === "link");
      expect(ownerOnlyProfilePath(target, true, true)).toBe(false);
      expect(readdirSync(target)).toEqual([]);
    }
    expect(readdirSync(parent).sort()).toEqual(["link", "wide"]);
    expect(readdirSync(other)).toEqual([]);
  });

  test.skipIf(process.platform !== "win32")("failed protection cleans up only the empty folder this pull created", () => {
    const parent = openFolder(out("win-protect")), target = join(parent, "new");
    const stopped = new Error("stopped");
    expect(() => prepareWindowsPullFolder(target, () => { throw stopped; })).toThrow(stopped);
    expect(readdirSync(parent)).toEqual([]);
    let held = "";
    expect(() => prepareWindowsPullFolder(target, stage => {
      held = stage;
      writeFileSync(join(stage, "keep"), "untouched");
    })).toThrow(CliError);
    expect(readFileSync(join(held, "keep"), "utf8")).toBe("untouched");
    expect(existsSync(target)).toBe(false);
  });

  test.skipIf(process.platform !== "win32")("a replaced staging folder is neither published nor removed", () => {
    const parent = openFolder(out("win-replaced")), other = openFolder(out("win-unrelated"));
    for (const name of ["directory", "junction"]) {
      const target = join(parent, name);
      let held = "";
      expect(() => prepareWindowsPullFolder(target, stage => {
        held = stage;
        renameSync(stage, join(parent, name + "-original"));
        if (name === "junction") symlinkSync(other, stage, "junction");
        else mkdirSync(stage);
      })).toThrow(CliError);
      expect(existsSync(target)).toBe(false);
      expect(lstatSync(held).isSymbolicLink()).toBe(name === "junction");
      expect(readdirSync(held)).toEqual([]);
    }
    expect(readdirSync(other)).toEqual([]);
  });

  test.skipIf(process.platform !== "win32")("an existing destination junction stops a private pull before download", async () => {
    const target = out("win-target-link"), other = openFolder(out("win-target-old"));
    symlinkSync(other, target, "junction");
    api.kits.set("run_link02", makeKit("run_link02", stdFiles()));
    const hits = api.archiveHits;
    expect(await refused("run_link02", "win-target-link")).toBe("kit_folder_unsafe");
    expect(api.archiveHits).toBe(hits);
    expect(readdirSync(other)).toEqual([]);
  });

  test.skipIf(process.platform === "win32")("--shared on a kit already here changes nothing and gives the exact lines", async () => {
    api.kits.set("run_own006", makeKit("run_own006", stdFiles()));
    const first = (await pullCli(["run_own006", "--dir", out("later")])).data as { kit_dir: string };
    const again = await pullCli(["run_own006", "--dir", out("later"), "--shared"]);
    expect(privateHere(first.kit_dir)).toBe(true);
    const lines = shareLines(first.kit_dir);
    expect(lines).toEqual([`chmod a+rx ${out("later")}`, `chmod -R a+rX ${first.kit_dir}`]);
    for (const l of lines) expect(again.text).toContain(l);
    for (const l of lines) expect(Bun.spawnSync(["sh", "-c", l]).exitCode).toBe(0);
    expect(shareLines(first.kit_dir)).toEqual([]);
    expect(statSync(join(first.kit_dir, "ops/op_0001.cubin")).mode & 0o777).toBe(0o644);
    expect((await openKit(first.kit_dir, keys)).files).toBe(5);
    expect((await pullCli(["run_own006", "--dir", out("later"), "--shared"])).text).not.toContain("chmod");
  });

  test("a dropped download resumes with Range", async () => {
    api.kits.set("run_drop01", { ...makeKit("run_drop01", stdFiles()), dropAfter: 100_000 });
    const before = api.archiveHits;
    const k = await pullKit({ session, id: "run_drop01", dir: out("drop"), keys, idleMs: 300 });
    expect(k.files).toBe(5);
    expect(api.archiveHits - before).toBe(2);
    expect(api.seen.filter((x) => x.path === "/archive/run_drop01").map((x) => x.range)).toEqual(["bytes=0-", "bytes=100000-"]);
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
    expect(Object.keys(KIT_KEYS).sort()).toEqual(["kit-2026-12-a", "kit-2027-01-a"]);
    for (const b64 of Object.values(KIT_KEYS)) expect(Buffer.from(b64, "base64").length).toBe(32);
    const k = makeKit("run_pin001", stdFiles(), { keyId: "kit-2026-12-a" });
    expect(() => verifyManifest(Buffer.from(k.manifest, "utf8"), k.signature, k.key_id)).toThrow("does not verify");
  });

  test("a kit of today's key, which signs the list itself, is pulled and opened, and no other key may sign that way", async () => {
    expect(RAW_KIT_KEYS).toEqual(["kit-2026-12-a"]);
    const today = { "kit-2026-12-a": keys["rn-kit-test"] }, k = makeKit("run_raw001", stdFiles(), { keyId: "kit-2026-12-a" });
    api.kits.set("run_raw001", k);
    const pulled = await pullKit({ session, id: "run_raw001", dir: out("raw1"), keys: today });
    expect((await openKit(pulled.kit_dir, today)).manifest.run_id).toBe("run_raw001");
    // The same signature under the name of a later key, with the same key behind that name.
    api.kits.set("run_raw001", { ...k, key_id: "rn-kit-test" });
    const hits = api.archiveHits;
    expect(await refused("run_raw001", "raw2")).toBe("kit_signature_bad");
    expect(api.archiveHits).toBe(hits);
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

  test("a disk that fills up during the download is local_write: the folder, the bytes kept and the resume, and the next pull resumes", async () => {
    // The first answer stops after 1000 bytes (dropped, then resumed); the disk is full by the resume's first part.
    api.kits.set("run_disk01", { ...makeKit("run_disk01", stdFiles()), dropAfter: 1000 });
    const full = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", errno: -28, syscall: "write" });
    let written = 0;
    const writeChunk = (fd: number, part: Uint8Array) => {
      if (written >= 1000) throw full;
      const n = writeSync(fd, part);
      written += n;
      return n;
    };
    const before = api.archiveHits;
    const reports = api.reports.length;
    const e = await pullKit({ session, id: "run_disk01", dir: out("disk"), keys, idleMs: 300, backoffMs: 1, writeChunk }).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect([e.code, EXIT[(e as CliError).exit], e.message]).toEqual(["local_write", 8, "The disk filled up during the kit download."]);
    expect(e.data).toEqual({ reason: "disk_full" });
    expect(e.hint).toStartWith(`1 kB of `);
    expect(e.hint).toContain(` is kept in ${heldIn("disk", "run_disk01")}, and the next pull resumes from it. Free disk space there (`);
    expect(e.hint).toEndWith("still to come, and room to unpack it), then run the same command again.");
    expect(e.hint).not.toContain("Nothing was kept");
    // The dropped answer and the resume: a full disk is not a dropped download, so it is not tried again, nor reported.
    expect(api.archiveHits - before).toBe(2);
    expect(api.reports.length).toBe(reports);
    const partial = join(heldIn("disk", "run_disk01"), partialOf("run_disk01"));
    expect(statSync(partial).size).toBe(1000);
    const k = await pullKit({ session, id: "run_disk01", dir: out("disk"), keys });
    expect(k.files).toBe(5);
    expect(readdirSync(out("disk"))).toEqual(["kit-kit_run_disk01"]);
  });

  test("a download folder this user cannot write is local_write not_writable, naming the folder", async () => {
    api.kits.set("run_open01", makeKit("run_open01", stdFiles()));
    const denied = Object.assign(new Error("EACCES: permission denied, open"), { code: "EACCES", errno: -13, syscall: "open" });
    const before = api.archiveHits;
    const e = await pullKit({ session, id: "run_open01", dir: out("open"), keys, openPartial: () => { throw denied; } }).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect([e.code, EXIT[(e as CliError).exit], e.message]).toEqual(["local_write", 8, "This user cannot write the kit's download folder."]);
    expect(e.data).toEqual({ reason: "not_writable" });
    expect(e.hint).toBe(`Choose a folder this user can write, or make ${heldIn("open", "run_open01")} writable, then run the same command again.`);
    expect(api.archiveHits - before).toBe(1);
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

  test("a kit in place with the same signed list whose signature no longer verifies is never already here as it is: its files are checked against RightNow's signature, which takes its place (O12)", async () => {
    api.kits.set("run_sig001", makeKit("run_sig001", stdFiles()));
    const first = await pullKit({ session, id: "run_sig001", dir: out("sig"), keys });
    const sig = join(first.kit_dir, ".rightnow-signature.json");
    writeFileSync(sig, JSON.stringify({ key_id: "rn-kit-test", signature: Buffer.alloc(64, 1).toString("base64") }));
    expect(await openKit(first.kit_dir, keys).then(() => "ok", (e) => e.code)).toBe("kit_signature_bad");
    const hits = api.archiveHits;
    const again = await pullKit({ session, id: "run_sig001", dir: out("sig"), keys });
    expect([again.already, again.moved_aside]).toEqual([true, null]);
    expect(api.archiveHits).toBe(hits);
    expect(JSON.parse(readFileSync(sig, "utf8")).signature).toBe((api.kits.get("run_sig001") as KitFixture).signature);
    expect((await openKit(again.kit_dir, keys)).manifest.run_id).toBe("run_sig001");
    expect(readdirSync(out("sig"))).toEqual(["kit-kit_run_sig001"]);
    // A kit whose files changed too is pulled again, and the changed folder moved aside.
    writeFileSync(sig, JSON.stringify({ key_id: "rn-kit-test", signature: Buffer.alloc(64, 1).toString("base64") }));
    appendFileSync(join(first.kit_dir, "serve.sh"), "x");
    const third = await pullKit({ session, id: "run_sig001", dir: out("sig"), keys });
    expect(third.already).toBe(false);
    expect(third.moved_aside).not.toBeNull();
    expect(api.archiveHits).toBe(hits + 1);
    expect((await openKit(third.kit_dir, keys)).manifest.run_id).toBe("run_sig001");
  });

  test.skipIf(process.platform === "win32" || root)("a kit in place that other users can change is refused (kit_folder_unsafe), never already here and never replaced", async () => {
    api.kits.set("run_uns001", makeKit("run_uns001", stdFiles()));
    const first = await pullKit({ session, id: "run_uns001", dir: out("unsafe"), keys });
    chmodSync(join(first.kit_dir, "ops"), 0o777);
    try {
      const e = await pullKit({ session, id: "run_uns001", dir: out("unsafe"), keys }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect(e.code).toBe("kit_folder_unsafe");
      expect(readdirSync(out("unsafe"))).toEqual(["kit-kit_run_uns001"]);
    } finally {
      chmodSync(join(first.kit_dir, "ops"), 0o700);
    }
  });

  /**
   * This process as user 1000 whose every folder and file is its own and private, except `at`, seen with `mode` (and
   * group `gid`), and with `myGroup` as its own primary group: a real chown is not possible in a test.
   */
  const seenAs = (at: string, mode: number, gid = 1000, myGroup = 1000): Owner => ({
    uid: 1000,
    gid: myGroup,
    lstat: (p) => {
      const s = lstatSync(p);
      const own = p === at;
      return { uid: 1000, gid: own ? gid : 1000, mode: (s.mode & 0o170000) | (own ? mode : s.isDirectory() ? 0o700 : 0o600), size: s.size, isFile: () => s.isFile(), isDirectory: () => s.isDirectory(), isSymbolicLink: () => s.isSymbolicLink() };
    },
  });

  test("a --dir another account can change, or one in a folder it can change, is refused before anything is locked or downloaded", async () => {
    api.kits.set("run_dir001", makeKit("run_dir001", stdFiles()));
    mkdirSync(out("dir-unsafe"), { recursive: true, mode: 0o700 });
    const at = realpathSync(out("dir-unsafe"));
    const hits = api.archiveHits;
    const pull = (owner: Owner) => pullKit({ session, id: "run_dir001", dir: at, keys, owner }).then(() => "pulled", (e) => (e as CliError).code);
    expect(await pull(seenAs(at, 0o777))).toBe("kit_folder_unsafe");
    expect(await pull(seenAs(dirname(at), 0o777))).toBe("kit_folder_unsafe");
    // Group-writable, by the user's own primary group that other users share (numbered unlike the user).
    expect(await pull(seenAs(at, 0o770, 100, 100))).toBe("kit_folder_unsafe");
    expect(api.archiveHits).toBe(hits);
    expect(readdirSync(at)).toEqual([]);
    const e: CliError = await pullKit({ session, id: "run_dir001", dir: at, keys, owner: seenAs(at, 0o777) }).then(() => { throw new Error("pulled"); }, (x) => x);
    expect(e.message).toBe("The folder to pull the kit into, or a folder above it, belongs to another user, or other users can change it, so nothing was downloaded.");
    expect(e.hint).not.toContain(at);
    expect(e.hint).not.toMatch(/\/tmp\b|rightnow kit pull RUN_ID/);
    expect(e.hint).toContain("persistent private folder");
    expect(e.hint).toContain("account that serves the kit");
    expect(e.hint).toContain("change only --dir");
    for (const flag of ["--workspace", "--workspace-id", "--gpu", "--no-send"]) expect(e.hint).toContain(flag);
    // Sticky like /tmp (only an entry's owner may rename it), or group-writable by the user's private group: pulled.
    expect(await pull(seenAs(at, 0o1777))).toBe("pulled");
    rmSync(join(at, "kit-kit_run_dir001"), { recursive: true, force: true });
    expect(await pull(seenAs(at, 0o770))).toBe("pulled");
  });

  test.skipIf(process.platform === "win32")("on this machine: a --dir others can write is refused before anything downloads; a sticky one is not", async () => {
    api.kits.set("run_dir002", makeKit("run_dir002", stdFiles()));
    const at = out("dir-777");
    mkdirSync(at, { recursive: true });
    const hits = api.archiveHits;
    try {
      chmodSync(at, 0o777);
      expect(await refused("run_dir002", "dir-777")).toBe("kit_folder_unsafe");
      expect(api.archiveHits).toBe(hits);
      expect(readdirSync(at)).toEqual([]);
      chmodSync(at, 0o1777);
      expect((await pullKit({ session, id: "run_dir002", dir: at, keys })).files).toBe(5);
    } finally {
      chmodSync(at, 0o700);
    }
  });

  test.skipIf(process.platform === "win32")("a pull refused for its folder hands on the same pull into a folder of this account alone", async () => {
    api.kits.set("run_dir003", makeKit("run_dir003", stdFiles()));
    const at = out("dir-shared"), home = out("dir-home"), was = process.env.HOME;
    mkdirSync(at, { recursive: true });
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const cmd = kitPullCommand({ keys, session: async () => session });
    const pull = (...more: string[]) => cmd.run(parse(["kit", "pull", "run_dir003", ...more], new Set(cmd.booleans ?? [])), { out: () => {}, err: () => {}, json: true } as Io)
      .then(() => { throw new Error("pulled"); }, (e) => e as CliError & { person?: string });
    const hits = api.archiveHits;
    try {
      process.env.HOME = home;
      chmodSync(at, 0o777);
      const e = await pull("--dir", at, "--no-send", "--gpu", "b200");
      expect(e.code).toBe("kit_folder_unsafe");
      expect(e.next?.map((n) => [n.tool, n.arguments])).toEqual([["rightnow_kit_pull", { id: "run_dir003", dir: "~/rightnow/run_dir003", gpu: "b200", "no-send": true }]]);
      expect(e.person).toStartWith("Nothing was downloaded. Other users may be able to change this folder.\nPull it into one that only you can change:\n");
      expect(e.person).toContain("kit pull run_dir003");
      expect(e.person).toMatch(/--dir \S*rightnow\/run_dir003/);
      expect(e.person).not.toContain(at);
      // Where others can change the home too, that line would only fail again: the sentence alone stays.
      chmodSync(home, 0o777);
      const none = await pull("--dir", at);
      expect([none.code, none.next, none.person]).toEqual(["kit_folder_unsafe", undefined, undefined]);
      expect(api.archiveHits).toBe(hits);
      expect(readdirSync(at)).toEqual([]);
      expect(existsSync(join(home, "rightnow"))).toBe(false);
    } finally {
      if (was === undefined) delete process.env.HOME;
      else process.env.HOME = was;
      chmodSync(at, 0o700);
      chmodSync(home, 0o700);
    }
  });

  test("a second name of another file where the download goes is refused, and that file is never written", async () => {
    api.kits.set("run_lnk001", makeKit("run_lnk001", stdFiles()));
    const held = heldIn("lnk", "run_lnk001");
    mkdirSync(held, { recursive: true, mode: 0o700 });
    const theirs = join(dir, "lnk-their-file.txt");
    writeFileSync(theirs, "a file of the buyer's own");
    linkSync(theirs, join(held, partialOf("run_lnk001")));
    const hits = api.archiveHits;
    const e = await pullKit({ session, id: "run_lnk001", dir: out("lnk"), keys }).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect((e as CliError).code).toBe("kit_folder_unsafe");
    expect((e as CliError).hint).toBe(`Remove ${join(held, partialOf("run_lnk001"))}, then run the same kit pull again.`);
    expect(readFileSync(theirs, "utf8")).toBe("a file of the buyer's own");
    expect(api.archiveHits).toBe(hits);
    expect(readdirSync(out("lnk")).filter((n) => n.startsWith("kit-"))).toEqual([]);
  });

  test.skipIf(process.platform === "win32")("a link where the download goes is refused, and what it names is never truncated or written", async () => {
    api.kits.set("run_lnk002", makeKit("run_lnk002", stdFiles()));
    mkdirSync(out("symlnk"), { recursive: true, mode: 0o700 });
    const theirs = join(dir, "symlnk-their-file.txt");
    for (const body of ["", "x"]) {
      writeFileSync(theirs, body);
      chmodSync(theirs, 0o666);
      const link = join(out("symlnk"), partialOf("run_lnk002"));
      rmSync(link, { force: true });
      symlinkSync(theirs, link);
      const hits = api.archiveHits;
      expect(await refused("run_lnk002", "symlnk")).toBe("kit_folder_unsafe");
      expect(readFileSync(theirs, "utf8")).toBe(body);
      expect(api.archiveHits).toBe(hits);
    }
  });

  test("a write the disk takes only part of, on the last part, is local_write: what was written is kept for the resume, and nothing is reported", async () => {
    const k = makeKit("run_short1", stdFiles());
    api.kits.set("run_short1", k);
    const total = k.archive.length;
    let written = 0;
    let full = false;
    // The disk fills within the archive's last part: that write takes all but its last 10 bytes, the next takes none.
    const writeChunk = (fd: number, part: Uint8Array) => {
      if (full) return 0;
      const last = written + part.length === total;
      const n = writeSync(fd, last ? part.subarray(0, Math.max(0, part.length - 10)) : part);
      written += n;
      full = last;
      return n;
    };
    const reports = api.reports.length;
    const e = await pullKit({ session, id: "run_short1", dir: out("short"), keys, writeChunk }).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect([(e as CliError).code, (e as CliError).data]).toEqual(["local_write", { reason: "disk_full" }]);
    expect(api.reports.length).toBe(reports);
    const partial = join(heldIn("short", "run_short1"), partialOf("run_short1"));
    expect(statSync(partial).size).toBe(written);
    expect(written).toBeLessThan(total);
    expect(readdirSync(out("short")).filter((n) => n.startsWith("kit-"))).toEqual([]);
    // Once there is room, the next pull resumes from the bytes the file really holds.
    const before = api.seen.length;
    expect((await pullKit({ session, id: "run_short1", dir: out("short"), keys })).files).toBe(5);
    expect(api.seen.slice(before).filter((x) => x.path === "/archive/run_short1").map((x) => x.range)).toEqual([`bytes=${written}-`]);
  });

  test("an unpack whose write the disk takes only part of fails with the machine's full disk, never as a kit that checked out", () => {
    const k = makeKit("run_short2", stdFiles());
    mkdirSync(out("short2"), { recursive: true, mode: 0o700 });
    const tar = join(out("short2"), "kit.tar");
    writeFileSync(tar, k.archive);
    let writes = 0;
    const write = (fd: number, part: Uint8Array) => (writes++ === 0 ? writeSync(fd, part.subarray(0, Math.ceil(part.length / 2))) : 0);
    let e: unknown = null;
    try {
      unpack(tar, join(out("short2"), "kit"), JSON.parse(k.manifest) as Manifest, undefined, write);
    } catch (x) {
      e = x;
    }
    expect(e).not.toBeInstanceOf(CliError);
    expect((e as { code?: string } | null)?.code).toBe("ENOSPC");
    expect(writes).toBe(2);
  });

  test("a kit that changed stays in place until its new download is whole: a download that fails leaves it as it was", async () => {
    const k = makeKit("run_mend01", stdFiles());
    api.kits.set("run_mend01", k);
    const first = await pullKit({ session, id: "run_mend01", dir: out("mend"), keys });
    appendFileSync(join(first.kit_dir, "serve.sh"), "x");
    api.kits.set("run_mend01", { ...k, status: 400 });
    expect(await refused("run_mend01", "mend")).toBe("kit_url_expired");
    expect(readdirSync(out("mend")).filter((n) => !n.startsWith("."))).toEqual(["kit-kit_run_mend01"]);
    expect(readFileSync(join(first.kit_dir, "serve.sh"), "utf8")).toEndWith("x");
    // Once the download works, the new kit takes its place and the changed one is kept aside.
    api.kits.set("run_mend01", k);
    const again = await pullKit({ session, id: "run_mend01", dir: out("mend"), keys });
    expect(again.moved_aside).not.toBeNull();
    expect(readFileSync(join(again.moved_aside!, "serve.sh"), "utf8")).toEndWith("x");
    expect((await openKit(again.kit_dir, keys)).manifest.run_id).toBe("run_mend01");
  });

  test("two pulls of two runs into one folder: the kit home made first is never replaced, and the other pull reads what it names", async () => {
    api.kits.set("run_hom001", makeKit("run_hom001", stdFiles()));
    api.kits.set("run_hom002", makeKit("run_hom002", stdFiles()));
    const folder = out("homes");
    const both = (await Promise.all([pullCli(["run_hom001", "--dir", folder]), pullCli(["run_hom002", "--dir", folder])])).map((r) => r.data as { home: string | null; run_id: string });
    expect(both.filter((d) => d.home === folder)).toHaveLength(1);
    expect(both.filter((d) => d.home === null)).toHaveLength(1);
    const won = readHome(folder)!;
    expect(won.run_id).toBe(both.find((d) => d.home === folder)!.run_id);
    // In one process the two pulls never run between reading the folder and making its home, so the race is made here:
    // a home that appears after this pull found none is kept, and it is what this pull reads.
    expect(createHome(folder, { run_id: "run_hom003", current: "kit-kit_run_hom003", previous: null })).toEqual(won);
    expect(readHome(folder)).toEqual(won);
    expect(readdirSync(folder).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  /**
   * Windows only: open `path` as most programs do (a virus scanner, an indexer, a viewer), sharing read and write but not
   * delete, so nothing removes or moves it, or a folder that holds it, until the returned close runs.
   */
  function holdOpen(path: string): () => void {
    const k = dlopen("kernel32.dll", {
      CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.ptr },
      CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
    });
    const wide = Buffer.from(`${path}\0`, "utf16le");
    // GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL.
    const h = k.symbols.CreateFileW(ptr(wide), 0x80000000, 0x1 | 0x2, null, 3, 0x80, null);
    if (h === null || Number(h) === -1) throw new Error(`could not open ${path}`);
    return () => {
      k.symbols.CloseHandle(h);
      k.close();
    };
  }

  test("--dir that names a file, or a path through one, is a usage error that names no path, and nothing is downloaded", async () => {
    api.kits.set("run_dirf01", makeKit("run_dirf01", stdFiles()));
    mkdirSync(out("dirfile"), { recursive: true });
    const file = join(out("dirfile"), "notes.txt");
    writeFileSync(file, "a file of the buyer's own");
    const hits = api.archiveHits;
    for (const at of [file, join(file, "kits")]) {
      const e = await pullKit({ session, id: "run_dirf01", dir: at, keys }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect([e.code, e.exit, e.message]).toEqual(["usage", "usage", "--dir names a file, not a folder."]);
      expect(`${e.message} ${e.hint}`).not.toContain(out("dirfile"));
    }
    expect(api.archiveHits).toBe(hits);
    expect(readFileSync(file, "utf8")).toBe("a file of the buyer's own");
  });

  test("a kit whose files are past 260 characters checks, and a pull finds it in place; on Windows a --dir too deep for its access list is refused before anything is made or downloaded", async () => {
    // Deep enough that every file of the kit is past what Windows programs read by default.
    const deep = join(out("long"), "d".repeat(100), "e".repeat(100));
    api.kits.set("run_long01", makeKit("run_long01", stdFiles()));
    const hits = api.archiveHits;
    if (process.platform === "win32") {
      const e = await pullKit({ session, id: "run_long01", dir: deep, keys }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect([e.code, e.exit, e.message]).toEqual(["usage", "usage", "--dir is too deep on Windows: the folders the kit is downloaded and unpacked in would be 260 characters or more."]);
      expect(e.hint).toMatch(/^Nothing was downloaded\. Run the same kit pull with a full --dir path of at most \d+ characters, such as C:\\kits\.$/);
      expect(api.archiveHits).toBe(hits);
      expect(existsSync(out("long"))).toBe(false);
      // A kit pulled where it fits, and moved deeper by hand.
      await pullKit({ session, id: "run_long01", dir: out("long-short"), keys });
      mkdirSync(dirname(deep), { recursive: true });
      renameSync(out("long-short"), deep);
    } else {
      expect((await pullKit({ session, id: "run_long01", dir: deep, keys })).files).toBe(5);
    }
    const kit = join(deep, "kit-kit_run_long01");
    expect(join(kit, "ops", "op_0001.cubin").length).toBeGreaterThan(260);
    expect((await openKit(kit, keys)).files).toBe(5);
    expect((await pullKit({ session, id: "run_long01", dir: deep, keys })).already).toBe(true);
    expect(readdirSync(deep)).toEqual(["kit-kit_run_long01"]);
  });

  test("two mends of one kit in the same second each keep the changed folder under a name of its own", async () => {
    api.kits.set("run_twice1", makeKit("run_twice1", stdFiles()));
    const first = await pullKit({ session, id: "run_twice1", dir: out("twice"), keys });
    // Earlier mends this second and the next ones left their folders under the names a mend named by the second takes.
    const now = Date.now();
    for (let s = 0; s <= 5; s++) {
      const taken = `${first.kit_dir}.changed-${new Date(now + s * 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
      mkdirSync(taken);
      writeFileSync(join(taken, "serve.sh"), "an earlier mend");
    }
    const aside: string[] = [];
    for (let i = 0; i < 2; i++) {
      appendFileSync(join(first.kit_dir, "serve.sh"), "x");
      const again = await pullKit({ session, id: "run_twice1", dir: out("twice"), keys });
      expect(again.moved_aside).not.toBeNull();
      aside.push(again.moved_aside!);
      expect(readFileSync(join(again.moved_aside!, "serve.sh"), "utf8")).toEndWith("x");
    }
    expect(new Set(aside).size).toBe(2);
    expect((await openKit(first.kit_dir, keys)).files).toBe(5);
  });

  test("a kit that changed is moved aside under a free name: the time to the millisecond, then -2, -3 while that name is taken", () => {
    mkdirSync(out("aside"), { recursive: true });
    const final = join(out("aside"), "kit-kit_aside1");
    const at = new Date("2026-12-14T10:20:30.456Z");
    const first = `${final}.changed-20261214T102030456Z`;
    expect(asideName(final, at)).toBe(first);
    mkdirSync(first);
    expect(asideName(final, at)).toBe(`${first}-2`);
    // A file under the next name takes it as much as a folder does.
    writeFileSync(`${first}-2`, "an earlier mend");
    expect(asideName(final, at)).toBe(`${first}-3`);
  });

  test("a download whose host sends more than the signed size leaves nothing behind", async () => {
    const k = makeKit("run_more01", stdFiles());
    api.kits.set("run_more01", { ...k, archive: Buffer.concat([k.archive, Buffer.alloc(4096, 1)]) });
    const e = await pullKit({ session, id: "run_more01", dir: out("more"), keys, post: true }).catch((x) => x);
    expect([e?.code, e?.message]).toEqual(["kit_archive_invalid", "The kit archive is larger than its signed size."]);
    expect(readdirSync(out("more"))).toEqual([]);
  });

  test("a download another archive left under the kit's name is never resumed nor reported, and goes once the kit is in place", async () => {
    api.kits.set("run_old001", makeKit("run_old001", stdFiles()));
    const held = heldIn("oldpart", "run_old001");
    mkdirSync(held, { recursive: true, mode: 0o700 });
    // As rightnow 2.6.14 named a download, holding bytes of some other archive.
    writeFileSync(join(held, ".kit-kit_run_old001.tar.partial"), Buffer.alloc(1000, 9), { mode: 0o600 });
    const reports = api.reports.length;
    const before = api.seen.length;
    const k = await pullKit({ session, id: "run_old001", dir: out("oldpart"), keys });
    expect([k.already, k.files]).toEqual([false, 5]);
    expect(api.seen.slice(before).filter((x) => x.path === "/archive/run_old001").map((x) => x.range)).toEqual(["bytes=0-"]);
    expect(api.reports.length).toBe(reports);
    expect(readdirSync(out("oldpart"))).toEqual(["kit-kit_run_old001"]);
  });

  test("what a pull stopped hard left beside its kit (the download, the unpack folder, a lock whose pull is gone) goes with the next pull; a live pull's lock keeps it", async () => {
    api.kits.set("run_left01", makeKit("run_left01", stdFiles()));
    const k = await pullKit({ session, id: "run_left01", dir: out("left"), keys });
    const plant = (lock: string) => {
      mkdirSync(heldIn("left", "run_left01"), { recursive: true, mode: 0o700 });
      writeFileSync(join(heldIn("left", "run_left01"), partialOf("run_left01")), Buffer.alloc(1000, 7), { mode: 0o600 });
      mkdirSync(join(out("left"), ".kit-kit_run_left01.tmp", "ops"), { recursive: true });
      writeFileSync(join(out("left"), ".kit-kit_run_left01.pull.lock"), lock);
    };
    // A pull that is still running: nothing of it is touched, and the kit in place is still the answer.
    const live = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 60000)"]);
    try {
      plant(String(live.pid));
      expect((await pullKit({ session, id: "run_left01", dir: out("left"), keys })).already).toBe(true);
      expect(readdirSync(out("left")).length).toBeGreaterThan(1);
    } finally {
      live.kill();
      await live.exited;
    }
    // Its pull is gone now: the next pull that finds the kit in place leaves only the kit.
    plant("99999999 1");
    expect((await pullKit({ session, id: "run_left01", dir: out("left"), keys })).already).toBe(true);
    expect(readdirSync(out("left"))).toEqual(["kit-kit_run_left01"]);
    expect((await openKit(k.kit_dir, keys)).files).toBe(5);
  });

  test.skipIf(process.platform !== "win32")("a download folder made before the pull that holds a second name of another file is refused before that file's access changes", async () => {
    api.kits.set("run_pre001", makeKit("run_pre001", stdFiles()));
    const held = heldIn("premade", "run_pre001");
    mkdirSync(held, { recursive: true });
    const victims = openFolder(out("victims"));
    const theirs = join(victims, "theirs.txt");
    writeFileSync(theirs, "a file other users read");
    linkSync(theirs, join(held, "notes.txt"));
    expect(privateHere(theirs)).toBe(false);
    const hits = api.archiveHits;
    expect(await refused("run_pre001", "premade")).toBe("kit_folder_unsafe");
    expect(privateHere(theirs)).toBe(false);
    expect(readFileSync(theirs, "utf8")).toBe("a file other users read");
    expect(api.archiveHits).toBe(hits);
  }, 60_000);

  test.skipIf(process.platform !== "win32")("a program that holds the download open as the pull ends: the kit is in place and checks at once, and the next pull removes the download", async () => {
    api.kits.set("run_scan01", makeKit("run_scan01", stdFiles()));
    let close: (() => void) | null = null;
    // A scanner opens the download the moment its first bytes land, and holds it past the end of the pull.
    const progress = (done: number) => {
      if (close !== null || done === 0) return;
      const name = readdirSync(heldIn("scan", "run_scan01")).find((n) => n.endsWith(".tar.partial"))!;
      close = holdOpen(join(heldIn("scan", "run_scan01"), name));
    };
    try {
      const t = Date.now();
      const k = await pullKit({ session, id: "run_scan01", dir: out("scan"), keys, progress, heldMs: 10_000 });
      // The kit is in place: a download still held is left for the next pull, never waited on.
      expect(Date.now() - t).toBeLessThan(5_000);
      expect(close).not.toBeNull();
      expect([k.already, k.files]).toEqual([false, 5]);
      expect((await openKit(k.kit_dir, keys)).files).toBe(5);
    } finally {
      (close as (() => void) | null)?.();
    }
    expect((await pullKit({ session, id: "run_scan01", dir: out("scan"), keys })).already).toBe(true);
    expect(readdirSync(out("scan"))).toEqual(["kit-kit_run_scan01"]);
  }, 60_000);

  test.skipIf(process.platform !== "win32")("a kit that changed, with a terminal open in its folder: kit_in_use, the kit stays as it was, and the next pull downloads nothing again", async () => {
    api.kits.set("run_cwd001", makeKit("run_cwd001", stdFiles()));
    const first = await pullKit({ session, id: "run_cwd001", dir: out("cwd"), keys });
    appendFileSync(join(first.kit_dir, "serve.sh"), "x");
    const terminal = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 60000)"], { cwd: join(first.kit_dir, "ops") });
    try {
      await Bun.sleep(200);
      const hits = api.archiveHits;
      const e = await pullKit({ session, id: "run_cwd001", dir: out("cwd"), keys, heldMs: 300 }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect([e.code, EXIT[(e as CliError).exit]]).toEqual(["kit_in_use", 8]);
      expect(e.message).toBe("A program on this machine is using the kit folder, so the kit that changed could not be moved aside.");
      expect(e.hint).toStartWith("The download is kept, so nothing is downloaded again.");
      expect(api.archiveHits - hits).toBe(1);
      expect(readFileSync(join(first.kit_dir, "serve.sh"), "utf8")).toEndWith("x");
      expect(readdirSync(out("cwd")).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    } finally {
      terminal.kill();
      await terminal.exited;
    }
    const hits = api.archiveHits;
    const again = await pullKit({ session, id: "run_cwd001", dir: out("cwd"), keys });
    expect(again.moved_aside).not.toBeNull();
    expect(api.archiveHits).toBe(hits);
    expect((await openKit(again.kit_dir, keys)).files).toBe(5);
  }, 60_000);

  test.skipIf(process.platform !== "win32")("a mend run from inside the kit folder is refused before anything downloads, naming where to run it", async () => {
    api.kits.set("run_cwd002", makeKit("run_cwd002", stdFiles()));
    const first = await pullKit({ session, id: "run_cwd002", dir: out("cwd2"), keys });
    appendFileSync(join(first.kit_dir, "serve.sh"), "x");
    const was = process.cwd();
    const hits = api.archiveHits;
    let e: unknown = null;
    process.chdir(join(first.kit_dir, "ops"));
    try {
      e = await pullKit({ session, id: "run_cwd002", dir: out("cwd2"), keys }).catch((x) => x);
    } finally {
      process.chdir(was);
    }
    expect(e).toBeInstanceOf(CliError);
    expect([(e as CliError).code, (e as CliError).hint]).toEqual(["kit_in_use", "Nothing was downloaded. Run the same kit pull from another folder, such as the folder above."]);
    expect(api.archiveHits).toBe(hits);
    expect((await pullKit({ session, id: "run_cwd002", dir: out("cwd2"), keys })).moved_aside).not.toBeNull();
  }, 60_000);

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
      // Its sha256 is the signed one, so the same pull would get the same archive: not one to run again now.
      expect(await refused(id, `bad${i}`)).toBe("kit_content_invalid");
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
        const on = downloadEvents(ttyIo(errs, tty), { write: (s) => raw.push(s), columns: () => 80, tty: () => tty }, { env: { TERM: name } });
        for (const done of [0, MB3 / 3, MB3 / 2, MB3]) on(done, MB3);
        on.end();
      });
      expect(errs).toEqual([`${marks({ TERM: name }).going} Downloading the kit, 3.0 MB`]);
      expect(raw).toEqual([]);
      expect(errs.join("")).not.toMatch(/[\u001b\r]/);
    }
  });

  test("a download stopped half way leaves its line as it stands before the error is printed", async () => {
    api.kits.set("run_line01", { ...makeKit("run_line01", stdFiles()), dropAfter: 100_000 });
    const stop = new AbortController();
    const screen: string[] = [], stays: string[] = [];
    const e = await withTerm("xterm", async () => {
      const line = downloadEvents(ttyIo(stays, true), { write: (s) => screen.push(s), columns: () => 120, tty: () => true }, { env: {} });
      const progress = Object.assign((done: number, total: number) => {
        line(done, total);
        stop.abort();
      }, { end: line.end });
      return pullKit({ session, id: "run_line01", dir: out("line"), keys, signal: stop.signal, progress, idleMs: 300 }).catch((x) => x);
    });
    expect((e as CliError).code).toBe("kit_pull_stopped");
    // The moving line is erased, and its words stay on a line of their own: the error that follows starts below it.
    expect(screen.length).toBeGreaterThanOrEqual(2);
    expect(screen[0]).toMatch(/Downloading the kit  \d+%  /);
    expect(screen.at(-1)).toBe("\r\u001b[2K");
    expect(stays).toEqual([expect.stringMatching(new RegExp(`^${marks({}).going.replace("+", "\\+")} Downloading the kit  \\d+%  .* of .*B$`))]);
    expect(screen.join("")).not.toContain("\u001b[1A");
  });
});

/** A pull that refuses, with its error as thrown. */
async function pullError(id: string, where: string): Promise<CliError> {
  try {
    await pullKit({ session, id, dir: out(where), keys, post: true });
  } catch (e) {
    if (e instanceof CliError) return e;
    throw e;
  }
  throw new Error("pulled");
}

describe("a refused kit is told to RightNow only with --post", () => {
  const tampered = (id: string) => {
    const k = makeKit(id, stdFiles());
    api.kits.set(id, { ...k, manifest: k.manifest.replace('"gpu_count":1', '"gpu_count":2') });
  };
  const reportsOf = (id: string) => api.reports.filter((r) => r.id === id);

  test("without it nothing is sent, whatever the kit is refused for, and the refusal says so", async () => {
    tampered("run_rep020");
    api.kits.set("run_rep021", makeKit("run_rep021", stdFiles(), { keyId: "rn-kit-9" }));
    api.kits.set("run_rep022", makeKit("run_rep022", stdFiles(), { archiveSha: "0".repeat(64) }));
    for (const [id, code] of [["run_rep020", "kit_signature_bad"], ["run_rep021", "kit_key_unknown"], ["run_rep022", "kit_archive_invalid"]] as const) {
      const e = await pullKit({ session, id, dir: out(id), keys }).then(() => { throw Error("pulled"); }, (x: CliError) => x);
      expect(e).toMatchObject({ code, data: { reported: false } });
      expect(e.message).toEndWith(`Report code ${code} stayed on this machine.`);
      expect(reportsOf(id)).toEqual([]);
    }
  });

  test("one report with exactly its code and the bearer, and the refusal stays as it was", async () => {
    tampered("run_rep001");
    const e = await pullError("run_rep001", "rep1");
    expect(reportsOf("run_rep001")).toEqual([{ id: "run_rep001", body: '{"code":"kit_signature_bad"}', auth: true }]);
    expect(e.code).toBe("kit_signature_bad");
    expect(e.exit).toBe("refused");
    expect(e.data).toEqual({ reported: true });
    // The hint says rightnow told RightNow only because RightNow took the report, before the support page, last.
    expect(e.hint).toBe("Nothing of the kit was used. Pull the kit again later. rightnow told RightNow about it by itself. To write to RightNow about it: https://www.rightnowai.co/dashboard/support?run=run_rep001");
    // The same refusal when RightNow refuses the report: `reported` differs, and the hint claims no report.
    api.reportAnswers.push(422);
    tampered("run_rep002");
    const again = await pullError("run_rep002", "rep2");
    expect([again.code, again.exit, again.message]).toEqual([e.code, e.exit, e.message]);
    expect(again.hint).toBe("Nothing of the kit was used. Pull the kit again later. To write to RightNow about it: https://www.rightnowai.co/dashboard/support?run=run_rep002");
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

  test("cancelling before a failure report prevents session lookup and a later send", async () => {
    const controller = new AbortController();
    let reads = 0;
    const open = async () => {
      reads++;
      controller.abort();
      return session;
    };
    for (const id of ["run_cancel_open", "run_cancel_before"]) {
      expect(await sendReport(open, id, "kit_verify_failed", { signal: controller.signal })).toBe(false);
      expect(reportsOf(id)).toEqual([]);
      expect(reads).toBe(1);
    }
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
    expect(await reportPullRefusal(e, session, "run_rep014", true)).toBe(e);
    // Any other write or read this machine refused keeps the kit's code, marked local_write, and is not reported either.
    const local = new CliError("kit_archive_invalid", "The kit archive is not valid: a file could not be written.", "refused", undefined, { data: { local_write: true } });
    expect(await reportPullRefusal(local, session, "run_rep014", true)).toBe(local);
    // A kit that only names something later than this CLI is no broken kit, so RightNow is not told that it is one.
    const later = new CliError("kit_manifest_invalid", "This kit says something that this version of rightnow does not know yet (manifest).", "refused", undefined, { data: { newer: true } });
    expect(await reportPullRefusal(later, session, "run_rep014", true)).toBe(later);
    expect(api.reports.length).toBe(before);
    // Once the server has a word that is true for it, that word goes, and only by the person's own --post.
    try {
      Object.assign(NEWER_REPORT, { open: true });
      expect(await reportPullRefusal(later, session, "run_rep017", false)).toBe(later);
      expect(api.reports.length).toBe(before);
      await reportPullRefusal(later, session, "run_rep017", true);
      expect(reportsOf("run_rep017").map((r) => r.body)).toEqual(['{"code":"kit_newer_than_cli"}']);
    } finally { Object.assign(NEWER_REPORT, { open: false }); }
    // The same code for a fault of the archive itself is reported.
    const own = await reportPullRefusal(new CliError("kit_archive_invalid", "The kit archive is not valid: it ends early.", "refused"), session, "run_rep014", true);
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

describe("--gpu read against the signed list's GPU name", () => {
  test("a complete kind can be joined or split, with board and memory details", () => {
    expect(gpuNamed("NVIDIA GeForce RTX 4090", "rtx4090")).toBe(true);
    expect(gpuNamed("Newmaker FX90", "fx_90")).toBe(true);
    expect(gpuNamed("GeForcy FX 90 GPU", "fx_90")).toBe(true);
    expect(gpuNamed("Z7-SXM9-40GB-HBM9", "z7_40gb")).toBe(true);
    expect(gpuNamed("RTX 6000 Ada Generation", "rtx_6000_ada")).toBe(true);
    expect(gpuNamed("Newmaker FX Pro 70", "fxpro70")).toBe(true);
    expect(gpuNamed("Newmaker Sample 9 SXM-80GB", "sample-9")).toBe(true);
    expect(gpuNamed("NVIDIA B200", "b200")).toBe(true);
    expect(gpuNamed("NVIDIA H100 80GB HBM3", "h100")).toBe(true);
    expect(gpuNamed("NVIDIA A100-SXM4-80GB", "a100-80gb")).toBe(true);
    expect(gpuNamed("NVIDIA RTX PRO 6000 Blackwell Server Edition", "rtx-pro-6000")).toBe(true);
    expect(gpuNamed("AMD Instinct MI355X", "mi355x")).toBe(true);
  });
  test("a kind that is only part of a word, or a part the name lacks, never matches", () => {
    // Every board name that the older rule took is taken as before: a form, an edition or a place says nothing against the kind.
    for (const [name, kind] of [["GeForcy FX 90 Laptop GPU", "fx-90-laptop"], ["Newmaker FX 2060 with Max-Q Design", "fx-2060-max-q"], ["Newmaker Tesla V9-SXM2-16GB-LS", "v9"], ["Newmaker A9-PCIE-40GB", "a9-40gb-pcie"]] as const)
      expect(gpuNamed(name, kind), kind).toBe(true);
    for (const kind of ["fx9", "xfx90", "fx900"]) expect(gpuNamed("Newmaker FX 90", kind), kind).toBe(false);
    expect(gpuNamed("NVIDIA B200", "b20")).toBe(false);
    expect(gpuNamed("NVIDIA GB200", "b200")).toBe(false);
    expect(gpuNamed("NVIDIA H200", "h20")).toBe(false);
    expect(gpuNamed("NVIDIA A100 40GB", "a100-80gb")).toBe(false);
    expect(gpuNamed("NVIDIA B200", "")).toBe(false);
  });
});

describe("a kit in place under its own name that a pull mends (its list changed, or its key)", () => {
  /** A second signing key: RightNow's next key, or the one a later CLI pins alone. */
  const next = (() => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    return { id: "rn-kit-b", raw: publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("base64"), privateKey };
  })();
  const signedNext = (k: KitFixture): KitFixture => ({ ...k, key_id: next.id, signature: signKit(k.manifest, next.id, next.privateKey) });
  const onlyNext = { [next.id]: next.raw };
  const both = { ...keys, ...onlyNext };
  const listIn = (kitDir: string) => join(kitDir, MANIFEST_FILE);

  test("a hidden signed list an editor changed, or one deleted: kit check says pull again, and that pull mends it", async () => {
    for (const [i, spoil] of ([(p: string) => appendFileSync(p, "\n"), (p: string) => rmSync(p)] as const).entries()) {
      const id = `run_lst00${i}`;
      api.kits.set(id, makeKit(id, stdFiles()));
      const first = await pullKit({ session, id, dir: out(`lst${i}`), keys });
      spoil(listIn(first.kit_dir));
      expect(await openKit(first.kit_dir, keys).then(() => "ok", (e) => e.code)).toBe(i === 0 ? "kit_signature_bad" : "kit_not_found");
      const again = await pullKit({ session, id, dir: out(`lst${i}`), keys });
      expect(again.already).toBe(false);
      expect(again.moved_aside).not.toBeNull();
      expect((await openKit(again.kit_dir, keys)).manifest.run_id).toBe(id);
      expect((await pullKit({ session, id, dir: out(`lst${i}`), keys })).already).toBe(true);
    }
  });

  test("RightNow signs the list of the same kit again: the kit in place is pulled again under it, and the one before kept aside", async () => {
    api.kits.set("run_lst010", makeKit("run_lst010", stdFiles()));
    const first = await pullKit({ session, id: "run_lst010", dir: out("lst10"), keys });
    const before = readFileSync(listIn(first.kit_dir), "utf8");
    api.kits.set("run_lst010", makeKit("run_lst010", stdFiles(), { purchaseId: "pur_lst010" }));
    const again = await pullKit({ session, id: "run_lst010", dir: out("lst10"), keys });
    expect([again.already, again.kit_dir]).toEqual([false, first.kit_dir]);
    expect(readFileSync(listIn(again.kit_dir), "utf8")).toBe((api.kits.get("run_lst010") as KitFixture).manifest);
    expect(readFileSync(listIn(again.moved_aside!), "utf8")).toBe(before);
  });

  test("a signed replacement cannot change a kit's files in place under its existing ID", async () => {
    const id = "run_same_id";
    const original = makeKit(id, stdFiles());
    api.kits.set(id, original);
    const dir = out("same-id");
    const installed = await pullKit({ session, id, dir, keys });
    const before = readFileSync(listIn(installed.kit_dir), "utf8");
    const hits = api.archiveHits;
    const reports = api.reports.length;
    for (const variant of ["contents", "path", "mode", "added", "missing", "bytes"]) {
      const files = stdFiles();
      const serve = files.find(f => f.path === "serve.sh")!;
      if (variant === "contents") serve.data = Buffer.from(serve.data.toString().replace("serve", "other"));
      if (variant === "path") files.at(-1)!.path = "renamed.bin";
      if (variant === "mode") serve.executable = false;
      if (variant === "added") files.push({ path: "new.dat", data: Buffer.alloc(1) });
      if (variant === "missing") files.pop();
      if (variant === "bytes") files.at(-1)!.data = Buffer.alloc(9, 7);
      // Compare the file descriptions independently of the archive digest.
      api.kits.set(id, makeKit(id, files, { purchaseId: "pur_adjust", ...(variant !== "bytes" && { archive: original.archive }) }));
      const e = await pullKit({ session, id, dir, keys }).then(() => null, (e: CliError) => e);
      expect(e).toMatchObject({ code: "exists", exit: "refused" });
      expect(e?.hint).toContain("--dir");
      expect(e?.hint).not.toContain("--force");
      expect(e?.next).toBeUndefined();
      expect(api.archiveHits).toBe(hits);
      expect(api.reports.length).toBe(reports);
      expect(readdirSync(dir)).toEqual(["kit-" + installed.kit_id]);
      expect(readFileSync(listIn(installed.kit_dir), "utf8")).toBe(before);
      expect((await openKit(installed.kit_dir, keys)).manifest.kit_id).toBe(installed.kit_id);
    }
    const cmd = kitPullCommand({ keys, session: async () => session });
    const tool = await callTool(cmd, { id, dir, refresh: true, "no-send": true });
    expect(tool).toMatchObject({ isError: true, structuredContent: { error: {
      code: "exists", exit: 3, retry_safe: false, hint: expect.stringMatching(/\bdir\b/),
    } } });
    expect(tool).not.toHaveProperty("structuredContent.next");
    const output: string[] = [];
    const human = { out: (s: string) => output.push(s), err: (s: string) => output.push(s), json: false };
    const args = parse(["kit", "pull", id, "--dir", dir, "--refresh", "--no-send"], new Set(cmd.booleans));
    const status = await cmd.run(args, human).then(() => 0, e => emitError(human, "kit pull", e));
    expect(status).toBe(3);
    expect(output.join(" ")).toContain("--dir");
    expect(output.join(" ")).not.toContain("--force");
    expect(api.archiveHits).toBe(hits);
    expect(api.reports.length).toBe(reports);
    const copy = await pullKit({ session, id, dir: out("deliberate-copy"), keys });
    expect(copy.kit_dir).not.toBe(installed.kit_dir);
    expect(copy.kit_id).toBe(installed.kit_id);
    expect(api.archiveHits).toBe(hits + 1);
    expect(readFileSync(listIn(installed.kit_dir), "utf8")).toBe(before);
  });

  test("a folder under this kit's name that holds another run's kit, whose own list verifies, is never touched", async () => {
    api.kits.set("run_lsta01", makeKit("run_lsta01", stdFiles()));
    api.kits.set("run_lstb01", makeKit("run_lstb01", stdFiles()));
    const a = await pullKit({ session, id: "run_lsta01", dir: out("lst20"), keys });
    renameSync(a.kit_dir, join(out("lst20"), "kit-kit_run_lstb01"));
    const hits = api.archiveHits;
    const e = await pullKit({ session, id: "run_lstb01", dir: out("lst20"), keys }).catch((x) => x);
    expect([e.code, e.exit]).toEqual(["exists", "refused"]);
    expect(api.archiveHits).toBe(hits);
    expect(readdirSync(out("lst20"))).toEqual(["kit-kit_run_lstb01"]);
  });

  test("a kit pulled under a key this CLI no longer pins: kit check says pull again, and that pull takes RightNow's new signature with nothing downloaded or moved aside", async () => {
    const id = "run_key010";
    api.kits.set(id, makeKit(id, stdFiles()));
    const first = await pullKit({ session, id, dir: out("key10"), keys });
    api.kits.set(id, signedNext(api.kits.get(id) as KitFixture));
    const e = await openKit(first.kit_dir, onlyNext).catch((x) => x);
    expect(e.code).toBe("kit_key_unknown");
    expect(e.hint.split("\n")).toContain("rightnow kit pull RUN_ID --dir KIT_HOME --no-send --json");
    const hits = api.archiveHits;
    const again = await pullKit({ session, id, dir: out("key10"), keys: onlyNext });
    expect([again.already, again.moved_aside]).toEqual([true, null]);
    expect(api.archiveHits).toBe(hits);
    expect(JSON.parse(readFileSync(join(first.kit_dir, ".rightnow-signature.json"), "utf8")).key_id).toBe(next.id);
    expect((await openKit(first.kit_dir, onlyNext)).manifest.run_id).toBe(id);
    expect(readdirSync(out("key10"))).toEqual([`kit-kit_${id}`]);
  });

  test("while both keys are pinned, a pull that finds the kit in place keeps the signature RightNow sends now, so a later CLI that pins only the new key opens it", async () => {
    const id = "run_key011";
    api.kits.set(id, makeKit(id, stdFiles()));
    const first = await pullKit({ session, id, dir: out("key11"), keys: both });
    api.kits.set(id, signedNext(api.kits.get(id) as KitFixture));
    const hits = api.archiveHits;
    expect((await pullKit({ session, id, dir: out("key11"), keys: both })).already).toBe(true);
    expect(api.archiveHits).toBe(hits);
    expect((await openKit(first.kit_dir, onlyNext)).manifest.run_id).toBe(id);
    expect(readdirSync(out("key11"))).toEqual([`kit-kit_${id}`]);
  });
});

describe("names a signed list may hold: each one a pull can write back as the one file it names", () => {
  const listWith = (paths: string[]) => ({
    schema: "rightnow-kit-manifest.v1", run_id: "run_nam001", kit_id: "kit_run_nam001", created_utc: "2026-12-03T22:00:00Z",
    order: { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" },
    archive: { format: "tar", sha256: "a".repeat(64), bytes: 1000 },
    files: paths.map((path) => ({ path, sha256: "b".repeat(64), bytes: 1, executable: false })),
  });
  const check = (paths: string[]) => {
    try {
      checkManifest(listWith(paths));
      return "ok";
    } catch (e) {
      return (e as CliError).code;
    }
  };

  test("a part ending in a dot, a device name, the CLI's own names in any case, an empty part, a final slash, and a file that is also a folder are refused", () => {
    for (const bad of [["a."], ["a./b"], ["nul"], ["AUX.py"], ["sub/com1.txt"], ["lpt9"], [".Rightnow-manifest.json"], [".RIGHTNOW-lock/x"], ["a//b.bin"], ["notes/"], ["ops", "ops/x"], ["OPS", "ops/x"], ["a/b", "a/b/c/d"]]) {
      expect([bad, check(bad)]).toEqual([bad, "kit_manifest_invalid"]);
    }
  });

  test("kit filenames keep the same device-name boundary across operating systems", () => {
    for (const stem of ["com", "lpt"]) {
      for (const index of [0, 1, 9]) {
        expect(check([`${stem}${index}.bin`])).toBe("kit_manifest_invalid");
        expect(check([`ops/${stem.toUpperCase()}${index}/file.bin`])).toBe("kit_manifest_invalid");
      }
      for (const suffix of ["0x", "10", "_0"]) expect(check([stem + suffix + ".bin"])).toBe("ok");
    }
    expect(check([".RIGHTNOW-cache/data"])).toBe("kit_manifest_invalid");
    expect(check(["ops/.rightnow-cache/data"])).toBe("ok");
  });

  test("ordinary names stay: dots inside a name, a hidden file, a device name inside a longer word, and .rightnow- below the top", () => {
    for (const good of [["console.log"], ["ops/op_0001.cubin"], [".hidden/x"], ["a.b/c"], ["nul_x"], ["auxiliary.py"], ["sub/.rightnow-notes"], ["ops/a", "ops/b/c"]]) {
      expect([good, check(good)]).toEqual([good, "ok"]);
    }
  });

  test("such a list is refused before anything is downloaded, and RightNow is told", async () => {
    const files = [...stdFiles(), { path: "a/b.bin", data: Buffer.from("x") }, { path: "a//b.bin", data: Buffer.from("x") }];
    api.kits.set("run_nam002", makeKit("run_nam002", files));
    const hits = api.archiveHits;
    const e = await pullKit({ session, id: "run_nam002", dir: out("nam2"), keys, post: true }).catch((x) => x);
    expect(e.code).toBe("kit_manifest_invalid");
    expect(e.data?.reported).toBe(true);
    expect(api.archiveHits).toBe(hits);
    expect(api.reports.filter((r) => r.id === "run_nam002").map((r) => r.body)).toEqual(['{"code":"kit_manifest_invalid"}']);
  });

  test("an unpack that cannot write a listed name back is the kit's fault, reported, never this machine's", async () => {
    // A list no pull takes today, given to unpack directly: the second name lands on the first file.
    const a = Buffer.from("x");
    const m = { ...listWith([]), files: [{ path: "a/b.bin", sha256: createHash("sha256").update(a).digest("hex"), bytes: 1, executable: false }, { path: "a//b.bin", sha256: createHash("sha256").update(a).digest("hex"), bytes: 1, executable: false }] } as unknown as Manifest;
    mkdirSync(out("nam3"), { recursive: true });
    const tar = join(out("nam3"), "kit.tar");
    writeFileSync(tar, tarOf([tarEntry("a/b.bin", a), tarEntry("a//b.bin", a)]));
    let e: unknown = null;
    try {
      unpack(tar, join(out("nam3"), "kit"), m);
    } catch (x) {
      e = x;
    }
    expect(e).toBeInstanceOf(CliError);
    expect([(e as CliError).code, (e as CliError).data?.local_write]).toEqual(["kit_archive_invalid", undefined]);
    const told = await reportPullRefusal(e, session, "run_nam003", true);
    expect((told as CliError).data?.reported).toBe(true);
  });

  test("an unpack this machine refuses for another reason (a file another program holds, a path too long) is not the kit's fault and is not reported", async () => {
    const k = makeKit("run_nam004", stdFiles());
    mkdirSync(out("nam4"), { recursive: true });
    const tar = join(out("nam4"), "kit.tar");
    writeFileSync(tar, k.archive);
    const refusedWith = (code: string): unknown => {
      const write = () => {
        throw Object.assign(new Error(`${code}: refused, write`), { code, syscall: "write" });
      };
      try {
        unpack(tar, join(out("nam4"), code.toLowerCase()), JSON.parse(k.manifest) as Manifest, undefined, write);
      } catch (x) {
        return x;
      }
      return null;
    };
    const before = api.reports.length;
    const busy = refusedWith("EBUSY");
    expect(busy).toBeInstanceOf(CliError);
    expect([(busy as CliError).code, (busy as CliError).data?.local_write]).toEqual(["kit_archive_invalid", true]);
    expect(await reportPullRefusal(busy, session, "run_nam004", true)).toBe(busy);
    // A path that this disk cannot hold is a refused write like a full disk, and it says what helps.
    const long = refusedWith("ENAMETOOLONG"), said = describeUnexpected(long);
    expect(long).not.toBeInstanceOf(CliError);
    expect([said.code, said.message, said.hint]).toEqual(["local_write", "A file's path is too long for this disk.", "Choose a shorter folder (--dir for a kit, --out for a file), then run the same command again."]);
    expect(await reportPullRefusal(long, session, "run_nam004", true)).toBe(long);
    expect(api.reports.length).toBe(before);
    // A name the file system cannot hold as the signed list names it (EINVAL, as EEXIST above) stays the kit's fault.
    const inval = refusedWith("EINVAL");
    expect([(inval as CliError).code, (inval as CliError).data?.local_write]).toEqual(["kit_archive_invalid", undefined]);
    expect(((await reportPullRefusal(inval, session, "run_nam004", true)) as CliError).data?.reported).toBe(true);
  });
});

describe("folder entries of a kit archive", () => {
  const files = stdFiles();
  const folder = (name: string) => tarEntry(name, Buffer.alloc(0), "5");

  test("a folder for the kit's own lock, or one the signed list does not name, is refused and leaves nothing", async () => {
    for (const [i, extra] of [".rightnow-lock/", ".rightnow-manifest.json/", "extra/", "ops/inner/"].entries()) {
      const id = `run_fld00${i}`;
      api.kits.set(id, makeKit(id, files, { entries: [...files.map((x) => tarEntry(x.path, x.data)), folder(extra)] }));
      const e = await pullKit({ session, id, dir: out(`fld${i}`), keys, post: true }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      // A fault of the archive RightNow delivered: refused, and with --post RightNow is told.
      expect([extra, e.message, e.data?.reported]).toEqual([extra, "The kit archive is not valid: it holds a folder the signed list does not name.", true]);
      expect(readdirSync(out(`fld${i}`))).toEqual([]);
    }
  });

  test("the folders the listed files sit in may come as entries, the packer's kit/ folder first too, and the kit holds nothing more", async () => {
    const entries = [folder("kit/"), tarEntry("kit/manifest.json", files[0]!.data), folder("kit/ops/"), folder("kit/verify/"), ...files.slice(1).map((x) => tarEntry(`kit/${x.path}`, x.data))];
    api.kits.set("run_fld010", makeKit("run_fld010", files, { entries }));
    const k = await pullKit({ session, id: "run_fld010", dir: out("fld10"), keys });
    expect(readdirSync(k.kit_dir).sort()).toEqual([".rightnow-manifest.json", ".rightnow-signature.json", "manifest.json", "ops", "serve-stock.sh", "serve.sh", "verify"]);
    api.kits.set("run_fld011", makeKit("run_fld011", files, { entries: [folder("ops/"), ...files.map((x) => tarEntry(x.path, x.data))] }));
    expect((await pullKit({ session, id: "run_fld011", dir: out("fld11"), keys })).files).toBe(files.length);
  });
});

describe("a kit home file that does not read", () => {
  test("given the kit folder beside it, it reads as none; given the home, the refusal says to give the kit folder or delete the file", () => {
    const home = out("home-bad");
    const kitDir = join(home, "kit-kit_run_hbad01");
    mkdirSync(kitDir, { recursive: true });
    writeFileSync(join(kitDir, MANIFEST_FILE), "{}");
    // What an unclean stop can leave: the name, with zeros where the text was.
    writeFileSync(join(home, "rightnow-kit.json"), Buffer.alloc(120, 0));
    expect(locate(kitDir)).toEqual({ home, current: kitDir, file: null, homeRun: null });
    const e = (() => {
      try {
        locate(home);
      } catch (x) {
        return x as CliError;
      }
      return null;
    })();
    expect(e?.code).toBe("kit_home_invalid");
    const file = join(home, "rightnow-kit.json");
    expect(e?.hint).toBe(brokenHomeHint(file));
    expect(brokenHomeHint(file, true)).toContain("rightnow update with that kit folder writes the file again");
    expect(brokenHomeHint(file, true)).toContain(`Or delete ${file}.`);
    // Where rightnow update cannot run, the way back is the download.
    expect(brokenHomeHint(file, false)).toStartWith(`Delete ${file}.`);
    expect(brokenHomeHint(file, false)).not.toContain("rightnow update");
    // update writes a whole one in its place.
    writeHome(home, { run_id: "run_hbad01", current: "kit-kit_run_hbad01", previous: null });
    expect(readHome(home)?.current).toBe("kit-kit_run_hbad01");
    expect(readdirSync(home).sort()).toEqual(["kit-kit_run_hbad01", "rightnow-kit.json"]);
  });
});
