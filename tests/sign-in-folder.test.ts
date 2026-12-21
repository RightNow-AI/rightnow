import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { authed, current, toCredentials } from "../src/auth/session.ts";
import { configDir, store, type Credentials, type DevicePending } from "../src/auth/store.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * Where the sign-in lives by default. macOS and Linux keep ~/.config/rightnow. On Windows the CLI keeps a folder of its
 * own, %LOCALAPPDATA%\rightnow-cli: the older default, %APPDATA%\rightnow, is also the old RightNow editor's user-data
 * folder (Windows names ignore case), whose access list the CLI never changes. A sign-in an older version saved there
 * moves once, and nothing else in that folder is touched. Every profile here is a scratch folder under the worktree's
 * tmp/, never the real %APPDATA% or %LOCALAPPDATA%; the API is the local fake.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const WIN = process.platform === "win32";
const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const JSON_HEADERS = { "content-type": "application/json" };
let root = "";
let api: Fake;

beforeAll(() => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "sign-in-folder-"));
  api = fakeApi();
});
afterAll(() => {
  api.stop();
  rmSync(root, { recursive: true, force: true });
});

/** A Windows profile of its own: its Roaming and Local folders, the old default folder and the CLI's own. */
function profile(name: string) {
  const base = join(root, name);
  const env = { APPDATA: join(base, "Roaming"), LOCALAPPDATA: join(base, "Local"), RIGHTNOW_API_URL: api.url, RIGHTNOW_KEYCHAIN: "off" };
  // The editor names its folder RightNow; the older CLI asked for rightnow, the same folder on Windows.
  return { base, env, old: join(env.APPDATA, "RightNow"), cli: join(env.LOCALAPPDATA, "rightnow-cli") };
}

/** The old RightNow editor's user-data folder, as it leaves it behind: settings, logs and caches. */
function editorFolder(old: string): void {
  const files: [string[], string][] = [
    [["User", "settings.json"], '{"editor.fontSize": 14}'],
    [["logs", "20261201", "main.log"], "started"],
    [["CachedData", "abc", "cache.bin"], "cached"],
    [["languagepacks.json"], "{}"],
  ];
  for (const [parts, body] of files) {
    const path = join(old, ...parts);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
}

/** Every entry under a folder with its contents (folders as "dir"). */
function contents(folder: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    const path = join(e.parentPath, e.name);
    out[relative(folder, path)] = e.isDirectory() ? "dir" : readFileSync(path, "utf8");
  }
  return out;
}

/** The owner and access list of a folder and of everything in it, as Windows itself writes them (SDDL). */
function acls(folder: string): string {
  const script =
    "$p = $env:RN_ACLS_OF; $r = @('. ' + (Get-Acl -LiteralPath $p).Sddl); " +
    "Get-ChildItem -LiteralPath $p -Recurse -Force | Sort-Object FullName | ForEach-Object { $r += $_.FullName.Substring($p.Length) + ' ' + (Get-Acl -LiteralPath $_.FullName).Sddl }; " +
    "$r -join [char]10";
  const host = join(SYSTEM32, "WindowsPowerShell", "v1.0");
  // Pass one module path, independent of the spelling used by the parent process.
  const p = childProcess.spawnSync(join(host, "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8", windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot ?? "C:\\Windows", PSModulePath: join(host, "Modules"), RN_ACLS_OF: folder },
  });
  expect(p.status).toBe(0);
  if (!/^\. .*D:/.test(p.stdout)) throw new Error("Windows returned no access list for the test folder.");
  return p.stdout.trim();
}

/** The DACL part of a path's security descriptor. */
const daclOf = (path: string): string => (/D:.*$/m.exec(acls(path).split("\n")[0]!) ?? [""])[0];

function mySid(): string {
  const who = childProcess.spawnSync(join(SYSTEM32, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" }).stdout;
  return (/"(S-1-[0-9-]+)"/.exec(who) ?? [])[1]!;
}

/** A pair the fake issued, its access token at its end: the next call refreshes it first. */
async function issued(): Promise<Credentials> {
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: JSON_HEADERS });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: JSON_HEADERS })).json();
  return { ...toCredentials(api.url, t), expires_utc: "2026-01-01T00:00:00Z" };
}

/** The record 2.6.9 and older saved, tokens in the file. */
const oldRecord = (c: Credentials) => JSON.stringify({ api: c.api, expires_utc: c.expires_utc, workspace: c.workspace, keychain: false, access_token: c.access_token, refresh_token: c.refresh_token }, null, 2) + "\n";

const PENDING = (): DevicePending => ({ api: api.url, device_code: "dc_0123456789abcdef", user_code: "BCDF-GHJK", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 5, expires_utc: "2099-01-01T00:00:00Z" });

/** The CLI as the binary runs it, in this profile, with no RIGHTNOW_CONFIG_DIR. */
async function cli(env: Record<string, string>, args: string[]) {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const all: Record<string, string | undefined> = { ...process.env, HOME: home, USERPROFILE: home, RIGHTNOW_NO_BROWSER: "1", RIGHTNOW_TOKEN: "", ...env };
  delete all.RIGHTNOW_CONFIG_DIR;
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: root, env: all, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out, err, doc: JSON.parse(out.trim()) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string } } };
}

describe("the sign-in's default folder", () => {
  test.if(!WIN)("a POSIX config folder shared with others keeps its permissions and files", () => {
    const config = join(root, "shared-config");
    const env = { RIGHTNOW_CONFIG_DIR: config, RIGHTNOW_KEYCHAIN: "off" };
    mkdirSync(config);
    writeFileSync(join(config, "project.txt"), "local");
    fs.chmodSync(config, 0o750);
    expect(() => store.prepareSave(env)).toThrow("holds other files");
    expect(fs.statSync(config).mode & 0o777).toBe(0o750);
    expect(readdirSync(config)).toEqual(["project.txt"]);
    expect(readFileSync(join(config, "project.txt"), "utf8")).toBe("local");
    // An already private folder may still contain unrelated files from an earlier installation.
    fs.chmodSync(config, 0o700);
    try {
      store.prepareSave(env);
      expect(readdirSync(config)).toEqual(["project.txt"]);
    } finally {
      store.endPrepared();
    }
  });

  test.if(!WIN)("a POSIX config folder with just CLI records is made private, never through a link", () => {
    const config = join(root, "old-config");
    const link = join(root, "linked-config");
    mkdirSync(config);
    writeFileSync(join(config, "pending-sign-in.json"), "{}");
    fs.chmodSync(config, 0o755);
    fs.symlinkSync(config, link);
    expect(() => store.prepareSave({ RIGHTNOW_CONFIG_DIR: link })).toThrow("not a plain directory");
    expect(fs.statSync(config).mode & 0o777).toBe(0o755);
    try {
      store.prepareSave({ RIGHTNOW_CONFIG_DIR: config });
      expect(fs.statSync(config).mode & 0o777).toBe(0o700);
    } finally {
      store.endPrepared();
    }
  });

  test.if(!WIN)("an empty or relative XDG config path falls back to the home folder", () => {
    const fallback = join(homedir(), ".config", "rightnow");
    for (const value of ["", "conf", ".", "../config", "~/.config", "/%HOME%/config"]) {
      expect(configDir({ XDG_CONFIG_HOME: value }), value).toBe(fallback);
    }
    expect(configDir({ XDG_CONFIG_HOME: "/custom/settings" })).toBe(join("/custom/settings", "rightnow"));
    expect(() => configDir({ RIGHTNOW_CONFIG_DIR: "relative", XDG_CONFIG_HOME: "/custom" })).toThrow("RIGHTNOW_CONFIG_DIR is not a full path");
  });

  test("macOS and Linux keep ~/.config/rightnow; Windows keeps a folder only the CLI uses", () => {
    if (WIN) {
      expect(configDir({ LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", APPDATA: "C:\\Users\\u\\AppData\\Roaming" })).toBe("C:\\Users\\u\\AppData\\Local\\rightnow-cli");
      // A variable left as typed, or empty, is never a folder: the profile's own Local folder is.
      for (const v of ["%LOCALAPPDATA%", "", "AppData\\Local"]) expect(configDir({ LOCALAPPDATA: v }), v).toBe(join(homedir(), "AppData", "Local", "rightnow-cli"));
    } else {
      expect(configDir({ XDG_CONFIG_HOME: "/home/u/.config", APPDATA: "/home/u/appdata" })).toBe("/home/u/.config/rightnow");
      expect(configDir({})).toBe(join(homedir(), ".config", "rightnow"));
    }
    expect(configDir({ RIGHTNOW_CONFIG_DIR: WIN ? "C:\\cfg" : "/cfg", LOCALAPPDATA: "C:\\x" })).toBe(WIN ? "C:\\cfg" : "/cfg");
  });

  test.if(WIN)("on Windows login saves beside the old editor's folder, which keeps its files and its access list", async () => {
    const p = profile("login");
    editorFolder(p.old);
    const before = { files: contents(p.old), acls: acls(p.old) };

    const started = await cli(p.env, ["login", "--json"]);
    expect(started.code).toBe(0);
    expect(started.doc.data).toMatchObject({ state: "pending", method: "device" });
    api.approve();
    const done = await cli(p.env, ["login", "--json"]);
    expect(done.code).toBe(0);
    expect(done.doc.data).toMatchObject({ state: "signed_in" });
    expect(readdirSync(p.cli)).toEqual(["credentials.json"]);
    expect((await cli(p.env, ["whoami", "--json"])).doc.ok).toBe(true);

    // The CLI's folder is this user's alone.
    expect(daclOf(p.cli)).toMatch(new RegExp(`^D:PA?I?\\(A;OICI;FA;;;${mySid()}\\)$`));
    // Nothing in the editor's folder changed: no file, no owner, no access list.
    expect(contents(p.old)).toEqual(before.files);
    expect(acls(p.old)).toBe(before.acls);
  }, 60_000);

  test.if(WIN)("on Windows an older version's sign-in in the old folder moves once, refreshes in the CLI's folder, and the editor's files stay", async () => {
    const p = profile("refresh");
    editorFolder(p.old);
    const before = { files: contents(p.old), acls: acls(p.old) };
    const creds = await issued();
    writeFileSync(join(p.old, "credentials.json"), oldRecord(creds));
    const refreshes = api.refreshes;

    const me = await authed(await current(p.env), { method: "GET", path: "/me" });
    expect(me.status).toBe(200);
    expect(api.refreshes).toBe(refreshes + 1);
    // The rotated pair is saved in the CLI's folder, and the old folder holds no record any more.
    expect(readdirSync(p.cli)).toEqual(["credentials.json"]);
    const saved = await store.read(p.env, null);
    expect(saved?.refresh_token).toBeString();
    expect(saved?.refresh_token).not.toBe(creds.refresh_token);
    expect(existsSync(join(p.old, "credentials.json"))).toBe(false);
    expect(contents(p.old)).toEqual(before.files);
    expect(acls(p.old)).toBe(before.acls);

    // Once moved, a record put in the old folder again is never read.
    writeFileSync(join(p.old, "credentials.json"), oldRecord(creds));
    expect((await store.read(p.env, null))?.refresh_token).toBe(saved!.refresh_token);
    expect(readFileSync(join(p.old, "credentials.json"), "utf8")).toBe(oldRecord(creds));
  }, 60_000);

  test.if(WIN)("on Windows both records move, each saved private to this user, and a keychain record still finds its entry", async () => {
    const p = profile("both");
    editorFolder(p.old);
    const creds = await issued();
    // 2.6.9 with a keychain: the file names the address, the tokens sit in the entry named by that address.
    writeFileSync(join(p.old, "credentials.json"), JSON.stringify({ api: creds.api, expires_utc: creds.expires_utc, workspace: creds.workspace, keychain: true }));
    writeFileSync(join(p.old, "pending-sign-in.json"), JSON.stringify(PENDING()));
    const held = new Map([[creds.api, JSON.stringify({ access_token: creds.access_token, refresh_token: creds.refresh_token })]]);
    const vault = { get: async (n: string) => held.get(n) ?? null, set: async (n: string, v: string) => void held.set(n, v), delete: async (n: string) => held.delete(n) };

    // The moved record still finds its entry: an older CLI's, read only to be proved (session.ts settleLegacy, O4).
    expect(await store.readLegacy(p.env, vault)).toEqual(creds);
    expect(await store.read(p.env, vault)).toBeNull();
    expect(store.readPending(p.env)).toEqual(PENDING());
    expect(readdirSync(p.cli).sort()).toEqual(["credentials.json", "pending-sign-in.json"]);
    expect(readdirSync(p.old).sort()).toEqual(["CachedData", "User", "languagepacks.json", "logs"]);
    // Each moved record lets in this user alone, through the CLI's private folder: never the old folder's list.
    const sid = mySid();
    for (const name of ["credentials.json", "pending-sign-in.json"]) expect(daclOf(join(p.cli, name)), name).toMatch(new RegExp(`^D:A?I?\\(A;ID;FA;;;${sid}\\)$`));
  }, 60_000);

  test.if(WIN)("on Windows a record already in the CLI's folder is never replaced, and the old ones stay where they are", async () => {
    const p = profile("kept");
    const mine = { ...PENDING(), user_code: "WXYZ-WXYZ" };
    store.writePending(mine, p.env);
    const creds = await issued();
    mkdirSync(p.old, { recursive: true });
    writeFileSync(join(p.old, "credentials.json"), oldRecord(creds));
    writeFileSync(join(p.old, "pending-sign-in.json"), JSON.stringify(PENDING()));

    expect(await store.read(p.env, null)).toBeNull();
    expect(store.readPending(p.env)).toEqual(mine);
    expect(readdirSync(p.cli)).toEqual(["pending-sign-in.json"]);
    expect(readFileSync(join(p.old, "credentials.json"), "utf8")).toBe(oldRecord(creds));
    expect(readdirSync(p.old).sort()).toEqual(["credentials.json", "pending-sign-in.json"]);
  });

  test.if(WIN)("on Windows RIGHTNOW_CONFIG_DIR wins: the old folder's records are never read or moved", async () => {
    const p = profile("named");
    const creds = await issued();
    mkdirSync(p.old, { recursive: true });
    writeFileSync(join(p.old, "credentials.json"), oldRecord(creds));
    const env = { ...p.env, RIGHTNOW_CONFIG_DIR: join(p.base, "named") };

    expect(await store.read(env, null)).toBeNull();
    store.writePending(PENDING(), env);
    expect(readdirSync(join(p.base, "named"))).toEqual(["pending-sign-in.json"]);
    expect(existsSync(p.cli)).toBe(false);
    expect(readFileSync(join(p.old, "credentials.json"), "utf8")).toBe(oldRecord(creds));
  });

  test.if(WIN)("on Windows a record that cannot leave the old folder is never kept in both, and moves on a later read", async () => {
    const p = profile("stuck");
    const creds = await issued();
    mkdirSync(p.old, { recursive: true });
    const from = join(p.old, "credentials.json");
    writeFileSync(from, oldRecord(creds));
    const real = fs.rmSync;
    const stuck = spyOn(fs, "rmSync").mockImplementation(((path: fs.PathLike, opts?: fs.RmOptions) => {
      if (String(path).toLowerCase() === from.toLowerCase()) throw Object.assign(new Error("EBUSY: resource busy or locked, unlink"), { code: "EBUSY", syscall: "unlink" });
      real(path, opts);
    }) as never);
    try {
      expect(await store.read(p.env, null)).toBeNull();
    } finally {
      stuck.mockRestore();
    }
    expect(readdirSync(p.cli)).toEqual([]);
    expect(readFileSync(from, "utf8")).toBe(oldRecord(creds));

    expect((await store.read(p.env, null))?.refresh_token).toBe(creds.refresh_token);
    expect(readdirSync(p.cli)).toEqual(["credentials.json"]);
    expect(existsSync(from)).toBe(false);
  });
});
