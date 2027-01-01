import { OURS_HELP } from "./place.ts";

/**
 * Short descriptions for the first five options on a command's page. Commands without a row use the order
 * and descriptions in PERSON_HELP. The complete page stays under `rightnow help COMMAND --all`.
 *
 * What a command sends, costs, ends or asks a yes for stays in the short form. It is said shorter, never left out.
 */

/** The most words of one command's help, its frame in JSON included. */
export const HELP_WORDS = 150;
/** What the frame of a JSON answer adds: ok, command, schema, exit and version. */
const FRAME_WORDS = 5;

export interface ShortHelp {
  /** What a person reads, one sentence group a line. Left out: the command's own lines, as they stand. */
  says?: string;
  /** What a coding agent reads. Left out: the command's summary, as it stands. */
  agent?: string;
  /** The options most people need, in this order, each in a few words. An agent reads the names of all the others too. */
  options: Readonly<Record<string, string>>;
  /** The options of the page of text, where they differ. "": the words above, or else those of the whole page. */
  page?: Readonly<Record<string, string>>;
  /** Options that no list offers, but that an answer of ours can ask for. An agent then finds them here by name. */
  asked?: readonly string[];
}

/** A word as a reader counts it: it has a letter or a digit. */
export const countWords = (text: string): number => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
/** The words of a JSON answer: its values, without the names of its fields. */
const spoken = (value: unknown): string => value === null || value === undefined ? ""
  : typeof value === "object" ? Object.values(value).map(spoken).join("\n") : String(value);
export const textFits = (text: string): boolean => countWords(text) <= HELP_WORDS;
export const dataFits = (data: unknown): boolean => countWords(spoken(data)) + FRAME_WORDS <= HELP_WORDS;

const UNLISTED = "maker, name, type, memory, free memory and free disk";
const YOURS_TODAY = "An approved file, never used for a price.";
const ASKED = ["shared-card", "half-precision"];
const WORKSPACE_ID = "From rightnow whoami.";
const HERE = "One GPU type, or here.";
const WORKSPACE = "Only in this workspace, by its slug.";
const RUN = "RUN_ID can be the first eight characters, or last.";

export const SHORT_HELP: Readonly<Record<string, ShortHelp>> = {
  doctor: {
    page: { for: "", "kit-dir": "", network: "", report: "Prepare a local report.", out: "Write the report here." },
    agent: "Check local hardware and software for a kit. Nothing leaves this machine unless --network probes service addresses, without machine details. In data.checks, result is pass, warn or fail. A failure blocks the kit here. With --for, start with data.for.fix_first. Install nothing before asking.",
    options: { for: "Check readiness for a model, as ORG/NAME.", network: "List blocked addresses. With --for, ask Hugging Face for a file.", "kit-dir": "With --for, check free space there. Ask first." },
  },
  bench: {
    says: "Measure the speed of your engine. Ask before sending requests. Results stay here and never set a price.",
    page: { url: "Engine address.", request: "A request file instead of --model.", loads: "", agreed: "", "api-key-env": "" },
    options: {
      agreed: "Only after a yes, with the same call.",
      loads: "Requests at once (default 1,8,32).",
      "api-key-env": "Names the key variable. Its value goes only to --url.",
    },
  },
  brief: {
    options: {
      url: "Server address, such as http://127.0.0.1:8000.",
      "dry-run": "Show the question. Reads and sends nothing.",
      bench: "Measure speed too. This loads the server. Needs approval and --most-open.",
      "most-open": "The most requests at once that were allowed.",
      "api-key-env": "Names the key variable. Its value goes only to --url.",
    },
  },
  models: {
    options: { new: "Record path. A Python file is written beside it.", program: "Needed with --new.", force: "Replace files that are there. Ask first." },
  },
  guide: {
    says: "Print the prompt to paste into a coding agent.\nMeasuring in step 4 is optional and needs separate permission.",
    options: {
      step: "Read one step.", all: "With --step, the full step and rules.", part: "With --step, read parts in order.",
      own: "A run on your own computer.", plan: "A prompt for planning only. No project reads or service calls.",
      check: "Compare with the guide on RightNow's site.",
    },
  },
  prepare: {
    says: `Prepare Start without ordering or paying. Each approval command waits for a person's yes.\nOnly a workspace owner authorizes. Only the owner who pays agrees and presses Start.\nThe check sends your model ID and settings, for an unlisted GPU also its ${UNLISTED}.\nUse your GPUs by default. Use --revision for a full commit. Pair --target-ms with --at-load for concurrent requests.\nFor a recorded call use rightnow check.`,
    agent: `Prepare Start without ordering or paying. Follow next. Use data.resume after their step. A line in data.if_yes waits for the person's yes. Only a workspace owner authorizes. Only the owner who pays agrees and presses Start. The check sends the model ID and settings, for an unlisted GPU also its ${UNLISTED}. For a recorded call use rightnow check.`,
    asked: ASKED,
    options: {
      gpu: HERE, count: "Defaults to one for a named type.", own: "Your GPUs for production (default).", ours: OURS_HELP, personal: "For personal use.",
      agreed: "Only after a yes to the whole question.", watch: "Wait for Start and follow the run.",
    },
    page: { gpu: "", count: "Defaults to one, or the local count with here.", ours: OURS_HELP,
      personal: "Only for personal use.", agreed: "" },
  },
  login: {
    says: "Sign in with a browser or a device code. Only the workspace owner presses Authorize. Signing in never pays.\nRightNow receives the CLI version, OS and CPU architecture. A new sign-in sends a label: your coding agent or editor if recognized, your system, and a CI marker. The CLI never adds this machine's name.",
    agent: "Sign in here. Only the workspace owner presses Authorize. For a device code, enter it on the page, press Continue, then Authorize. RightNow receives the CLI version, OS and CPU architecture. A new sign-in sends a label: the coding agent or editor if recognized, the system, and a CI marker. The CLI never adds this machine's name. Signing in never pays.",
    options: {
      device: "Show a code instead of the browser (SSH).", wait: "Wait 0 to 900 seconds for Authorize.",
      label: "Send this label as typed.", request: "For a terminal withdrawal. Order on the Start page.",
      workspace: WORKSPACE,
    },
  },
  optimize: {
    says: `Prepare a run.\nStart with rightnow check. It shows At most and creates no order. It sends your model ID and settings, for an unlisted GPU also its ${UNLISTED}.\nUse its next line once, with every flag. Adding --wait yourself can submit a request.\nOnly the owner who pays presses Start.`,
    agent: `Start with rightnow prepare. Ask first. rightnow check shows At most, creates no order. It sends model ID and settings, for an unlisted GPU its ${UNLISTED}. Use its next line once, unchanged. Adding --wait yourself can submit a request. Only the owner who pays presses Start.`,
    asked: ASKED,
    options: { gpu: "Type, or here.", own: "Your GPUs for production (default).", ours: OURS_HELP, personal: "For personal use.", "yours-today": YOURS_TODAY, "body-sha256": "Approved preview." },
    page: { own: "", ours: OURS_HELP, personal: "", "yours-today": "", "no-lend": "Show Start without lending this computer." },
  },
  check: {
    says: `Check fit and At most, the most a run can cost. Creates no order.\nRightNow receives your model ID and settings, for an unlisted GPU also its ${UNLISTED}.\n--dry-run previews typed settings here. Nothing is sent.\nPublic checks need no sign-in. For a private check or a run, use rightnow login.`,
    agent: `Check fit and At most. No order. Sends model ID and settings, for an unlisted GPU its ${UNLISTED}.`,
    asked: ASKED,
    options: {
      "dry-run": "Sends nothing without a record, folder or brief. Ask data.ask before sending.",
      gpu: "Type, or here.", own: "Your GPUs for production (default).", ours: OURS_HELP, personal: "For personal use.", "yours-today": YOURS_TODAY,
      "workspace-id": WORKSPACE_ID, "body-sha256": "Send only the check that got a yes.", "record-sha256": "Record preview that got a yes.", "record-kept": "How long the record is kept, as approved.",
    },
    page: { "dry-run": "Preview. Ask before sending.", own: "", ours: OURS_HELP, personal: "", "yours-today": "" },
  },
  "check --dry-run": {
    asked: ASKED,
    options: {
      "dry-run": "Sends nothing without a record, folder or brief. Ask data.ask before sending.", gpu: "One to four types. Use here alone to read local GPUs.", count: "One GPU by default for a single type.", own: "Your GPUs for production (default).", ours: OURS_HELP, personal: "For personal use.",
    },
  },
  withdraw: {
    says: `Withdraw an unpaid run before it starts. This cannot be undone.\n${RUN}\nConfirm in your terminal after rightnow login --request, or use the run page.\nAgents, pipes and --json only return the run page. Check the workspace and run ID there.`,
    options: { workspace: "Check this workspace first, by its slug.", "workspace-id": "Check this workspace ID first." },
  },
  stop: {
    options: { workspace: "Keep the original slug.", "workspace-id": "Keep the original ID." },
  },
  runs: {
    says: "List your runs.\nConfirm the workspace and exact run ID before following a run.",
    options: {
      state: "Filter this page by state.", limit: "Runs on this page, 1 to 100 (default 50).", after: "With permission. The cursor of the previous page.",
      workspace: WORKSPACE, "workspace-id": "Ask first. The ID from rightnow whoami --json.",
    },
    page: { state: "", limit: "", after: "The cursor of the previous page, with permission.", workspace: "", "workspace-id": WORKSPACE_ID },
  },
  run: {
    says: `Show a run's state, result, kit and page.\n${RUN}\nTo resume, use the same run ID, workspace slug and workspace ID.`,
    options: {
      watch: "Follow it. Ctrl-C stops updates, not the run.", wait: "Wait for a change.",
      until: "Wait until it ends or needs you.", timeout: "The longest wait.",
      open: "Open the run's page here.", "workspace-id": "The ID under workspace in rightnow whoami --json.",
    },
    page: { watch: "Ctrl-C stops watching. Your run continues.", open: "", wait: "", until: "", timeout: "" },
  },
  logs: {
    says: `Show stages, steps and time left. Reads only.\n${RUN}\nFilters can hide failures.`,
    options: {
      follow: "Stream events. Ctrl-C stops reading. The run continues.", tail: "Only the last N events (default 100).",
      since: "From a UTC time or so long ago, such as 30m.", search: "Only events with this text.", after: "The cursor of the last page.",
    },
    page: { follow: "", tail: "", search: "", since: "", source: "", "workspace-id": WORKSPACE_ID },
  },
  "kit pull": {
    says: "Download a kit and check its signature and every file. Installs nothing.\nRUN_ID can be the first eight characters, or last at your own terminal.\nKeep the exact kit folder returned (kit_dir in JSON). Confirm the workspace and run ID first.\nKeep the download link private. Error codes stay here unless you use --post.",
    options: {
      dir: "Kit home. Use a separate folder for each run.", gpu: "The GPU type whose kit to pull.",
      "expect-kit": "Stop if the signed kit differs.", refresh: "Ask RightNow for the current kit.",
      shared: "Ask before letting other local users read the kit.", post: "Tell RightNow the error code of a refused kit.",
    },
  },
  "kit pack": {
    says: "Pack a kit for offline use. A run ID downloads the kit first.\nThe archive holds the signed kit and instructions. No sign-in, key or computer name goes in.\nThe CLI comes from releases.rightnowai.co. Its signature is checked. If unavailable, the archive explains how to bring it.",
    options: { out: "Default rightnow-kit-ID.tar here. Never replaces a file.", arch: "x64 or arm64, where the kit does not say it.", workspace: "Check the slug before downloading." },
  },
  "kit status": {
    says: "Show the current and previous kits in a local kit home.\nReads signed files and saved model metadata. No new verification, service or hardware checks.",
    options: {
      history: "With permission, list signed copies by creation time.", process: "With permission, compare Linux processes with the saved checks.",
      progress: "With permission, check the verification process.",
    },
  },
  "kit manifest": {
    says: "Print a Kubernetes Deployment and Service for the kit. Save the output to kit.yaml. Nothing is applied.\nAt every start an optimized pod checks the kit on its GPUs. On failure it serves nothing, not even stock.\nThe Service allows all clients. Use a NetworkPolicy to restrict access.\nThis workflow has not been tested on a GPU.",
    agent: "Print a Kubernetes Deployment and Service without applying them. Use an image digest, python3 and a numeric non-root user. At each start an optimized pod verifies the kit on its GPUs. Failure blocks all serving, including stock. The Service allows all clients. This workflow has not been tested on a GPU.",
    options: {
      image: "registry/repo@sha256:DIGEST, 64 lowercase hexadecimal digits.", replicas: "How many pods, 1 to 64 (default 1).",
      "kit-claim": "The volume with the kit folder.", "model-claim": "The volume with the weights.",
    },
  },
  "kit serve": {
    page: { model: "", run: "", "allow-unread-gpus": "", agreed: "", second: "For a kit that names a second model." },
    says: "Serve the kit in the foreground. The example previews the command.\nTo start, use your own Linux terminal outside the agent and replace --json with --run. Ctrl-C stops it.\nKeep the exact kit and model folders. The kit is checked on each start.\nAfter an engine upgrade, --run can serve stock where this kit ran before.",
    agent: "Recheck the kit and run the engine with it in the foreground. JSON and MCP only preview the command. An optimized kit needs a pass on the same unchanged model folder, else startup stops with exit 3. After an engine upgrade, --run can serve stock. Some kit servers let a person approve startup without verification: show data.ask and give them data.line for their own terminal.",
    options: {
      model: "Model folder (default RIGHTNOW_MODEL_DIR).", run: "Run here even with no terminal.",
      "allow-unread-gpus": "Only when no engine serves on these GPUs.",
      agreed: "Only after you approve skipping the kit check.",
    },
  },
  "kit rollback": {
    says: "Return to your own engine.\nKits with their own test only print steps back to your server or code. Older kits run the stock engine in the foreground.\nStop the existing server before reusing its port.\nThe example previews the command. To start, use your own Linux terminal and replace --json with --run. Ctrl-C stops it.\nFor the previous kit use rightnow update --back.",
    options: { model: "Model folder (default RIGHTNOW_MODEL_DIR).", run: "Run here even with no terminal." },
  },
  "kit verify": {
    says: "Compare answers and speed with and without the kit. On a busy GPU it asks first and only compares answers.\nReports stay here unless you use --post. With --last --post, send only the reviewed report.\nUse --yes only in your terminal. Agents use --agreed only after a yes, once within 24 hours.\nUse --retry-report only with approval, for unconfirmed delivery. Set --workspace only for an approved report.",
    page: { model: "", last: "", requests: "", beside: "", post: "" },
    agent: "Compare answers and speed without and with the kit. Show parity first. Use an idle GPU. On a busy one it asks first and only compares answers. Reports stay here unless you use --post.",
    options: {
      model: "Model folder. Never sent.", last: "Read results without measuring.", post: "Send measurements or a failure code to the run.",
      "report-sha256": "With --last --post, send only the reviewed report.",
      requests: "Your examples. They and their answers stay here.",
      beside: "Compare with your local server. It receives synthetic requests. Asks first.",
      agreed: "Only after a yes. Once, within 24 hours.", yes: "Only in your terminal. Agents use --agreed.",
      "retry-report": "Only with approval, for unconfirmed delivery.", workspace: "Only for an approved report.",
    },
  },
  deploy: {
    says: "Download and check a run's kit on this machine.\nA first check can use your GPUs for minutes. Approve it only on idle GPUs.\nMeasurements and error reports stay here unless you use --post.\n--start needs your own terminal, even with --yes.",
    agent: "Download and check a run's kit on this machine, then follow next. Run kit verify only with approval: it occupies the GPU for minutes. Only the person frees GPUs. No measurement and no error report leaves without --post. Exit 3 with data.state not_verified: verification did not pass. Exit 8: this machine. An older kit starts only with --start --yes in the person's own shell. RightNow does not host kits.",
    options: {
      dir: "Kit folder (default ~/rightnow/RUN_ID).", model: "The model's folder.",
      post: "Send a new check's measurements, or its error code, to the run.",
      "background-warm": "Ask first. Warm and verify in the background.",
      start: "Start the verified kit. Never stops your server.", stop: "Stop only this local kit.",
    },
  },
  update: {
    says: "Update the kit for a run. Use --check first. Neither folder changes.\nVerify on idle GPUs. Switching requires a pass on the same model folder, even with --back.\nMeasurements and error codes stay here unless you use --post.\nOnce verified and the switch is approved, use --finish-update. Use --retry-check only with fresh approval for GPU use.",
    page: { check: "", model: "", back: "", "expect-kit": "", shared: "" },
    agent: "Download the newest kit beside the current one, check it and switch after verification. Use --check first: it changes no kit. Use idle GPUs. Even --no-verify requires a pass on the same model folder. Measurements and error codes stay here unless you add --post. While data.state is verifying, read data.new_kit.dir with kit verify --last --json.",
    options: {
      check: "Look for a newer kit.", model: "Model folder.",
      back: "Select the previous kit. Starts nothing.", post: "Send the new kit's numbers, or its error code, to the run.",
      detach: "Verify in the background.",
      "expect-kit": "Take only this kit, with approval.", "finish-update": "Once verified and the switch is approved.",
      "retry-check": "Only with fresh approval for GPU use.", shared: "Ask first. Other local users can then read it.",
    },
  },
  "setup agent": {
    says: "Preview or set up coding agents on this computer.\nReview files in your terminal. Enter writes nothing. Your changes stay. No key and no sign-in goes into them.\nClaude Code setup checks your RightNow sign-in. Previews skip this check. A new sign-in uses ordinary access.\nCodex previews can show your CLI path. Use --target codex --plan-only for local planning. Codex may retain typed settings.\nMultiple installs? Use this CLI's full path in place of rightnow.",
    agent: "Only approval in the person's own terminal installs the Claude Code skill and MCP entries. When an agent, pipe or --json requests installation, setup shows the plan and exits 3 without writing. Successful --dry-run and Codex previews exit 0. No key or sign-in is stored in these files. Edits stay. Codex can show the CLI path. Previews stay local and skip sign-in. New sign-ins need owner approval.",
    options: {
      show: "Show guide and tool versions and planned changes. Reads only.",
      target: "claude for its skill, codex for a version check by default.", "dry-run": "Preview changes without writing.",
      remove: "Undo setup. Your changes stay.", force: "Replace or remove edited RightNow skills.",
      "plan-only": "With --target codex, add rightnow_check_preview. Codex may retain typed settings.",
    },
  },
  completion: {
    says: "Print a shell completion script. Choose bash, zsh, fish or powershell.\nNo files or settings change. Review it before loading it.\nrightnow completion SHELL --help shows how to load and keep it.",
    options: {},
  },
  mcp: {
    says: "Serve CLI tools over MCP. Your host starts it over stdio.\nChoosing a prompt grants no permission to act.\nMultiple installs? Use this CLI's full path in place of rightnow.",
    options: {
      config: "Print the host entry and exit. Codex config.toml needs TOML, never JSON.", all: "List all tools, including logs, kit steps and traces.",
      "read-only": "Read runs and kits with the current sign-in. No orders or changes.", "run-only": "Read one run. See --run-only --help.",
      "plan-only": "Two tools for a local preview. No sign-in.", "version-only": "Only rightnow_version, to check the connection.",
    },
  },
  "mcp --run-only": {
    options: {
      config: "Keep --run-only. Print the host entry and exit. Codex config.toml needs TOML, never JSON.", "run-only": "Limit status reads to this run ID.",
      workspace: "Require the original workspace slug.", "workspace-id": "Require the API workspace ID from whoami.",
    },
  },
};
