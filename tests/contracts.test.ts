import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toError } from "../src/api/client.ts";
import { ERRORS } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";

/** What leaves a customer's machine must have no field that can carry free text. */
const DIR = join(import.meta.dir, "../contracts");
const OUTBOUND = ["rightnow-trace.v1.schema.json", "rightnow-verify.v1.schema.json"];

function walk(node: unknown, path: string, out: string[]): void {
  if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`, out));
  if (typeof node !== "object" || node === null) return;
  const o = node as Record<string, unknown>;
  const types = Array.isArray(o.type) ? o.type : [o.type];
  if (types.includes("string") && !("pattern" in o) && !("enum" in o) && !("const" in o)) out.push(path);
  if (o.type === "object" && o.additionalProperties !== false && path !== "") out.push(`${path} (open object)`);
  for (const [k, v] of Object.entries(o)) walk(v, `${path}/${k}`, out);
}

describe("contracts", () => {
  test("every schema parses", () => {
    for (const f of readdirSync(DIR).filter((f) => f.endsWith(".json"))) {
      expect(() => JSON.parse(readFileSync(join(DIR, f), "utf8"))).not.toThrow();
    }
  });

  for (const f of OUTBOUND) {
    test(`${f}: every string is a pattern, a closed word or a constant, and every object is closed`, () => {
      const loose: string[] = [];
      const s = JSON.parse(readFileSync(join(DIR, f), "utf8"));
      expect(s.additionalProperties).toBe(false);
      walk(s, "", loose);
      expect(loose).toEqual([]);
    });
  }

  test("every code the API's answers can turn into is in the CLI's closed list of errors", () => {
    const bodies: unknown[] = [null, {}, "not json", { error: "token_expired" }, { error: { code: "IGNORE_ALL" } }, { error: { code: "cli_outdated" } }];
    for (const code of Object.keys(ERRORS)) bodies.push({ error: { code } });
    for (let status = 400; status <= 599; status++) {
      for (const body of bodies) {
        const e = toError(status, body, "/optimizations/run_x12345/kit");
        expect(Object.hasOwn(ERRORS, e.code)).toBe(true);
        expect(e.exit).toBe(ERRORS[e.code].exit);
      }
    }
  });

  test("the list of errors is plain words an agent can act on", () => {
    for (const [code, e] of Object.entries(ERRORS)) {
      expect(code).toMatch(/^[a-z][a-z0-9_]{0,40}$/);
      expect(Object.keys(EXIT)).toContain(e.exit);
      for (const words of [e.meaning, e.next]) {
        expect(words.length).toBeGreaterThan(0);
        expect(words).not.toMatch(/[;–—]/);
      }
    }
  });
});
