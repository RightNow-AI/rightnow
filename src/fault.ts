import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { DEFAULT_API, upgradeExample } from "./api/client.ts";
import { inCi } from "./auth/login.ts";
import { currentUserSid, ownerOnlyFolder, ownerOnlyProfilePath } from "./auth/store.ts";
import type { Command } from "./commands.ts";
import { bool, only, str } from "./core/args.ts";
import { isErrorCode } from "./core/codes.ts";
import { CliError, MissingStep, UnreadReply, usage } from "./core/errors.ts";
import { nextStep, type Io } from "./core/output.ts";
import { DAY } from "./core/release.ts";
import { VERSION } from "./core/version.ts";
import { alone, answeredYes, typedLine } from "./core/yes.ts";
import { SELF, unsafeOn } from "./kit/owner.ts";
import { replaceKitFile, withRecordClaim } from "./kit/record.ts";
import { cacheRoot } from "./kit/uk.ts";
import { personHere } from "./profiles/profiles.ts";

type Door = { privacy: string };
// The published privacy sentence must stand first for both Send and Always.
export const FAULT_DOOR: Door | null = null;
const MAX = 4096, COUNT = 20, AGE = 30 * DAY;
type Env = Record<string, string | undefined>;

// Observation points in this release. Neither a stack string nor any part of a reply is a source of names or numbers.
const sites = {
  exception: ["src/core/errors.ts", 292],
  invariant: ["src/person-order.ts", 864],
  object: ["src/api/client.ts", 1738],
  json: ["src/api/client.ts", 1747],
  catalog: ["src/remote.ts", 505],
  workspace: ["src/remote.ts", 1400],
  order: ["src/remote.ts", 3535],
  page: ["src/remote.ts", 5940],
  rows: ["src/remote.ts", 5971],
} as const;
type Site = keyof typeof sites;
const installers = ["installer", "npm", "uv", "pipx", "pip", "other"];
const systems = ["linux", "darwin", "win32", "other"], processors = ["arm64", "x64", "other"];
const closed = (v: string | null, list: string[]) => v && list.includes(v) ? v : "other";
interface Facts { system: string; processor: string; installed: string; uptime_s: number; run_alive: boolean }
function form(command: string, site: Site, facts: Facts) {
  const [file, line] = sites[site];
  const kind = site === "exception" || site === "invariant" ? site : "reply";
  return { schema: "rightnow-fault.v1", version: VERSION, command, code: kind === "reply" ? "server" : "internal", kind, place: { file, line },
    system: closed(facts.system, systems), processor: closed(facts.processor, processors), installed: closed(facts.installed, installers),
    uptime_s: facts.uptime_s, run_alive: facts.run_alive };
}
export type Fault = ReturnType<typeof form>;

/** Both the local display and the POST take only a complete report this version can write. */
export function readFault(text: string, commands: readonly string[]): Fault | null {
  if (typeof text !== "string" || Buffer.byteLength(text) > MAX) return null;
  try {
    const v: Fault = JSON.parse(text);
    if (!commands.includes(v.command) || !isErrorCode(v.code) || v.version !== VERSION ||
      typeof v.run_alive !== "boolean" || !Number.isSafeInteger(v.uptime_s) || v.uptime_s < 0 || v.uptime_s > 31_536_000) return null;
    for (const site of Object.keys(sites) as Site[]) {
      const report = form(v.command, site, v);
      if (text === JSON.stringify(report)) return report;
    }
  } catch { /* Drop the whole record. */ }
  return null;
}

export function faultOf(command: string, error: unknown, shown: CliError, commands: readonly string[], io?: Io): Fault | null {
  const site = error instanceof UnreadReply ? error.reader : error instanceof MissingStep ? "invariant" :
    shown.code === "internal" && !(error instanceof CliError) ? "exception" : null;
  if (!site || !Object.hasOwn(sites, site) || !commands.includes(command)) return null;
  const facts = { system: process.platform, processor: process.arch, installed: upgradeExample().by ?? "other",
    uptime_s: Math.min(31_536_000, Math.floor(process.uptime())), run_alive: !!io?.holds || typeof io?.order === "object" };
  return readFault(JSON.stringify(form(command, site, facts)), commands);
}

interface Entry { at: number; body: string }
interface Options {
  env?: Env; now?: () => number; door?: Door | null; uid?: number | null;
  post?: (url: string, init: RequestInit) => Promise<Response>;
  person?: typeof personHere; ask?: typeof answeredYes;
  choice?: () => Promise<string | null>;
}
const agree = (door: Door): string => createHash("sha256").update(door.privacy).digest("hex");

export function faultFolder(env: Env): string {
  // Bun can cache os.homedir() across a change of HOME. The selected profile
  // and an absolute XDG cache still take precedence.
  if (process.platform !== "win32" && env.HOME && !isAbsolute(env.XDG_CACHE_HOME ?? "")) {
    if (!isAbsolute(env.HOME)) throw new Error("Invalid home folder.");
    return join(cacheRoot({ XDG_CACHE_HOME: join(env.HOME, ".cache") }), "rightnow-faults");
  }
  return join(cacheRoot(env), "rightnow-faults");
}

const doctorStays = (argv: readonly string[] = process.argv): boolean => argv.includes("doctor") && !argv.includes("--network");

export class FaultLog {
  constructor(readonly commands: () => readonly string[], private readonly o: Options = {}) {}

  private get env() { return this.o.env ?? process.env; }
  private get folder() { return faultFolder(this.env); }
  private get door() {
    const d = this.o.door === undefined ? FAULT_DOOR : this.o.door;
    return d?.privacy.trim() ? d : null;
  }

  private privateFolder(make: boolean): boolean {
    const dir = this.folder;
    if (unsafeOn(dir, SELF) !== null) return false;
    if (!lstatSync(dir, { throwIfNoEntry: false })) {
      if (!make) return false;
      mkdirSync(dirname(dir), { mode: 0o700, recursive: true });
      try {
        mkdirSync(dir, { mode: 0o700 });
        if (!ownerOnlyFolder(dir)) return false;
      } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
      if (unsafeOn(dir, SELF) !== null) return false;
    }
    return ownerOnlyProfilePath(dir, true, true);
  }

  private history(add?: Fault): Entry[] {
    try {
      if (!this.privateFolder(!!add)) return [];
      const file = join(this.folder, "local.json"), commands = this.commands();
      const read = (locked: boolean): Entry[] => {
        const now = (this.o.now ?? Date.now)(), st = lstatSync(file, { throwIfNoEntry: false });
        let entries: Entry[] = [], original = "";
        if (st) {
          if (!ownerOnlyProfilePath(file, false) || st.size > COUNT * (MAX * 2 + 64)) return [];
          original = readFileSync(file, "utf8");
          let rows: unknown;
          try { rows = JSON.parse(original); } catch { rows = []; }
          if (Array.isArray(rows)) for (const row of rows) {
            if (!Number.isSafeInteger(row?.at) || row.at > now || now - row.at >= AGE || !readFault(row.body, commands)) continue;
            entries.push({ at: row.at, body: row.body });
          }
        }
        if (add) entries.push({ at: now, body: JSON.stringify(add) });
        entries = entries.slice(-COUNT);
        const next = entries.length ? JSON.stringify(entries) : "";
        if (original === next) return entries;
        if (!locked) {
          // A concurrent append might have replaced the expired history. Read it again
          // under the claim. Even a read-only home can show the unexpired entries.
          try { return withRecordClaim(file, () => read(true)); } catch { return entries; }
        }
        if (!next) rmSync(file, { force: true });
        else replaceKitFile(file, next);
        return entries;
      };
      return add ? withRecordClaim(file, () => read(true), 100) : read(false);
    } catch { return []; }
  }

  last(): Fault | null {
    return readFault(this.history().at(-1)?.body ?? "", this.commands());
  }

  keep(command: string, error: unknown, shown: CliError, io?: Io): Fault | null {
    try {
      const report = faultOf(command, error, shown, this.commands(), io);
      return report && this.history(report).length ? report : null;
    } catch { return null; }
  }

  private maySend(): boolean {
    const uid = this.o.uid === undefined ? SELF.uid : this.o.uid;
    if (this.o.uid === undefined && uid !== null && lstatSync(process.execPath).uid === 0) return false;
    return !!this.door && this.env.DO_NOT_TRACK === undefined && this.env.RIGHTNOW_NO_REPORTS !== "1" && !inCi(this.env) &&
      (uid !== null ? uid > 0 : process.platform === "win32" && !!currentUserSid()?.startsWith("S-1-5-21-"));
  }

  private automatic(): boolean {
    if (!this.door || !this.maySend() || !this.privateFolder(false)) return false;
    const consent = join(this.folder, "always");
    return ownerOnlyProfilePath(consent, false) && lstatSync(consent).size === 64 &&
      readFileSync(consent, "utf8") === agree(this.door);
  }

  /** A single short reservation across processes. No lock is held while waiting for a response. */
  private reserve(report: Fault, retry: boolean): boolean {
    const file = join(this.folder, "daily");
    const key = createHash("sha256").update(JSON.stringify([report.version, report.command, report.code, report.place])).digest("hex");
    return withRecordClaim(file, () => {
      const now = (this.o.now ?? Date.now)();
      let rows: { key: string; at: number }[] = [];
      if (lstatSync(file, { throwIfNoEntry: false })) {
        if (!ownerOnlyProfilePath(file, false) || lstatSync(file).size > MAX) return false;
        rows = JSON.parse(readFileSync(file, "utf8"));
        if (!Array.isArray(rows) || rows.some(r => !Number.isSafeInteger(r?.at) || typeof r.key !== "string" || !/^[a-f0-9]{64}$/.test(r.key))) return false;
        rows = rows.filter(r => now - r.at < DAY);
      }
      if (rows.length >= 5 || (!retry && rows.some(r => r.key === key))) return false;
      replaceKitFile(file, JSON.stringify([...rows, { key, at: now }]));
      return true;
    });
  }

  private async send(report: Fault, automatic = false, retry = false, signal?: AbortSignal): Promise<boolean | "limited"> {
    const body = JSON.stringify(report);
    if (signal?.aborted || !readFault(body, this.commands())) return false;
    if (automatic ? !this.automatic() : !this.maySend() || !this.privateFolder(false)) return false;
    const stop = new AbortController();
    const cancel = () => stop.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!this.reserve(report, retry)) return "limited";
      signal?.addEventListener("abort", cancel, { once: true });
      const late = new Promise<false>(done => stop.signal.addEventListener("abort", () => done(false), { once: true }));
      timer = setTimeout(cancel, 2000);
      const sent = (this.o.post ?? fetch)(DEFAULT_API + "/faults", {
        method: "POST", body, headers: { "Content-Type": "application/json", "User-Agent": "rightnow" },
        credentials: "omit", redirect: "error", signal: stop.signal, verbose: false,
      } as RequestInit).then(response => {
        void response.body?.cancel().catch(() => {});
        return response.ok && !response.redirected;
      });
      return await Promise.race([sent, late]);
    } catch { return false; }
    finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (automatic && !retry && stop.signal.aborted && !signal?.aborted && this.door && this.automatic()) {
        // Expiry, opting out or a changed privacy statement cancels the retry.
        this.later(report);
      }
    }
  }

  /** Sent with the next command, if this consent still stands then. Only a reference is kept. */
  private later(report: Fault): void {
    replaceKitFile(join(this.folder, "retry"), createHash("sha256").update(agree(this.door!)).update(JSON.stringify(report)).digest("hex"));
  }

  async retry(): Promise<void> {
    try {
      // Startup expires the local notes even when this build cannot send reports.
      const entries = this.history();
      if (!this.door || !this.automatic()) return;
      // Doctor opens no address without --network, so the kept report waits for the next command.
      if (doctorStays()) return;
      const file = join(this.folder, "retry");
      if (!ownerOnlyProfilePath(file, false) || lstatSync(file).size !== 64) return;
      const key = readFileSync(file, "utf8");
      rmSync(file);
      const privacy = agree(this.door);
      const entry = entries.find(e => createHash("sha256").update(privacy).update(e.body).digest("hex") === key);
      const report = entry && readFault(entry.body, this.commands());
      if (report && this.automatic()) await this.send(report, true, true);
    } catch { /* No retry can hold up the next command. */ }
  }

  /** `stays`: a doctor without --network, which opens no address. What it has to report goes with the next command. */
  async record(command: string, error: unknown, shown: CliError, io: Io, stays = doctorStays()): Promise<void> {
    try {
      const report = this.keep(command, error, shown, io);
      if (!report || !this.door || io.signal?.aborted || !this.maySend() || !this.privateFolder(false)) return;
      const consent = join(this.folder, "always");
      let automatic = this.automatic();
      if (automatic && stays) return this.later(report);
      if (!automatic) {
        if (lstatSync(consent, { throwIfNoEntry: false }) || io.entry !== "shell" || io.json || io.noQuestion ||
            !(this.o.person ?? personHere)(io, this.env)) return;
        io.err(this.door.privacy);
        io.err(JSON.stringify(report, null, 2));
        io.err("Send this to RightNow? Yes, Always or No [No]");
        const answer = (await (this.o.choice?.() ?? alone(() => typedLine())))?.toLowerCase();
        if (io.signal?.aborted || answer === undefined || !this.privateFolder(false) || consent !== join(this.folder, "always")) return;
        automatic = answer === "always";
        // Another terminal may already have answered or disabled reports while this one asked.
        writeFileSync(consent, automatic ? agree(this.door) : "off", { flag: "wx", mode: 0o600 });
        if (!automatic && answer !== "yes") return;
      }
      if (await this.send(report, automatic, false, io.signal) === true) io.err(io.json ? JSON.stringify({ event: "fault_sent" }) : "RightNow received the fault report.");
    } catch { /* The original failure keeps its own exit and answer. */ }
  }

  command(): Command {
    const flags = this.door ? ["last", "send", "always", "off", "auto"] : ["last"];
    return {
      words: ["report"], shellOnly: true, sendsOut: !!this.door, readOnly: !this.door,
      summary: "Show the last local fault report for this CLI.",
      booleans: flags.filter(f => f !== "auto"),
      params: [
        { name: "last", type: "boolean", description: "Read the whole report. Up to 20 stay here. The CLI clears reports aged 30 days or more at startup." },
        ...(this.door ? ([
          { name: "send", type: "boolean", description: "With --last, review and send once." },
          { name: "always", type: "boolean", description: "With --last, review and allow future reports." },
          { name: "off", type: "boolean", description: "Turn off automatic reporting." },
          { name: "auto", type: "string", enum: ["on", "off"], description: "Review and allow future reports, or turn them off." },
        ] as const) : []),
      ],
      run: async (p, io) => {
        only(p, flags);
        const actions = flags.filter(f => f !== "last" && p.flags.has(f));
        if (actions.length > 1 || p.rest.length || p.words.length !== 1 || (actions.length && actions[0] !== "auto" && !bool(p, actions[0]!)))
          throw usage("Choose one report option.");
        const auto = str(p, "auto");
        if (auto !== undefined && (p.flags.has("last") || (auto !== "on" && auto !== "off"))) throw usage("Choose on or off.");
        const action = auto === "on" ? "always" : auto ?? actions[0];
        if (action === "off" && this.door && !p.flags.has("last")) {
          if (!this.privateFolder(true)) throw new CliError("local_write", "Reporting could not be disabled.", "machine");
          replaceKitFile(join(this.folder, "always"), "off");
          rmSync(join(this.folder, "retry"), { force: true });
          return { command: "report", text: "Automatic reporting is off.", data: { automatic: false } };
        }
        if ((auto !== "on" && !bool(p, "last")) || action === "off") throw usage("Use rightnow report --last.");
        const report = this.last();
        const text = report ? JSON.stringify(report, null, 2) : "There is no recent fault report.";
        if (!report || !action || !this.door) return { command: "report", text, data: { report },
          ...(report && this.door && io.json && this.maySend() && { ifYes: { ...nextStep(["report"], null, { last: true, send: true }), tool: null } }) };
        if (!this.maySend() || io.entry !== "shell" || io.json || io.noQuestion || !(this.o.person ?? personHere)(io, this.env))
          throw new CliError("refused", "Reporting is unavailable in this session.", "refused");
        io.err(this.door.privacy);
        io.err(text);
        const always = action === "always";
        const question = always ? "Send this and future fault reports? [y/N] " : "Send this fault report once? [y/N] ";
        if (io.signal?.aborted || !await (this.o.ask ?? answeredYes)(question, io.signal) || io.signal?.aborted)
          return { command: "report", text: "Nothing was sent.", data: { sent: false } };
        if (always) {
          if (!this.privateFolder(false)) throw new CliError("local_write", "Reporting could not be enabled.", "machine");
          replaceKitFile(join(this.folder, "always"), agree(this.door));
        }
        const sent = await this.send(report, always, false, io.signal);
        if (sent === "limited") return { command: "report", data: { sent: false, limited: true, ...(always && { automatic: true }) },
          text: (always ? "Automatic reporting is on. " : "") + "Nothing was sent. This fault was already reported or the daily limit was reached." };
        if (!sent) throw new CliError("network", "The fault report was not confirmed.", "network");
        return { command: "report", text: "RightNow received the fault report.", data: { sent: true } };
      },
    };
  }
}
