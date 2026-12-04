import { createHash } from "node:crypto";
import { basename, dirname } from "node:path";
import { apiBase, call } from "./api/client.ts";
import { LABEL, pendingHere, poll, start } from "./auth/login.ts";
import { authed, clean, current, type Session } from "./auth/session.ts";
import { store } from "./auth/store.ts";
import type { Command } from "./commands.ts";
import { bool, num, only, req, str, type Parsed } from "./core/args.ts";
import { CliError, usage } from "./core/errors.ts";
import { positional, readTraceFile } from "./core/files.ts";
import { fmt, nextLine, nextStep, table, type Io, type Next, type Result } from "./core/output.ts";
import { readHome, writeHome } from "./kit/home.ts";
import { ID } from "./kit/manifest.ts";
import { downloadEvents, pullKit, type Pulled } from "./kit/pull.ts";
import { summarize } from "./trace/trace.ts";

/**
 * The commands that talk to RightNow (contracts/cli-api.md). Each sends only what its contract names: no host name,
 * address, serial or environment value. Server text shown in a terminal is cleaned of control characters, and only
 * the members named here are read from an answer: nothing else the server sends reaches a terminal or an agent.
 */

function runId(p: Parsed, at: number): string {
  const id = positional(p, at, "run id");
  if (!ID.test(id)) throw usage("That is not a run id.", "Run `rightnow runs --json` for your runs (data.items[].id).");
  return id;
}

const s = (v: unknown, max = 80) => (typeof v === "string" ? clean(v, max) : null);
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// "waiting": the run has not started measuring yet (requested, quoted, in review or queued for its GPU).
// verified: the kit passed its own verify on the customer's machine (once 0.1.4 is the oldest release answered).
const STATES = ["waiting", "measuring", "provisional", "confirmed", "verified", "no_gain", "failed"] as const;
const KIT_STATES = ["locked", "payment_pending", "ready"] as const;
const word = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" => (list.includes(v as T) ? (v as T) : "unknown");

/** The folder a run's kit goes in when nobody names one: its own, under ~/rightnow. */
export const runFolder = (id: string) => `~/rightnow/${id}`;

/** Where a session a sign-out could not end on the server is ended by hand (the console's own page). */
export const END_SESSION_URL = "https://www.rightnowai.co/cli/device";

/** The largest packed trace RightNow takes in one upload: its edge refuses a body over 4.5 MB before any code runs. */
export const TRACE_MAX_PACKED = 4_500_000;

const TRACE_SMALLER = "Nothing was sent. Cut the request log to fewer hours, run rightnow trace import <shorter log> --out <new file> --json, and upload that file.";

interface RunRow {
  id: string;
  model: string | null;
  gpu_name: string | null;
  gpu_count: number | null;
  engine: string | null;
  engine_version: string | null;
  state: string;
  kit_state: string;
  created_utc: string | null;
}

function runRow(x: Record<string, unknown>): RunRow | null {
  if (typeof x.id !== "string" || !ID.test(x.id)) return null;
  return {
    id: x.id,
    model: s(x.model, 120),
    gpu_name: s(x.gpu_name, 64),
    gpu_count: n(x.gpu_count),
    engine: s(x.engine, 16),
    engine_version: s(x.engine_version, 40),
    state: word(x.state, STATES),
    kit_state: word(x.kit_state, KIT_STATES),
    created_utc: s(x.created_utc, 24),
  };
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// The closed words of rightnow-run-event.v1 (uk-run-event.v1 before 0.1.4) that `rightnow run` hands on.
const GRADES = ["exact", "tiny"] as const;
const METRICS = ["tokens_per_second_per_user", "first_token_ms"] as const;
const ROW_STATES = ["provisional", "confirmed"] as const;
const RUN_ENDS = ["gain_confirmed", "no_kernel_gain", "failed_ours", "cancelled"] as const;

/** A closed word, null when the member is absent or null, `unknown` when it is a word this CLI does not list. */
const maybe = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === undefined || v === null ? null : word(v, list));
/** A whole number from 0 to `max`, else null. */
const whole = (v: unknown, max: number) => {
  const x = n(v);
  return x !== null && Number.isInteger(x) && x >= 0 && x <= max ? x : null;
};

export interface ResultRow {
  metric: (typeof METRICS)[number];
  percentile: number | null;
  /** Requests in flight while it was measured. */
  concurrency: number | null;
  stock: number | null;
  ours: number | null;
  state: (typeof ROW_STATES)[number] | "unknown" | null;
}

export interface RunResult {
  grade: (typeof GRADES)[number] | "unknown" | null;
  headline: ResultRow | null;
  rows: ResultRow[];
  end: (typeof RUN_ENDS)[number] | "unknown" | null;
}

/** One row of a run event: a metric this CLI names, and numbers. A row of any other metric is dropped. */
function resultRow(v: unknown): ResultRow | null {
  const r = obj(v);
  if (!METRICS.includes(r.metric as (typeof METRICS)[number])) return null;
  return {
    metric: r.metric as (typeof METRICS)[number],
    percentile: whole(r.percentile, 100),
    concurrency: whole(r.concurrency, 1_000_000),
    stock: n(r.stock),
    ours: n(r.ours),
    state: maybe(r.state, ROW_STATES),
  };
}

/**
 * A run's result as the CLI hands it on, read member by member from the run's newest run event (rightnow-run-event.v1, or uk-run-event.v1) (the one
 * GET /optimizations/{id} answers as `result`): the grade's word, the headline and rows as closed words and numbers,
 * and how the run ended. Nothing else of the server's object passes (no sentence, no other member), so no text the
 * server wrote reaches an agent.
 */
export function runResult(v: unknown): RunResult | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const rows = (Array.isArray(r.rows) ? r.rows.slice(0, 64) : []).map(resultRow).filter((x): x is ResultRow => x !== null);
  return {
    grade: maybe(obj(r.grade).word, GRADES),
    headline: r.headline === undefined || r.headline === null ? null : resultRow(r.headline),
    rows,
    end: maybe(obj(r.end).result, RUN_ENDS),
  };
}

const OPEN_PAGE = (pd: { verification_uri: string; user_code: string; expires_utc: string }) =>
  `Open ${pd.verification_uri}, sign in as the workspace owner (a sign-in from the last 15 minutes), type the code ${pd.user_code} and approve before ${pd.expires_utc}.`;

/** The wait an MCP call takes: under the 60 s a client commonly waits for one tool call. */
const MCP_LOGIN_WAIT = 50;

/** The call that finishes a pending sign-in: the same code, with --new kept when this sign-in replaces a working one. */
function loginAgain(renew: boolean): Next {
  const n = nextStep(["login"], null, { wait: "90", new: renew || undefined });
  return { ...n, arguments: { wait: MCP_LOGIN_WAIT, ...(renew ? { new: true } : {}) } };
}

/** The workspace this machine is signed in to, when its saved sign-in still works here; null when it does not. */
async function signedIn(base: string): Promise<{ session: Session; workspace: { id: string | null; name: string | null } } | null> {
  const creds = await store.read();
  if (!creds || creds.api !== base) return null;
  try {
    const session = await current();
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
    const ws = obj(r.body?.workspace);
    return { session, workspace: { id: s(ws.id, 64), name: s(ws.name, 120) } };
  } catch (e) {
    if (e instanceof CliError && e.exit === "auth") return null;
    throw e;
  }
}

export interface PullCommandOptions {
  id: string;
  dir: string;
  io: Io;
  session?: Session;
  /** Tests only: the kit keys (the CLI always uses the pinned ones). */
  keys?: Readonly<Record<string, string>>;
}

export interface PulledHere extends Pulled {
  /** The kit home (`--dir`), when it names this run's kit in use: give it to every kit command and to `rightnow update`. */
  home: string | null;
  /** The kit the home names in use, when it is not the one just pulled (`rightnow update` switches it after verify). */
  home_current: string | null;
}

/**
 * `kit pull`: the kit is downloaded and checked into `--dir`, and `--dir` becomes its kit home when it is not one yet,
 * so every kit command takes `--dir` itself and `rightnow update` takes effect at the engine's next start. A home that
 * already names a kit is never switched here: `rightnow update` does that, after warm and verify.
 */
export async function pullCommand(o: PullCommandOptions): Promise<Result> {
  const k = await pullKit({
    session: o.session ?? (await current()),
    id: o.id,
    dir: o.dir,
    keys: o.keys,
    signal: o.io.signal,
    progress: downloadEvents(o.io),
  });
  const folder = dirname(k.kit_dir);
  const name = basename(k.kit_dir);
  let home: string | null = null;
  let homeCurrent: string | null = null;
  try {
    const h = readHome(folder);
    if (h === null) {
      writeHome(folder, { run_id: k.run_id, current: name, previous: null });
      home = folder;
    } else if (h.run_id === k.run_id) {
      home = folder;
      if (h.current !== name) homeCurrent = h.current;
    }
  } catch {
    // A home file that does not read stays as it is: the kit folder itself is given below.
    home = null;
  }
  const data: PulledHere = { ...k, home, home_current: homeCurrent };
  const at = home !== null && homeCurrent === null ? home : k.kit_dir;
  const next = [nextStep(["kit", "check"], { name: "dir", value: at })];
  const lines = k.already
    ? [`The kit is already here: ${k.kit_dir}`]
    : [`Kit ${k.kit_id} checked and unpacked: ${fmt(k.files)} files in ${k.kit_dir}`, `  It fits ${k.order.gpu_count}x ${k.order.gpu_name} with ${k.order.engine} ${k.order.engine_version}.`];
  if (k.moved_aside) lines.push(`  The folder that had changed is kept aside: ${k.moved_aside}`);
  if (homeCurrent) lines.push(`  ${folder} still serves ${homeCurrent}. rightnow update switches it after the new kit's verify.`);
  else if (home) lines.push(`  Give ${home} to every kit command: it names this kit, and rightnow update switches it later.`);
  lines.push(`Next: ${nextLine(next[0]!)}`);
  return { command: "kit pull", data, text: lines.join("\n"), next };
}

export const REMOTE_COMMANDS: Command[] = [
  {
    words: ["login"],
    summary: "Sign in from this machine with a code the workspace owner approves in the RightNow console. Sends no machine details. Already signed in: says so and starts nothing.",
    params: [
      { name: "wait", type: "number", description: "Seconds to wait for the approval (default 600 in a terminal; 0 with --json, over MCP or with no terminal: return the code at once, then call login again with --wait to finish)." },
      { name: "label", type: "string", description: "A name for this machine shown on the approval page, if you want one (letters, numbers, spaces, . _ -)." },
      { name: "new", type: "boolean", description: "Start a new sign-in even when this machine is signed in." },
    ],
    booleans: ["new"],
    readOnly: false,
    async run(p, io) {
      only(p, ["wait", "label", "new"]);
      const base = apiBase();
      if (process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "") throw usage("RIGHTNOW_TOKEN is set, so a sign-in here would not be used.", "Unset it first.");
      const label = str(p, "label");
      if (label !== undefined && !LABEL.test(label)) throw usage("--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.");
      const wait = num(p, "wait", 0, 900) ?? (io.json || !process.stdin.isTTY ? 0 : 600);
      const renew = bool(p, "new");
      // A code this machine already waits on (a login --new not approved yet) is always picked up, never the old session.
      if (!renew && pendingHere(base, process.env) === null) {
        const now = await signedIn(base);
        if (now) {
          const fresh = nextStep(["login"], null, { new: true });
          return {
            command: "login",
            data: { state: "signed_in", already: true, workspace: now.workspace, expires_utc: now.session.creds.expires_utc },
            text: `Already signed in to ${now.workspace.name ?? "?"}. For a new sign-in: ${nextLine(fresh)}`,
          };
        }
      }
      const started = await start(base, process.env, label);
      const pd = started.pending;
      if (!io.json) {
        io.err(OPEN_PAGE(pd));
        io.err(`Waiting up to ${wait} s...`);
      }
      const r = await poll(base, process.env, started, wait, undefined, io.signal);
      if (r.state === "pending") {
        const next = [loginAgain(renew)];
        const data = {
          state: "pending",
          user_code: pd.user_code,
          verification_uri: pd.verification_uri,
          verification_uri_complete: pd.verification_uri_complete,
          expires_utc: pd.expires_utc,
          new_code: started.fresh,
          approve_by: "workspace_owner",
        };
        return { command: "login", data, text: `Not approved yet. ${OPEN_PAGE(pd)} Then run ${nextLine(next[0]!)} (it picks up the same code).`, next };
      }
      return { command: "login", data: { state: "signed_in", already: false, workspace: r.creds.workspace, expires_utc: r.creds.expires_utc }, text: `Signed in to ${r.creds.workspace.name}.` };
    },
  },
  {
    words: ["logout"],
    summary: "Sign out: end this machine's session on the server, then delete the saved sign-in.",
    params: [],
    readOnly: false,
    async run(p) {
      only(p, []);
      const next = [nextStep(["login"], null)];
      const creds = await store.read();
      if (!creds) {
        await store.clear();
        return { command: "logout", data: { signed_out: true, revoked: null }, text: "Not signed in, so there was nothing to do.", next };
      }
      let revoked = false;
      try {
        const base = apiBase();
        if (creds.api === base) {
          await call(base, { method: "POST", path: "/token/revoke", body: { token: creds.refresh_token }, timeoutMs: 10_000 });
          revoked = true;
        }
      } catch {
        revoked = false;
      }
      await store.clear();
      return {
        command: "logout",
        data: { signed_out: true, revoked, ...(revoked ? {} : { end_session_url: END_SESSION_URL }) },
        text: revoked ? "Signed out, and the session was ended on the server." : `Signed out on this machine. The server was not reached: end the session in the console (${END_SESSION_URL}, under Signed-in terminals).`,
        next,
      };
    },
  },
  {
    words: ["whoami"],
    summary: "The workspace this machine is signed in to.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      const r = await authed<Record<string, unknown>>(await current(), { method: "GET", path: "/me" });
      const ws = obj(r.body?.workspace);
      const data = { workspace: { id: s(ws.id, 64), name: s(ws.name, 120) }, scope: s(r.body?.scope, 32), expires_utc: s(r.body?.expires_utc, 24) };
      return { command: "whoami", data, text: `Signed in to ${data.workspace.name ?? "?"} (scope ${data.scope ?? "?"}).` };
    },
  },
  {
    words: ["runs"],
    summary: "Your optimization runs and whether each kit is ready.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      const r = await authed<{ items?: unknown }>(await current(), { method: "GET", path: "/optimizations" });
      const items = (Array.isArray(r.body?.items) ? r.body.items : []).map((x) => runRow((x ?? {}) as Record<string, unknown>)).filter((x): x is RunRow => x !== null);
      const text = items.length
        ? table(["id", "model", "gpu", "engine", "state", "kit"], items.map((x) => [x.id, x.model, x.gpu_name ? `${x.gpu_count ?? 1}x ${x.gpu_name}` : null, x.engine ? `${x.engine} ${x.engine_version ?? ""}`.trim() : null, x.state, x.kit_state]))
        : "No runs yet. Start one in the console (Optimizations).";
      return { command: "runs", data: { items }, text };
    },
  },
  {
    words: ["run"],
    summary: "One run: its order, its state, its result and its kit.",
    params: [{ name: "id", type: "string", positional: true, required: true, description: "The run id." }],
    readOnly: true,
    async run(p) {
      only(p, []);
      const id = runId(p, 1);
      const r = await authed<Record<string, unknown>>(await current(), { method: "GET", path: `/optimizations/${id}` });
      const b = r.body ?? {};
      const order = obj(b.order);
      const trace = b.trace === null || b.trace === undefined ? null : obj(b.trace);
      const data = {
        id,
        order: { gpu_vendor: s(order.gpu_vendor, 8), gpu_name: s(order.gpu_name, 64), gpu_count: n(order.gpu_count), engine: s(order.engine, 16), engine_version: s(order.engine_version, 40) },
        state: word(b.state, STATES),
        kit_state: word(b.kit_state, KIT_STATES),
        trace: trace ? { accepted: trace.accepted === true, rows: n(trace.rows) } : null,
        result: runResult(b.result),
      };
      // A paid kit is delivered by the pull itself: while its payment clears, the pull is still the next
      // step, and it answers payment_not_cleared until then.
      const pullable = data.kit_state === "ready" || data.kit_state === "payment_pending";
      const next = pullable ? [nextStep(["kit", "pull"], { name: "id", value: id }, { dir: runFolder(id) })] : [];
      const kit = data.kit_state === "ready" ? `ready: ${nextLine(next[0]!)}` : data.kit_state === "payment_pending" ? `paid, the payment is clearing: ${nextLine(next[0]!)} downloads it once it clears` : data.kit_state === "locked" ? "not ready yet" : "unknown";
      const text = [
        `Run ${id}: ${data.state}`,
        `  ${data.order.gpu_count ?? "?"}x ${data.order.gpu_name ?? "?"}, ${data.order.engine ?? "?"} ${data.order.engine_version ?? ""}`.trimEnd(),
        `  trace: ${data.trace ? `${data.trace.accepted ? "accepted" : "not accepted"}, ${fmt(data.trace.rows ?? 0)} rows` : "none"}`,
        `  kit: ${kit}`,
        data.result ? "  result: on the run's page, or with --json" : "  result: not yet",
      ].join("\n");
      return { command: "run", data, text, ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["trace", "upload"],
    summary: "Send a checked trace (numbers only) to a run that has not started. Check it first with `trace show`.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The trace file (rightnow-trace.v1)." },
      { name: "run", type: "string", required: true, description: "The run id." },
      { name: "dry-run", type: "boolean", description: "Print the exact body that would be sent, and send nothing." },
    ],
    booleans: ["dry-run"],
    readOnly: false,
    async run(p) {
      only(p, ["run", "dry-run"]);
      const trace = readTraceFile(positional(p, 2, "trace file"));
      const id = req(p, "run", "the run id");
      if (!ID.test(id)) throw usage("--run is not a run id.");
      // Exactly the checked object, so nothing the check did not see can leave.
      const body = Buffer.from(JSON.stringify(trace), "utf8");
      if (body.length > 64 * 1024 * 1024) throw new CliError("trace_too_big", "The trace is larger than RightNow takes (64 MB unpacked).", "refused", TRACE_SMALLER);
      const sha = createHash("sha256").update(body).digest("hex");
      const gz = Bun.gzipSync(body);
      const tooBig = gz.length > TRACE_MAX_PACKED;
      if (bool(p, "dry-run")) {
        return {
          command: "trace upload",
          data: { dry_run: true, run: id, bytes: body.length, gzip_bytes: gz.length, too_big: tooBig, sha256: sha, body: trace },
          text: `Nothing was sent. This is the exact body (${fmt(body.length)} bytes, ${fmt(gz.length)} packed, sha256 ${sha.slice(0, 12)}):
${body.toString("utf8")}${tooBig ? "\nIt is larger than RightNow takes in one upload (4.5 MB packed): import a shorter window." : ""}`,
        };
      }
      if (tooBig) throw new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (4.5 MB packed).", "refused", TRACE_SMALLER);
      const r = await authed<Record<string, unknown>>(await current(), {
        method: "PUT",
        path: `/optimizations/${id}/trace`,
        raw: { bytes: gz, type: "application/json", encoding: "gzip" },
        timeoutMs: 120_000,
      });
      if (r.body?.sha256 !== sha) throw new CliError("trace_upload_mismatch", "The server's copy of the trace differs from this one.", "network", "Run the upload again.");
      const sum = summarize(trace);
      return { command: "trace upload", data: { run: id, accepted: r.body?.accepted === true, rows: n(r.body?.rows), sha256: sha }, text: `Trace sent to run ${id}: ${fmt(sum.requests)} requests, sha256 ${sha.slice(0, 12)}.` };
    },
  },
  kitPullCommand(),
];

/**
 * `rightnow kit pull`. The CLI's own takes no deps: the pinned keys and the signed-in session. Tests make the same
 * command with their own key and session, as they pass them to pullKit (there is no setting that adds a key).
 */
export function kitPullCommand(d: { keys?: Readonly<Record<string, string>>; session?: () => Promise<Session> } = {}): Command {
  return {
    words: ["kit", "pull"],
    summary: "Download a paid kit, check its signature and every file, and unpack it into a folder that becomes its kit home. Installs nothing.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      { name: "dir", type: "string", description: "The folder to put the kit in (default: the current folder). It becomes the kit home: give it to every kit command and to rightnow update." },
    ],
    readOnly: false,
    async run(p, io) {
      only(p, ["dir"]);
      // A cancelled MCP call stops the download (the next pull resumes it), and its progress reaches the agent.
      return pullCommand({ id: runId(p, 2), dir: str(p, "dir") ?? ".", io, session: d.session ? await d.session() : undefined, keys: d.keys });
    },
  };
}
