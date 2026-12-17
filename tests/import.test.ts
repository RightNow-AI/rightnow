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

