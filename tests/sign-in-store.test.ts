import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { poll, spentHere, start, type Clock } from "../src/auth/login.ts";
import { authed, current, saveIfOurs, signOut, toCredentials } from "../src/auth/session.ts";
import { ownerOnlyFolder, store, type BrowserPending, type Credentials, type DevicePending, type Vault } from "../src/auth/store.ts";
import { ownerSid } from "../src/auth/winsec.ts";
import { CliError, describeUnexpected } from "../src/core/errors.ts";
import { whileHeld } from "../src/core/held.ts";
import type { Io } from "../src/core/output.ts";
import { REMOTE_COMMANDS } from "../src/remote.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * The sign-in's store and session under a stressed machine: an answer lost on the way, another program holding a record
 * open, a folder where a file goes, two logins at once, a pid Windows gave to a new process, a damaged record in the
 * keychain mode, and RIGHTNOW_TOKEN at a logout. Everything runs against the local fake API, in scratch folders.
 */

const WIN = process.platform === "win32";
const MAIN = join(import.meta.dir, "../src/main.ts");
const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const JSON_HEADERS = { "content-type": "application/json" };
let root = "";
let api: Fake;

beforeAll(() => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "sign-in-store-"));
  api = fakeApi();
});
afterAll(() => {
  api.stop();
  rmSync(root, { recursive: true, force: true });
});

/** A new pair from the fake's device flow, for the address `url` (the fake itself, or a front before it). */
async function issued(url = api.url): Promise<Credentials> {
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: JSON_HEADERS });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: JSON_HEADERS })).json();
  return toCredentials(url, t);
}

/** A sign-in saved with its access token at its end, so the next call refreshes it first. */
async function ending(name: string, url = api.url, vault: Vault | null = null): Promise<{ env: Record<string, string>; creds: Credentials }> {
  const env = { RIGHTNOW_API_URL: url, RIGHTNOW_CONFIG_DIR: join(root, name), RIGHTNOW_KEYCHAIN: "off" };
  const creds = { ...(await issued(url)), expires_utc: "2026-01-01T00:00:00Z" };
  await store.write(creds, env, vault);
  return { env, creds };
}

/**
 * A server in front of the fake: each request is counted by path, and `own` may answer it instead (a gateway's 502, a
 * cut answer); anything it leaves goes on to the fake as it came.
 */
function front(own: (path: string, n: number, self: string) => Response | Promise<Response | null> | null) {
  const counts = new Map<string, number>();
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const n = (counts.get(u.pathname) ?? 0) + 1;
      counts.set(u.pathname, n);
      const mine = await own(u.pathname, n, u.origin);
      if (mine !== null) return mine;
      const body = req.method === "GET" ? undefined : await req.arrayBuffer();
      return fetch(api.url + u.pathname + u.search, { method: req.method, headers: req.headers, body });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, count: (path: string) => counts.get(path) ?? 0, stop: () => server.stop(true) };
}

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

/** A device code answered by a front itself, with its pages on its own address (the CLI shows only such pages). */
let codes = 0;
const deviceCode = (self: string) =>
  answer(200, { device_code: `dc_front_${++codes}_${"x".repeat(12)}`, user_code: "BCDF-GHJK", verification_uri: `${self}/device`, expires_in: 600, interval: 1 });

/** One command as the binary runs it, with `env` over this process's own. */
async function cli(env: Record<string, string>, ...args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: root, env: { ...process.env, RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1", ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out, err };
}

/** The stand-in keychain's entries that hold a sign-in's tokens. */
const tokenEntries = (box: Map<string, string>) => [...box.values()].filter((v) => "refresh_token" in (JSON.parse(v) as object));

/** A keychain stand-in: a map. */
function standInVault() {
  const box = new Map<string, string>();
  const vault: Vault = {
    get: async (name) => box.get(name) ?? null,
    set: async (name, value) => void box.set(name, value),
    delete: async (name) => box.delete(name),
  };
  return { vault, box };
}

/**
 * Another program holding `file` open for `ms` (a backup, sync or scan tool), sharing what `share` names, as Windows
 * PowerShell's FileStream does. Resolves once it holds the file; `done` once it let go.
 */
async function holdOpen(file: string, share: string, ms: number): Promise<{ done: Promise<unknown> }> {
  const ps = childProcess.spawn(join(SYSTEM32, "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", `$f=[System.IO.File]::Open($env:HOLD_FILE,'Open','Read','${share}'); [Console]::Out.WriteLine('held'); [Console]::Out.Flush(); Start-Sleep -Milliseconds ${ms}; $f.Close()`],
    { env: { ...process.env, HOLD_FILE: file }, windowsHide: true });
  const done = new Promise((end) => ps.on("exit", end));
  await new Promise<void>((held) => ps.stdout.on("data", () => held()));
  return { done };
}

/** This Windows user's SID, as whoami names it. */
function mySid(): string {
  const r = childProcess.spawnSync(join(SYSTEM32, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
  return /"(S-1-[0-9]+(?:-[0-9]+)+)"/.exec(r.stdout)![1]!;
}

const refused = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as CliError);

/** A clock whose sleeps pass at once: a poll's interval costs no time here. */
const quickClock = (): Clock => {
  let skew = 0;
  return { now: () => Date.now() + skew, sleep: async (ms) => void (skew += ms) };
};

/** The mark a poll of `code` leaves while it is in flight, from a process that is gone: its CLI stopped hard before the save. */
function deadMark(config: string, code: string): void {
  const head = createHash("sha256").update(code).digest("hex").slice(0, 16);
  writeFileSync(join(config, `poll-${head}.999999999.0badf00d.mark`), "");
}

describe("a device code a CLI stopped hard used before its save", () => {
  test("RightNow calling it spent says a sign-in here that did not finish used it, never that the server refused the sign-in", async () => {
    const f = front((path, _n, self) => (path === "/device/code" ? deviceCode(self) : path === "/device/token" ? answer(400, { error: "invalid_grant" }) : null));
    try {
      const env = { RIGHTNOW_API_URL: f.url, RIGHTNOW_CONFIG_DIR: join(root, "poll-killed"), RIGHTNOW_KEYCHAIN: "off" };
      const s = await start(f.url, env, "testbox");
      deadMark(env.RIGHTNOW_CONFIG_DIR, s.pending.device_code);
      const e = await refused(poll(f.url, env, { ...s, fresh: false }, 30, quickClock()));
      expect(spentHere(e)).toBe(true);
      expect(e!.code).toBe("code_expired");
      expect(e!.message).toBe("This sign-in's code was used by a sign-in on this machine that did not finish, so it cannot sign in.");
      expect(store.readPending(env)).toBeNull();
    } finally {
      f.stop();
    }
  });

  test("the login run again starts a new code at once", async () => {
    const f = front((path, _n, self) => (path === "/device/code" ? deviceCode(self) : path === "/device/token" ? answer(400, { error: "invalid_grant" }) : null));
    try {
      const env = { RIGHTNOW_API_URL: f.url, RIGHTNOW_CONFIG_DIR: join(root, "poll-killed-login"), RIGHTNOW_KEYCHAIN: "off" };
      const s = await start(f.url, env, "testbox", undefined, undefined, "device_flag");
      store.writePending({ ...s.pending, user_code: "ZZZZ-ZZZZ" }, env);
      deadMark(env.RIGHTNOW_CONFIG_DIR, s.pending.device_code);
      const r = await cli(env, "login", "--wait", "0", "--device", "--json");
      expect(r.code).toBe(0);
      expect(JSON.parse(r.out).data).toMatchObject({ state: "pending", method: "device", new_code: true, user_code: "BCDF-GHJK" });
    } finally {
      f.stop();
    }
  }, 30_000);
});

describe("two logins at once on one machine", () => {
  test("two that wait for one code are both signed in by one approval, and neither ends the sign-in of the other", async () => {
    // RightNow answers a code that is collected twice with the same pair.
    let pair: Promise<string> | null = null;
    const once = async (): Promise<string> => {
      await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: JSON_HEADERS });
      api.approve();
      return (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: JSON_HEADERS })).text();
    };
    const f = front(async (path, _n, self) => {
      if (path === "/device/code") return deviceCode(self);
      if (path !== "/device/token") return null;
      // Both can ask in the same moment, so the pair is one before the first answer is there.
      pair ??= once();
      return new Response(await pair, { headers: { "content-type": "application/json" } });
    });
    try {
      const env = { RIGHTNOW_API_URL: f.url, RIGHTNOW_CONFIG_DIR: join(root, "one-code-two-waits"), RIGHTNOW_KEYCHAIN: "off" };
      const s = await start(f.url, env, "testbox"), before = api.revoked.length;
      const ends = await Promise.all([1, 2].map(() => poll(f.url, env, { ...s, fresh: false }, 30, quickClock()).then(r => r, e => e as Error)));
      expect(ends.filter(e => e instanceof Error)).toEqual([]);
      expect(api.revoked.slice(before)).toEqual([]);
      expect((await store.read(env))?.refresh_token).toBe((JSON.parse(await pair!) as { refresh_token: string }).refresh_token);
      // Another sign-in's pair is ended as ever, and the saved one stays.
      const other = await issued(f.url);
      expect(await saveIfOurs(f.url, other, env, "x", () => false, () => {}, null)).toEqual({ saved: false });
      expect(api.revoked.slice(before)).toContain(other.refresh_token);
      expect(await store.read(env)).not.toBeNull();
    } finally { f.stop(); }
  }, 30_000);

  test("the second one waits on the code the first one shows, and never writes its own over it", async () => {
    const env = { RIGHTNOW_API_URL: "", RIGHTNOW_CONFIG_DIR: join(root, "two-logins"), RIGHTNOW_KEYCHAIN: "off" };
    let theirs: DevicePending | null = null;
    // The other login's code lands while this one's request is on its way.
    const f = front(async (path, _n, self) => {
      if (path !== "/device/code") return null;
      theirs = { api: self, device_code: "dc_theirs_" + "t".repeat(12), user_code: "WXYZ-WXYZ", verification_uri: `${self}/device`, verification_uri_complete: null, interval: 1,
        expires_utc: new Date(Date.now() + 600_000).toISOString().replace(/\.\d{3}Z$/, "Z"), scope: "optimizations" };
      await store.putPending(theirs, env);
      return deviceCode(self);
    });
    try {
      env.RIGHTNOW_API_URL = f.url;
      const mine = await start(f.url, env, "second");
      expect(theirs).not.toBeNull();
      expect(mine.fresh).toBe(false);
      expect(mine.pending.device_code).toBe(theirs!.device_code);
      expect((store.readPending(env) as DevicePending).device_code).toBe(theirs!.device_code);
    } finally {
      f.stop();
    }
  });
});

describe("the settle lock", () => {
  test("a folder named settle.lock is refused at once as local_write, naming it, and left as it is", async () => {
    const dir = join(root, "lock-folder");
    mkdirSync(join(dir, "settle.lock"), { recursive: true });
    const began = Date.now();
    const e = await refused(store.lockSettle({ RIGHTNOW_CONFIG_DIR: dir }, { strict: true }));
    expect(e).toBeInstanceOf(CliError);
    expect(e!.code).toBe("local_write");
    expect(e!.hint).toContain(join(dir, "settle.lock"));
    expect(Date.now() - began).toBeLessThan(5_000);
    expect(existsSync(join(dir, "settle.lock"))).toBe(true);
  });

  test.skipIf(process.platform === "darwin")("a lock whose pid now names a process that started at another time is taken at once", async () => {
    const dir = join(root, "lock-reused-pid");
    mkdirSync(dir, { recursive: true });
    // A fresh lock naming a pid that runs (this test's own) with another start: its writer is gone, the pid reused.
    writeFileSync(join(dir, "settle.lock"), JSON.stringify({ pid: process.pid, id: "gone", start: "1" }));
    const began = Date.now();
    (await store.lockSettle({ RIGHTNOW_CONFIG_DIR: dir }, { strict: true }))();
    expect(Date.now() - began).toBeLessThan(2_000);
  });

  test.if(WIN)("a sign-in folder that refuses new files is said as such in about two seconds, never as another command and without its path", async () => {
    const dir = join(root, "lock-deny");
    mkdirSync(dir, { recursive: true });
    const sid = mySid();
    expect(childProcess.spawnSync(join(SYSTEM32, "icacls.exe"), [dir, "/deny", `*${sid}:(WD,AD,DC)`], { windowsHide: true }).status).toBe(0);
    try {
      const began = Date.now();
      const e = await refused(store.lockSettle({ RIGHTNOW_CONFIG_DIR: dir }, { strict: true }));
      expect(e).toBeInstanceOf(CliError);
      expect(e!.code).toBe("local_write");
      expect(e!.data).toEqual({ cause: "permission", reason: "not_writable" });
      expect(e!.hint).toBe("Restore write access to RightNow's private folder.");
      expect(Date.now() - began).toBeLessThan(6_000);
    } finally {
      childProcess.spawnSync(join(SYSTEM32, "icacls.exe"), [dir, "/remove:d", `*${sid}`], { windowsHide: true });
    }
  });
});

describe("a sign-in record another program holds open (Windows)", () => {
  test.if(WIN)("a refresh waits for a scan that holds the record, and the new pair is saved, never revoked", async () => {
    const { env, creds } = await ending("held-save");
    const revokedBefore = api.revoked.length;
    const holder = await holdOpen(store.credentialsPath(env), "ReadWrite, Delete", 2_000);
    const r = await authed(await current(env), { method: "GET", path: "/me" });
    expect(r.status).toBe(200);
    await holder.done;
    const saved = await store.read(env);
    expect(saved?.refresh_token).not.toBe(creds.refresh_token);
    expect(api.revoked.slice(revokedBefore)).toEqual([]);
  }, 30_000);

  test.if(WIN)("a holder that shares nothing when RightNow answers a refresh is waited out as long as a save is, and the new pair is saved, never revoked", async () => {
    const { env, creds } = await ending("held-after-answer");
    const revokedBefore = api.revoked.length;
    const refreshes = api.refreshes;
    api.refreshDelayMs = 4_000;
    let holder: { done: Promise<unknown> } | null = null;
    try {
      const call = authed(await current(env), { method: "GET", path: "/me" });
      const by = Date.now() + 10_000;
      while (api.refreshes === refreshes && Date.now() < by) await Bun.sleep(10);
      // Held, sharing nothing, from before RightNow answers until past a read's own short wait: the record is read
      // again after the answer, and that read must not cost the pair RightNow just issued.
      holder = await holdOpen(store.credentialsPath(env), "None", 8_000);
      const r = await call;
      expect(r.status).toBe(200);
    } finally {
      api.refreshDelayMs = 0;
      await holder?.done;
    }
    expect((await store.read(env))?.refresh_token).not.toBe(creds.refresh_token);
    expect(api.revoked.slice(revokedBefore)).toEqual([]);
  }, 40_000);

  test.if(WIN)("a read waits a moment for a holder that shares nothing, and past that says the record is in use, never signed out", async () => {
    const { env } = await ending("held-read");
    const short = await holdOpen(store.credentialsPath(env), "None", 1_500);
    expect((await current(env)).creds.api).toBe(api.url);
    await short.done;
    const long = await holdOpen(store.credentialsPath(env), "None", 6_000);
    const e = await refused(current(env));
    expect(e).toBeInstanceOf(CliError);
    expect(e!.code).toBe("file_in_use");
    // Held, sharing nothing (EBUSY): said as a holder, never as this user's right to read it.
    expect(e!.message).toBe("Another program on this machine holds the sign-in's record open, so it could not be read.");
    expect(e!.human).toBeUndefined();
    await long.done;
    // Once let go, the same sign-in reads as it was.
    expect((await current(env)).creds.api).toBe(api.url);
  }, 30_000);

  test.if(WIN)("a record this user may not read is never said to be only held by another program, and never read as signed out", async () => {
    const { env } = await ending("denied-read");
    const path = store.credentialsPath(env);
    const sid = mySid();
    // Windows answers EPERM for a deny, where a holder that shares nothing answers EBUSY.
    expect(childProcess.spawnSync(join(SYSTEM32, "icacls.exe"), [path, "/deny", `*${sid}:(RD)`], { windowsHide: true }).status).toBe(0);
    try {
      const e = await refused(current(env));
      expect(e).toBeInstanceOf(CliError);
      expect(e!.code).toBe("file_in_use");
      expect(e!.message).toBe("The sign-in's record could not be read: this user may not read it, or another program on this machine holds it open.");
      expect(e!.hint).toContain(`give this user back the right to read ${path}`);
      expect(e!.human).toBeUndefined();
    } finally {
      childProcess.spawnSync(join(SYSTEM32, "icacls.exe"), [path, "/remove:d", `*${sid}`], { windowsHide: true });
    }
    // Once readable again, the same sign-in reads as it was.
    expect((await current(env)).creds.api).toBe(api.url);
  }, 30_000);

  test.if(WIN)("a read-only record refuses the refresh before the token is spent, naming the file and attrib -R", async () => {
    const { env, creds } = await ending("read-only");
    const path = store.credentialsPath(env);
    chmodSync(path, 0o444);
    const refreshes = api.refreshes;
    try {
      const e = await refused(authed(await current(env), { method: "GET", path: "/me" }));
      expect(e).toBeInstanceOf(CliError);
      expect(e!.code).toBe("local_write");
      expect(e!.message).toBe("The sign-in's record is read-only, so the sign-in could not be saved.");
      expect(e!.hint).toContain(`attrib -R "${path}"`);
      expect(api.refreshes).toBe(refreshes);
    } finally {
      chmodSync(path, 0o600);
    }
    expect((await store.read(env))?.refresh_token).toBe(creds.refresh_token);
  });

  test.if(WIN)("a code approved while a holder that shares nothing holds the pending record ends its new pair on RightNow, never leaves it live and held nowhere", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "held-pending"), RIGHTNOW_KEYCHAIN: "off" };
    const s = await start(api.url, env, "testbox");
    api.approve();
    const revokedBefore = api.revoked.length;
    // Held from before the code is redeemed until past a read's own wait: the look at the record that decides the save
    // cannot be made, so nothing is saved.
    const holder = await holdOpen(store.pendingPath(env), "None", 8_000);
    const e = await refused(poll(api.url, env, { ...s, fresh: false }, 30, quickClock()));
    await holder.done;
    expect(e).toBeInstanceOf(CliError);
    expect(e!.code).toBe("file_in_use");
    expect(await store.read(env)).toBeNull();
    // The one pair RightNow issued for the code is ended there.
    const revoked = api.revoked.slice(revokedBefore);
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatch(/^rt_/);
  }, 30_000);
});

describe("a pending record that cannot be looked at when a code or a page is answered", () => {
  const inUse = () => new CliError("file_in_use", "Another program on this machine holds the sign-in's record open, so it could not be read.", "machine");

  test("before the save: the new pair is ended on RightNow, nothing is saved, and the error goes on", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "look-before"), RIGHTNOW_KEYCHAIN: "off" };
    const creds = await issued();
    const revokedBefore = api.revoked.length;
    const held = inUse();
    const e = await refused(saveIfOurs(api.url, creds, env, "dc_look_before", () => { throw held; }, () => {}, null));
    expect(e).toBe(held);
    expect(api.revoked.slice(revokedBefore)).toEqual([creds.refresh_token]);
    expect(await store.read(env)).toBeNull();
  });

  test("after the save: the new sign-in is kept, and the one it replaced is handed back to be ended", async () => {
    for (const [name, look, clear] of [
      ["look-after", (n: number) => { if (n > 1) throw inUse(); return true; }, () => {}],
      ["clear-after", () => true, () => { throw inUse(); }],
    ] as const) {
      const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, name), RIGHTNOW_KEYCHAIN: "off" };
      const before = await issued();
      await store.write(before, env);
      const creds = await issued();
      const revokedBefore = api.revoked.length;
      let looks = 0;
      const r = await saveIfOurs(api.url, creds, env, `dc_${name.replace("-", "_")}`, () => look(++looks), clear, null);
      expect(r).toEqual({ saved: true, old: before });
      expect((await store.read(env))?.refresh_token).toBe(creds.refresh_token);
      expect(api.revoked.slice(revokedBefore)).toEqual([]);
    }
  });
});

describe("a code's wait that ended", () => {
  test("a save after it checks the sign-in's folder in full again, and sweeps what a gone CLI left there", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "poll-ended"), RIGHTNOW_KEYCHAIN: "off" };
    const s = await start(api.url, env, "testbox");
    // Not authorized yet: one poll, and the wait ends with the code still pending.
    expect((await poll(api.url, env, { ...s, fresh: false }, 0, quickClock())).state).toBe("pending");
    deadMark(env.RIGHTNOW_CONFIG_DIR, "dc_gone_" + "g".repeat(12));
    await store.write(await issued(), env);
    expect(readdirSync(env.RIGHTNOW_CONFIG_DIR).filter((n) => n.endsWith(".mark"))).toEqual([]);
  });
});

describe("a record that is not what it should be", () => {
  test("a folder where a sign-in record goes makes logout say local_write, never an internal error", async () => {
    for (const name of ["credentials.json", "pending-sign-in.json"]) {
      const dir = join(root, `folder-${name}`);
      mkdirSync(join(dir, name), { recursive: true });
      const e = await refused(signOut({ RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: dir, RIGHTNOW_KEYCHAIN: "off" }, null));
      expect(e, name).toBeInstanceOf(CliError);
      expect(e!.code, name).toBe("local_write");
      expect(e!.hint, name).toContain(join(dir, name));
      expect(existsSync(join(dir, name)), name).toBe(true);
    }
  });

  test("an acknowledged request does not hide a failure to clear the local record", async () => {
    const { env, creds } = await ending("folder-after-revoke");
    mkdirSync(join(env.RIGHTNOW_CONFIG_DIR!, "pending-sign-in.json"));
    const revokedBefore = api.revoked.length;
    const e = await refused(signOut(env, null));
    expect(e).toBeInstanceOf(CliError);
    expect(e!.code).toBe("local_write");
    expect(e!.data).toMatchObject({ revoked: true, revocation_requested: true });
    expect(e!.hint).toContain("The saved sign-in was deleted.");
    expect(e!.hint).toContain("Signed-in terminals");
    expect(e!.hint).not.toContain("ended on the server");
    expect(api.revoked.slice(revokedBefore)).toEqual([creds.access_token, creds.refresh_token]);
  });

  test("a damaged record still sends both saved tokens and clears its keychain entry", async () => {
    const { vault, box } = standInVault();
    const { env, creds } = await ending("vault-damaged", api.url, vault);
    // The sign-in's own entry, and the one that names it for this folder: an address and an id, never a token, and
    // never as a file beside the record.
    expect(tokenEntries(box)).toHaveLength(1);
    const naming = [...box.values()].filter((v) => !("refresh_token" in (JSON.parse(v) as object)));
    expect(naming).toHaveLength(1);
    expect(naming[0]).not.toContain(creds.refresh_token);
    expect(naming[0]).not.toContain(creds.access_token);
    expect(readdirSync(env.RIGHTNOW_CONFIG_DIR!)).toEqual(["credentials.json"]);
    // A power cut while the record was written: its bytes are zeros.
    writeFileSync(store.credentialsPath(env), Buffer.alloc(200));
    const revokedBefore = api.revoked.length;
    expect(await signOut(env, vault)).toBe("ended");
    expect(api.revoked.slice(revokedBefore)).toEqual([creds.access_token, creds.refresh_token]);
    expect(box.size).toBe(0);
    expect(readdirSync(env.RIGHTNOW_CONFIG_DIR!)).toEqual([]);
  });

  test("a new sign-in over a damaged keychain record takes its entry's place, never a second entry beside it", async () => {
    const { vault, box } = standInVault();
    const { env, creds } = await ending("vault-again", api.url, vault);
    writeFileSync(store.credentialsPath(env), Buffer.alloc(200));
    const next = await issued();
    await store.write(next, env, vault);
    expect(tokenEntries(box)).toHaveLength(1);
    expect((await store.read(env, vault))?.refresh_token).toBe(next.refresh_token);
    expect(next.refresh_token).not.toBe(creds.refresh_token);
  });
});

describe("logout while RIGHTNOW_TOKEN is set", () => {
  test("the saved sign-in ends, and the answer says the variable still signs this shell in", async () => {
    const { env, creds } = await ending("logout-env-token");
    const token = "at_" + "z".repeat(40);
    const before = api.revoked.length;
    const r = await cli({ ...env, RIGHTNOW_TOKEN: token }, "logout", "--json");
    expect(r.code).toBe(0);
    const doc = JSON.parse(r.out);
    expect(doc.data).toMatchObject({ signed_out: false, token_from_env: true, revoked: true, revocation_requested: true });
    expect(api.revoked.slice(before)).toEqual([creds.access_token, creds.refresh_token]);
    expect(doc.next).toBeUndefined();
    expect(r.out).not.toContain(token);
    expect(await store.read(env)).toBeNull();
    const text = await cli({ ...env, RIGHTNOW_TOKEN: token }, "logout");
    expect(text.out).toContain("RIGHTNOW_TOKEN is set, so every rightnow command in this shell still signs in with it.");
    expect(text.out).not.toContain("Not signed in: nothing to do");
    expect(text.out).toContain("No sign-in is saved on this machine");
    expect(api.revoked.slice(before)).toEqual([creds.access_token, creds.refresh_token]);
  }, 30_000);

  test("in a terminal's words, what ended is the sign-in saved here, never this shell's", async () => {
    const { env } = await ending("logout-env-token-text");
    const r = await cli({ ...env, RIGHTNOW_TOKEN: "at_" + "y".repeat(40) }, "logout");
    expect(r.code).toBe(0);
    expect(r.out).toContain("The sign-in saved on this machine was deleted.");
    expect(r.out).not.toContain("ended on the server");
    expect(r.out).toContain("Signed-in terminals");
    expect(r.out).not.toContain("Signed out");
    expect(await store.read(env)).toBeNull();
  }, 30_000);
});

describe("a browser sign-in whose keeper is gone (Windows)", () => {
  test.if(WIN)("a record whose pid now names a process started after it is read as a keeper gone, never waited on", async () => {
    const config = join(root, "keeper-reused");
    mkdirSync(config, { recursive: true });
    // A live process that is not the keeper: it started after the record was written.
    const other = childProcess.spawn(join(SYSTEM32, "PING.EXE"), ["-n", "30", "127.0.0.1"], { stdio: "ignore", windowsHide: true });
    try {
      const stamp = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
      const page: BrowserPending = { method: "browser", api: api.url, scope: "optimizations", link: "https://www.rightnowai.co/cli/authorize#rncli_q_" + "k".repeat(43),
        port: 1, pid: other.pid!, started_utc: stamp(Date.now() - 60_000), expires_utc: stamp(Date.now() + 300_000) };
      store.writePending(page, { RIGHTNOW_CONFIG_DIR: config });
      const r = await cli({ RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: config, RIGHTNOW_KEYCHAIN: "off" }, "login", "--wait", "5", "--json");
      expect(r.code).toBe(7);
      expect(JSON.parse(r.out).error.message).toBe("The sign-in ended without signing in.");
      expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toBeNull();
    } finally {
      other.kill();
    }
  }, 30_000);
});

describe("Windows' own records, read in this process", () => {
  test.if(WIN)("a folder's owner is read without a child program, and a save in a named folder starts no PowerShell", () => {
    const dir = join(root, "owner-ffi");
    mkdirSync(dir, { recursive: true });
    expect(ownerSid(dir)).toBe(mySid());
    const seen: string[] = [];
    const real = childProcess.spawnSync;
    const spy = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, ...rest: unknown[]) => {
      seen.push(cmd.toLowerCase());
      return (real as (...a: unknown[]) => unknown)(cmd, ...rest);
    }) as never);
    try {
      store.writePending({ api: api.url, device_code: "dc_" + "q".repeat(20), user_code: "BCDF-GHJK", verification_uri: api.url + "/device", verification_uri_complete: null, interval: 5, expires_utc: "2099-01-01T00:00:00Z" },
        { RIGHTNOW_CONFIG_DIR: join(dir, "cfg") });
    } finally {
      spy.mockRestore();
    }
    expect(seen.some((c) => c.endsWith("powershell.exe"))).toBe(false);
    expect(store.readPending({ RIGHTNOW_CONFIG_DIR: join(dir, "cfg") })).toMatchObject({ user_code: "BCDF-GHJK" });
  });

  test.if(WIN)("a temp folder that cannot be written is named as the cause, never the folder being made private", () => {
    const dir = join(root, "temp-gone", "kit");
    mkdirSync(dir, { recursive: true });
    const was = { TEMP: process.env.TEMP, TMP: process.env.TMP };
    const gone = join(root, "no-such-temp");
    process.env.TEMP = gone;
    process.env.TMP = gone;
    let e: unknown = null;
    try {
      ownerOnlyFolder(dir);
    } catch (x) {
      e = x;
    } finally {
      process.env.TEMP = was.TEMP;
      process.env.TMP = was.TMP;
    }
    expect(e).toBeInstanceOf(CliError);
    expect((e as CliError).code).toBe("local_write");
    expect((e as CliError).hint).toContain(gone);
  });

  test.if(WIN)("kit pull refuses a --dir that ends in a dot or a space, before anything is asked", async () => {
    for (const bad of ["kits.", "kits ", join(root, "kits..")]) {
      const r = await cli({ RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "dir-dot") }, "kit", "pull", "run_dot01", "--dir", bad, "--json");
      expect(r.code, bad).toBe(2);
      expect(JSON.parse(r.out).error.code, bad).toBe("usage");
    }
  }, 30_000);
});

describe("login in a person's terminal", () => {
  test("says it is asking RightNow before the first call, and that it still waits when RightNow is slow", async () => {
    const f = front(async (path, _n, self) => {
      if (path !== "/device/code") return null;
      await Bun.sleep(3_500);
      return deviceCode(self);
    });
    const keys = ["RIGHTNOW_API_URL", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN", "RIGHTNOW_TOKEN"] as const;
    const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    process.env.RIGHTNOW_API_URL = f.url;
    process.env.RIGHTNOW_CONFIG_DIR = join(root, "login-slow");
    process.env.RIGHTNOW_KEYCHAIN = "off";
    delete process.env.RIGHTNOW_TOKEN;
    const err: string[] = [];
    const io: Io = { out: () => {}, err: (s) => void err.push(s), json: false, tty: { out: true, err: true } };
    try {
      const login = REMOTE_COMMANDS.find((c) => c.words.join(" ") === "login")!;
      await login.run({ words: ["login"], flags: new Map<string, string | true>([["device", true], ["wait", "0"]]), rest: [] }, io);
    } finally {
      for (const k of keys) {
        if (was[k] === undefined) delete process.env[k];
        else process.env[k] = was[k];
      }
      f.stop();
    }
    const lines = err.join("\n");
    expect(lines).toContain("Asking RightNow for a sign-in...");
    expect(lines).toContain("Still waiting for RightNow to answer...");
    expect(lines.indexOf("Asking RightNow")).toBeLessThan(lines.indexOf("Still waiting"));
  }, 20_000);

  test("with a sign-in saved here, checks it without a word, and says that it still waits when RightNow is slow", async () => {
    const f = front(async (path) => {
      if (path !== "/me") return null;
      await Bun.sleep(3_500);
      return null;
    });
    const keys = ["RIGHTNOW_API_URL", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN", "RIGHTNOW_TOKEN"] as const;
    const was = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const config = join(root, "login-saved-slow");
    await store.write(await issued(f.url), { RIGHTNOW_API_URL: f.url, RIGHTNOW_CONFIG_DIR: config, RIGHTNOW_KEYCHAIN: "off" }, null);
    process.env.RIGHTNOW_API_URL = f.url;
    process.env.RIGHTNOW_CONFIG_DIR = config;
    process.env.RIGHTNOW_KEYCHAIN = "off";
    delete process.env.RIGHTNOW_TOKEN;
    const err: string[] = [];
    const io: Io = { out: () => {}, err: (s) => void err.push(s), json: false, tty: { out: true, err: true } };
    let state: unknown;
    try {
      const login = REMOTE_COMMANDS.find((c) => c.words.join(" ") === "login")!;
      state = ((await login.run({ words: ["login"], flags: new Map<string, string | true>([["wait", "0"]]), rest: [] }, io)).data as { already?: unknown }).already;
    } finally {
      for (const k of keys) {
        if (was[k] === undefined) delete process.env[k];
        else process.env[k] = was[k];
      }
      f.stop();
    }
    expect(state).toBe(true);
    const lines = err.join("\n");
    expect(lines).toContain("Still waiting for RightNow to answer...");
    expect(lines.trim().split("\n")).toHaveLength(1);
  }, 20_000);
});

describe("the file system's answers, read as what they are", () => {
  test("Windows' answers for a file another program holds are waited out for a moment only, and elsewhere not at all", () => {
    let tries = 0;
    const heldTwice = () => {
      if (++tries < 3) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      return "done";
    };
    expect(whileHeld(heldTwice, 2_000, "win32")).toBe("done");
    expect(tries).toBe(3);
    // Elsewhere the same answer is a folder this user may not write: no wait changes it.
    tries = 0;
    expect(() => whileHeld(heldTwice, 2_000, "linux")).toThrow("EPERM");
    expect(tries).toBe(1);
    // A holder that never lets go is given up on once the bound is spent, and its answer goes on as it is.
    const began = Date.now();
    expect(() => whileHeld(() => { throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" }); }, 300, "win32")).toThrow("EBUSY");
    expect(Date.now() - began).toBeLessThan(2_000);
    // Any other answer is never waited on.
    tries = 0;
    expect(() => whileHeld(() => { tries++; throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); }, 2_000, "win32")).toThrow("ENOSPC");
    expect(tries).toBe(1);
  });

  test("a file another program holds (EBUSY) is file_in_use, a folder where a file goes is local_write, and a missing temp folder is local_write", () => {
    const busy = describeUnexpected(Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY", syscall: "open" }));
    expect(busy.code).toBe("file_in_use");
    expect(busy.exit).toBe("machine");
    const isDir = describeUnexpected(Object.assign(new Error("Path is a directory"), { name: "SystemError", code: "ERR_FS_EISDIR", syscall: "rm" }));
    expect(isDir.code).toBe("local_write");
    const temp = describeUnexpected(Object.assign(new Error("ENOENT"), { code: "ENOENT", syscall: "mkdtemp" }));
    expect(temp.code).toBe("local_write");
    // A rename or a read whose file is not there is not a refused write.
    expect(describeUnexpected(Object.assign(new Error("ENOENT"), { code: "ENOENT", syscall: "rename" })).code).toBe("internal");
  });
});
