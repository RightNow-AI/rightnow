/** On the Linux build host, redirect stdout from
 * bun --no-env-file scripts/own-first.ts PATH_TO_LAID_ROW PATH_TO_RUNNER_RELEASE
 * Run the same command with --confirm on a clean Linux installation, feeding it that output on stdin.
 * Only the second successful trial updates the list, before bundling and signing. */
import { dlopen, FFIType } from "bun:ffi";
import assert from "node:assert/strict";
import { closeSync, constants, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { PassThrough } from "node:stream";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import type { Io } from "../src/core/output.ts";
import { lockAt } from "../src/kit/local.ts";
import { openKitFolders } from "../src/kit/readonly.ts";
import { uninstall } from "../src/leave.ts";
import { REAL_SETUP } from "../src/setup/agent.ts";
import { connectHere, frameworkHere, ownRoot } from "../src/own/command.ts";
import { connect } from "../src/own/connect.ts";
import { environmentsOf, firstPython, firstViews, folderName, installedPython, laidPython, pythonRoot, rowFor, rowSha, versionOf, type FirstFiles } from "../src/own/environment.ts";
import * as own from "../src/own/leave.ts";
import { askWall, releaseIn, runnerId } from "../src/own/runner.ts";
import { wire, type Ask, type Offer } from "../src/own/wire.ts";
import rows from "../src/own/environments.json" with { type: "json" };
import lists from "../src/own/first-files.json" with { type: "json" };

/** Linux inotify watches the files opened by descendants too. Lost events invalidate the entire observation. */
async function opened(at: string, run: () => Promise<void>): Promise<Set<string>> {
  const libc = dlopen("libc.so.6", {
    inotify_init1: { args: [FFIType.i32], returns: FFIType.i32 },
    inotify_add_watch: { args: [FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  });
  const fd = libc.symbols.inotify_init1(0x80000 | 0x800); // CLOEXEC | NONBLOCK
  if (fd < 0) { libc.close(); throw Error("Could not start the file watch."); }
  const dirs = new Map<number, string>(), files = new Set<string>(), buf = Buffer.alloc(256 * 1024);
  const drain = () => {
    for (;;) {
      let n: number;
      try { n = readSync(fd, buf); } catch (e) { if ((e as NodeJS.ErrnoException).code === "EAGAIN") return; throw e; }
      if (!n) throw Error("The watch ended.");
      for (let i = 0; i < n;) {
        const dir = dirs.get(buf.readInt32LE(i)), mask = buf.readUInt32LE(i + 4), size = buf.readUInt32LE(i + 12);
        if (dir === undefined || (mask & 0xc000)) throw Error("Incomplete file watch.");
        if (!(mask & 0x40000000) && size) files.add(relative(at, join(dir, buf.toString("utf8", i + 16, i + 16 + size).split("\0")[0]!)));
        i += 16 + size;
      }
    }
  };
  try {
    const entries = readdirSync(at, { recursive: true, withFileTypes: true });
    for (const dir of [at, ...entries.filter(d => d.isDirectory()).map(d => join(d.parentPath, d.name))]) {
      const wd = libc.symbols.inotify_add_watch(fd, Buffer.from(dir + "\0"), 0x20); // IN_OPEN
      if (wd < 0) throw Error("Could not watch the whole installation.");
      dirs.set(wd, dir);
    }
    let error: unknown;
    const poll = setInterval(() => { try { drain(); } catch (e) { error = e; } }, 100);
    try { await run(); } finally { clearInterval(poll); }
    if (error) throw error;
    drain();
    // Imports can stat a source but open its bytecode. Keep that source and aliases of opened files.
    for (const d of entries) {
      const path = join(d.parentPath, d.name), name = relative(at, path);
      if (d.isSymbolicLink() && files.has(relative(at, realpathSync(path)))) files.add(name);
    }
    for (const file of files) if (file.endsWith(".pyc")) {
      const source = file.replace(/\/__pycache__\/(.+)\.cpython-\d+(?:\.opt-\d+)?\.pyc$/, "/$1.py");
      if (existsSync(join(at, source))) files.add(source);
    }
    return files;
  } finally { if (fd >= 0) closeSync(fd); libc.close(); }
}

const [, , folder, release, mode, killAt] = Bun.argv;
if (process.platform !== "linux" || !folder || !release || (mode && mode !== "--confirm" && mode !== "--kill"))
  throw Error("Supply the installed row and the runner release on Linux.");
const at = realpathSync(folder), root = dirname(at), name = basename(at);
if (mode === "--kill") {
  const home = dirname(dirname(root));
  assert(basename(home) === "home" && /^\.trial-[a-zA-Z0-9]{6}$/.test(basename(dirname(home))));
  assert.equal(process.env.HOME, home);
}
const e = environmentsOf(rows).flatMap(e => e.targets?.length ? e.targets.map(target => rowFor([e], { ...e, driver: null, target })) : [e])
  .find(e => e && folderName(rowSha(e)) === name);
if (!e || e.system !== "linux") throw Error("No matching Linux row.");
const python = await laidPython(root, e, true);
if (!python) throw Error("The installed row did not pass.");
const runner = releaseIn(realpathSync(release), python);
if (!runner) throw Error("The runner is not this release.");
const env = { PATH: "/usr/bin:/bin" }, signal = new AbortController().signal;
const cuts = ["marked", "linking", "linked", "ready", "runtime", "wall", "question", "yes", "offer", "start", "reading", "read_failed", "confirmed"];
function reached(step: string) {
  if (mode !== "--kill" || step !== killAt) return;
  writeSync(1, step);
  process.kill(process.pid, "SIGKILL");
}
const meter = () => ({ heard(n: number, total: number) { reached(!n ? "marked" : n === total ? "linked" : "linking"); }, stop() {} });

async function probe(executable: string, first?: true) {
  const { id, build } = e!.runtime;
  const { runtime } = await frameworkHere(executable, [{ id, builds: [build] }], env, { ours: true, first });
  if (runtime.id !== id || runtime.version !== build || runtime.own_build) throw Error("Runtime probe failed.");
  reached("runtime");
  const wall = mkdtempSync(join(root, ".trial-"));
  try {
    const found = await askWall({ ...runner!, python: executable }, wall, env);
    if (typeof found === "string") throw Error("The GPU or isolation probe failed.");
    reached("wall");
    return { runtime, found };
  } finally { rmSync(wall, { recursive: true, force: true }); }
}

async function trace() {
  let expected: Awaited<ReturnType<typeof probe>> | undefined;
  const files = await opened(at, async () => { expected = await probe(python!); });
  if (!files.size) throw Error("The probes opened no files in the installed row.");
  files.add("python/bin/python3");
  files.add(relative(at, realpathSync(python!)));
  files.add(`python/lib/python${versionOf(e!.python)!.split(".").slice(0, 2).join(".")}/os.py`);
  const entry: FirstFiles = { row: rowSha(e!), runner: runnerId(runner!).sha256, files: [...files].sort() };
  if (mode === "--confirm") assert.deepEqual(await Bun.stdin.json(), entry, "The two installations did not observe the same files.");
  const view = await firstPython(root, e!, entry, signal, meter);
  try {
    const dir = dirname(dirname(dirname(view.probe)));
    for (const file of files) assert(lstatSync(join(dir, file)).isFile());
    const outside = await opened(at, async () => {
      const inside = await opened(dir, async () => {
        assert.deepEqual(await probe(view.probe, true), expected, "The restricted probes gave a different answer.");
      });
      assert(inside.size > 0);
      for (const file of inside) assert(files.has(file) || file === relative(dir, view.probe + "._pth"), "Unlisted file in the probe view.");
    });
    assert.equal(outside.size, 0, "A restricted probe opened the original installation.");
  } finally { view.close(); }
  return entry;
}

/** A Start during the read, entirely in memory. Any other request, including a grant or a download, fails the trial. */
async function failedRead(place: string, entry: FirstFiles, change?: () => void) {
  const have = installedPython(place, e!);
  assert(have);
  const view = await firstPython(place, e!, entry, signal, meter);
  try {
    reached("ready");
    const { runtime, found } = await probe(view.probe, true);
    const runs = mkdtempSync(join(place, ".offer-")), until = Date.now() + 3_600_000;
    const id = "11111111-1111-4111-8111-111111111111", ref = "r".repeat(32);
    const requests: string[] = [], start = Promise.withResolvers<void>();
    let accepted = false, key: string | undefined, closed = false;
    const unexpected = async (): Promise<never> => { requests.push("model access"); throw Error("Unexpected model access."); };
    // Hold the real manifest read until the order crosses the first offer. No dependence on disk speed.
    const read = new AbortController();
    const whole = start.promise.then(() => have.read(read.signal, () => ({
      heard(n) {
        if (!n) return;
        reached("reading");
        // The kill trials reuse a verified copy. Interrupt the real read to reach the two withdrawal checkpoints.
        if (!change) read.abort();
      }, stop() {},
    })));
    const ask: Ask = async <T>(request: Parameters<Ask>[0]) => {
      const body = request.body as Offer;
      requests.push(`${request.method} ${request.path} ${body?.python_read}`);
      assert(accepted && request.method === "POST" && request.path === "/own-machines");
      const reply = (value: unknown) => ({ body: value as T, status: 200, headers: new Headers() });
      if (requests.length === 1) {
        assert.equal(body.python_read, "getting_ready");
        assert.equal(body.ready, "no_runtime");
        key = body.machine_key;
        reached("offer");
        change?.();
        return reply({ machine_ref: ref, code: "AB12", until_utc: body.until_utc, expires_utc: body.until_utc, poll_after_s: 1,
          order: { id, model: { repo: "trial/model", revision: "a".repeat(40) }, started_by: null, ends_by: body.until_utc, own_code: false } });
      }
      assert.equal(requests.length, 2);
      assert.equal(body.machine_key, key);
      assert.equal(body.machine_ref, ref);
      assert.equal(body.python_read, "read_failed");
      reached("read_failed");
      closed = true;
      return reply({ withdrawn: true });
    };
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 600_000);
    try {
      await assert.rejects(connect({
        root: runs, env, runner: { ...runner!, python: have.python }, runtime, tested: { python: view.probe, found },
        python_read: { probe: view.probe, whole }, own_python_read: true, wire: wire(ask, "https://trial.invalid"),
        account_id: id, workspace: "trial", machine: { vendor: e!.maker, chip: null, count: 1, memory_gb: null, os: e!.system, arch: e!.arch, os_major: 0 },
        version: runner!.version, until, caps: { seconds: 60, memory_bytes: 1e9, disk_bytes: 1e9 },
        signal: controller.signal, person: true, variables: async () => [], gpuUse: async () => [{ busy: false, memory_used_mib: 0 }],
        access: unexpected, head: unexpected,
        confirm: async () => { assert(!accepted); reached("question"); return true; }, given() { accepted = true; reached("yes"); },
        say() {}, show() {}, async sleep() { reached("start"); start.resolve(); await whole.catch(() => false); },
      }), (x: unknown) => x instanceof CliError && x.data?.reason === "python_read_failed" && !x.hint?.includes("did not confirm"));
      assert.deepEqual(requests, ["POST /own-machines getting_ready", "POST /own-machines read_failed"]);
      assert(closed && !existsSync(join(runs, "offer.json")) && !existsSync(join(runs, id)));
      reached("confirmed");
    } finally { clearTimeout(timeout); }
  } finally { view.close(); }
}

const homeEnv = (home: string) => ({ HOME: home, USERPROFILE: home, PATH: "", XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"), RIGHTNOW_KEYCHAIN: "off" });
const io: Io = { entry: "shell", json: false, out() {}, err() {} };
async function recover(home: string, how: string) {
  const env = homeEnv(home), bin = join(home, "bin/rightnow");
  if (how === "uninstall") {
    const input = new PassThrough(), output = new PassThrough();
    output.on("data", (b: Buffer) => { if (b.toString().includes("[y/N]")) input.write("y\n"); });
    const answer = await uninstall(parse(["uninstall"]), io, { env, cwd: home, program: bin, person: true, keyboard: { input, output },
      sys: { ...REAL_SETUP, env, home, bin, program: bin, which: () => null }, own, out: async () => true });
    assert(!answer.exit);
  } else {
    const refusal = Error("End of the local trial.");
    const command = connectHere(parse(how === "stop" ? ["connect", "--stop"] : ["connect"], new Set(["stop"])), io, {
      env, person: false, python: null, system: { system: e!.system, arch: e!.arch }, wall_hint: () => null,
      gpus: async () => { throw refusal; }, session: async () => { throw Error("Unexpected sign-in."); },
    });
    if (how === "restart") await assert.rejects(command, (x: unknown) => x === refusal);
    else assert(!(await command).exit);
  }
  const place = pythonRoot(env);
  assert(!existsSync(place) || !readdirSync(place).some(n => n.startsWith(".first-") || n.startsWith(".view-")), `Left a view after ${how}.`);
}

async function trial(entry: FirstFiles) {
  // Mutate a private copy. Never change the installed files, including by a hard link in the view.
  const temp = mkdtempSync(join(root, ".trial-")), home = join(temp, "home"), local = homeEnv(home), place = pythonRoot(local);
  try {
    const copy = join(place, name), record = copy + ".json";
    mkdirSync(place, { recursive: true, mode: 0o700 });
    cpSync(at, copy, { recursive: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE });
    openKitFolders(copy);
    copyFileSync(at + ".json", record);
    assert(await laidPython(place, e!, true));
    const listed = new Set(entry.files);
    const files = readdirSync(copy, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
      .map(f => relative(copy, join(f.parentPath, f.name))).filter(f => f.startsWith("python/"));
    const early = files.find(f => listed.has(f)), later = files.find(f => !listed.has(f));
    assert(early && later, "Need both a listed and an unlisted file.");
    function change(file: string) {
      const path = join(copy, file), saved = join(temp, "saved");
      assert.equal(realpathSync(path), path);
      renameSync(path, saved);
      writeFileSync(path, "changed", { flag: "wx" });
      return () => renameSync(saved, path);
    }
    const restore = change(early);
    try {
      await assert.rejects(firstPython(place, e!, entry, signal, meter), (x: unknown) => x instanceof CliError && x.data?.reason === "python_read_failed");
      assert.equal(firstViews(place).length, 0);
    } finally { restore(); }
    let undo: (() => void) | undefined;
    try { await failedRead(place, entry, () => { undo = change(later); }); }
    finally { undo?.(); }
    assert(undo, "The unlisted file was never changed.");

    for (const step of cuts) for (const how of ["restart", "stop", "uninstall"]) {
      const child = Bun.spawn([process.execPath, "--no-env-file", import.meta.path, copy, realpathSync(release!), "--kill", step], {
        env: { ...local, ...env }, stdin: new Blob([JSON.stringify(entry)]), stdout: "pipe", stderr: "inherit",
      });
      const [checkpoint] = await Promise.all([new Response(child.stdout).text(), child.exited]);
      assert.equal(checkpoint, step);
      assert.equal(child.signalCode, "SIGKILL");
      assert.equal(firstViews(place).length, 1);
      // Leave the dead lock and view in place. Keep the test installation out of uninstall and reuse it for the next kill.
      renameSync(copy, join(temp, name));
      renameSync(record, join(temp, name + ".json"));
      await recover(home, how);
      mkdirSync(place, { recursive: true, mode: 0o700 });
      renameSync(join(temp, name), copy);
      renameSync(join(temp, name + ".json"), record);
    }
  } finally { openKitFolders(temp); rmSync(temp, { recursive: true, force: true }); }
}

if (mode === "--kill") {
  assert(killAt && cuts.includes(killAt));
  const local = homeEnv(dirname(dirname(root)));
  assert.equal(pythonRoot(local), root);
  const runs = ownRoot(local);
  mkdirSync(runs, { recursive: true, mode: 0o700 });
  const entry = await Bun.stdin.json() as FirstFiles;
  assert.equal(entry.runner, runnerId(runner).sha256);
  await lockAt(join(runs, "start.lock"), () => failedRead(root, entry));
  throw Error("Missed the kill point.");
} else {
  const entry = await trace();
  await trial(entry);
  if (mode === "--confirm") {
    const previous: readonly FirstFiles[] = lists;
    writeFileSync(join(import.meta.dir, "../src/own/first-files.json"), JSON.stringify([...previous.filter(p => p.row !== entry.row), entry], null, 2) + "\n");
  } else console.log(JSON.stringify(entry));
}
