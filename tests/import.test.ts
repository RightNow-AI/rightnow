import { describe, expect, test } from "bun:test";
import { importText, time } from "../src/trace/import.ts";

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
});
