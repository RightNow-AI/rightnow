import { afterAll, describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setLockBeat, store } from "../src/auth/store.ts";
import { CliError } from "../src/core/errors.ts";

const root = mkdtempSync(join(tmpdir(), "rn-settle-lock-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const envFor = (dir: string) => ({ ...process.env, RIGHTNOW_CONFIG_DIR: dir, RIGHTNOW_KEYCHAIN: "off" });

describe("a strict hold of the settle lock", () => {
  test("a folder not made yet (a first sign-in) is made, and the lock is taken in it", async () => {
    const dir = join(root, "fresh", "cfg");
    const release = await store.lockSettle(envFor(dir), { strict: true });
    expect(existsSync(join(dir, "settle.lock"))).toBe(true);
    release();
    expect(existsSync(join(dir, "settle.lock"))).toBe(false);
  });

  test("a folder that cannot hold a file ends the call as local_write at once, never a hold without the lock", async () => {
    const file = join(root, "afile");
    writeFileSync(file, "x");
    const started = Date.now();
    const err = await store.lockSettle(envFor(join(file, "cfg")), { strict: true }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(CliError);
    expect((err as CliError).code).toBe("local_write");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  test("a denied or read-only folder is distinguished from a missing or invalid one without naming it", async () => {
    const dir = join(root, "refusals", "cfg");
    mkdirSync(dir, { recursive: true });
    const lock = join(dir, "settle.lock");
    const said = async (code: string): Promise<CliError> => {
      const real = fs.openSync;
      const open = spyOn(fs, "openSync").mockImplementation(((p: fs.PathLike, ...rest: unknown[]) => {
        if (String(p) === lock) throw Object.assign(new Error(`${code}: refused, open '${lock}'`), { code, syscall: "open", path: lock });
        return (real as (...a: unknown[]) => number)(p, ...rest);
      }) as typeof fs.openSync);
      try {
        const err = await store.lockSettle(envFor(dir), { strict: true }).then(() => null, (e: unknown) => e);
        expect(err).toBeInstanceOf(CliError);
        return err as CliError;
      } finally {
        open.mockRestore();
      }
    };
    for (const code of ["ENOTDIR", "ENOENT"]) {
      const e = await said(code);
      expect(e.code).toBe("local_write");
      expect(e.data).toEqual({ reason: "not_writable" });
      expect(e.message).toBe("This user cannot write to the sign-in's folder, so the sign-in was not changed.");
      expect(e.message).not.toContain("cannot make files");
      expect(e.hint ?? "").not.toContain(dir);
      expect(e.hint ?? "").not.toContain("Let this user make files");
    }
    for (const code of ["EACCES", "EROFS", "EPERM"]) {
      const denied = await said(code);
      expect(denied.code).toBe("local_write");
      expect(denied.data).toEqual({ cause: "permission", reason: "not_writable" });
      expect(denied.message).toBe("This command lacks permission to change RightNow's local files.");
      expect(denied.hint).toBe("Restore write access to RightNow's private folder.");
      expect(denied.hint).not.toContain(dir);
    }
  });

  test("a hold that is not strict still goes on without a lock there", async () => {
    const file = join(root, "afile2");
    writeFileSync(file, "x");
    const release = await store.lockSettle(envFor(join(file, "cfg")));
    release();
  });
});

describe("a lock whose holder still runs", () => {
  test("is never taken on how long it is held: its holder renews its time, and a waiter waits for it", async () => {
    const dir = join(root, "live-holder");
    setLockBeat(100);
    try {
      const release = await store.lockSettle(envFor(dir), { strict: true });
      // Taken long ago, as a hold through a keychain prompt or a slow save is: the holder renews its time.
      const old = new Date(Date.now() - 130_000);
      utimesSync(join(dir, "settle.lock"), old, old);
      await Bun.sleep(400);
      const started = Date.now();
      const err = await store.lockSettle(envFor(dir), { strict: true, giveUp: () => Date.now() - started > 600 }).then(() => null, (e: unknown) => e);
      expect(err).toBeInstanceOf(CliError);
      expect((err as CliError).message).toBe("The sign-in's lock file is held, and it was not let go in time.");
      expect(existsSync(join(dir, "settle.lock"))).toBe(true);
      release();
      // Once released, the next hold takes it at once.
      (await store.lockSettle(envFor(dir), { strict: true }))();
    } finally {
      setLockBeat();
    }
  });

  test("is taken once its time has not been renewed for two minutes, its process running or not", async () => {
    const dir = join(root, "quiet-holder");
    mkdirSync(dir, { recursive: true });
    // A process that runs (this one) named in a lock nobody renews: a holder that stopped, or an older CLI's lock.
    writeFileSync(join(dir, "settle.lock"), JSON.stringify({ pid: process.pid, id: "quiet" }));
    const old = new Date(Date.now() - 130_000);
    utimesSync(join(dir, "settle.lock"), old, old);
    const started = Date.now();
    (await store.lockSettle(envFor(dir), { strict: true }))();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("a stale lock this user cannot remove", () => {
  // POSIX only: a folder this user may not write keeps its files. Root removes them anyway.
  const posixUser = process.platform !== "win32" && process.getuid?.() !== 0;
  test.skipIf(!posixUser)("ends a strict hold as local_write at once instead of trying it again without a pause", async () => {
    const dir = join(root, "stuck");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "settle.lock"), JSON.stringify({ pid: 4_194_311, id: "left" }));
    chmodSync(dir, 0o555);
    try {
      const started = Date.now();
      const err = await store.lockSettle(envFor(dir), { strict: true }).then(() => null, (e: unknown) => e);
      expect((err as CliError).code).toBe("local_write");
      expect(Date.now() - started).toBeLessThan(5_000);
      // A hold that is not strict goes on without the lock.
      (await store.lockSettle(envFor(dir)))();
    } finally {
      chmodSync(dir, 0o755);
    }
  });
});
