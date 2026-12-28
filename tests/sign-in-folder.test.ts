import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { authed, current, signOut, toCredentials } from "../src/auth/session.ts";
import { configDir, ownerOnlyProfilePath, store, type Credentials, type DevicePending } from "../src/auth/store.ts";
import { withProfile } from "../src/profiles/context.ts";
import { listProfiles, loadProfile, privateCollection, saveProfile } from "../src/profiles/store.ts";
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
  for (const mode of [0o755, 0o700]) {
    test.if(!WIN)(`mixed default ${mode.toString(8)} keeps its files and rights while the CLI signs in privately`, async () => {
      const env = { XDG_CONFIG_HOME: join(root, "mixed-" + mode), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_API_URL: api.url };
      const parent = join(env.XDG_CONFIG_HOME, "rightnow");
      editorFolder(parent);
      fs.chmodSync(parent, mode);
      const before = contents(parent);
      const dir = configDir(env);
      expect(dirname(dir)).toBe(parent);
      const start = await cli(env, ["login", "--json", "--wait", "0"]);
      expect(start.doc.data?.state).toBe("pending");
      expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
      expect(fs.statSync(join(dir, "pending-sign-in.json")).mode & 0o777).toBe(0o600);
      api.approve();
      expect((await cli(env, ["login", "--json"])).doc.data?.state).toBe("signed_in");
      expect(fs.statSync(join(dir, "credentials.json")).mode & 0o777).toBe(0o600);
      expect((await cli(env, ["logout", "--json"])).code).toBe(0);
      expect(await store.read(env, null)).toBeNull();
      expect(fs.statSync(parent).mode & 0o777).toBe(mode);
      expect(contents(parent)).toMatchObject(before);
    }, 25_000);
  }

  test.if(!WIN)("move a prior sign-in once, prefer the private copy on conflict, and never revive either after logout", async () => {
    const env = { XDG_CONFIG_HOME: join(root, "prior"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_API_URL: api.url };
    const parent = join(env.XDG_CONFIG_HOME, "rightnow");
    editorFolder(parent);
    const old = join(parent, "credentials.json");
    const first = await issued();
    writeFileSync(old, oldRecord(first), { mode: 0o600 });
    expect((await store.read(env, null))?.refresh_token === first.refresh_token).toBeTrue();
    expect(existsSync(old)).toBeFalse();
    const privatePath = join(configDir(env), "credentials.json");
    expect(existsSync(privatePath)).toBeTrue();
    writeFileSync(old, oldRecord({ ...first, refresh_token: "older" }), { mode: 0o600 });
    expect((await store.read(env, null))?.refresh_token === first.refresh_token).toBeTrue();
    writeFileSync(old, oldRecord(first), { mode: 0o600 });
    await store.clear(env, null, true);
    expect([existsSync(old), existsSync(privatePath)]).toEqual([false, false]);
    expect(await store.read(env, null)).toBeNull();
  });

  test.if(!WIN)("the old keychain entry follows a mixed default folder and logout clears it", async () => {
    const env = { XDG_CONFIG_HOME: join(root, "mixed-vault") };
    const held = new Map<string, string>();
    const vault = { get: async (n: string) => held.get(n) ?? null, set: async (n: string, v: string) => void held.set(n, v), delete: async (n: string) => held.delete(n) };
    const first = await issued();
    const parent = configDir(env);
    await store.write(first, env, vault);
    editorFolder(parent);
    expect((await store.read(env, vault))?.refresh_token === first.refresh_token).toBeTrue();
    expect(existsSync(join(parent, "credentials.json"))).toBeFalse();
    await store.clear(env, vault, true);
    expect(held.size).toBe(0);
    expect(await store.read(env, vault)).toBeNull();
  });

  test.if(!WIN)("unrelated records with familiar names stay untouched in a mixed folder", async () => {
    const env = { XDG_CONFIG_HOME: join(root, "mixed-unrelated") };
    const parent = join(env.XDG_CONFIG_HOME, "rightnow");
    editorFolder(parent);
    const other = join(parent, "credentials.json");
    writeFileSync(other, '{"editor":true}');
    const mode = fs.statSync(other).mode;
    await store.write(await issued(), env, null);
    await store.clear(env, null, true);
    expect(readFileSync(other, "utf8")).toBe('{"editor":true}');
    expect(fs.statSync(other).mode).toBe(mode);
  });

  test.if(!WIN)("a writable mixed parent or a link in place of the private folder is refused", () => {
    const env = { XDG_CONFIG_HOME: join(root, "unsafe") };
    const parent = join(env.XDG_CONFIG_HOME, "rightnow");
    editorFolder(parent);
    const child = configDir(env);
    fs.chmodSync(parent, 0o777);
    expect(() => store.writePending(PENDING(), env)).toThrow();
    fs.chmodSync(parent, 0o755);
    fs.symlinkSync(join(parent, "User"), child);
    expect(() => store.writePending(PENDING(), env)).toThrow();
    expect(readdirSync(join(parent, "User"))).toEqual(["settings.json"]);
  });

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

  test.if(!WIN)("a POSIX config folder with just CLI records is made private, also behind this user's own link", () => {
    for (const linked of [false, true]) {
      const config = join(root, "old-config-" + linked);
      const env = { RIGHTNOW_CONFIG_DIR: linked ? join(root, "linked-config") : config };
      mkdirSync(config);
      writeFileSync(join(config, "pending-sign-in.json"), "{}");
      fs.chmodSync(config, 0o755);
      if (linked) {
        fs.symlinkSync(config, env.RIGHTNOW_CONFIG_DIR);
        // Where others can write nothing is changed through a link.
        fs.chmodSync(config, 0o775);
        expect(() => store.prepareSave(env)).toThrow("Other users of this computer can change");
        expect(fs.statSync(config).mode & 0o777).toBe(0o775);
        fs.chmodSync(config, 0o755);
      }
      try {
        store.prepareSave(env);
        expect(fs.statSync(config).mode & 0o777).toBe(0o700);
      } finally {
        store.endPrepared();
      }
    }
  });

  test.if(!WIN)("behind a link a folder with other files keeps its permissions and files too", () => {
    const config = join(root, "shared-behind-link");
    const env = { RIGHTNOW_CONFIG_DIR: join(root, "link-to-shared") };
    mkdirSync(config);
    writeFileSync(join(config, "project.txt"), "local");
    fs.chmodSync(config, 0o755);
    fs.symlinkSync(config, env.RIGHTNOW_CONFIG_DIR);
    expect(() => store.prepareSave(env)).toThrow("holds other files");
    expect(fs.statSync(config).mode & 0o777).toBe(0o755);
    expect(readdirSync(config)).toEqual(["project.txt"]);
  });

  test.if(!WIN)("where nothing can be made beside the sign-in's folder, prepare keeps its place in it", () => {
    const parent = join(root, "closed-parent"), config = join(parent, "mine");
    const env = { RIGHTNOW_CONFIG_DIR: config };
    mkdirSync(config, { recursive: true, mode: 0o700 });
    // A file in its way does the same as a parent that this user may not write to, also where the tests run as root.
    writeFileSync(config + "-prepare", "of somebody else");
    expect(store.preparationsDir(env)).toBe(join(config, "prepare"));
    expect(fs.statSync(join(config, "prepare")).mode & 0o777).toBe(0o700);
    store.writePending(PENDING(), env);
    expect(store.readPending(env)).toEqual(PENDING());
    expect(readFileSync(config + "-prepare", "utf8")).toBe("of somebody else");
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

  test.if(WIN)("a mixed Local folder keeps its files and access list while the CLI uses its own private child", async () => {
    const p = profile("local-shared");
    editorFolder(p.cli);
    const parent = daclOf(p.cli);
    const before = contents(p.cli);
    const dir = configDir(p.env);
    expect(dirname(dir)).toBe(p.cli);
    store.writePending(PENDING(), p.env);
    expect(store.readPending(p.env)).toEqual(PENDING());
    expect(daclOf(join(dir, "pending-sign-in.json"))).toMatch(new RegExp(`^D:A?I?\\(A;ID;FA;;;${mySid()}\\)$`));
    await store.clear(p.env, null, true);
    expect(daclOf(p.cli)).toBe(parent);
    expect(contents(p.cli)).toMatchObject(before);
  }, 60_000);

  test("another program's credentials.json that stands alone in the default folder is never replaced", async () => {
    const p = profile("same-name");
    const env = WIN ? p.env : { ...p.env, XDG_CONFIG_HOME: join(p.base, "config") };
    const folder = WIN ? p.cli : join(p.base, "config", "rightnow");
    const other = join(folder, "credentials.json");
    mkdirSync(folder, { recursive: true });
    writeFileSync(other, '{"token":"of the other program"}');
    expect(await store.read(env, null)).toBeNull();
    const mine = await issued();
    await store.write(mine, env, null);
    expect(dirname(configDir(env))).toBe(folder);
    expect((await store.read(env, null))?.refresh_token === mine.refresh_token).toBeTrue();
    await store.clear(env, null, true);
    expect(await store.read(env, null)).toBeNull();
    expect(readFileSync(other, "utf8")).toBe('{"token":"of the other program"}');
  }, 60_000);

  test("a mixed folder that others may change: a look reads signed out, a save says the one step that ends it", async () => {
    const p = profile("others-write");
    const env = WIN ? p.env : { ...p.env, XDG_CONFIG_HOME: join(p.base, "config") };
    const folder = WIN ? p.cli : join(p.base, "config", "rightnow");
    const everyone = (word: string, right: string[]) => {
      const r = Bun.spawnSync([join(SYSTEM32, "icacls.exe"), folder, word, ...right], { stdout: "ignore", stderr: "ignore", windowsHide: true });
      expect(r.exitCode).toBe(0);
    };
    editorFolder(folder);
    if (!WIN) fs.chmodSync(folder, 0o755);
    // Found right once, and looked at again when its rights change.
    expect(store.readPending(env)).toBeNull();
    if (WIN) everyone("/grant", ["*S-1-1-0:(OI)(CI)M"]); else fs.chmodSync(folder, 0o775);
    const before = contents(folder);
    expect(await store.read(env, null)).toBeNull();
    expect(store.readPending(env)).toBeNull();
    let refused: { code?: string; hint?: string } = {};
    try { store.writePending(PENDING(), env); } catch (e) { refused = e as typeof refused; }
    expect(refused.code).toBe("local_write");
    expect(refused.hint).toContain(WIN ? "Set RIGHTNOW_CONFIG_DIR to the full path of a new folder" : `Run chmod go-w '${folder}', then run the same command again.`);
    expect(contents(folder)).toEqual(before);
    if (WIN) everyone("/remove:g", ["*S-1-1-0"]); else fs.chmodSync(folder, 0o755);
    store.writePending(PENDING(), env);
    expect(store.readPending(env)).toEqual(PENDING());
  }, 60_000);

  test.if(WIN)("a wait in a mixed folder reads its access list once, not at every look", () => {
    const p = profile("many-looks");
    editorFolder(p.cli);
    store.writePending(PENDING(), p.env);
    store.readPending(p.env);
    const programs = spyOn(childProcess, "spawnSync");
    try {
      for (let i = 0; i < 50; i++) expect(store.readPending(p.env)).toEqual(PENDING());
      expect(programs.mock.calls.length).toBe(0);
    } finally {
      programs.mockRestore();
    }
  }, 60_000);

  test.if(WIN)("on Windows login saves beside the old editor's folder, which keeps its files and its access list", async () => {
    const p = profile("login");
    editorFolder(p.old);
    const before = { files: contents(p.old), acls: acls(p.old) };

    const started = await cli(p.env, ["login", "--wait", "0", "--json"]);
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

  test.if(WIN)("on Windows a record already in the CLI's folder wins until logout clears both places", async () => {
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
    // Only an explicit logout clears the dormant copy as well.
    await store.clear(p.env, null, true);
    expect(readdirSync(p.old)).toEqual([]);
    expect(await store.read(p.env, null)).toBeNull();
    expect(store.readPending(p.env)).toBeNull();
  }, 60_000);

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

/** The default folder of this scratch person, on this system: its environment and its place. */
function person(name: string) {
  const p = profile(name);
  const env = WIN ? p.env : { ...p.env, XDG_CONFIG_HOME: join(p.base, "config") };
  const folder = WIN ? p.cli : join(p.base, "config", "rightnow");
  mkdirSync(dirname(folder), { recursive: true });
  return { base: p.base, env, folder };
}
const linkTo = (target: string, at: string) => fs.symlinkSync(target, at, WIN ? "junction" : "dir");
/** Give everybody the right to write in the folder, or take it back. */
function forEverybody(folder: string, on: boolean): void {
  if (!WIN) return fs.chmodSync(folder, on ? 0o777 : 0o700);
  const r = Bun.spawnSync([join(SYSTEM32, "icacls.exe"), folder, ...(on ? ["/grant", "*S-1-1-0:(OI)(CI)M"] : ["/remove:g", "*S-1-1-0"])], { stdout: "ignore", stderr: "ignore", windowsHide: true });
  expect(r.exitCode).toBe(0);
}

test("saved profiles and saved runs stay where they are when another file arrives in the sign-in's folder", () => {
  const { env, folder } = person("profiles-stay");
  const work = { name: "work", workspace: "acme", workspace_id: "123e4567-e89b-42d3-a456-426614174000", environment: null };
  store.writePending(PENDING(), env);
  saveProfile(work, env);
  const before = [listProfiles(env), loadProfile("work", env).context, privateCollection(env, true, "resumes")];
  writeFileSync(join(folder, ".DS_Store"), "of another program");
  expect(configDir(env)).not.toBe(folder);
  expect([listProfiles(env), loadProfile("work", env).context, privateCollection(env, false, "resumes")]).toEqual(before);
  expect(readdirSync(folder).filter(name => name.startsWith("rightnow-"))).toEqual([]);
}, 60_000);

describe("a sign-in's folder that is a link", () => {
  for (const kind of ["default", "named"] as const) {
    test(`${kind}: a private folder of the same user behind it holds the sign-in, and the link stays`, async () => {
      const p = person("link-" + kind), target = join(p.base, "lasting"), link = kind === "default" ? p.folder : join(p.base, "linked");
      const env = kind === "default" ? p.env : { ...p.env, RIGHTNOW_CONFIG_DIR: link };
      // As an earlier version left it: signed in, with the folder moved to another disk since.
      const mine = await issued();
      await store.write(mine, { ...p.env, RIGHTNOW_CONFIG_DIR: target }, null);
      linkTo(target, link);
      expect((await store.read(env, null))?.refresh_token === mine.refresh_token).toBeTrue();
      const next = await issued();
      await store.write(next, env, null);
      store.writePending(PENDING(), env);
      expect((await store.read(env, null))?.refresh_token === next.refresh_token).toBeTrue();
      expect(readdirSync(target).sort()).toEqual(["credentials.json", "pending-sign-in.json"]);
      expect(fs.lstatSync(link).isSymbolicLink()).toBeTrue();
      const release = await store.lockSettle(env, { strict: true });
      release();
      expect(await signOut(env, null)).not.toBeNull();
      expect(readdirSync(target)).toEqual([]);
      expect(await store.read(env, null)).toBeNull();
      expect(fs.lstatSync(link).isSymbolicLink()).toBeTrue();
    }, 60_000);

    test(`${kind}: nothing is saved where others can write, and signing out still works`, async () => {
      const p = person("link-open-" + kind), target = join(p.base, "lasting"), link = kind === "default" ? p.folder : join(p.base, "linked");
      const env = kind === "default" ? p.env : { ...p.env, RIGHTNOW_CONFIG_DIR: link };
      await store.write(await issued(), { ...p.env, RIGHTNOW_CONFIG_DIR: target }, null);
      linkTo(target, link);
      forEverybody(target, true);
      const before = contents(target);
      let refused: { code?: string; message?: string; hint?: string } = {};
      try { store.writePending(PENDING(), env); } catch (e) { refused = e as typeof refused; }
      expect(refused).toMatchObject({ code: "local_write", message: "Other users of this computer can change the sign-in's folder, so the CLI did not use it." });
      expect(refused.hint).toContain(WIN ? "Set RIGHTNOW_CONFIG_DIR to the full path of a new folder" : "Run chmod go-w '");
      expect(contents(target)).toEqual(before);
      if (!WIN) expect(fs.statSync(target).mode & 0o777).toBe(0o777);
      expect(await signOut(env, null)).not.toBeNull();
      expect(readdirSync(target)).toEqual([]);
    }, 60_000);

    test(`${kind}: with nothing behind it a look reads signed out, a save names the step, signing out has nothing to do`, async () => {
      const p = person("link-gone-" + kind), target = join(p.base, "lasting"), link = kind === "default" ? p.folder : join(p.base, "linked");
      const env = kind === "default" ? p.env : { ...p.env, RIGHTNOW_CONFIG_DIR: link };
      mkdirSync(target);
      linkTo(target, link);
      fs.rmdirSync(target);
      expect(await store.read(env, null)).toBeNull();
      expect(store.readPending(env)).toBeNull();
      let refused: { code?: string; message?: string; hint?: string } = {};
      try { store.prepareSave(env); } catch (e) { refused = e as typeof refused; } finally { store.endPrepared(); }
      expect(refused).toMatchObject({ code: "local_write", message: "The sign-in's folder is a link, and the folder behind it is not there." });
      expect(refused.hint).toContain(link);
      expect(await signOut(env, null)).toBeNull();
      expect(existsSync(target)).toBeFalse();
      // The step that the refusal names ends it.
      mkdirSync(target, { mode: 0o700 });
      store.writePending(PENDING(), env);
      expect(store.readPending(env)).toEqual(PENDING());
    }, 60_000);
  }

  test("beside another program's files the sign-in keeps its own folder behind the link too", async () => {
    const p = person("link-mixed"), target = join(p.base, "lasting");
    editorFolder(target);
    if (!WIN) fs.chmodSync(target, 0o755);
    const before = contents(target);
    linkTo(target, p.folder);
    const mine = await issued();
    await store.write(mine, p.env, null);
    expect((await store.read(p.env, null))?.refresh_token === mine.refresh_token).toBeTrue();
    expect(dirname(configDir(p.env))).toBe(fs.realpathSync.native(target));
    expect(await signOut(p.env, null)).not.toBeNull();
    expect(contents(target)).toMatchObject(before);
    expect(readdirSync(configDir(p.env))).toEqual([]);
  }, 60_000);
});

describe("what prepare keeps", () => {
  /** What a sign-in's folder may hold for any version to save in it: files, never a folder. */
  const folders = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter(e => !e.isFile()).map(e => e.name);

  for (const kind of ["default", "named", "profile"] as const) {
    test(`${kind}: it lies in a private folder outside the sign-in's own`, () => {
      const p = person("prepare-" + kind);
      const env = kind === "named" ? { ...p.env, RIGHTNOW_CONFIG_DIR: join(p.base, "named") } : p.env;
      if (kind === "profile") saveProfile({ name: "work", workspace: "acme", workspace_id: "123e4567-e89b-42d3-a456-426614174000", environment: null }, env);
      const look = () => {
        const signIn = configDir(env), dir = store.preparationsDir(env);
        expect(relative(signIn, dir)).toStartWith("..");
        expect(folders(signIn)).toEqual([]);
        expect(store.preparationsDir(env)).toBe(dir);
        if (!WIN) expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
        else expect(ownerOnlyProfilePath(dir, true, kind !== "profile")).toBeTrue();
        // What an earlier test version kept inside goes on from the new place.
        const inside = join(signIn, "prepare");
        mkdirSync(inside, { mode: 0o700 });
        writeFileSync(join(inside, "one"), "kept", { mode: 0o600 });
        writeFileSync(join(inside, "settle.lock"), "{}", { mode: 0o600 });
        expect(store.preparationsDir(env)).toBe(dir);
        expect(readFileSync(join(dir, "one"), "utf8")).toBe("kept");
        expect(folders(signIn)).toEqual([]);
      };
      if (kind === "profile") withProfile(loadProfile("work", env).context, look); else look();
    }, 60_000);
  }

  test("a folder of preparations left inside never stops a sign-in from being saved", () => {
    const p = person("prepare-inside");
    store.writePending(PENDING(), p.env);
    mkdirSync(join(configDir(p.env), "prepare", "in-use"), { recursive: true });
    store.writePending(PENDING(), p.env);
    expect(store.readPending(p.env)).toEqual(PENDING());
    expect(configDir(p.env)).toBe(p.folder);
  }, 60_000);
});
