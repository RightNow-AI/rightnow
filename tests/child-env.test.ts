import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startOpener } from "../src/auth/browser.ts";
import { childEnv, runChild } from "../src/core/child.ts";
import { runLocal } from "../src/machine/doctor.ts";

const TOKEN = "rncli_a_not-a-real-token-0123456789";
const dir = mkdtempSync(join(tmpdir(), "rightnow-child-"));
/** A program that writes the environment it was given: what a browser, or an engine's own code, could read. */
const teller = join(dir, "teller.ts");
writeFileSync(teller, "import { renameSync, writeFileSync } from 'node:fs';\nconst env = JSON.stringify(process.env);\nif (process.argv[2]) { writeFileSync(process.argv[2] + '.new', env); renameSync(process.argv[2] + '.new', process.argv[2]); } else console.log(env);\n");

describe("the token a person or a deploy system gives the CLI stays with the CLI", () => {
  const before = process.env.RIGHTNOW_TOKEN;
  afterEach(() => {
    if (before === undefined) delete process.env.RIGHTNOW_TOKEN;
    else process.env.RIGHTNOW_TOKEN = before;
  });

  test("the browser it opens gets the environment without it", async () => {
    process.env.RIGHTNOW_TOKEN = TOKEN;
    const out = join(dir, "opened.json");
    startOpener([process.execPath, teller, out]);
    for (let i = 0; i < 100 && !existsSync(out); i++) await Bun.sleep(100);
    const given = readFileSync(out, "utf8");
    expect(given).not.toContain(TOKEN);
    // The rest is there: an opener needs the session's display, the home folder and the path.
    expect(Object.keys(JSON.parse(given)).map((k) => k.toUpperCase())).toContain("PATH");
    expect(process.env.RIGHTNOW_TOKEN).toBe(TOKEN);
  }, 20_000);

  test("a program it reads this machine with gets a closed list of names, this one not among them", async () => {
    process.env.RIGHTNOW_TOKEN = TOKEN;
    const r = await runLocal([process.execPath, teller], 10_000);
    expect(r.ok).toBe(true);
    expect(r.out).not.toContain(TOKEN);
    expect(JSON.parse(r.out).RIGHTNOW_TOKEN).toBeUndefined();
  }, 20_000);

  test("a program run with no environment of its own gets this one without it, so no later caller can forget", async () => {
    process.env.RIGHTNOW_TOKEN = TOKEN;
    const r = await runChild([process.execPath, teller], { timeoutMs: 10_000 });
    expect(r.code).toBe(0);
    expect(r.out).not.toContain(TOKEN);
    expect(Object.keys(JSON.parse(r.out)).map((k) => k.toUpperCase())).toContain("PATH");
  }, 20_000);

  test("in any spelling Windows takes it", () => {
    expect(childEnv({ Path: "/bin", RIGHTNOW_TOKEN: TOKEN, rightnow_token: TOKEN, RIGHTNOW_API_URL: "https://www.rightnowai.co/api/cli/v1" })).toEqual({ Path: "/bin", RIGHTNOW_API_URL: "https://www.rightnowai.co/api/cli/v1" });
  });
});

process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
