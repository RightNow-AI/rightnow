import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { authed, current, toCredentials } from "../src/auth/session.ts";
import { ownerOnlyFolder, setOwnerRead, store } from "../src/auth/store.ts";
import { CliError, describeUnexpected, EXIT } from "../src/core/errors.ts";
import * as output from "../src/core/output.ts";
import { errorBody } from "../src/core/output.ts";
import { main } from "../src/main.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * A write this machine refuses (a folder this user cannot write, a full disk) is the person's to fix: it reads as
 * local_write with exit machine, names what to change, and never asks anyone to report it to RightNow.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
/** Where a sign-in this machine could not save goes instead, as a full path that works in any shell. */
const HINT = process.platform === "win32"
  ? "Set RIGHTNOW_CONFIG_DIR to the full path of a new folder in your profile that only rightnow uses, such as C:\\Users\\<you>\\AppData\\Local\\rightnow-signin, then run rightnow login again."
  :"Set RIGHTNOW_CONFIG_DIR to the full path of a new folder in your home folder that only rightnow uses, such as /home/<you>/.rightnow, then run rightnow login again.";
let dir = "";
let api: Fake;

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  // These tests stand in for Windows' answer about a folder's owner through the program that reads it (PowerShell), so
  // the owner is read that way here. The read the CLI makes first, in its own process, is tested in sign-in-store.
  setOwnerRead("powershell");
});
afterAll(() => {
  setOwnerRead();
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

/** A folder that can never be made: it sits under a regular file. */
function underAFile(name: string): string {
  const file = join(dir, `${name}-afile`);
  writeFileSync(file, "x");
  return join(file, "cfg");
}

async function cli(config: string, args: string[], cwd = dir) {
  const home = join(dir, "home");
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, RIGHTNOW_CONFIG_DIR: config, RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", RIGHTNOW_TOKEN: "", RIGHTNOW_API_URL: api.url };
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out, err };
}

describe("a sign-in this machine cannot save", () => {
  test("login names local_write and RIGHTNOW_CONFIG_DIR, and never asks to report it", async () => {
    const r = await cli(underAFile("json"), ["login", "--device", "--json"]);
    expect(r.code).toBe(EXIT.machine);
    const body = JSON.parse(r.out.trim());
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("local_write");
    expect(body.error.exit).toBe(8);
    expect(body.error.retry_safe).toBe(false);
    expect(body.error.data).toEqual({ reason: "not_writable" });
    expect(body.error.hint).toContain("RIGHTNOW_CONFIG_DIR");
    // A new folder in the person's own profile that only rightnow uses, as a full path: never any folder or another disk.
    expect(body.error.hint).toBe(HINT);
    expect(body.error.hint).not.toContain("disk");
    expect(`${r.out}${r.err}`.toLowerCase()).not.toContain("report");

    // A person reads the same step in plain words.
    const plain = await cli(underAFile("plain"), ["login", "--device"]);
    expect(plain.code).toBe(EXIT.machine);
    expect(plain.err).toContain("RIGHTNOW_CONFIG_DIR");
    expect(`${plain.out}${plain.err}`.toLowerCase()).not.toContain("report");
  });

  test("a save that fails half way leaves no half-written file behind", () => {
    const config = join(dir, "config-blocked");
    // The record's own name is taken by a folder, so the finished file cannot be moved into place.
    mkdirSync(join(config, "pending-sign-in.json"), { recursive: true });
    const env = { RIGHTNOW_CONFIG_DIR: config };
    const pending = { api: api.url, device_code: "dc_0123456789abcdef", user_code: "BCDF-GHJK", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 5, expires_utc: "2030-01-01T00:00:00Z" };
    let thrown: unknown;
    try {
      store.writePending(pending, env);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as CliError).code).toBe("local_write");
    expect((thrown as CliError).data).toEqual({ reason: "not_writable" });
    expect(readdirSync(config)).toEqual(["pending-sign-in.json"]);
  });

  test("a full disk asks for free space, never a folder on another disk", () => {
    const config = join(dir, "config-full");
    const pending = { api: api.url, device_code: "dc_0123456789abcdef", user_code: "BCDF-GHJK", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 5, expires_utc: "2030-01-01T00:00:00Z" };
    const full = spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", syscall: "write" });
    });
    let thrown: unknown;
    try {
      store.writePending(pending, { RIGHTNOW_CONFIG_DIR: config });
    } catch (e) {
      thrown = e;
    } finally {
      full.mockRestore();
    }
    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as CliError).code).toBe("local_write");
    expect((thrown as CliError).data).toEqual({ reason: "disk_full" });
    expect((thrown as CliError).hint).toBe("Free disk space, then run rightnow login again.");
    expect(readdirSync(config)).toEqual([]);
  });
});

const PENDING = (url: string) => ({ api: url, device_code: "dc_0123456789abcdef", user_code: "BCDF-GHJK", verification_uri: `${url}/device`, verification_uri_complete: null, interval: 5, expires_utc: "2030-01-01T00:00:00Z" });

/** What `fn` throws, or undefined. */
function thrownBy(fn: () => void): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

const SYSTEM32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");

/** The DACL part of a path's security descriptor, as Windows itself writes it (SDDL). */
function daclOf(path: string): string {
  const host = join(SYSTEM32, "WindowsPowerShell", "v1.0");
  // An inherited PSMODULEPATH can win over PSModulePath in a Windows child.
  const p = childProcess.spawnSync(join(host, "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "(Get-Acl -LiteralPath $env:RN_ACL_PATH).Sddl"], {
    encoding: "utf8", windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot ?? "C:\\Windows", PSModulePath: join(host, "Modules"), RN_ACL_PATH: path },
  });
  expect(p.status).toBe(0);
  const dacl = /D:.*$/.exec(p.stdout.trim());
  if (!dacl) throw new Error("Windows returned no access list for the test path.");
  return dacl[0];
}

/** Windows PowerShell's answer to Get-Acl's Sddl, for a folder this owner owns. */
const ownerAnswer = (owner: string) => ({ status: 0, stdout: `O:${owner}G:${owner}D:AI(A;OICIID;FA;;;${owner})\r\n`, stderr: "" });

describe("the sign-in's folder is this user's alone", () => {
  test.if(process.platform === "win32")("a late privacy change cannot remove inheritance without granting the owner access", () => {
    const sid = "S-1-5-21-1-2-3-1001";
    const inherited = `D:AI(A;OICIID;FA;;;${sid})`;
    const denied = `D:AI(D;ID;WD;;;${sid})(A;OICIID;FA;;;${sid})`;
    const explicit = `D:AI(D;;WD;;;${sid})(A;OICIID;FA;;;${sid})`;
    const safe = `D:PAI(A;OICI;FA;;;${sid})`;
    for (const [i, [kit, before, after, allowed]] of ([
      [true, inherited, safe, true], [false, inherited, safe, true],
      [true, denied, safe, true], [false, denied, safe, false],
      [true, explicit, safe, false], [false, explicit, safe, false],
      [true, "invalid", safe, false], [false, "invalid", safe, false],
      [true, inherited, "D:PAI", false], [false, inherited, denied, false],
    ] as const).entries()) {
      const folder = join(dir, `owner-race-${i}`);
      mkdirSync(folder);
      const edits: string[][] = [];
      let reads = 0;
      const control = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, args: string[]) => {
        if (cmd.toLowerCase().endsWith("whoami.exe")) return { status: 0, stdout: `"pc\\user","${sid}"\r\n`, stderr: "" };
        if (cmd.toLowerCase().endsWith("powershell.exe")) return ownerAnswer(sid);
        if (args[1] === "/save") writeFileSync(args[2]!, Buffer.from(`cfg\r\n${++reads === 1 ? before : after}\r\n`, "utf16le"));
        else edits.push(args);
        return { status: 0, stdout: "", stderr: "" };
      }) as never);
      try {
        if (kit) expect(ownerOnlyFolder(folder), String(i)).toBe(allowed);
        else {
          const e = thrownBy(() => store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: folder }));
          if (allowed) expect(e).toBeUndefined();
          else expect(e).toMatchObject({ code: "local_write" });
        }
      } finally {
        control.mockRestore();
      }
      const combined = [folder, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`, "/q"];
      if (allowed) {
        expect(edits).toEqual([combined, [folder, "/setowner", `*${sid}`, "/q"]]);
        expect(reads).toBe(2);
      } else {
        expect(edits).toEqual(before === inherited ? [combined] : []);
        expect(readdirSync(folder)).toEqual([]);
      }
    }
  });

  test.if(process.platform === "win32")("on Windows the folder's DACL is protected with this user alone, who still reads, writes and removes it", async () => {
    const who = childProcess.spawnSync(join(SYSTEM32, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" }).stdout;
    const sid = (/"(S-1-[0-9-]+)"/.exec(who) ?? [])[1]!;
    expect(sid).toBeTruthy();
    // A scratch folder under the worktree's tmp/, never the real sign-in folder. It inherits other people's entries
    // from tmp/, and gets one of its own for Everyone, as a folder someone shared would.
    const scratchRoot = join(import.meta.dir, "../tmp");
    mkdirSync(scratchRoot, { recursive: true });
    const scratch = mkdtempSync(join(scratchRoot, "dacl-"));
    try {
      const config = join(scratch, "cfg");
      mkdirSync(config);
      expect(childProcess.spawnSync(join(SYSTEM32, "icacls.exe"), [config, "/grant", "*S-1-1-0:(R)", "/q"]).status).toBe(0);
      expect(daclOf(config)).not.toMatch(/^D:P/);

      const env = { RIGHTNOW_CONFIG_DIR: config };
      store.writePending(PENDING(api.url), env);
      // Protected from inheritance, one entry: this user, full control, for the folder and all it holds.
      expect(daclOf(config)).toMatch(new RegExp(`^D:PA?I?\\(A;OICI;FA;;;${sid}\\)$`));
      // The record inside lets in this user alone too, through the folder.
      expect(daclOf(store.pendingPath(env))).toMatch(new RegExp(`^D:A?I?\\(A;ID;FA;;;${sid}\\)$`));

      // This user is not locked out: the record reads back, a second write goes through, and all of it can be removed.
      expect(store.readPending(env)).toMatchObject({ user_code: "BCDF-GHJK" });
      store.writePending({ ...PENDING(api.url), user_code: "WXYZ-WXYZ" }, env);
      expect(store.readPending(env)).toMatchObject({ user_code: "WXYZ-WXYZ" });
      await store.clear(env, null);
      expect(readdirSync(config)).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    expect(existsSync(scratch)).toBe(false);
  });

  test.if(process.platform === "win32")("on Windows a folder that cannot be made private saves nothing and names a private folder in the profile", () => {
    const config = join(dir, "config-unprotectable");
    // icacls refuses (a disk with no access lists answers so); whoami still names the user, who owns the folder.
    const refused = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string) =>
      cmd.toLowerCase().endsWith("whoami.exe") ? { status: 0, stdout: '"pc\\user","S-1-5-21-1-2-3-1001"\r\n', stderr: "" }
      : cmd.toLowerCase().endsWith("powershell.exe") ? ownerAnswer("S-1-5-21-1-2-3-1001")
      : { status: 5, stdout: "", stderr: "" }) as never);
    let thrown: unknown;
    try {
      thrown = thrownBy(() => store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config }));
    } finally {
      refused.mockRestore();
    }
    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as CliError).code).toBe("local_write");
    expect((thrown as CliError).data).toEqual({ reason: "not_writable" });
    expect((thrown as CliError).hint).toBe(HINT);
    expect(readdirSync(config)).toEqual([]);
  });

  test.if(process.platform === "win32")("on Windows a folder that holds other files is left as it is and saves nothing", () => {
    // A scratch folder under the worktree's tmp/, as a folder named by hand would be: a file of someone else's, a
    // subfolder with one more, and a record an older sign-in saved there.
    const scratchRoot = join(import.meta.dir, "../tmp");
    mkdirSync(scratchRoot, { recursive: true });
    const scratch = mkdtempSync(join(scratchRoot, "dacl-"));
    try {
      const config = join(scratch, "shared");
      mkdirSync(join(config, "sub"), { recursive: true });
      const notes = join(config, "notes.txt");
      const child = join(config, "sub", "child.txt");
      writeFileSync(notes, "theirs");
      writeFileSync(child, "theirs");
      writeFileSync(join(config, "pending-sign-in.json"), "{}");
      const acls = () => ({ config: daclOf(config), notes: daclOf(notes), sub: daclOf(join(config, "sub")), child: daclOf(child) });
      const before = acls();
      expect(before.notes).toMatch(/^D:/);

      const thrown = thrownBy(() => store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config }));
      expect(thrown).toBeInstanceOf(CliError);
      expect((thrown as CliError).code).toBe("local_write");
      expect((thrown as CliError).data).toEqual({ reason: "not_writable" });
      expect((thrown as CliError).message).toBe("The sign-in's folder holds other files, so the CLI left it as it is and did not save the sign-in.");
      expect((thrown as CliError).hint).toBe(HINT);
      // Nobody lost access to anything in it, and nothing in it changed.
      expect(acls()).toEqual(before);
      expect(readdirSync(config).sort()).toEqual(["notes.txt", "pending-sign-in.json", "sub"]);
      expect(readFileSync(join(config, "pending-sign-in.json"), "utf8")).toBe("{}");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test.if(process.platform === "win32")("on Windows this user is made the folder's owner, also when its list is private already, and a refused owner saves nothing", () => {
    const sid = "S-1-5-21-1-2-3-1001";
    for (const answer of [0, 5]) {
      const config = join(dir, `config-owner-${answer}`);
      const calls: string[][] = [];
      // The folder's list already lets in this user alone: only its owner is left to set.
      const owned = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, args: string[]) => {
        if (cmd.toLowerCase().endsWith("whoami.exe")) return { status: 0, stdout: `"pc\\user","${sid}"\r\n`, stderr: "" };
        if (cmd.toLowerCase().endsWith("powershell.exe")) return ownerAnswer(sid);
        calls.push(args);
        if (args[1] === "/save") writeFileSync(args[2]!, Buffer.from(`cfg\r\nD:PAI(A;OICI;FA;;;${sid})\r\n`, "utf16le"));
        return { status: args[1] === "/setowner" ? answer : 0, stdout: "", stderr: "" };
      }) as never);
      let thrown: unknown;
      try {
        thrown = thrownBy(() => store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config }));
      } finally {
        owned.mockRestore();
      }
      expect(calls.filter((a) => a[1] === "/setowner"), String(answer)).toEqual([[config, "/setowner", `*${sid}`, "/q"]]);
      expect(calls.filter((a) => a[1] !== "/save" && a[1] !== "/setowner"), String(answer)).toEqual([]);
      if (answer === 0) {
        expect(thrown).toBeUndefined();
        expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toMatchObject({ user_code: "BCDF-GHJK" });
      } else {
        expect(thrown).toBeInstanceOf(CliError);
        expect((thrown as CliError).code).toBe("local_write");
        expect((thrown as CliError).data).toEqual({ reason: "not_writable" });
        expect(readdirSync(config)).toEqual([]);
      }
    }
  });

  test.if(process.platform === "win32")("on Windows a process running as a service account keeps its own entry, named by its alias", () => {
    const config = join(dir, "config-service");
    const removed: string[][] = [];
    let saves = 0;
    // whoami names LocalSystem; icacls answers as Windows does, with SDDL naming that account SY.
    const system = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, args: string[]) => {
      if (cmd.toLowerCase().endsWith("whoami.exe")) return { status: 0, stdout: '"nt authority\\system","S-1-5-18"\r\n', stderr: "" };
      if (cmd.toLowerCase().endsWith("powershell.exe")) return ownerAnswer("SY");
      if (args[1] === "/save") {
        const dacl = ++saves === 1 ? "D:AI(A;OICIID;FA;;;SY)(A;OICIID;0x1200a9;;;BU)" : "D:PAI(A;OICI;FA;;;SY)";
        writeFileSync(args[2]!, Buffer.from(`cfg\r\n${dacl}\r\n`, "utf16le"));
      }
      if (args[1]?.startsWith("/remove")) removed.push(args);
      return { status: 0, stdout: "", stderr: "" };
    }) as never);
    try {
      store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config });
    } finally {
      system.mockRestore();
    }
    expect(removed).toEqual([]);
    expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toMatchObject({ user_code: "BCDF-GHJK" });
  });

  test.if(process.platform === "win32")("on Windows a named folder another user owns, or whose owner cannot be read, is left as it is and saves nothing", () => {
    const sid = "S-1-5-21-1-2-3-1001";
    const cases: [string, { status: number; stdout: string; stderr: string }, string | null][] = [
      ["theirs", ownerAnswer("S-1-5-21-1-2-3-1002"), "The sign-in's folder belongs to another user, so the sign-in was not saved."],
      ["unread", { status: 1, stdout: "", stderr: "" }, "The CLI could not read who owns the sign-in's folder, so the sign-in was not saved."],
      // The administrators and the system can take any folder already: a folder made in an elevated shell is taken.
      ["admins", ownerAnswer("BA"), null],
      ["mine", ownerAnswer(sid), null],
    ];
    for (const [name, answer, refusal] of cases) {
      // A shared path another account made first: there already, and empty.
      const config = join(dir, `config-owned-${name}`);
      mkdirSync(config, { recursive: true });
      const changes: string[][] = [];
      let saves = 0;
      const owned = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, args: string[]) => {
        if (cmd.toLowerCase().endsWith("whoami.exe")) return { status: 0, stdout: `"pc\\user","${sid}"\r\n`, stderr: "" };
        if (cmd.toLowerCase().endsWith("powershell.exe")) return answer;
        if (args[1] === "/save") {
          const dacl = ++saves === 1 ? "D:AI(A;OICIID;FA;;;BA)" : `D:PAI(A;OICI;FA;;;${sid})`;
          writeFileSync(args[2]!, Buffer.from(`cfg\r\n${dacl}\r\n`, "utf16le"));
        } else changes.push(args);
        return { status: 0, stdout: "", stderr: "" };
      }) as never);
      let thrown: unknown;
      try {
        thrown = thrownBy(() => store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config }));
      } finally {
        owned.mockRestore();
      }
      if (refusal === null) {
        expect(thrown, name).toBeUndefined();
        expect(changes.some((a) => a[1] === "/setowner"), name).toBe(true);
        expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config }), name).toMatchObject({ user_code: "BCDF-GHJK" });
      } else {
        expect(thrown, name).toBeInstanceOf(CliError);
        expect((thrown as CliError).code, name).toBe("local_write");
        expect((thrown as CliError).data, name).toEqual({ reason: "not_writable" });
        expect((thrown as CliError).message, name).toBe(refusal);
        expect((thrown as CliError).hint, name).toBe(HINT);
        // Its access list and owner stay as they were, and nothing went into it.
        expect(changes, name).toEqual([]);
        expect(readdirSync(config), name).toEqual([]);
      }
    }
  });

  test.if(process.platform === "win32")("on Windows the owner of a named folder is read from Windows itself, for the folder named", () => {
    const scratchRoot = join(import.meta.dir, "../tmp");
    mkdirSync(scratchRoot, { recursive: true });
    const scratch = mkdtempSync(join(scratchRoot, "owner-"));
    const asked: { cmd: string; path: string | undefined; modules: string | undefined }[] = [];
    const real = childProcess.spawnSync;
    const seen = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, args: string[], opts: { env?: Record<string, string> }) => {
      if (cmd.toLowerCase().endsWith("powershell.exe")) asked.push({ cmd, path: opts?.env?.RIGHTNOW_OWNER_OF, modules: opts?.env?.PSModulePath });
      return (real as (...a: unknown[]) => unknown)(cmd, args, opts);
    }) as never);
    try {
      const config = join(scratch, "cfg");
      store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config });
      expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toMatchObject({ user_code: "BCDF-GHJK" });
      // Windows PowerShell from System32, never one found on PATH, with the folder in its environment, not its command.
      expect(asked.map((a) => a.path)).toEqual([config]);
      expect(asked[0]!.modules).toBe(join(SYSTEM32, "WindowsPowerShell", "v1.0", "Modules"));
      expect(asked[0]!.cmd.toLowerCase()).toBe(join(SYSTEM32, "WindowsPowerShell", "v1.0", "powershell.exe").toLowerCase());
    } finally {
      seen.mockRestore();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test.if(process.platform !== "win32")("on POSIX a folder another user owns saves nothing", () => {
    const config = join(dir, "config-theirs");
    mkdirSync(config, { recursive: true });
    const real = fs.lstatSync;
    const theirs = spyOn(fs, "lstatSync").mockImplementation(((path: fs.PathLike, ...rest: unknown[]) => {
      const st = (real as (...a: unknown[]) => fs.Stats)(path, ...rest);
      return st && String(path) === config ? Object.assign(Object.create(Object.getPrototypeOf(st)), st, { uid: (process.getuid?.() ?? 0) + 1 }) : st;
    }) as never);
    let thrown: unknown;
    try {
      thrown = thrownBy(() => store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config }));
    } finally {
      theirs.mockRestore();
    }
    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as CliError).code).toBe("local_write");
    expect((thrown as CliError).hint).toBe(HINT);
    expect(readdirSync(config)).toEqual([]);
  });

  test("a RIGHTNOW_CONFIG_DIR that is not a full path saves nothing in the folder the command runs in", async () => {
    // The folder the command runs in, often a git repo: a shell or a .env file may leave %VAR% or ~ as typed.
    const cwd = mkdtempSync(join(dir, "cwd-"));
    for (const config of ["%LOCALAPPDATA%\\rightnow", "~/.rightnow", "rightnow-config", join(cwd, "%USERNAME%", "rightnow")]) {
      const r = await cli(config, ["login", "--device", "--json"], cwd);
      expect(r.code, config).toBe(EXIT.machine);
      const body = JSON.parse(r.out.trim());
      expect(body.error.code, config).toBe("local_write");
      expect(body.error.data, config).toEqual({ reason: "not_writable" });
      expect(body.error.message, config).toBe("RIGHTNOW_CONFIG_DIR is not a full path, so the CLI did not use it.");
      expect(body.error.hint, config).toBe(HINT);
      expect(readdirSync(cwd), config).toEqual([]);
    }
    // Nor is a sign-in ever read from there.
    const read = thrownBy(() => store.readPending({ RIGHTNOW_CONFIG_DIR: "rightnow-config" }));
    expect((read as CliError).code).toBe("local_write");
  });
});

describe("a pair the server issued that this machine refuses to save", () => {
  test.if(process.platform === "win32")("a refresh in a named folder another user owns is refused before it is sent, as local_write, and nothing is spent or revoked", async () => {
    const config = join(dir, "config-refresh-theirs");
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: config, RIGHTNOW_KEYCHAIN: "off" };
    // A sign-in from the fake, its access token at its end, saved while the folder was this user's.
    const headers = { "content-type": "application/json" };
    await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers });
    api.approve();
    const issued = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers })).json();
    const creds = { ...toCredentials(api.url, issued), expires_utc: "2026-01-01T00:00:00Z" };
    await store.write(creds, env, null);
    const saved = readFileSync(join(config, "credentials.json"), "utf8");
    const session = await current(env);
    // From here on Windows names another user as the folder's owner.
    const real = childProcess.spawnSync;
    const theirs = spyOn(childProcess, "spawnSync").mockImplementation(((cmd: string, ...rest: unknown[]) =>
      cmd.toLowerCase().endsWith("powershell.exe") ? ownerAnswer("S-1-5-21-1-2-3-1002") : (real as (...a: unknown[]) => unknown)(cmd, ...rest)) as never);
    const refreshes = api.refreshes;
    const revokedBefore = api.revoked.length;
    let thrown: unknown;
    try {
      thrown = await authed(session, { method: "GET", path: "/me" }).then(
        () => undefined,
        (e: unknown) => e,
      );
    } finally {
      theirs.mockRestore();
    }
    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as CliError).code).toBe("local_write");
    expect((thrown as CliError).message).toBe("The sign-in's folder belongs to another user, so the sign-in was not saved.");
    // The folder is checked before the refresh token is spent, so the token is never sent and nothing is revoked:
    // the sign-in saved here still works once the folder is this user's again.
    expect(api.refreshes).toBe(refreshes);
    expect(api.revoked.slice(revokedBefore)).toEqual([]);
    expect(readFileSync(join(config, "credentials.json"), "utf8")).toBe(saved);
  }, 30_000);
});

describe("a sign-in kept in the keychain", () => {
  test("when its record cannot be saved, the keychain entry goes too and the tokens never go to the file", async () => {
    const config = join(dir, "config-vault");
    const env = { RIGHTNOW_CONFIG_DIR: config };
    const held = new Map<string, string>();
    const vault = {
      get: async (name: string) => held.get(name) ?? null,
      set: async (name: string, value: string) => void held.set(name, value),
      delete: async (name: string) => held.delete(name),
    };
    const creds = { api: api.url, access_token: "at_test_0123456789abcdef", refresh_token: "rt_test_0123456789abcdef", expires_utc: "2030-01-01T00:00:00Z", workspace: { id: "ws_test", name: "Test" } };
    // The record that points to the keychain cannot take its name once (a refused rename no wait changes, as a read-only
    // disk answers; Windows' EACCES may be another program holding the record, and is waited out): a second try would work.
    const realRename = fs.renameSync;
    let renames = 0;
    const once = spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (renames++ === 0) throw Object.assign(new Error("EROFS: read-only file system, rename"), { code: "EROFS", syscall: "rename" });
      realRename(from, to);
    }) as never);
    let thrown: unknown;
    try {
      await store.write(creds, env, vault);
    } catch (e) {
      thrown = e;
    } finally {
      once.mockRestore();
    }
    expect(thrown).toBeInstanceOf(CliError);
    expect((thrown as CliError).code).toBe("local_write");
    expect((thrown as CliError).data).toEqual({ cause: "permission", reason: "not_writable" });
    expect(held.size).toBe(0);
    expect(readdirSync(config)).toEqual([]);
  });
});

describe("a write that dies half way", () => {
  test("a sign-in's temporary file whose process is gone is removed on the next write and on sign-out; a live writer's stays, and so does any other file", async () => {
    const config = join(dir, "config-stale");
    mkdirSync(config, { recursive: true });
    const env = { RIGHTNOW_CONFIG_DIR: config };
    const gone = Bun.spawnSync(["bun", "-e", "0"]).pid;
    const live = Bun.spawn(["bun", "-e", "setTimeout(() => {}, 60000)"], { stdout: "ignore", stderr: "ignore" });
    try {
      writeFileSync(join(config, `credentials.json.${gone}.tmp`), '{"access_token":"half');
      writeFileSync(join(config, `pending-sign-in.json.${live.pid}.tmp`), "{");
      store.writePending(PENDING(api.url), env);
      expect(readdirSync(config).sort()).toEqual(["pending-sign-in.json", `pending-sign-in.json.${live.pid}.tmp`]);

      // Files that are not the CLI's stay, whatever their names: a folder named by hand may hold them.
      writeFileSync(join(config, `credentials.json.${gone}.tmp`), '{"access_token":"half');
      writeFileSync(join(config, "notes.txt"), "kept");
      writeFileSync(join(config, `report.${gone}.tmp`), "theirs");
      await store.clear(env, null);
      expect(readdirSync(config).sort()).toEqual(["notes.txt", `pending-sign-in.json.${live.pid}.tmp`, `report.${gone}.tmp`].sort());
    } finally {
      live.kill();
    }
  });

  test("the record is on disk before it takes its name", () => {
    const config = join(dir, "config-fsync");
    const order: string[] = [];
    const realSync = fs.fsyncSync;
    const realRename = fs.renameSync;
    const synced = spyOn(fs, "fsyncSync").mockImplementation(((fd: number) => {
      order.push("fsync");
      realSync(fd);
    }) as never);
    const renamed = spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      order.push("rename");
      realRename(from, to);
    }) as never);
    try {
      store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config });
    } finally {
      synced.mockRestore();
      renamed.mockRestore();
    }
    expect(order.indexOf("fsync")).toBeGreaterThan(-1);
    expect(order.indexOf("fsync")).toBeLessThan(order.indexOf("rename"));
  });

  // A Windows user without developer mode may not make links at all.
  test.if(process.platform !== "win32")("a link put at the temporary name is never followed", () => {
    const config = join(dir, "config-link");
    // Start with a private folder so the refusal for shared folders does not mask this check.
    mkdirSync(config, { recursive: true, mode: 0o700 });
    const outside = join(dir, "outside.txt");
    writeFileSync(outside, "theirs");
    symlinkSync(outside, join(config, `pending-sign-in.json.${process.pid}.tmp`));
    store.writePending(PENDING(api.url), { RIGHTNOW_CONFIG_DIR: config });
    expect(readFileSync(outside, "utf8")).toBe("theirs");
    expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toMatchObject({ user_code: "BCDF-GHJK" });
    expect(readdirSync(config)).toEqual(["pending-sign-in.json"]);
  });
});

describe("an unexpected write refused anywhere", () => {
  const errno = (code: string) => Object.assign(new Error(`${code}: cannot write '/srv/kits/kit-run_abc123/model.bin'`), { code });

  test("a refused write under HOME names only RightNow's folder on screen and in error.data.folder", async () => {
    const home = join(dir, "private-home"), log = join(dir, "requests.jsonl");
    const key = process.platform === "win32" ? "USERPROFILE" : "HOME", saved = process.env[key];
    writeFileSync(log, '{"time":101,"input_tokens":3,"output_tokens":2}\n');
    for (const name of ["rightnow", "rightnow-other"]) mkdirSync(join(home, name, "private-job"), { recursive: true });
    const lines: string[] = [];
    const io = spyOn(output, "processIo").mockImplementation(json => ({ json, out: s => lines.push(s), err: s => lines.push(s) }));
    const write = spyOn(fs, "writeFileSync").mockImplementation(path => {
      throw Object.assign(errno("EROFS"), { syscall: "open", path });
    });
    const answer = async (name: string, format: string) => {
      lines.length = 0;
      expect(await main(["trace", "import", log, "--out", join(home, name, "private-job", "sample.json"), format])).toBe(EXIT.machine);
      return lines.join("\n");
    };
    try {
      process.env[key] = home;
      const plain = await answer("rightnow", "--human");
      expect(plain).toContain("~/rightnow");
      const json = await answer("rightnow", "--json"), { error } = JSON.parse(json);
      expect(error).toMatchObject({ code: "local_write", data: { reason: "not_writable", folder: "~/rightnow" } });
      for (const words of [plain, error.hint]) {
        expect(words).toContain("Make that folder writable");
        if (process.platform !== "win32") expect(words).toContain("set HOME");
      }
      expect(error.message + error.hint).not.toContain("~/rightnow");
      const other = await answer("rightnow-other", "--json");
      expect(JSON.parse(other).error.data).toEqual({ reason: "not_writable" });
      expect(plain + json + other).not.toMatch(/private-home|private-job|sample\.json|rightnow-other/);
    } finally {
      if (saved === undefined) delete process.env[key]; else process.env[key] = saved;
      write.mockRestore();
      io.mockRestore();
    }
  });

  test("a full disk is local_write disk_full, a folder this user cannot write is not_writable, no path in either", () => {
    const full = describeUnexpected(errno("ENOSPC"));
    expect(full.code).toBe("local_write");
    expect(full.exit).toBe("machine");
    expect(full.data).toEqual({ reason: "disk_full" });
    expect(describeUnexpected(errno("EDQUOT")).data).toEqual({ reason: "disk_full" });
    for (const code of ["EACCES", "EPERM", "EROFS", "ENOTDIR", "EISDIR"]) {
      const e = describeUnexpected(errno(code));
      expect(e.code, code).toBe("local_write");
      expect(e.data, code).toEqual({ reason: "not_writable" });
    }
    const body = JSON.stringify(errorBody("kit pull", describeUnexpected(errno("EACCES"))));
    expect(body).not.toContain("/srv/kits");
    expect(body).toContain("--dir");
    expect(body).toContain("--out");
    expect(body.toLowerCase()).not.toContain("report");
    // A failure caught this far up cannot know what stayed on disk, so the hint never says nothing was kept.
    expect(body).not.toContain("Nothing was kept");
  });

  test("a refused read or process call is never named a refused write", () => {
    const failed = (code: string, syscall: string) => describeUnexpected(Object.assign(new Error(`${code}: ${syscall}`), { code, syscall }));
    const calls: [string, string][] = [["EISDIR", "read"], ["ENOTDIR", "scandir"], ["EACCES", "opendir"], ["EPERM", "kill"], ["EACCES", "spawn"], ["EACCES", "uv_spawn"], ["EACCES", "connect"], ["EACCES", "listen"]];
    for (const [code, syscall] of calls) {
      expect(failed(code, syscall).code, `${code} ${syscall}`).toBe("internal");
    }
    // The same answers from a write still are.
    expect(failed("EISDIR", "open").code).toBe("local_write");
    expect(failed("ENOTDIR", "mkdir").code).toBe("local_write");
    expect(failed("ENOSPC", "write").data).toEqual({ reason: "disk_full" });
  });

  test("trace import of a folder is not a refused write", async () => {
    const folder = join(dir, "a-log-folder");
    mkdirSync(folder, { recursive: true });
    const config = join(dir, "config-ok");
    mkdirSync(config, { recursive: true });
    const r = await cli(config, ["trace", "import", folder, "--out", join(dir, "t.json"), "--json"]);
    const body = JSON.parse(r.out.trim());
    expect(body.ok).toBe(false);
    expect(body.error.code).not.toBe("local_write");
    expect(r.code).not.toBe(EXIT.machine);
  });

  test("any other error stays internal", () => {
    expect(describeUnexpected(new Error("boom")).code).toBe("internal");
    expect(describeUnexpected(Object.assign(new Error("x"), { code: "ECONNRESET" })).code).toBe("internal");
  });

  test("local_write is never safe to retry unchanged", () => {
    const body = errorBody("login", describeUnexpected(errno("ENOSPC"))) as { error: { retry_safe: boolean; exit: number } };
    expect(body.error.retry_safe).toBe(false);
    expect(body.error.exit).toBe(EXIT.machine);
  });
});
