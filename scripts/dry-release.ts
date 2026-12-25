/**
 * A release, whole, that nobody gets: every binary and every package of the NEXT version is built from this commit, signed
 * with a key made here and forgotten here, packed for npm and PyPI and checked, all with the scripts a real release uses.
 * Then dry-release.sh installs it by every door on clean machines and updates to it from the version that is public now.
 * Nothing is uploaded, no secret is read, and what it makes cannot be mistaken for a release: no installer of ours takes
 * the key.
 *
 *   bun run scripts/dry-release.ts build           bumps, pins, builds, signs, packs and checks, IN THIS CHECKOUT
 *   bun run scripts/dry-release.ts serve <port>    an npm registry and a PyPI index on 127.0.0.1 that hold it as the newest
 *
 * `build` writes over the version and the pinned key of the checkout it runs in, so it asks for DRY_RELEASE=1.
 */
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { SSH_SIG_FILE, sshSign } from "./ssh-signature.ts";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
const version = (): string => /^export const VERSION = "([^"]*)";$/m.exec(readFileSync(join(root, "src/core/version.ts"), "utf8"))![1]!;
const hash = (how: string, bytes: Uint8Array, as: "hex" | "base64" = "hex"): string => createHash(how).update(bytes).digest(as);

function run(what: string, ...command: string[]): string {
  console.log(`== ${what}`);
  const p = Bun.spawnSync(command, { cwd: root, stdout: "pipe", stderr: "inherit" });
  const out = p.stdout.toString();
  process.stdout.write(out);
  if (p.exitCode !== 0) throw new Error(`${what}: ended with ${p.exitCode}`);
  return out;
}

function build(): void {
  if (process.env.DRY_RELEASE !== "1") throw new Error("this writes over the version and the pinned key of this checkout: say DRY_RELEASE=1 in a copy that is thrown away");
  const from = version();
  const next = from.replace(/\d+$/, (n) => String(Number(n) + 1));
  run(`${from} becomes ${next}`, "bun", "run", "scripts/bump.ts", next);

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const pub = join(mkdtempSync(join(tmpdir(), "dry-release-")), "key.pub.txt");
  writeFileSync(pub, `${publicKey.export({ type: "spki", format: "pem" })}fingerprint ${hash("sha256", spki.subarray(-32))}\n`);
  run("the installers pin a key of this run alone", "bun", "run", "scripts/pin-release-key.ts", pub);

  run("every binary", "bun", "run", "scripts/build.ts");
  run("no internal word in what ships", "bun", "run", "scripts/scan-build.ts");
  const sums = readFileSync(join(dist, "SHA256SUMS"));
  writeFileSync(join(dist, "SHA256SUMS.sig"), sign(null, sums, privateKey));
  writeFileSync(join(dist, SSH_SIG_FILE), sshSign(sums, privateKey));

  run("the release check", "bun", "run", "scripts/release-check.ts");
  run("npm's packages", "bun", "run", "scripts/npm-pack.ts", "--pypi");
  run("PyPI's packages", "bun", "run", "scripts/pypi-pack.ts");
  run("the list that binds them", "python3", "-I", "-B", "scripts/verify-packages.py", "manifest", "--dist", "dist", "--version", next);
  run("every package, as before an upload", "python3", "-I", "-B", "scripts/verify-packages.py", "check", "--dist", "dist", "--version", next,
    "--digest", hash("sha256", readFileSync(join(dist, "manifest.json"))), "--sums", "dist/SHA256SUMS", "--sig", "dist/SHA256SUMS.sig",
    "--installer", "scripts/install.sh", "--launcher", "scripts/npm/launcher.cjs");
  writeFileSync(join(dist, "..", "tmp-dry-release.json"), JSON.stringify({ from, next }) + "\n");
}

/** What npm asks a registry for a package: the public one's answer, with this version in front. */
export async function packument(name: string, next: string, tarballs: Map<string, { file: string; pkg: Record<string, unknown> }>, at: string): Promise<unknown> {
  const mine = tarballs.get(name);
  if (!mine) return null;
  const answer = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
  if (!answer.ok) throw new Error(`registry.npmjs.org says ${answer.status} for ${name}`);
  const known = (await answer.json()) as { "dist-tags": Record<string, string>; versions: Record<string, unknown>; time?: Record<string, string> };
  const bytes = readFileSync(join(dist, "npm", mine.file));
  known["dist-tags"].latest = next;
  known.versions[next] = { ...mine.pkg, dist: { tarball: `${at}/tarballs/${mine.file}`, shasum: hash("sha1", bytes), integrity: `sha512-${hash("sha512", bytes, "base64")}` } };
  if (known.time) known.time[next] = new Date().toISOString();
  return known;
}

function serve(port: number): void {
  const next = version();
  const at = `http://127.0.0.1:${port}`;
  const tarballs = new Map(readdirSync(join(dist, "npm")).filter((f) => f.endsWith(".tgz")).map((file) => {
    const p = Bun.spawnSync(["tar", "-xzOf", join(dist, "npm", file), "package/package.json"]);
    if (p.exitCode !== 0) throw new Error(`${file} holds no package.json`);
    const pkg = JSON.parse(p.stdout.toString()) as { name: string } & Record<string, unknown>;
    return [pkg.name, { file, pkg }] as const;
  }));
  const wheels = readdirSync(join(dist, "pypi")).filter((f) => f.endsWith(".whl"));
  const file = (folder: string, name: string, known: string[]) =>
    known.includes(name) ? new Response(Bun.file(join(dist, folder, basename(name)))) : new Response("no such file", { status: 404 });
  Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      if (path.startsWith("/tarballs/")) return file("npm", path.slice(10), [...tarballs.values()].map((t) => t.file));
      if (path.startsWith("/wheels/")) return file("pypi", path.slice(8), wheels);
      if (path === "/simple/rightnow-cli/") {
        const links = wheels.map((w) => `<a href="${at}/wheels/${w}#sha256=${hash("sha256", readFileSync(join(dist, "pypi", w)))}">${w}</a>`);
        return new Response(`<!DOCTYPE html><html><body>${links.join("\n")}</body></html>`, { headers: { "content-type": "text/html" } });
      }
      const known = await packument(path.slice(1), next, tarballs, at);
      return known ? Response.json(known) : new Response("{}", { status: 404 });
    },
  });
  console.log(`rightnow ${next} is the newest at ${at}`);
}

if (import.meta.main) {
  const [what, port] = process.argv.slice(2);
  if (what === "build") build();
  else if (what === "serve" && /^\d{4,5}$/.test(port ?? "")) serve(Number(port));
  else throw new Error("usage: dry-release.ts build | serve <port>");
}
