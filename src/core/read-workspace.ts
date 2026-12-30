import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { isModelId } from "../machine/hf.ts";
import { noteWorkspace } from "../profiles/context.ts";
import type { Command } from "../commands.ts";
import { jsonByItself } from "./agent.ts";
import { bool, str, type Parsed } from "./args.ts";
import { retrySafe } from "./codes.ts";
import { blockedHere, blocksRetry, CliError, isBlockedHere, isRunMismatch, isWorkspaceMismatch, usage } from "./errors.ts";
import { checkedRunSettings, selectedFiles } from "./run-settings.ts";
import type { Next } from "./output.ts";

export const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** The API workspace ID is independent of the console ID in a Start link. */
export const checkedWorkspaceId = (id: unknown): string | undefined =>
  typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ? id : undefined;

/** A read that named one workspace while this sign-in holds another. The first two sentences are the code's own (codes.ts). */
const OTHER_WORKSPACE = "Keep your current sign-in. Check the original workspace and any existing run ID before continuing. " +
  "rightnow whoami shows the workspace of this sign-in. The same command without --workspace and --workspace-id reads there.";
const LOCAL_WORKSPACE_HINT = "For a local preview you can omit both --workspace and --workspace-id. Keep --dry-run.";

/** A key that somebody typed in the wrong place. What stands here is printed again in steps and hints, so such a one is refused and never shown. */
const KEY = /^(?:rnkit|rncli|github_pat)_/i;
/** A company's name can begin with these letters too ("sk-telecom"), and its workspace is in every step that is named here. So what stands behind them
 *  tells a key: a capital letter in 16 signs or more (no slug has one), or a digit with 20 letters and digits in one piece, with a UUID, or in 40 signs with a piece of 12 that mixes both. */
const MIXED_KEY = /^(?:sk|rk|pk|hf|gh[a-z]|xox[a-z])[-_](?:(?=.*[A-Z]).{16}|(?=.*[0-9])(?:.*[A-Za-z0-9]{20}|.*[0-9a-f]{8}-[0-9a-f]{4}-|(?=.*(?=[a-z]*[0-9])(?=[0-9]*[a-z])[a-z0-9]{12}).{40}))/;
/** Beginnings that a name can have too: only with the length of a key behind them. */
const LONG_KEY = /^(?:(?:at|rt|npm|r8|whsec)_|(?:nvapi|glpat)-|A[KS]IA(?=[A-Z0-9]{16})|AIza|(?:ops_)?eyJ)[A-Za-z0-9_-]{16}/;
export const noKey = (flag: "workspace" | "workspace-id" | "expect-kit", v: string): void => {
  if (KEY.test(v) || MIXED_KEY.test(v) || LONG_KEY.test(v)) throw usage(`--${flag} holds what looks like a key. It is not shown here, and nothing was sent.`,
    flag === "expect-kit" ? "Use the exact kit ID returned by the run." : "rightnow whoami --json shows the workspace's slug and ID.");
};

export function pinOf(p: Parsed, mode?: "preview"): string | null {
  const v = str(p, "workspace");
  if (v === undefined) return null;
  noKey("workspace", v);
  if (!SLUG.test(v)) throw mode === "preview"
    ? usage("--workspace needs a valid lowercase slug.", LOCAL_WORKSPACE_HINT)
    : usage("--workspace takes the workspace's slug: rightnow whoami --json shows it (data.workspace.slug).");
  return v;
}

export function expectedWorkspace(p: Parsed, mode?: "preview"): string | undefined {
  const expected = str(p, "workspace-id");
  if (expected !== undefined) noKey("workspace-id", expected);
  if (expected !== undefined && !checkedWorkspaceId(expected)) {
    throw usage("--workspace-id takes the original workspace ID.", mode === "preview" ? LOCAL_WORKSPACE_HINT : undefined);
  }
  return expected;
}

export const READ_WORKSPACE_PARAMS: Command["params"] = [
  { name: "workspace", type: "string", description: "Check this workspace slug before reading the run. If you also give workspace-id, both must match." },
  { name: "workspace-id", type: "string", generated: true, description: "Check the original API workspace ID before reading the run. Use data.workspace.id from rightnow whoami --json, never the ID in the browser link." },
];

const downloadWorkspace = (not: string): Command["params"] => [
  { name: "workspace", type: "string", description: `Check this workspace slug before downloading. If you also give workspace-id, both must match.${not}` },
  { name: "workspace-id", type: "string", generated: true, description: `Check the original API workspace ID before downloading. Use data.workspace.id from rightnow whoami --json.${not}` },
];
/** A download keeps its reports here unless --post, so its workspace checks need no other flag. */
export const DOWNLOAD_WORKSPACE_PARAMS: Command["params"] = [
  ...downloadWorkspace(" Not with --post."),
  { name: "expect-files", type: "string", generated: true, description: "Keep the local file list check from this run's download command." },
];
/** The same for a command that has no --post and sends no report. */
export const PACK_WORKSPACE_PARAMS = downloadWorkspace("");

const checkedDigest = (value: unknown): string | undefined =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : undefined;

export const checkedRunPageHash = checkedDigest;
export const checkedRunModelHash = checkedDigest;

/** A run reports the resolved commit. It never says whether the buyer chose it. */
export function resolvedRevision(value: unknown): string | undefined {
  return typeof value === "string" && /^[0-9a-f]{40}$/.test(value) ? value : undefined;
}

/** A local consistency check. It does not hide a guessable name or confer access. */
function selectedModelHash(run: string, model: string, revision: string): string {
  const fields = ["rightnow.run-model.v1", run, model.toLowerCase(), revision];
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

/** Use only an explicit selection and its confirmed run ID. Never derive this from a status reply. */
export function selectedRunModel(run: string, model: string, revision: string) {
  if (!resolvedRevision(revision) || model.length > 193 || !isModelId(model)) {
    throw usage("Keep the original model and full commit for this run.");
  }
  return { revision, "run-model-sha256": selectedModelHash(run, model, revision) };
}

interface RunRead {
  run: string;
  bindPage?: boolean;
  humanInAgentShell?: boolean;
  pageHash?: string;
  modelHash?: string;
  settings?: string;
  settingsProvided?: boolean;
  revision?: string;
  slug?: string;
  id?: string;
  verifiedId?: string;
  /** The short address in the answer that confirmed the ID. */
  verifiedSlug?: string;
  // The local sign-in can constrain a subsequent read. It never verifies one.
  resumeId?: string;
  cursor?: string;
  initial?: { step: Next; line: string; refresh(): void };
  checks: WeakMap<object, Promise<void>>;
}

// A single MCP server can read different workspaces at the same time. Each invocation
// owns its constraints, its position and its checks, including through async retries.
const active = new AsyncLocalStorage<RunRead>();

/** A read may check an explicit commit. Never learn a future request from its answer. */
export function expectedRunRevision(id: string): string | undefined {
  const read = active.getStore();
  return read?.run === id ? read.revision : undefined;
}

/** Observations stay scoped to one invocation, including concurrent MCP waits. */
export function observedSettings(id: string): string | undefined {
  const read = active.getStore();
  return read?.run === id ? read.settings : undefined;
}

export function rememberSettings(id: string, settings: string | undefined): void {
  const read = active.getStore();
  if (read?.bindPage && read.run === id && settings) {
    // The first read checked the old commit and repository. From here on the file list identifies the folder.
    if (read.revision && selectedFiles(settings)) {
      delete read.revision;
      delete read.modelHash;
    } else if (read.settings === settings) return;
    read.settings = settings;
    read.initial?.refresh();
  }
}

/** Missing names can still be read in restricted status. An explicit difference is never a match. */
export function matchesRunModel(id: string, model: unknown): boolean {
  const read = active.getStore();
  if (!read?.modelHash || read.run !== id) return true;
  return !!read.revision && typeof model === "string" && model.length <= 193 && isModelId(model) &&
    selectedModelHash(id, model, read.revision) === read.modelHash;
}

/** Bind each run read to the first supplied console page, separately from /me.
 * A synthesized view is never evidence for a continuation. */
export function checkRunPage(run: string, actual?: string): void {
  const read = active.getStore();
  if (!read?.bindPage || read.run !== run) return;
  if (read.pageHash && read.pageHash !== actual) {
    throw new CliError("run_identity_mismatch", "The original run page could not be confirmed.", "failed",
      "Check the original console workspace and run ID before continuing.", { data: { id: run } });
  }
  if (!read.pageHash && actual) {
    read.pageHash = actual;
    read.initial?.refresh();
  }
}

/** This refusal precedes validation. Show only fixed placeholders, never supplied values. */
function scopedPullHint(p: Parsed, tool: boolean): string {
  const keep = "Keep the original run ID, workspace checks and other options. Review any report separately before sharing it.";
  if (tool) return 'Leave "post" out of rightnow_kit_pull. ' + keep;
  // Don't reconstruct permission choices or mask this error with a second flag error.
  const refresh = p.flags.get("refresh");
  if (p.flags.has("shared") || (typeof refresh === "string" && !["true", "false", "1", "0"].includes(refresh))) {
    return "Leave --post out of the original kit pull. " + keep;
  }
  const line = ["rightnow kit pull --no-send"];
  if (p.flags.has("workspace")) line.push("--workspace SLUG");
  if (p.flags.has("workspace-id")) line.push("--workspace-id WORKSPACE_ID");
  if (p.flags.has("expect-files")) line.push("--expect-files FILE_CHECK");
  if (p.flags.has("dir")) line.push("--dir KIT_HOME");
  if (p.flags.has("gpu")) line.push("--gpu GPU_KIND");
  if (p.flags.has("expect-kit")) line.push("--expect-kit KIT_ID");
  if (bool(p, "refresh")) line.push("--refresh");
  line.push("RUN_ID --json");
  const api = p.flags.has("workspace-id") ? " Use the original API workspace ID for WORKSPACE_ID." : "";
  return keep + "\nReplace the placeholders with your original values." + api + "\n" + line.join(" ");
}

/** A deploy can call kit pull in process. Keep the outer check in that case.
 * A local verification poll never needs a session. A detached report has its own sign-in. */
export function downloadCommand(action: Command["run"], idAt: 1 | 2): Command["run"] {
  const scoped = readCommand(action, idAt);
  return async (p, io) => {
    if (!p.flags.has("workspace") && !p.flags.has("workspace-id") && !p.flags.has("expect-files")) return action(p, io);
    if (p.words[0] === "deploy" && (p.flags.has("resume-kit") || bool(p, "stop"))) {
      throw usage("--resume-kit and --stop are local operations. Workspace checks apply only to downloads.",
        "Use the original local command with its exact run and folders. Do not repeat the download.");
    }
    // The check covers the download. A deploy's report leaves later, from a process with a sign-in of its own.
    if (bool(p, "post")) {
      throw usage("Workspace checks cover the download, not a report, so --post does not go with them.",
        p.words[0] === "deploy" ? "Keep the original workspace and leave out --post. Review the report separately before sharing it."
          : scopedPullHint(p, io.entry === "mcp"));
    }
    return scoped(p, io);
  };
}

export function readCommand(action: Command["run"], idAt: 1 | 2 = 1): Command["run"] {
  return async (p, io) => {
    const bindPage = p.words[0] === "run";
    const pageHash = bindPage ? str(p, "run-page-sha256") : undefined;
    if (pageHash !== undefined && !checkedRunPageHash(pageHash)) {
      throw usage("Keep --run-page-sha256 exactly as the original run command supplied it.");
    }
    const given = bindPage ? p.flags.get("revision") : undefined;
    const revision = resolvedRevision(given);
    if (given !== undefined && !revision) {
      throw usage("--revision needs a full model commit of 40 lowercase hexadecimal characters.",
        "Use the original commit. Keep --status-only when supplied.");
    }
    const modelHash = bindPage ? str(p, "run-model-sha256") : undefined;
    if (modelHash !== undefined && (!revision || !checkedRunModelHash(modelHash))) {
      throw usage("Keep --run-model-sha256 and --revision together from the original run command.");
    }
    const download = p.words[0] === "deploy" || (p.words[0] === "kit" && p.words[1] === "pull");
    const settings = bindPage ? str(p, "run-settings") : download ? str(p, "expect-files") : undefined;
    if (download && settings !== undefined && selectedFiles(settings) !== settings) {
      throw usage("Keep --expect-files exactly as the original download command supplied it.");
    }
    if (bindPage && settings !== undefined && !checkedRunSettings(settings)) {
      throw usage("Keep --run-settings exactly as the original run command supplied it.");
    }
    const read: RunRead = {
      bindPage, pageHash, revision, modelHash, settings, settingsProvided: settings !== undefined,
      humanInAgentShell: !io.json && io.entry === "shell" && jsonByItself(),
      run: p.words[idAt] ?? "", slug: pinOf(p) ?? undefined, id: expectedWorkspace(p), checks: new WeakMap(),
    };
    return active.run(read, async () => {
      try {
        return await action(p, io);
      } catch (e) {
        // A sign-in can be held to a short address, never to an ID. One lost on the way is asked for in the workspace that
        // this read confirmed before.
        if (e instanceof CliError && e.code === "signed_out" && !read.slug && read.verifiedSlug) p.flags.set("workspace", read.verifiedSlug);
        // Early cancellation can precede even the first page or the first session read.
        // Use only the validated read, never a raw reproduction of a browser option.
        if (read.initial && io.signal?.aborted && !isRunMismatch(e)) {
          const { step, line } = read.initial;
          const logs = p.words[0] === "logs";
          const following = step.arguments.watch === true || step.arguments.follow === true;
          const data = { id: read.run, stopped: true, ...(following && { following: false }),
            ...(logs && { run: read.run }), ...(read.cursor && { next: read.cursor }) };
          const confirm = !read.id && !read.slug && !read.resumeId ? " Confirm the original workspace before resuming." : "";
          return { command: p.words[0]!, data, next: [step], exit: "stopped" as const,
            text: "Stopped reading. No stop request was sent." + confirm + "\nNext: " + line };
        }
        // An unscoped interruption is local. It does not expand retries on service failures.
        const first = scopedRead() || read.initial?.step.arguments["status-only"] === true ? read.initial : undefined;
        if (first && e instanceof CliError && e.code === "not_found") {
          throw new CliError(e.code, e.message, e.exit, "Check the original workspace and run ID.", { data: e.data });
        }
        if (first && e instanceof CliError && !e.next?.length && e.exit === "network" && retrySafe(e.code) && !blocksRetry(e)) {
          const seconds = e.data?.retry_after_s;
          const advice = typeof seconds === "number" && (e.code === "rate_limited" || e.code === "server")
            ? [`Nothing was done. Wait ${seconds} s, then run the same command again.`]
            : [e.hint, seconds ? "Wait for the requested delay before retrying." : "Retry this read when connected."];
          throw new CliError(e.code, e.message, e.exit, [...advice, first.line].filter(Boolean).join("\n"),
            { data: e.data, next: [first.step] });
        }
        // What a closed space keeps from this read is no word about the run: its position and workspace stay beside it.
        const lostAccess = e instanceof CliError && (e.code === "token_expired" || e.code === "keychain_unread" || isBlockedHere(e)) &&
          (read.id || read.slug) && ["run", "runs", "logs"].includes(p.words[0]!);
        if (!isWorkspaceMismatch(e) && !lostAccess) throw e;
        // The existing command validates the run and cursor before any signed-in read.
        // Keep the original request without suggesting a login or an automatic retry.
        const id = read.id ?? read.verifiedId;
        const slug = read.slug ?? read.verifiedSlug;
        const request = { ...(id && { id }), ...(slug && { slug }) };
        const name = [slug, id].filter(Boolean).join(" / ");
        const position = read.cursor ? " Last log cursor: " + read.cursor : "";
        const lost = e.code === "keychain_unread" && !isBlockedHere(e) ? blockedHere(e.code) : e;
        const message = lostAccess ? lost.message : e.code === "other_workspace" ? "The workspace does not match." : "The workspace could not be confirmed.";
        const subject = read.run ? "run " + read.run : "the run list";
        throw new CliError(e.code, message + " Stopped reading " + subject + (name ? " in " + name : "") + "." + position, e.exit, lostAccess ? lost.hint : e.code === "other_workspace" ? OTHER_WORKSPACE : undefined, {
          retry: lost.retry,
          data: { ...e.data, ...lost.data, ...(read.run && { id: read.run }), ...(name && { requested_workspace: request }), ...(read.cursor && { next: read.cursor }) },
        });
      }
    });
  };
}

export type RunScope = { workspace?: string; "workspace-id"?: string; "run-page-sha256"?: string; revision?: string;
  "run-model-sha256"?: string; "run-settings"?: string };

/** Reuse read flags while formatting follow-ups to an acknowledged submission.
 * The scope is confined to this run's output. It never changes the sign-in. */
export function orderFollowups(run: string, scope?: RunScope) {
  return <T>(build: () => T): T => scope
    ? active.run({ run, slug: scope.workspace, id: scope["workspace-id"], pageHash: scope["run-page-sha256"],
      revision: scope.revision, modelHash: scope["run-model-sha256"], settings: scope["run-settings"], checks: new WeakMap() }, build)
    : build();
}

export function readFlags(run: string, includePage = false, download = false) {
  const read = active.getStore();
  const files = download ? selectedFiles(read?.settings) : undefined;
  return read?.run === run ? {
    workspace: read.slug, "workspace-id": read.id ?? read.verifiedId ?? read.resumeId,
    ...(includePage && read.pageHash ? { "run-page-sha256": read.pageHash } : {}),
    ...(includePage && read.revision ? { revision: read.revision } : {}),
    ...(includePage && read.modelHash ? { "run-model-sha256": read.modelHash } : {}),
    ...(includePage && read.settings ? { "run-settings": read.settings } : {}),
    ...(files ? { "expect-files": files } : {}),
  } : {};
}

/** The run that the first part of an ID, or the word for the newest one, turned out to be. From here on this read is about that run, with every check that came along. */
export function nameRun(typed: string, id: string): void {
  const read = active.getStore();
  if (read?.run === typed) read.run = id;
}

export function scopedRead(): boolean {
  const read = active.getStore();
  // Learning settings on an unscoped read must not remove its workspace recovery guidance.
  return !!(read?.slug || read?.id || read?.pageHash || read?.revision || read?.settingsProvided);
}

/** Keep a person's explicit display choice on the same run. Tool arguments stay unchanged. */
export function humanReadLine(step: Next): boolean {
  const read = active.getStore();
  return !!read?.humanInAgentShell && read.run === step.arguments.id &&
    (step.argv[1] === "run" || step.argv[1] === "logs");
}

export function rememberRead(build: () => Next, format: (step: Next) => string): Next {
  const step = build();
  const read = active.getStore();
  if (read) {
    // The first deadline already holds this step. Rebuild it with the same flags and the
    // newly confirmed workspace before reading the run, including the human retry line.
    read.initial = {
      step,
      get line() { return format(step); },
      refresh() { Object.assign(step, build()); },
    };
  }
  return step;
}

export function readWorkspaceId(): string | undefined {
  return active.getStore()?.verifiedId;
}

/** The short address that came with the confirmed ID. It is shown, and a new sign-in can be held to it. */
export function readWorkspaceSlug(): string | undefined {
  return active.getStore()?.verifiedSlug;
}

export function rememberPosition(cursor: string | null): void {
  const read = active.getStore();
  if (read) read.cursor = cursor ?? undefined;
}

export function readPosition(): string | undefined {
  return active.getStore()?.cursor;
}

/** Coalesce concurrent reads. A renewal replaces the sign-in object, so it must pass
 * its own check. A transient failure is never memoized as either a pass or a refusal. */
export function checkReadWorkspace(identity: object & { workspace?: { id?: unknown } }, me: () => Promise<{ id?: unknown; slug?: unknown } | undefined>): Promise<void> | undefined {
  const read = active.getStore();
  if (!read) return;
  if (!read.id && !read.slug) {
    // A bare ID follows the current sign-in. Its next command must check the
    // original API workspace even when the console URL stays the same.
    const id = checkedWorkspaceId(identity.workspace?.id);
    if (read.resumeId && id !== read.resumeId) {
      if (!id) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth");
      throw new CliError("other_workspace", "The workspace does not match.", "auth");
    }
    if (read.run && id && !read.resumeId) {
      read.resumeId = id;
      noteWorkspace(id);
      read.initial?.refresh();
    }
    return;
  }
  const existing = read.checks.get(identity);
  if (existing) return existing;
  const check = me().then(ws => {
    const id = checkedWorkspaceId(ws?.id);
    const slug = typeof ws?.slug === "string" && SLUG.test(ws.slug) ? ws.slug : undefined;
    const expected = read.id ?? read.verifiedId;
    if (!id || (read.slug && !slug)) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth");
    if ((expected && id !== expected) || (read.slug && slug !== read.slug)) throw new CliError("other_workspace", "The workspace does not match.", "auth");
    read.verifiedId = id;
    read.verifiedSlug = slug;
    noteWorkspace(id, slug);
    if (!expected) read.initial?.refresh();
  }).catch(e => {
    if (!isWorkspaceMismatch(e)) read.checks.delete(identity);
    throw e;
  });
  read.checks.set(identity, check);
  return check;
}
