import { describe, expect, test } from "bun:test";
import { histogramDelta, metricsUrl, parseProm, synthesize } from "../src/trace/metrics.ts";

function page(done: number, buckets: [string, number][], sum: number, gen: [string, number][], genSum: number, hits: number, queries: number): string {
  const lines = [
    "# HELP vllm:request_success_total Count of successfully processed requests.",
    `vllm:request_success_total{finished_reason="stop",model_name="m"} ${done * 0.75}`,
    `vllm:request_success_total{finished_reason="length",model_name="m"} ${done * 0.25}`,
    ...buckets.map(([le, n]) => `vllm:request_prompt_tokens_bucket{le="${le}",model_name="m"} ${n}`),
    `vllm:request_prompt_tokens_count{model_name="m"} ${done}`,
    `vllm:request_prompt_tokens_sum{model_name="m"} ${sum}`,
    ...gen.map(([le, n]) => `vllm:request_generation_tokens_bucket{le="${le}",model_name="m"} ${n}`),
    `vllm:request_generation_tokens_count{model_name="m"} ${done}`,
    `vllm:request_generation_tokens_sum{model_name="m"} ${genSum}`,
    `vllm:prefix_cache_hits_total{model_name="m"} ${hits}`,
    `vllm:prefix_cache_queries_total{model_name="m"} ${queries}`,
  ];
  return lines.join("\n");
}

const before = parseProm(page(100, [["100.0", 50], ["1000.0", 90], ["+Inf", 100]], 30_000, [["50.0", 60], ["+Inf", 100]], 5_000, 1_000, 10_000));
const after = parseProm(page(300, [["100.0", 150], ["1000.0", 250], ["+Inf", 300]], 100_000, [["50.0", 200], ["+Inf", 300]], 15_000, 6_000, 30_000));

let seed = 7;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

describe("trace metrics", () => {
  test("label sets are summed, buckets kept apart", () => {
    expect(before.get("vllm:request_success_total")).toBe(100);
    expect(before.get('vllm:request_prompt_tokens_bucket{le="1000.0"}')).toBe(90);
  });

  test("the window's histogram is per bucket, not cumulative", () => {
    const h = histogramDelta(before, after, "vllm:request_prompt_tokens");
    expect(h).toEqual([
      { le: 100, count: 100 },
      { le: 1000, count: 60 },
      { le: Infinity, count: 40 },
    ]);
  });

  test("a synthetic trace has the window's count, rate and cache share", () => {
    const t = synthesize({ seconds: 600, before, after }, rand);
    expect(t.rows.length).toBe(200);
    expect(t.arrivals).toBe("synthetic");
    expect(t.source).toBe("metrics");
    expect(t.rows.every((r) => r[0] >= 0 && r[0] < 600_000)).toBe(true);
    const input = t.rows.reduce((a, r) => a + r[1], 0);
    const cached = t.rows.reduce((a, r) => a + r[2], 0);
    expect(cached / input).toBeCloseTo(0.25, 1);
    const short = t.rows.filter((r) => r[1] <= 100).length;
    expect(short).toBeGreaterThan(70);
    expect(short).toBeLessThan(130);
  });

  test("an idle window and a page that is not vLLM's are refused", () => {
    expect(() => synthesize({ seconds: 60, before, after: before }, rand)).toThrow(/No request finished/);
    expect(() => synthesize({ seconds: 60, before: parseProm("up 1"), after: parseProm("up 1") }, rand)).toThrow(/vLLM/);
  });

  test("the address must be http(s) with no password in it", () => {
    expect(metricsUrl("http://127.0.0.1:8000/metrics")).toBe("http://127.0.0.1:8000/metrics");
    expect(() => metricsUrl("file:///etc/passwd")).toThrow(/http/);
    expect(() => metricsUrl("http://u:p@127.0.0.1/metrics")).toThrow(/password/);
  });
});
