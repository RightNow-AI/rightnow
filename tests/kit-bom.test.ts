import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { pullKit } from "../src/kit/pull.ts";
import { checkKit } from "../src/kit/run.ts";
import { fakeApi, makeKit, sha, stdFiles, testKeys, type Fake } from "./fake-api.ts";

const keys = testKeys.keys;
const deps = { keys, machine: () => ({ os: "linux", gpu: null, engine: null, checks: [] }), env: {} };
const filename = "kit-bom.cdx.json";
const kitId = "kit_sample";
const model = { repo: "org/sample", revision: "b".repeat(40) };
const container = { type: "container", name: "registry.example/org/build", version: "sha256:" + "a".repeat(64) };
const image = `${container.name}@${container.version}`;
const ml = { type: "machine-learning-model", name: model.repo, version: model.revision };
const root = mkdtempSync(join(import.meta.dir, "../tmp-test-bom-"));
let api: Fake;
let session: Session;

beforeAll(async () => {
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off" };
  const headers = { "content-type": "application/json" };
  await fetch(api.url + "/device/code", { method: "POST", headers, body: "{}" });
  api.approve();
  const token = await (await fetch(api.url + "/device/token", { method: "POST", headers, body: JSON.stringify({ device_code: "x" }) })).json();
  session = { base: api.url, creds: toCredentials(api.url, token), env, fixed: false };
});
afterAll(() => {
  api.stop();
  rmSync(root, { recursive: true, force: true });
});

const payload = stdFiles().filter((f) => f.path !== "manifest.json").map((f) => ({
  type: "file", name: f.path, hashes: [{ alg: "SHA-256", content: sha(f.data) }],
}));
const app = { type: "application", name: `kit-${kitId}`, version: kitId };
const components = [...payload, container, ml];
const bom = { bomFormat: "CycloneDX", specVersion: "1.6", version: 1, metadata: { component: app }, components };

/** Sign the bill as written, including any mistake, so the check reaches its contents. */
async function pulled(bill: unknown, pins: "both" | "none" | "repo" = "both", pinnedImage = image): Promise<string> {
  const id = `run_bom${api.kits.size}`;
  const files = stdFiles(id);
  const own = files.find((f) => f.path === "manifest.json")!;
  const manifest = JSON.parse(own.data.toString());
  manifest.fit.model = pins === "both" ? model : pins === "repo" ? { repo: model.repo } : null;
  if (pins === "repo") manifest.engine_image = image;
  own.data = Buffer.from(JSON.stringify(manifest));
  if (bill !== undefined) files.push({ path: filename, data: Buffer.from(typeof bill === "string" ? bill : JSON.stringify(bill)) });
  api.kits.set(id, makeKit(id, files, { kitId, signed: pins === "both" ? { engine_image: pinnedImage } : {} }));
  return (await pullKit({ session, id, dir: join(root, id), keys })).kit_dir;
}

/** A bill that does not read or does not match is said on its row, and kit check still answers: it never stops a kit. */
async function unreadable(dir: string): Promise<void> {
  const r = await checkKit(dir, {}, deps);
  expect(r.text).toMatch(/bill of materials\s+could not be read, tell RightNow/);
  expect(r.data).toHaveProperty("bom", { state: "unreadable", path: join(dir, filename) });
}

describe("kit check reads the signed bill of materials", () => {
  test("a historical image stays in the matching inventory and never becomes an install suggestion", async () => {
    const recorded = { ...container, name: "evil.example/x" };
    const ref = recorded.name + "@" + recorded.version;
    const dir = await pulled({ ...bom, components: [...payload, recorded, ml] }, "both", ref);
    const r = await checkKit(dir, {}, deps);
    expect(r.data).toMatchObject({ bom: { state: "listed", engine_image: ref } });
    expect(r.data).not.toHaveProperty("engine_install");
    expect(r.text).not.toContain(recorded.name);
    expect(JSON.stringify(r).split(recorded.name)).toHaveLength(2);
    const other = await pulled(bom, "both", ref);
    await unreadable(other);
  });

  test("a component type this CLI does not know is skipped: an older CLI keeps reading newer kits", async () => {
    const dir = await pulled({ ...bom, components: [...components, { type: "library", name: "a-later-entry" }, { type: "data", name: "licences" }] });
    const r = await checkKit(dir, {}, deps);
    expect(r.text).toMatch(/bill of materials\s+listed and signed \(4 files\)/);
    expect(r.data).toHaveProperty("bom", { state: "listed", path: join(dir, filename), files: 4, engine_image: image, model });
  });

  test("a kit without a listed bill has no row or data.bom, and one added by hand is refused", async () => {
    const dir = await pulled(undefined);
    const r = await checkKit(dir, {}, deps);
    expect(r.text).not.toContain("bill of materials");
    expect(r.data).toHaveProperty("bom", { state: "none" });
    // Nobody signed this one, so it is not part of the kit.
    writeFileSync(join(dir, filename), "ignored");
    await expect(checkKit(dir, {}, deps)).rejects.toMatchObject({ code: "kit_changed", exit: "refused" });
  });

  test("reports just the payload count and the signed pins, in any order and with optional licenses", async () => {
    const dir = await pulled({ ...bom, components: [{ ...ml, licenses: [{ license: { id: "MIT" } }] }, container, ...payload] });
    const r = await checkKit(dir, {}, deps);
    expect(r.text).toMatch(/bill of materials\s+listed and signed \(4 files\)/);
    expect(r.data).toHaveProperty("bom", { state: "listed", path: join(dir, filename), files: 4, engine_image: image, model });
  });

  test("the image and the model are optional: a bill that leaves them out reads, and says it named neither", async () => {
    for (const list of [payload, [...payload, ml], [...payload, container]]) {
      const dir = await pulled({ ...bom, components: list });
      const r = await checkKit(dir, {}, deps);
      expect(r.text).toMatch(/bill of materials\s+listed and signed \(4 files\)/);
      expect(r.data).toHaveProperty("bom", { state: "listed", path: join(dir, filename), files: 4, engine_image: list.includes(container) ? image : null, model: list.includes(ml) ? model : null });
    }
  });

  test("a kit without either pin lists only payload files", async () => {
    const dir = await pulled({ ...bom, components: payload }, "none");
    expect((await checkKit(dir, {}, deps)).data).toHaveProperty("bom", { state: "listed", path: join(dir, filename), files: 4, engine_image: null, model: null });
  });

  test("a repo alone gives no revision and an image only in manifest.json stays out of the bill", async () => {
    const dir = await pulled({ ...bom, components: [...payload, { type: ml.type, name: ml.name }] }, "repo");
    expect((await checkKit(dir, {}, deps)).data).toHaveProperty("bom", {
      state: "listed", path: join(dir, filename), files: 4, engine_image: null, model: { repo: model.repo, revision: null },
    });
  });

  test("a changed bill still fails the file check first", async () => {
    const dir = await pulled(bom);
    writeFileSync(join(dir, filename), "{}");
    await expect(checkKit(dir, {}, deps)).rejects.toMatchObject({ code: "kit_changed" });
  });

  const first = payload[0]!;
  const hash = first.hashes[0]!;
  const replace = (file: unknown) => [file, ...components.slice(1)];
  const wrong: Record<string, unknown[]> = {
    "missing file": components.slice(1),
    "extra file": [...components, { ...first, name: "extra" }],
    "nested file": replace({ ...first, components: [{ ...first, name: "extra" }] }),
    "wrong hash": replace({ ...first, hashes: [{ ...hash, content: "0".repeat(64) }] }),
    "uppercase hash": replace({ ...first, hashes: [{ ...hash, content: hash.content.toUpperCase() }] }),
    "wrong algorithm": replace({ ...first, hashes: [{ ...hash, alg: "SHA-1" }] }),
    "second hash": replace({ ...first, hashes: [hash, hash] }),
    "duplicate in place of another file": replace(payload[1]),
    "bill itself": [...components, { ...first, name: filename }],
    "manifest": [...components, { ...first, name: "manifest.json" }],
    "duplicate image": [...components, container],
    "another image digest": [...payload, { ...container, version: "sha256:" + "e".repeat(64) }, ml],
    "duplicate model": [...components, ml],
    "another model": [...payload, container, { ...ml, name: "org/another" }],
    "another revision": [...payload, container, { ...ml, version: "e".repeat(40) }],
        "malformed component": replace(null),
  };
  for (const [why, list] of Object.entries(wrong)) {
    test(`an invalid component list (${why}) reads unreadable, and check still answers`, async () => {
      const dir = await pulled({ ...bom, components: list });
      await unreadable(dir);
    });
  }

  const invalid: Record<string, unknown> = {
    "unreadable JSON": "{",
    "another format": { ...bom, bomFormat: "other" },
    "another specVersion": { ...bom, specVersion: "1.5" },
    "another version": { ...bom, version: 2 },
    "a serial number": { ...bom, serialNumber: null },
    "a timestamp": { ...bom, metadata: { component: app, timestamp: null } },
    "another kit": { ...bom, metadata: { component: { ...app, name: "kit-other" } } },
    "another kit version": { ...bom, metadata: { component: { ...app, version: "other" } } },
    "another kit type": { ...bom, metadata: { component: { ...app, type: "file" } } },
    "extra files under the application": { ...bom, metadata: { component: { ...app, components: [first] } } },
    "missing components": { ...bom, components: null },
  };
  for (const [why, bill] of Object.entries(invalid)) {
    test(`${why} reads unreadable, and check still answers`, async () => {
      await unreadable(await pulled(bill));
    });
  }
  for (const extra of [container, ml]) {
    test(`a ${extra.type} the kit does not name reads unreadable, and check still answers`, async () => {
      const dir = await pulled({ ...bom, components: [...payload, extra] }, "none");
      await unreadable(dir);
    });
  }
});
