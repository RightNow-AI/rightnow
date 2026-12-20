import { expect } from "bun:test";
import { readFileSync } from "node:fs";

function walk(node: unknown, path: string, out: string[]): void {
  if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`, out));
  if (typeof node !== "object" || node === null) return;
  const o = node as Record<string, unknown>;
  const types = Array.isArray(o.type) ? o.type : [o.type];
  if (types.includes("string") && !("pattern" in o) && !("enum" in o) && !("const" in o)) out.push(path);
  if (o.type === "object" && o.additionalProperties !== false && path !== "") out.push(`${path} (open object)`);
  for (const [k, v] of Object.entries(o)) walk(v, `${path}/${k}`, out);
}

export function expectClosedContract(path: string): void {
  const loose: string[] = [];
  const s = JSON.parse(readFileSync(path, "utf8"));
  expect(s.additionalProperties).toBe(false);
  walk(s, "", loose);
  expect(loose).toEqual([]);
}
