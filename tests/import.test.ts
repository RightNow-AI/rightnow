import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CliError } from "../src/core/errors.ts";
import { Importer, importFile, importText, LineCutter, time } from "../src/trace/import.ts";

const SECRET = "Our secret system prompt for ACME";

const jsonl = [
  JSON.stringify({ time: "2026-12-03T10:00:01.000Z", usage: { prompt_tokens: 1200, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 900 } }, stream: true, session: "user-42", prefix: SECRET, prefix_tokens: 700, messages: [{ role: "system", content: SECRET }] }),
  JSON.stringify({ time: "2026-12-03T10:00:00.000Z", input_tokens: 300, output_tokens: 40, session: "user-42", prefix: SECRET, prefix_tokens: 700 }),
  JSON.stringify({ time: 1796292005, prompt_tokens: 5000, completion_tokens: 200, stream: false, session: "user-7" }),
  "not json at all",
  JSON.stringify({ time: "2026-12-03T10:00:09Z", prompt_tokens: 10 }),
].join("\n");

describe("trace import", () => {
  test("rows are sorted, timed from the first request, and carry no text", () => {
    const { trace, skipped } = importText(jsonl, { format: "jsonl", counts: "engine", engine: "vllm" });
    expect(skipped).toBe(2);
    expect(trace.rows.length).toBe(3);
    expect(trace.rows[0]![0]).toBe(0);
    expect(trace.rows[1]![0]).toBe(1000);
    const body = JSON.stringify(trace);
    expect(body).not.toContain("ACME");
    expect(body).not.toContain("user-42");
    expect(body).not.toContain("system");
  });

  test("sessions and prefixes become small numbers in order of first sight", () => {
    const { trace } = importText(jsonl, { format: "jsonl", counts: "engine", engine: "vllm" });
    expect(trace.rows.map((r) => r[5])).toEqual([1, 1, 2]);
    expect(trace.rows.map((r) => r[6])).toEqual([1, 1, 0]);
    // A shared prefix is never longer than the request's own input.
    expect(trace.rows[0]![7]).toBe(300);
    expect(trace.rows[1]![7]).toBe(700);
    expect(trace.rows[1]![2]).toBe(900);
  });

  test("two imports of the same log give the same numbers but share no key", () => {
    const a = importText(jsonl, { format: "jsonl", counts: "engine", engine: "vllm" }).trace;
    const b = importText(jsonl, { format: "jsonl", counts: "engine", engine: "vllm" }).trace;
    expect(a.rows).toEqual(b.rows);
  });

  test("CSV with a header and quoted cells", () => {
    const csv = 'time,input_tokens,output_tokens,stream,session\n2026-12-03T10:00:00Z,100,10,true,"a,b"\n2026-12-03T10:00:02Z,200,20,false,"a,b"\n';
    const { trace } = importText(csv, { format: "csv", counts: "estimated", engine: "unknown" });
    expect(trace.rows).toEqual([
      [0, 100, 0, 10, 1, 1, 0, 0],
      [2000, 200, 0, 20, 0, 1, 0, 0],
    ]);
    expect(trace.counts).toBe("estimated");
  });

  test("import duration keeps the millisecond interval between the first and last retained arrivals", () => {
    for (const ms of [0, 1, 2, 3, 4, 5, 9, 10, 101, 2000, 2_678_400_000]) {
      const csv = `time,input_tokens,output_tokens\n${1765000000000 + ms},10,2\n1765000000000,12,3\n`;
      const { trace } = importText(csv, { format: "csv", counts: "engine", engine: "unknown" });
      expect(trace.rows.map((r) => r[0])).toEqual([0, ms]);
      expect(trace.duration_s).toBe(ms / 1000);
    }
  });

  test("a log that spans more than 31 days is refused with the fix", () => {
    const wide = [JSON.stringify({ time: "2026-01-01T00:00:00Z", prompt_tokens: 1, completion_tokens: 1 }), JSON.stringify({ time: "2026-03-01T00:00:00Z", prompt_tokens: 1, completion_tokens: 1 })].join("\n");
    expect(() => importText(wide, { format: "jsonl", counts: "engine", engine: "vllm" })).toThrow(/more than 31 days/);
  });

  test("a log with nothing usable is refused", () => {
    expect(() => importText("hello\n{}\n", { format: "jsonl", counts: "engine", engine: "vllm" })).toThrow(/No line held/);
  });

  test("LiteLLM's logging payload: usage_object, stream in model_parameters, cache hits and failures left out", () => {
    const lines = [
      { startTime: 1796292000.5, endTime: 1796292002.1, prompt_tokens: 900, completion_tokens: 50, model_parameters: { stream: true }, metadata: { usage_object: { prompt_tokens_details: { cached_tokens: 600 } }, session_id: "s-1" }, messages: [{ role: "user", content: SECRET }], response: { choices: [{ message: { content: SECRET } }] } },
      { startTime: 1796292001.5, prompt_tokens: 400, completion_tokens: 20, model_parameters: { stream: false }, metadata: { session_id: "s-1" } },
      { startTime: 1796292002.0, prompt_tokens: 900, completion_tokens: 50, cache_hit: true },
      { startTime: 1796292003.0, prompt_tokens: 0, completion_tokens: 0, status: "failure" },
    ].map((x) => JSON.stringify(x));
    const { trace, skipped } = importText(lines.join("\n"), { format: "jsonl", counts: "engine", engine: "vllm" });
    expect(skipped).toBe(2);
    expect(trace.rows).toEqual([
      [0, 900, 600, 50, 1, 1, 0, 0],
      [1000, 400, 0, 20, 0, 1, 0, 0],
    ]);
    expect(JSON.stringify(trace)).not.toContain("ACME");
  });

  test("LiteLLM's spend log CSV: the metadata cell is read for numbers only", () => {
    const meta = JSON.stringify({ usage_object: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 250 } }, user_api_key_alias: SECRET });
    const csv = [
      "request_id,startTime,prompt_tokens,completion_tokens,session_id,cache_hit,metadata",
      `r1,2026-12-03T10:00:00Z,1000,64,conv-a,False,"${meta.replace(/"/g, '""')}"`,
      `r2,2026-12-03T10:00:02Z,1200,32,conv-a,True,"{}"`,
    ].join("\n");
    const { trace, skipped } = importText(csv, { format: "csv", counts: "engine", engine: "unknown" });
    expect(skipped).toBe(1);
    expect(trace.rows).toEqual([[0, 1000, 250, 64, 1, 1, 0, 0]]);
    expect(JSON.stringify(trace)).not.toContain("ACME");
  });

  test("times: ISO, seconds, milliseconds and microseconds", () => {
    expect(time("2026-12-03T10:00:00Z")).toBe(Date.parse("2026-12-03T10:00:00Z"));
    expect(time(1764756000)).toBe(1764756000000);
    expect(time(1764756000123)).toBe(1764756000123);
    expect(time(1764756000123456)).toBe(1764756000123.456);
    expect(time("soon")).toBeNull();
  });

  test("a log read from its file a part at a time gives the same trace as the whole text: CRLF lines, multibyte text and long lines across parts", async () => {
    const lines: string[] = [];
    for (let i = 0; i < 4000; i++) {
      lines.push(JSON.stringify({ time: 1796292000 + i, prompt_tokens: 100 + i, completion_tokens: 10 + (i % 7), session: `sitzung-ü-${i % 13}`, prefix: `präfix ✓ ${i % 5}`, prefix_tokens: 50, messages: [{ content: "é".repeat(i % 97) + SECRET }] }));
    }
    lines.push(JSON.stringify({ time: 1796296001, prompt_tokens: 1, completion_tokens: 1, note: "x".repeat(300_000) }));
    const text = lines.join("\r\n") + "\r\n";
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-import-"));
    try {
      writeFileSync(join(dir, "log.jsonl"), text);
      const whole = importText(text, { format: "jsonl", counts: "engine", engine: "vllm" });
      const parts = await importFile(join(dir, "log.jsonl"), { format: "jsonl", counts: "engine", engine: "vllm" });
      expect(parts.skipped).toBe(whole.skipped);
      expect(parts.trace.rows).toEqual(whole.trace.rows);
      expect(parts.trace.rows.length).toBe(4001);
      expect(JSON.stringify(parts.trace)).not.toContain("ACME");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a stop from outside ends the read between parts, and nothing is made", async () => {
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-import-"));
    try {
      writeFileSync(join(dir, "log.jsonl"), jsonl);
      const stop = new AbortController();
      stop.abort();
      let e: CliError | undefined;
      try {
        await importFile(join(dir, "log.jsonl"), { format: "jsonl", counts: "engine", engine: "vllm" }, stop.signal);
      } catch (x) {
        e = x as CliError;
      }
      expect(e?.code).toBe("trace_stopped");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the request past 1,000,000 is refused as it is read, before the rest of the log", () => {
    const im = new Importer({ format: "csv", counts: "engine", engine: "unknown" });
    im.line("time,input_tokens,output_tokens");
    for (let i = 0; i < 1_000_000; i++) im.line(`${1796292000 + (i % 60)},1,1`);
    let e: CliError | undefined;
    try {
      im.line("1796292000,1,1");
    } catch (x) {
      e = x as CliError;
    }
    expect([e?.code, e?.exit]).toEqual(["trace_too_many", "refused"]);
    expect(e?.message).toBe("The log holds more than 1,000,000 requests, the most one trace takes.");
    // The key that matched sessions is gone with the refusal, not left in memory until it is collected.
    expect([...(im as unknown as { salt: Buffer }).salt].every((b) => b === 0)).toBe(true);
  }, 30000);

  test("lines cut from parts are the lines of the whole text wherever the parts end: \\r\\n split between two parts, and a line past the most left out as it runs", () => {
    const text = "a\r\nbb\n\r\n" + "x".repeat(12) + "\nccc\r\n" + "y".repeat(10) + "\r\n" + "z".repeat(11) + "\r\n\r\nd\r";
    // The whole text's lines, each without the \r before its \n (and the text's own last \r), and null past 10.
    const want = text.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l)).map((l) => (l.length > 10 ? null : l));
    expect(want.filter((l) => l === null).length).toBe(2);
    for (let i = 0; i <= text.length; i++) {
      for (let j = i; j <= text.length; j++) {
        const got: (string | null)[] = [];
        const cut = new LineCutter((l) => void got.push(l), 10);
        for (const part of [text.slice(0, i), text.slice(i, j), text.slice(j)]) cut.push(part);
        cut.end();
        expect(got, `parts end at ${i} and ${j}`).toEqual(want);
      }
    }
  });

  test("a log exported whole on one line (about 96 MB) is read in a few seconds: that line is left out, never held whole, and the next line is read", async () => {
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-import-"));
    try {
      const whole = "[" + JSON.stringify({ time: 1796292000, input_tokens: 1, output_tokens: 1, note: "n" }).concat(",").repeat(1_450_000) + "{}]";
      expect(whole.length).toBeGreaterThan(90_000_000);
      writeFileSync(join(dir, "whole.jsonl"), whole + "\n" + JSON.stringify({ time: 1796292001, input_tokens: 5, output_tokens: 2 }) + "\n");
      const t0 = Date.now();
      const r = await importFile(join(dir, "whole.jsonl"), { format: "jsonl", counts: "engine", engine: "vllm" });
      expect(Date.now() - t0).toBeLessThan(5000);
      expect([r.trace.rows.length, r.skipped]).toEqual([1, 1]);
      expect(r.trace.rows[0]!.slice(0, 4)).toEqual([0, 5, 0, 2]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  test("a long line under the most (30 MB of prompt text) is still read whole, across many parts", async () => {
    const dir = mkdtempSync(join(import.meta.dir, "../tmp-test-import-"));
    try {
      const long = JSON.stringify({ time: 1796292000, input_tokens: 7, output_tokens: 3, messages: [{ content: "q".repeat(30_000_000) + SECRET }] });
      writeFileSync(join(dir, "long.jsonl"), long + "\r\n" + JSON.stringify({ time: 1796292002, input_tokens: 5, output_tokens: 2 }));
      const t0 = Date.now();
      const r = await importFile(join(dir, "long.jsonl"), { format: "jsonl", counts: "engine", engine: "vllm" });
      expect(Date.now() - t0).toBeLessThan(5000);
      expect([r.trace.rows.length, r.skipped]).toEqual([2, 0]);
      expect(r.trace.rows.map((row) => row.slice(0, 4))).toEqual([[0, 7, 0, 3], [2000, 5, 0, 2]]);
      expect(JSON.stringify(r.trace)).not.toContain("ACME");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);
});

test("trace import excludes explicit failures with partial counts from the window and defaults", () => {
  const status = ["success", " FAILURE ", "Failed", "error", "failure", "ok", "ERROR"];
  const rows = status.map((s, i) => ({
    time: 101 + i, input_tokens: 40, output_tokens: 3, status: s,
    ...(i === 0 || i === 5 ? { cached_tokens: 0, stream: false } : {}),
  }));
  const jsonl = rows.map(r => JSON.stringify(r)).join("\n");
  const csv = ["time,input_tokens,output_tokens,status,cached_tokens,stream",
    ...rows.map(r => [r.time, r.input_tokens, r.output_tokens, r.status, r.cached_tokens, r.stream].join(","))].join("\n");
  for (const format of ["csv", "jsonl"] as const) {
    const r = importText(format === "csv" ? csv : jsonl, { format, counts: "engine", engine: "other" });
    expect(r.skipped).toBe(5);
    expect(r.streamDefaulted).toBe(0);
    expect(r.cacheDefaulted).toBe(0);
    expect(r.trace.rows).toEqual([[0, 40, 0, 3, 0, 0, 0, 0], [5000, 40, 0, 3, 0, 0, 0, 0]]);
    expect(r.trace.duration_s).toBe(5);
  }
});

test("explicit completion errors cannot turn partial usage into a measured request", () => {
  const usage = { prompt_tokens: 8, completion_tokens: 2 };
  const samples = [
    { choices: [{ finish_reason: "stop" }] },
    { choices: [{ finish_reason: "error" }] },
    { choices: [{ finish_reason: "stop" }, { finish_reason: "content_filter" }] },
    { error: { message: SECRET } },
    { type: "error" },
    { status: "failed" },
    { choices: [{ finish_reason: "length" }] },
  ];
  for (const nested of [false, true]) {
    const log = samples.map((sample, i) => {
      const response = { ...sample, usage };
      return JSON.stringify({ time: 101 + i, ...(nested ? { response } : response) });
    }).join("\n");
    const r = importText(log, { format: "jsonl", counts: "engine", engine: "unknown" });
    expect(r.skipped).toBe(5);
    expect(r.trace.rows.map(row => row[0])).toEqual([0, 6000]);
    expect(JSON.stringify(r)).not.toContain(SECRET);
  }
});

test("HTTP error status, cancellation and timeout cannot shift a retained trace's arrival span", () => {
  const failed = [
    { status: 400 }, { status: " 503 " }, { status_code: 404 }, { status_code: "599" },
    { status: "Cancelled" }, { status: "canceled" }, { status: "timeout" }, { status: "incomplete" },
    { type: "ERROR" }, { error: "timed out" }, { choices: [{ finish_reason: "Error" }] },
    { status: "timed out" }, { error: 1 }, { finish_reason: " content_filter " }, { finish_reason: "cancelled" },
  ];
  const kept = [
    { status: 200 }, { status_code: "204" }, { status: "not_failed" }, { status: "no_error" },
    { error: false }, { error: "false" }, { error: "" }, { error: null }, { status_code: 600 },
    { error: 0 }, { finish_reason: "stop" }, { finish_reason: "length" },
  ];
  const log = [...failed, ...kept];
  for (const nested of [false, true]) {
    const jsonl = log.map((value, n) => {
      const record = { ...value, usage: { prompt_tokens: 0, completion_tokens: 0 } };
      return JSON.stringify({ time: 100 + n, ...(nested ? { response: record } : record) });
    }).join("\n");
    const read = importText(jsonl, { format: "jsonl", counts: "engine", engine: "unknown" });
    expect(read.skipped).toBe(failed.length);
    expect(read.trace.rows.map(r => r[0])).toEqual(kept.map((_, n) => n * 1000));
    expect(read.trace.duration_s).toBe(kept.length - 1);
  }
  const csv = ["time,input_tokens,output_tokens,status,status_code,error,finish_reason", "100,1,2,,503,,", "101,1,2,429,,,",
    "102,1,2,completed,200,false,stop", "103,1,2,timeout,,,", "104,1,2,completed,200,,", "105,1,2,200,,timeout,",
    "106,1,2,200,,,content_filter"];
  const read = importText(csv.join("\n"), { format: "csv", counts: "engine", engine: "unknown" });
  expect(read.skipped).toBe(5);
  expect(read.trace.rows.map(r => r[0])).toEqual([0, 2000]);
});
