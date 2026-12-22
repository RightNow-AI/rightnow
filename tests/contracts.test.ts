import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { toError } from "../src/api/client.ts";
import { ERRORS } from "../src/core/codes.ts";
import { EXIT } from "../src/core/errors.ts";
import { expectClosedContract } from "./closed-contract.ts";
import { REPORT_CODES } from "../src/kit/report.ts";

/** What leaves a customer's machine must have no field that can carry free text. */
const DIR = join(import.meta.dir, "../contracts");
const OUTBOUND = ["rightnow-trace.v1.schema.json", "rightnow-verify.v1.schema.json", "rightnow-verify.v2.schema.json", "rightnow-step-verify.v1.schema.json", "rightnow-kit-report.v1.schema.json"];

describe("contracts", () => {
  test("every schema parses", () => {
    for (const f of readdirSync(DIR).filter((f) => f.endsWith(".json"))) {
      expect(() => JSON.parse(readFileSync(join(DIR, f), "utf8"))).not.toThrow();
    }
  });

  for (const f of OUTBOUND) {
    test(`${f}: every string is a pattern, a closed word or a constant, and every object is closed`, () => {
      expectClosedContract(join(DIR, f));
    });
  }

  test("a kit report carries one of the CLI's own codes and nothing else, in at most 256 bytes", () => {
    const schema = JSON.parse(readFileSync(join(DIR, "rightnow-kit-report.v1.schema.json"), "utf8"));
    expect(schema.required).toEqual(["code"]);
    expect(Object.keys(schema.properties)).toEqual(["code"]);
    expect(schema.properties.code.enum).toEqual([...REPORT_CODES]);
    for (const code of REPORT_CODES) {
      expect(code in ERRORS || code === "kit_verify_failed").toBe(true);
      expect(Buffer.byteLength(JSON.stringify({ code }))).toBeLessThanOrEqual(256);
    }
  });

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
