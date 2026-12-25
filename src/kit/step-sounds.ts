import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { nextLine, type Next } from "../core/output.ts";
import type { StepKit } from "./local.ts";
import type { StepList } from "./manifest.ts";

/**
 * A model that hears is checked with recordings, and a kit holds none of anybody's. So the person names a folder of their
 * own, and the kit's check reads it on this machine. This CLI hands on the folder's path and nothing else: it opens no
 * recording and copies none, no file it writes says where they are, and nothing of them is in a report. The log of the check,
 * which is never handed on, can name the folder where the check itself fails.
 */
const CHECK = "check.json";
/** Where a line asks for the folder. */
export const SOUNDS_ASK = "<folder of recordings>";
/** What the folder has to hold, as the kit's own check reads it. */
export const SOUNDS_FORM = "One folder for each language in it, named by its letters, such as en.\nIn each of those WAV files of 16 bits, at least two seconds long.\nThe recordings stay on this machine. Nothing of them is ever sent.";
export const SOUNDS_SAYS = "It also needs a folder with recordings of the person's own, given with --sounds. They stay on this machine.";

/** Whether the kit's own check.json, which is held to its form before (kit/step-how.ts), says that its check needs recordings. */
export const needsSounds = (dir: string, files: StepList["files"]): boolean =>
  files.some(f => f.path === CHECK) && Object(Object(JSON.parse(readFileSync(join(dir, CHECK), "utf8"))).how).sounds === true;

/** The person's folder by its whole path, or null for a kit that needs none. `line`: the check with a place for the folder. */
export function soundsOf(kit: StepKit, given: string | undefined, line: Next): string | null {
  if (!kit.step.check.sounds) {
    if (given !== undefined) throw noSounds();
    return null;
  }
  const none = (message: string) => new CliError("needs_sounds", message, "usage", `Nothing was started. The check needs a folder of your own recordings.\n${SOUNDS_FORM}\nThen: ${nextLine(line)}`, { data: { kit_dir: kit.dir, needs: "sounds" }, next: [line] });
  if (given === undefined) throw none("This model hears, and its kit holds no recording of anybody.");
  try {
    const folder = given.trim() === "" ? null : realpathSync(resolve(pathArg(given)));
    if (folder !== null && statSync(folder).isDirectory()) return folder;
  } catch (e) { if (e instanceof CliError) throw e; /* Said below, and never with the path. */ }
  throw none("What --sounds names is no folder on this machine.");
}
export const noSounds = (): CliError => usage("This kit needs no recordings, so --sounds has nothing to name.", "Nothing was started. Leave it out.");

/** What the user that runs a kit's check has to be able to open. The check itself says which of them it can use. */
export function soundFiles(folder: string): string[] {
  const inside = (at: string) => { try { return readdirSync(at).map(name => join(at, name)); } catch { return []; } };
  return [folder, ...inside(folder).filter(p => /[/\\][a-z]{2,3}$/.test(p)).flatMap(p => [p, ...inside(p).filter(f => /\.wav$/i.test(f))])];
}
