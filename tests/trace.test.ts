import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
