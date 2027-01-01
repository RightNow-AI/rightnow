import { cliRows, inlineCli } from "./cli-rows.ts";
import { afterAll, beforeAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fakeApi, type Fake } from "./fake-api.ts";

// What optimize-one-job.test.ts and optimize-start-page.test.ts share. optimize.test.ts has the same of its own: the public copy of
// the source carries that file, and not this one.
export const MAIN = join(import.meta.dir, "../src/main.ts");
export const TOKEN = "at_" + "o1r2d3e4".repeat(6);
export const ID = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f";
export const workspace = { id: "ws_test01", slug: "studio" };
export let dir = "";
export let api: Fake;
export let env: Record<string, string>;
export interface Doc {
  ok: boolean;
  show_first?: string;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; hint: string | null; retry_safe?: boolean; data?: Record<string, unknown> };
  human?: Record<string, unknown>;
  next?: { argv: string[]; tool: string; arguments: Record<string, unknown> }[];
}
const inline = cliRows();
export async function rawCli(extra: Record<string, string>, args: string[], cwd = dir, dataOnly = false) {
  if (inline(dataOnly)) {
    const result = await inlineCli(args, cwd, { ...env, ...extra });
    return { ...result, doc: (args.includes("--json") ? JSON.parse(result.out.trim()) : null) as Doc };
  }
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd, env: { ...process.env, ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, doc: (args.includes("--json") ? JSON.parse(out.trim()) : null) as Doc };
}

/** Online model examples use a named workspace. Leave explicit selectors,
 * local previews and unrelated commands exactly as supplied by their tests. */
export async function cli(extra: Record<string, string>, args: string[], cwd = dir, dataOnly = false) {
  // These fixtures exercise direct submission and payment on hosted hardware.
  if (["check", "optimize"].includes(args[0]!) && !args.some(a => ["--ours", "--personal", "--own", "--dry-run", "--check-sha256", "here"].includes(a))) args = [...args, "--ours"];
  if ((args[0] !== "check" && args[0] !== "optimize") || args.includes("--dry-run") ||
      args.some(a => /^--workspace(?:-id)?(?:=|$)/.test(a))) return rawCli(extra, args, cwd, dataOnly);
  const prior = api.meSlug;
  api.meSlug = workspace.slug;
  try {
    return await rawCli(extra, [...args, "--workspace", workspace.slug], cwd, dataOnly);
  } finally { api.meSlug = prior; }
}
export const order = (args: string[]) => cli({ RIGHTNOW_TOKEN: TOKEN }, ["optimize", ...args]);

/** A fixed token does not carry its API workspace ID. Pin checks that need a bound continuation. */
export async function inWorkspace(args: string[]) {
  const prior = api.meSlug;
  try {
    api.meSlug = "studio";
    return await cli({ RIGHTNOW_TOKEN: TOKEN }, [...args, "--workspace", "studio"]);
  } finally {
    api.meSlug = prior;
  }
}

/** The scopes RightNow names for a sign-in made with --request. */
const REQUEST_ME_SCOPE = "optimizations optimizations:request";

/** For each file: one folder of its own, and one stand-in of the API. */
export function freshShop() {
  beforeAll(() => {
    dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
    api = fakeApi();
    api.tokens.add(TOKEN);
    // The token here may order: withdraw reads that first (S3), as RightNow names it for a sign-in made with --request.
    api.meScope = REQUEST_ME_SCOPE;
    env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" };
  });
  afterAll(() => {
    api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
}
