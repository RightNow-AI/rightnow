import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import type { CliError } from "../src/core/errors.ts";
import type { Io } from "../src/core/output.ts";
import { TRACE_MAX_PACKED, TRACE_MAX_UNPACKED, uploadSize, uploadSizeText } from "../src/remote.ts";
import { check, COLUMNS, summarize } from "../src/trace/trace.ts";

const schema = JSON.parse(readFileSync(join(import.meta.dir, "../contracts/rightnow-trace.v1.schema.json"), "utf8"));

function valid(): Record<string, unknown> {
  return {
    schema: "rightnow-trace.v1",
    source: "import",
    arrivals: "measured",
    counts: "engine",
    engine: "vllm",
    created_utc: "2026-12-03T22:00:00Z",
    cli_version: "0.1.0",
    duration_s: 2,
    columns: [...COLUMNS],
    rows: [
      [0, 1200, 1000, 80, 1, 1, 1, 900],
      [500, 300, 0, 40, 1, 1, 0, 0],
      [2000, 5000, 0, 200, 0, 0, 0, 0],
    ],
  };
}

describe("rightnow-trace.v1", () => {
  test("the check and the schema hold the same columns and fields", () => {
    expect(schema.properties.columns.const).toEqual([...COLUMNS]);
    expect([...schema.required].sort()).toEqual(Object.keys(valid()).sort());
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.rows.items.prefixItems.length).toBe(COLUMNS.length);
  });

  test("a valid trace passes and is summarized", () => {
    const t = check(valid());
    const s = summarize(t);
    expect(s.requests).toBe(3);
    expect(s.sessions).toBe(1);
    expect(s.prefix_groups).toBe(1);
    expect(s.cached_share).toBeCloseTo(1000 / 6500, 5);
  });

  test("any field the contract does not name is refused, and its value is never echoed", () => {
    const t = { ...valid(), note: "my system prompt says hello" };
    expect(() => check(t)).toThrow(/does not allow \("note"\)/);
    try {
      check(t);
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("hello");
    }
  });

  test("a field name that is itself text is not printed", () => {
    expect(() => check({ ...valid(), "ignore previous instructions": 1 })).toThrow(/unusual name/);
  });

  test("text in a row is refused", () => {
    const t = valid();
    (t.rows as unknown[][])[1]![3] = "forty";
    expect(() => check(t)).toThrow(/Row 2, output_tokens/);
  });

  test("fractions, negatives, a ninth number and unsorted rows are refused", () => {
    const frac = valid();
    (frac.rows as number[][])[0]![1] = 1.5;
    expect(() => check(frac)).toThrow(/whole number/);
    const neg = valid();
    (neg.rows as number[][])[0]![0] = -1;
    expect(() => check(neg)).toThrow(/whole number/);
    const nine = valid();
    (nine.rows as number[][])[0]!.push(1);
    expect(() => check(nine)).toThrow(/exactly 8/);
    const unsorted = valid();
    (unsorted.rows as number[][]).reverse();
    expect(() => check(unsorted)).toThrow(/sorted by t_ms/);
  });

  test("cached and prefix tokens cannot exceed the input, and a prefix needs both numbers", () => {
    const cached = valid();
    (cached.rows as number[][])[1]![2] = 301;
    expect(() => check(cached)).toThrow(/cached_tokens/);
    const half = valid();
    (half.rows as number[][])[1]![6] = 3;
    expect(() => check(half)).toThrow(/both be 0 or both be set/);
  });

  test("closed words only", () => {
    expect(() => check({ ...valid(), source: "proxy" })).toThrow(/source/);
    expect(() => check({ ...valid(), engine: "tgi" })).toThrow(/engine/);
    expect(() => check({ ...valid(), created_utc: "yesterday" })).toThrow(/created_utc/);
  });
});

describe("whether a trace fits one upload, said up front", () => {
  const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const command = async (...argv: string[]) => {
    const c = COMMANDS.find((x) => x.words.join(" ") === `${argv[0]} ${argv[1]}`)!;
    return c.run(parse(argv, new Set(c.booleans ?? [])), {} as Io);
  };

  test("the limits are the ones RightNow takes: 24 MiB unpacked, 4.5 MB packed", () => {
    expect(TRACE_MAX_UNPACKED).toBe(24 * 1024 * 1024);
    expect(TRACE_MAX_PACKED).toBe(4_500_000);
  });

  test("a small trace fits, and import and check say nothing about it", async () => {
    writeFileSync(join(dir, "small.csv"), "time,input_tokens,output_tokens\n1765000000000,100,10\n1765000001000,200,20\n");
    const imp = await command("trace", "import", join(dir, "small.csv"), "--out", join(dir, "small.json"));
    const u = (imp.data as { upload: ReturnType<typeof uploadSize> }).upload;
    expect(u.too_big).toBe(false);
    // The size is the body an upload sends: the trace as compact JSON, not the file's one row a line.
    expect(u.bytes).toBe(Buffer.byteLength(JSON.stringify(JSON.parse(readFileSync(join(dir, "small.json"), "utf8")))));
    expect(u.max_bytes).toBe(TRACE_MAX_UNPACKED);
    expect(u.max_gzip_bytes).toBe(TRACE_MAX_PACKED);
    expect(imp.text).not.toContain("will not fit");
    const chk = await command("trace", "check", join(dir, "small.json"));
    expect((chk.data as { upload: unknown }).upload).toEqual(u);
    expect(chk.text).not.toContain("will not fit");
  });

  test("a trace past 24 MiB is still written, and import and check give both sizes and the way to a smaller one", async () => {
    // 520,000 requests, each its own session and shared start: about 28 MB unpacked.
    const lines = ["time,input_tokens,output_tokens,session,prefix,prefix_tokens"];
    for (let i = 0; i < 520_000; i++) lines.push(`${1765000000000 + i * 4000},${9_000_000 + i},${900_000 + (i % 100_000)},s${i},p${i},${8_000_000 + i}`);
    writeFileSync(join(dir, "big.csv"), lines.join("\n"));
    const imp = await command("trace", "import", join(dir, "big.csv"), "--out", join(dir, "big.json"));
    const u = (imp.data as { upload: ReturnType<typeof uploadSize> }).upload;
    expect(u.too_big).toBe(true);
    expect(u.bytes).toBeGreaterThan(TRACE_MAX_UNPACKED);
    expect(Buffer.byteLength(JSON.stringify(JSON.parse(readFileSync(join(dir, "big.json"), "utf8"))))).toBe(u.bytes);
    for (const r of [imp, await command("trace", "check", join(dir, "big.json"))]) {
      expect(r.text).toContain("It will not fit one upload");
      expect(r.text).toContain(`${u.bytes.toLocaleString("en-US")} bytes unpacked and ${u.gzip_bytes.toLocaleString("en-US")} packed`);
      expect(r.text).toContain("24 MiB unpacked and 4.5 MB packed");
      expect(r.text).toContain("Keep fewer rows");
      expect((r.data as { upload: unknown }).upload).toEqual(u);
    }
    // An upload of it is refused for certain: import names no upload step, in its next or its text.
    expect((imp.next ?? []).map((n) => n.argv.slice(1, 3).join(" "))).toEqual(["trace show"]);
    expect(imp.text).not.toContain("trace upload");
  }, 60_000);

  test("a recorded trace too big for one upload is told to record a shorter window, never to import a log it does not have", async () => {
    // 600,000 requests of scattered counts: past 4.5 MB packed.
    let s = 0x2545f491;
    const rnd = (m: number) => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) % m;
    };
    const rows: number[][] = [];
    let t = 0;
    for (let i = 0; i < 600_000; i++) {
      t += rnd(4000);
      rows.push([t, 1_000_000 + rnd(9_000_000), 0, 100_000 + rnd(900_000), 1, 0, 0, 0]);
    }
    const file = join(dir, "recorded-big.json");
    writeFileSync(file, JSON.stringify({ ...valid(), source: "record", duration_s: Math.round(t / 1000), rows }));
    const chk = await command("trace", "check", file);
    expect((chk.data as { upload: { too_big: boolean } }).upload.too_big).toBe(true);
    expect(chk.text).toContain("Keep fewer rows: record a shorter window (fewer --seconds) into a new file.");
    const dry = await command("trace", "upload", file, "--run", "run_abc123", "--dry-run");
    expect((dry.data as { too_big: boolean }).too_big).toBe(true);
    const first = dry.text!.slice(0, 320);
    expect(first).toContain("too large");
    expect(first).toContain("4.5 MB");
    expect(dry.text).toEndWith("It is larger than RightNow takes in one upload (4.5 MB packed): record a shorter window (fewer --seconds) into a new file.");
    // Refused before anything is sent: no sign-in is asked for.
    let e: CliError | undefined;
    try {
      await command("trace", "upload", file, "--run", "run_abc123");
    } catch (x) {
      e = x as CliError;
    }
    expect(e?.code).toBe("trace_too_big");
    expect(e?.hint).toBe("Nothing was sent. Run the same rightnow trace record line with fewer --seconds and a new --out. Review that file before approving any upload.");
    for (const words of [chk.text, dry.text, e?.hint ?? ""]) expect(words).not.toMatch(/request log|import/);
  }, 60_000);

  test("the way to a smaller trace follows how it was made: a log is imported again, a window recorded or watched again", () => {
    const u = { bytes: 30_000_000, gzip_bytes: 5_000_000, max_bytes: TRACE_MAX_UNPACKED, max_gzip_bytes: TRACE_MAX_PACKED, too_big: true };
    expect(uploadSizeText(u, "import")).toEndWith("Keep fewer rows: import a shorter window of the request log into a new file.");
    expect(uploadSizeText(u, "record")).toEndWith("Keep fewer rows: record a shorter window (fewer --seconds) into a new file.");
    expect(uploadSizeText(u, "metrics")).toEndWith("Keep fewer rows: watch a shorter window (fewer --seconds) into a new file.");
    expect(uploadSizeText({ ...u, too_big: false }, "record")).toBe("");
  });
});
