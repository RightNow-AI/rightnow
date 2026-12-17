import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { COMMANDS } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { retrySafe } from "../src/core/codes.ts";
import type { CliError } from "../src/core/errors.ts";
import { regularFile, writeOutFile } from "../src/core/files.ts";
import type { Io, Result } from "../src/core/output.ts";

/**
 * The files the trace commands read and write: only a regular file is read, and --out is checked before any work, so a
 * window, a measure or an import is never lost to a path it cannot write. A refusal names its reason, never the path.
 */

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-trace-files-"));
});
afterAll(() => {
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

function command(...argv: string[]): Promise<Result> {
  const c = COMMANDS.find((x) => x.words.join(" ") === `${argv[0]} ${argv[1]}`)!;
  return c.run(parse(argv, new Set(c.booleans ?? [])), { out: () => {}, err: () => {}, json: true } as Io);
}

async function refusal(...argv: string[]): Promise<CliError> {
  try {
    await command(...argv);
  } catch (e) {
    return e as CliError;
  }
  throw new Error("the command did not refuse");
}

const TRACE = JSON.stringify({
  schema: "rightnow-trace.v1",
  source: "import",
  arrivals: "measured",
  counts: "engine",
  engine: "vllm",
  created_utc: "2026-12-03T21:00:00Z",
  cli_version: "2.6.15",
  duration_s: 1,
  columns: ["t_ms", "input_tokens", "cached_tokens", "output_tokens", "stream", "session", "prefix_group", "prefix_tokens"],
  rows: [[0, 10, 0, 5, 1, 0, 0, 0]],
});

const LOG = [JSON.stringify({ time: "2026-12-03T10:00:00Z", input_tokens: 100, output_tokens: 10 }), JSON.stringify({ time: "2026-12-03T10:00:01Z", input_tokens: 200, output_tokens: 20 })].join("\n");

const hidden = (folder: string) => readdirSync(folder).filter((n) => n.endsWith(".tmp"));

const MAIN = join(import.meta.dir, "../src/main.ts");

/**
 * The CLI run in a process of its own, given `ms` to end: a read that waits on a writer never ends, and here it is
 * stopped and named (ended false) instead of holding up the tests. The code is the --json error's.
 */
async function within(ms: number, argv: string[]): Promise<{ ended: boolean; code?: string }> {
  const p = Bun.spawn(["bun", MAIN, ...argv, "--json"], { cwd: dir, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const out = new Response(p.stdout).text();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ended = await Promise.race([p.exited.then(() => true), new Promise<boolean>((done) => (timer = setTimeout(() => done(false), ms)))]);
  clearTimeout(timer);
  if (!ended) {
    p.kill();
    await p.exited;
    return { ended };
  }
  return { ended, code: (JSON.parse((await out).trim()) as { error?: { code?: string } }).error?.code };
}

describe("only a regular file is read", () => {
  test("a folder given as the trace or the log is not_a_file, before a byte is read, for every command that reads one", async () => {
    const folder = join(dir, "a-folder");
    mkdirSync(folder, { recursive: true });
    for (const argv of [["trace", "check", folder], ["trace", "show", folder], ["trace", "upload", folder, "--run", "run_abc123", "--dry-run"], ["trace", "import", folder, "--out", join(dir, "f.json")]]) {
      const e = await refusal(...argv);
      expect([e.code, e.exit, retrySafe(e.code)], argv.join(" ")).toEqual(["not_a_file", "usage", false]);
      expect(e.message).not.toContain(folder);
    }
    expect(existsSync(join(dir, "f.json"))).toBe(false);
  });

  test.if(process.platform === "win32")("a Windows pipe or device is never read: no read waits on a writer that never ends", async () => {
    for (const path of [`\\\\.\\pipe\\rn-trace-files-${process.pid}`, `//./pipe/rn-trace-files-${process.pid}`, "\\\\.\\COM9"]) {
      const e = await refusal("trace", "check", path);
      expect(e.code, path).toBe("not_a_file");
    }
    // A long path in the device namespace is still a file's own path.
    const long = `\\\\?\\${join(dir, "long.json")}`;
    writeFileSync(join(dir, "long.json"), TRACE);
    expect(regularFile(long, "trace file").size).toBe(TRACE.length);
  });

  test.if(process.platform === "win32")("a held Windows pipe named through its share (\\\\localhost\\pipe\\...) is refused at once, never read while its writer holds it", async () => {
    const name = `rn-trace-files-held-${process.pid}`;
    // It takes every connection and never writes: a read of it waits for ever.
    const held: Socket[] = [];
    const server = createServer((s) => void held.push(s));
    await new Promise<void>((ok, fail) => {
      server.once("error", fail);
      server.listen(`\\\\.\\pipe\\${name}`, () => ok());
    });
    try {
      for (const path of [`\\\\localhost\\pipe\\${name}`, `\\\\?\\UNC\\localhost\\pipe\\${name}`, `//localhost/PIPE/${name}`]) {
        for (const argv of [["trace", "check", path], ["trace", "import", path, "--out", join(dir, "from-a-pipe.json")]]) {
          expect(await within(2000, argv), argv.join(" ")).toEqual({ ended: true, code: "not_a_file" });
        }
      }
      expect(existsSync(join(dir, "from-a-pipe.json"))).toBe(false);
    } finally {
      for (const s of held) s.destroy();
      server.close();
    }
  }, 30000);

  test.if(process.platform === "win32")("a device's bare name (CON, NUL, CONIN$, COM1) is a device, never a file that does not exist; a file a person named so is still read", async () => {
    for (const name of ["CON", "nul", "CONIN$", "COM1"]) {
      const e = await refusal("trace", "check", name);
      expect([e.code, e.exit], name).toEqual(["not_a_file", "usage"]);
    }
    // Windows 11 lets a person make a file named CON in a folder: given by its path, it is read as the file it is.
    writeFileSync(join(dir, "CON"), TRACE);
    expect(regularFile(join(dir, "CON"), "trace file").size).toBe(TRACE.length);
  });

  test.if(process.platform === "win32")("a file's path through its volume (\\\\?\\Volume{...}\\) is still a file", () => {
    const r = spawnSync("mountvol", [dir.slice(0, 2), "/L"], { encoding: "utf8" });
    const volume = r.status === 0 ? r.stdout.trim() : "";
    if (!/^\\\\\?\\Volume\{[0-9a-f-]+\}\\$/i.test(volume)) return;
    writeFileSync(join(dir, "on-volume.json"), TRACE);
    expect(regularFile(volume + join(dir, "on-volume.json").slice(3), "trace file").size).toBe(TRACE.length);
    // The volume itself is no file.
    let e: CliError | undefined;
    try {
      regularFile(volume.slice(0, -1), "trace file");
    } catch (x) {
      e = x as CliError;
    }
    expect(e?.code).toBe("not_a_file");
  });

  test("a file of 0 bytes is empty, said so without opening it: the trace commands say the trace is empty, import says the log is", async () => {
    writeFileSync(join(dir, "empty.json"), "");
    for (const argv of [["trace", "check"], ["trace", "show"], ["trace", "upload", "--run", "run_abc123", "--dry-run"]]) {
      const e = await refusal(argv[0]!, argv[1]!, join(dir, "empty.json"), ...argv.slice(2));
      expect([e.code, e.exit, e.message], argv.join(" ")).toEqual(["trace_invalid", "refused", "The trace file is empty."]);
    }
    writeFileSync(join(dir, "empty.jsonl"), "");
    const e = await refusal("trace", "import", join(dir, "empty.jsonl"), "--out", join(dir, "from-empty.json"));
    expect([e.code, e.exit, e.message]).toEqual(["trace_empty", "refused", "The log file is empty."]);
    expect(existsSync(join(dir, "from-empty.json"))).toBe(false);
    expect(hidden(dir)).toEqual([]);
  });

  test.if(process.platform !== "win32")("a FIFO is never read: no read waits on a writer that never comes", async () => {
    const fifo = join(dir, "a-fifo");
    if (spawnSync("mkfifo", [fifo]).status !== 0) return;
    const e = await refusal("trace", "import", fifo, "--out", join(dir, "fifo.json"));
    expect(e.code).toBe("not_a_file");
  });

  test("a file that is not there is still not_found", async () => {
    const e = await refusal("trace", "check", join(dir, "nothing-here.json"));
    expect([e.code, e.exit]).toEqual(["not_found", "not_found"]);
  });
});

describe("--out is checked before any work", () => {
  test("a folder that is not there: out_unusable no_folder, before the log is read, for import, and before the engine is reached, for metrics", async () => {
    writeFileSync(join(dir, "log.jsonl"), LOG);
    const missing = join(dir, "missing", "t.json");
    const imp = await refusal("trace", "import", join(dir, "log.jsonl"), "--out", missing);
    expect([imp.code, imp.exit, imp.data, retrySafe(imp.code)]).toEqual(["out_unusable", "usage", { reason: "no_folder" }, false]);
    // The engine at port 9 is never asked: the refusal is the out's, not metrics_unreachable.
    const met = await refusal("trace", "metrics", "--url", "http://127.0.0.1:9/metrics", "--seconds", "30", "--out", missing);
    expect([met.code, met.data]).toEqual(["out_unusable", { reason: "no_folder" }]);
    expect(existsSync(join(dir, "missing"))).toBe(false);
  });

  test("--out that names a folder is a folder, never a file that already exists", async () => {
    writeFileSync(join(dir, "log2.jsonl"), LOG);
    const e = await refusal("trace", "import", join(dir, "log2.jsonl"), "--out", dir);
    expect([e.code, e.data]).toEqual(["out_unusable", { reason: "is_folder" }]);
  });

  test("a name the system cannot use is bad_name, never a fault inside the CLI", async () => {
    writeFileSync(join(dir, "log3.jsonl"), LOG);
    const e = await refusal("trace", "import", join(dir, "log3.jsonl"), "--out", join(dir, `${"n".repeat(300)}.json`));
    expect([e.code, e.data]).toEqual(["out_unusable", { reason: "bad_name" }]);
    expect(hidden(dir)).toEqual([]);
  });

  test.if(process.platform === "win32")("a name Windows keeps out of a file name (a : names a stream in another file) is bad_name, and nothing is made in the folder", async () => {
    const folder = mkdtempSync(join(dir, "names-"));
    writeFileSync(join(folder, "log.jsonl"), LOG);
    for (const name of ["a:b.json", "a?.json", "a|b.json", 'a"b.json', "a<b.json", "a*.json"]) {
      const e = await refusal("trace", "import", join(folder, "log.jsonl"), "--out", join(folder, name));
      expect([e.code, e.data], name).toEqual(["out_unusable", { reason: "bad_name" }]);
      expect(readdirSync(folder), name).toEqual(["log.jsonl"]);
    }
  });

  test("an import writes its trace and leaves nothing hidden behind", async () => {
    writeFileSync(join(dir, "log4.jsonl"), LOG);
    const out = join(dir, "t4.json");
    const r = await command("trace", "import", join(dir, "log4.jsonl"), "--out", out);
    expect((r.data as { file: string }).file).toBe(out);
    expect(JSON.parse(readFileSync(out, "utf8")).rows.length).toBe(2);
    expect(hidden(dir)).toEqual([]);
  });
});

describe("a file that took work to make is never lost at the end", () => {
  test("a file made at --out meanwhile is never replaced: kept beside it and named when it took a window, else refused with nothing left", () => {
    const folder = mkdtempSync(join(dir, "made-"));
    const out = join(folder, "t.json");
    writeFileSync(out, "theirs");
    let e: CliError | undefined;
    try {
      writeOutFile(out, "ours", { force: false });
    } catch (x) {
      e = x as CliError;
    }
    expect([e?.code, e?.data]).toEqual(["exists", undefined]);
    expect(readdirSync(folder)).toEqual(["t.json"]);
    try {
      writeOutFile(out, "ours", { force: false, keep: { noun: "trace" } });
    } catch (x) {
      e = x as CliError;
    }
    const kept = e!.data!.file as string;
    expect([e!.code, readFileSync(out, "utf8"), readFileSync(kept, "utf8")]).toEqual(["exists", "theirs", "ours"]);
    expect(e!.hint).toStartWith(`The trace is kept in ${kept}.`);
    expect(hidden(folder)).toEqual([]);
  });

  test.if(process.platform === "win32")("--force over a file that cannot be replaced (read-only here): out_in_use, the work kept beside it under a name it shows", () => {
    const folder = mkdtempSync(join(dir, "held-"));
    const out = join(folder, "t.json");
    writeFileSync(out, "theirs");
    chmodSync(out, 0o444);
    try {
      let e: CliError | undefined;
      try {
        writeOutFile(out, "ours", { force: true, keep: { noun: "trace", next: (f) => [{ argv: ["rightnow", "trace", "show", f], tool: "rightnow_trace_show", arguments: { file: f } }] } });
      } catch (x) {
        e = x as CliError;
      }
      const kept = e!.data!.file as string;
      expect([e!.code, e!.exit, retrySafe(e!.code)]).toEqual(["out_in_use", "machine", false]);
      expect(readFileSync(kept, "utf8")).toBe("ours");
      expect(e!.next![0]!.arguments.file).toBe(kept);
      expect(hidden(folder)).toEqual([]);
      // Without a window of work, nothing is kept and nothing is left.
      try {
        writeOutFile(out, "again", { force: true });
      } catch (x) {
        e = x as CliError;
      }
      expect([e!.code, e!.data]).toEqual(["out_in_use", undefined]);
      expect(hidden(folder)).toEqual([]);
    } finally {
      chmodSync(out, 0o644);
    }
  });
});

describe("a trace file is the person's own", () => {
  // A trace holds no prompt or answer text, but its timings are still the person's: other users of the machine never read it.
  test.skipIf(process.platform === "win32")("writeOutFile writes it readable by its owner only", () => {
    const folder = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "rn-trace-mode-"));
    try {
      const out = join(folder, "trace.json");
      const old = process.umask(0);
      try {
        writeOutFile(out, "{}", { force: false });
      } finally {
        process.umask(old);
      }
      expect(statSync(out).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("trace import of a large log", () => {
  test("more than 1,000,000 requests is trace_too_many with the way to a shorter window, and nothing is written", async () => {
    const lines = ["time,input_tokens,output_tokens"];
    for (let i = 0; i <= 1_000_000; i++) lines.push(`${1796292000 + (i % 3600)},1,1`);
    writeFileSync(join(dir, "busy.csv"), lines.join("\n"));
    const out = join(dir, "busy.json");
    const e = await refusal("trace", "import", join(dir, "busy.csv"), "--out", out);
    expect([e.code, e.exit, retrySafe(e.code)]).toEqual(["trace_too_many", "refused", false]);
    expect(e.hint).toBe("Import one busy window of the log at a time (an hour or a day is plenty) into a new file.");
    expect(e.hint).not.toContain("schema");
    expect(existsSync(out)).toBe(false);
    expect(hidden(dir)).toEqual([]);
  }, 60000);
});
