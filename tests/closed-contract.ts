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

/** Where a value breaks one of these contracts. It knows only the few words of a schema that they use. */
export function breaks(path: string, value: unknown): string[] {
  const root = JSON.parse(readFileSync(path, "utf8")), out: string[] = [];
  const is = (t: string, v: unknown) => t === "null" ? v === null : t === "integer" ? Number.isInteger(v) : t === "array" ? Array.isArray(v) : t === "object" ? typeof v === "object" && v !== null && !Array.isArray(v) : typeof v === t;
  const check = (s: Record<string, any>, v: any, at: string): void => {
    if (s.$ref) return check(root.$defs[s.$ref.split("/").at(-1)], v, at);
    if (s.anyOf) { const n = out.length; if (!s.anyOf.some((one: Record<string, any>) => { check(one, v, at); const ok = out.length === n; out.length = n; return ok; })) out.push(at); return; }
    if ("const" in s ? v !== s.const : s.enum ? !s.enum.includes(v) : ![s.type].flat().some((t: string) => is(t, v))) { out.push(at); return; }
    if (typeof v === "string" && s.pattern && !new RegExp(s.pattern).test(v)) out.push(at);
    if (typeof v === "number" && ((s.minimum ?? -Infinity) > v || (s.maximum ?? Infinity) < v)) out.push(at);
    if (!s.properties) return;
    for (const k of s.required) if (!Object.hasOwn(v, k)) out.push(`${at}/${k} missing`);
    for (const k of Object.keys(v)) if (Object.hasOwn(s.properties, k)) check(s.properties[k], v[k], `${at}/${k}`); else out.push(`${at}/${k} not named`);
  };
  check(root, value, "");
  return out;
}
