import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { CliError, writeLast } from "../core/errors.ts";
import { MANIFEST_STEP, type StepList } from "./manifest.ts";
import { ELSEWHERE } from "./step-elsewhere.ts";
import { bad, obj, SHA, text, whole } from "./step.ts";

/**
 * The tie between a kit and its judge. The certificate is written once, on the machine that judged the kit, and it names
 * every file of the kit by its digest. A kit can be packed again when a second machine saw less of it, and its certificate
 * stays the same, byte for byte. So whatever was changed since the judging is seen here, whoever signed the kit after it.
 */
const PAPERS = ["manifest.json", "certificate.json", "check.json", "README.md", "parts.json"];
const digest = (s: string): string => createHash("sha256").update(s).digest("hex");
const differs = (): CliError => new CliError("kit_manifest_invalid", "The files of this kit are not the ones that its judge's certificate names.", "refused", writeLast(MANIFEST_STEP), { data: { reason: "kit_differs" } });
/** One member of a paper that stands with one blank before each name: from its line up to the next member's. */
const member = (): RegExp => new RegExp(`^ "(?:${ELSEWHERE.join("|")})": [^]*?(?=^ ")`, "m");
const HOW = /^ "how": [^]*/m;
const without = (o: object, names: readonly string[]): object => Object.fromEntries(Object.entries(o).filter(([k]) => !names.includes(k)));

/** Whether this kit was held to its judge's certificate, file by file. False: a kit from before that, or one that a machine of the person's own judged. One that was changed since is refused. */
export function heldToJudge(dir: string, files: StepList["files"], m: Record<string, unknown>, measured: "here" | "theirs"): boolean {
  const paper = (p: string): string => readFileSync(join(dir, p), "utf8"), there = files.some(f => f.path === "certificate.json");
  const kit = there ? Object(JSON.parse(paper("certificate.json"))).kit as unknown : undefined;
  if (kit === undefined) {
    // What a second machine says came together with the tie. Without it nobody could tell who wrote it.
    if (ELSEWHERE.some(k => Object.hasOwn(m, k))) throw differs();
    return false;
  }
  if (measured !== "here") throw bad("certificate.kit");
  const x = obj(kit, "certificate.kit", ["files", "how", "manifest", "sha256"]), named = whole(x.files, "certificate.kit", 1, 1e6);
  const [how, manifest, sha256] = (["how", "manifest", "sha256"] as const).map(k => text(x[k], "certificate.kit", SHA));
  const rows = files.filter(f => !PAPERS.includes(f.path)).map(f => `${f.sha256} ${f.bytes} ${f.path}`).sort();
  if (rows.length !== named || digest(rows.map(r => r + "\n").join("")) !== sha256) throw differs();
  const own = paper("manifest.json").replace(member(), "");
  if (digest(own) !== manifest || !isDeepStrictEqual(JSON.parse(own), without(m, ELSEWHERE))) throw differs();
  // Beside the list of the files, every word of what tells the kit's own check how to measure.
  const check = paper("check.json"), part = HOW.exec(check)?.[0] ?? "";
  if (digest(part) !== how || !isDeepStrictEqual(JSON.parse(`{${part}`), without(JSON.parse(check) as object, ["files"]))) throw differs();
  return true;
}
