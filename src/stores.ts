import { createHash } from "node:crypto";
import { join } from "node:path";
import { CliError, usage } from "./core/errors.ts";
import { homeFolder } from "./core/files.ts";
import { ownLine } from "./core/output.ts";

/**
 * A model that lies in a store of the person's own, by its address. Their own tool on the computer with the GPU has their
 * sign-in and downloads from there; RightNow starts it or names its line, and reads, prints and passes on no key. Each row
 * says how one such tool is started, and nothing else here knows a store. An address without a row is no dead end: a model in a
 * folder is checked the same way, whoever brought it there.
 */
export interface Step { argv: readonly string[]; /** Without it the folder can be whole too, and its check says what it lacks. */ may_fail?: true }
export interface Store {
  /** The address as it is asked for: no slash at its end. */
  at: string;
  tool: string;
  /** Where the tool puts it. Of the address alone, so the same line goes on there, and two addresses never share one. */
  folder: string;
  /** The model's own folder, there or below it. */
  model: string;
  steps(there: boolean): readonly Step[];
}
/** `holds_key`: it can carry a key, as a name before @ or a signed link does. It is used for nothing and never said again. */
export type Stored = Store | "holds_key" | "unknown";

// Nothing that a shell, a pattern of a tool or a terminal reads as more than a letter. A part of dots alone leads out of a folder.
const PART = String.raw`[\w=+@,.-]+`, BELOW = `((?:/${PART})*)`;
interface Way { tool: string; form: RegExp; /** Of what the form found: what it is called, where the model is below the folder, and the lines. */ reads(m: readonly string[]): { name: string; below?: string; steps(folder: string, there: boolean): readonly Step[] } }
const last = (...parts: string[]): string => parts.join("/").split("/").filter(Boolean).pop() ?? "model";
const WAYS: readonly Way[] = [
  { tool: "aws", form: new RegExp(`^s3://([a-z0-9][a-z0-9.-]*)${BELOW}$`),
    reads: ([at, bucket, path]) => ({ name: last(bucket!, path!), steps: folder => [{ argv: ["aws", "s3", "sync", at!, folder] }] }) },
  { tool: "gcloud", form: new RegExp(`^gs://([a-z0-9][a-z0-9._-]*)${BELOW}$`),
    reads: ([at, bucket, path]) => ({ name: last(bucket!, path!), steps: folder => [{ argv: ["gcloud", "storage", "rsync", "--recursive", at!, folder] }] }) },
  { tool: "az", form: new RegExp(`^https://([a-z0-9]{3,24})\\.blob\\.core\\.windows\\.net/([a-z0-9][a-z0-9-]*)${BELOW}$`),
    reads: ([, account, container, path]) => ({ name: last(container!, path!), ...(path && { below: path.slice(1) }),
      steps: folder => [{ argv: ["az", "storage", "blob", "download-batch", "--auth-mode", "login", "--account-name", account!, "--source", container!, ...(path ? ["--pattern", `${path.slice(1)}/*`] : []), "--destination", folder] }] }) },
  { tool: "git", form: new RegExp(`^https://(?:github\\.com/${PART}/(${PART}?)(?:\\.git)?|${PART}(?::\\d{1,5})?/(?:${PART}/)*(${PART}?)\\.git)$`),
    reads: ([at, known, other]) => ({ name: known ?? other!, steps: (folder, there) => [
      { argv: there ? ["git", "-C", folder, "pull", "--ff-only"] : ["git", "clone", "--depth", "1", at!, folder] },
      // A repository can hold its weights as they are, and then this tool need not be there.
      { argv: ["git", "-C", folder, "lfs", "pull"], may_fail: true }] }) },
];

const ADDRESS = /^[a-z][a-z0-9+.-]+:\/\//i, FAR = /^[\w.-]+@[\w.-]+:(?!\d+$)./;
/** A file of this or another computer, and every page of Hugging Face, have words of their own. */
const OTHERS = /^(?:file|hf):\/\/|^https?:\/\/(?:[\w-]+\.)*(?:huggingface|hf)\.co(?:[/:?#]|$)/i;
/** What an address in place of a model's name leads to. null: it is none. */
export function storeOf(given: string, home = homeFolder()): Stored | null {
  const at = given.trim().replace(/\/+$/, "");
  if (OTHERS.test(at) || !ADDRESS.test(at) && !FAR.test(at)) return null;
  if (/[?#]/.test(at) || /^[^/]*\/\/[^/]*:[^/]*@/.test(at) || /^https?:\/\/[^/]*@/i.test(at)) return "holds_key";
  if (at.split("/").some(part => /^\.+$/.test(part))) return "unknown";
  for (const way of WAYS) {
    const m = way.form.exec(at);
    if (!m) continue;
    const { name, below, steps } = way.reads(m), folder = join(home, "models", `${name.replace(/^\.+|\.+$/g, "").slice(0, 60) || "model"}-${createHash("sha256").update(at).digest("hex").slice(0, 8)}`);
    return { at, tool: way.tool, folder, model: below ? join(folder, ...below.split("/")) : folder, steps: there => steps(folder, there) };
  }
  return "unknown";
}

/** The check of the folder that the model lies in then. */
export const folderLine = (parent: string): string => `rightnow check DIR --made-from ${parent} --gpu here`;
const BY_HAND = (parent: string): string => `On the computer with your GPU, download the model into a folder with your own tool. Then run this with its path for DIR: ${folderLine(parent)}`;
/** What is said of such an address while a run takes a model from a folder. The address is the person's, so it stands in no answer. */
export function storeAdvice(given: string, parent = "ORG/NAME"): CliError | null {
  const store = storeOf(given), nothing = "Nothing was sent. ";
  if (store === null) return null;
  if (store === "holds_key") return usage("That address can hold a key, so it was not used.",
    `${nothing}Give it without a name or a key before @ and without the part from ? or # on. Your own tool on the computer with your GPU has your sign-in. Or ${BY_HAND(parent).replace(/^O/, "o")}`);
  if (store === "unknown") return usage("RightNow knows no model by that address.",
    `${nothing}A model on Hugging Face is given as org/name or by the link of its page. For one that lies elsewhere: ${BY_HAND(parent).replace(/^O/, "o")}`);
  const where = "On the computer with your GPU, run this", made = parent === "ORG/NAME" ? "\nORG/NAME is the public model on Hugging Face that it was made from." : "";
  const error = usage(`${store.tool} downloads the model from there, with the sign-in that it has on your computer.`,
    `${nothing}${where} with that address for ADDRESS: rightnow check ADDRESS --made-from ${parent} --gpu here${made}`);
  // Only the person's own screen has the address in the line.
  return Object.defineProperty(error, "person", { value: `${nothing}${where}:\n${ownLine("check", store.at, "--made-from", parent, "--gpu", "here")}${made}`, writable: true, configurable: true, enumerable: false });
}
