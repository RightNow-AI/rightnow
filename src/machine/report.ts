import { arch, cpus, freemem, homedir, hostname, release, totalmem, userInfo } from "node:os";
import { basename } from "node:path";
import { ERRORS } from "../core/codes.ts";
import { homeNames } from "../core/files.ts";
import { TARGETS } from "../core/platform-targets.ts";
import { rows } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import type { LastError } from "../last-errors.ts";
import { typeOf, type Gpu, type Report } from "./doctor.ts";

type Env = Record<string, string | undefined>;

/**
 * `rightnow doctor --report`: one text about this computer that a person reads whole and then sends to support themselves. It
 * sends nothing.
 *
 * It is written from a closed list: numbers, versions, our own words, and what the driver calls a GPU. Each value has to match
 * its form, and one that does not is left out and said so. No sentence of doctor is copied, because one can name a folder. So no
 * user, computer, folder, address, key, model, setting's value or serial number has a way in.
 */
export interface Beside {
  env?: Env;
  now?: Date;
  /** How this program was installed, as a word of ours. */
  installed?: string;
  target?: string | null;
  errors: readonly LastError[];
  /** What this computer says of itself. A test says it. */
  computer?: { arch: string; release: string; processors: number; total: number; free: number };
  /** The names that never stand in the text. A test adds its own. */
  names?: readonly string[];
}

const HIDDEN = "not shown, its form is not known";
/** The numbers a version begins with. What stands behind them can be a name that somebody gave their own build. */
function version(v: string | null | undefined): string | null {
  const n = /^v?(\d{1,6}(?:\.\d{1,6}){0,4})(?!\d)/.exec(v ?? "")?.[1] ?? null, parts = n?.split(".") ?? [];
  // Four small numbers are how an address looks.
  return parts.length === 4 && parts.every(p => Number(p) < 256) ? null : n;
}
/** A word of ours: short parts of letters, and none of the names. So a key or a name cannot stand where a word is expected. */
const word = (v: unknown, names: readonly string[]): string | null => typeof v === "string" && v.length <= 40 && /^[a-z]{1,14}(?:[_-][a-z]{1,14})*$/.test(v) && !names.includes(v) ? v : null;
/** The system or the processor as the runtime says it: win32, x64, arm64. */
const kind = (v: unknown, names: readonly string[]): string | null => typeof v === "string" && /^[a-z]{1,8}\d{0,3}[a-z]{0,2}$/.test(v) && !names.includes(v) ? v : null;
const whole = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
const gb = (bytes: number): string => `${Math.round(bytes / 1024 ** 3)} GB`;

/** Account names that thousands of computers have. They name nobody, and one of them would hide half of the text. */
const EVERYBODY = new Set(["root", "admin", "administrator", "user", "ubuntu", "linux", "windows", "home", "localhost", "gpu", "dev", "test"]);
/** The names of this person and this computer, in lower case. */
function namesHere(env: Env): string[] {
  const said = (read: () => string | undefined): string => { try { return read() ?? ""; } catch { return ""; } };
  return [said(() => userInfo().username), said(hostname), env.USER, env.USERNAME, env.LOGNAME, env.HOSTNAME, env.COMPUTERNAME, said(() => basename(homedir())), ...homeNames(env).map(h => basename(h))]
    .flatMap(n => [n ?? "", (n ?? "").split(".")[0]!]).map(n => n.trim().toLowerCase()).filter(n => n.length > 2 && !EVERYBODY.has(n));
}
/**
 * What a driver calls its GPU: short pieces of letters and numbers. A long number, a key, an address, an identifier and a name of
 * this person or this computer do not fit that form, and then none of it is shown.
 */
function gpuName(name: string, vendor: string, names: readonly string[]): string {
  const low = name.toLowerCase(), pieces = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const plain = /^[A-Za-z0-9][A-Za-z0-9 .()+-]{0,60}$/.test(name) && !/\d+\.\d+\.\d+/.test(name) && pieces.every(x => /\d/.test(x) ? x.length <= 8 && x.replace(/\D/g, "").length <= 5 : x.length <= 14);
  return plain && !names.some(n => n !== vendor.toLowerCase() && low.includes(n)) ? name : HIDDEN;
}

function gpuRows(gpu: Gpu, r: Report, names: readonly string[]): (readonly [string, string | null])[] {
  const type = typeOf(gpu), kinds = r.gpu_list?.length ? r.gpu_list : null;
  return [
    // A person can be called like the maker. The driver's own name of the GPU says then that it is the maker.
    ["Maker", word(gpu.vendor, gpu.name.toLowerCase().includes(gpu.vendor) ? [] : names) ?? HIDDEN],
    ...(kinds && gpu.mixed ? kinds.map(g => [`GPU ${whole(g.index) ?? "?"}`, `${gpuName(g.name, gpu.vendor, names)}, ${whole(g.memory_gb) ?? "?"} GB`] as const)
      : [["GPU", `${whole(gpu.count) ?? "?"} x ${gpuName(gpu.name, gpu.vendor, names)}, ${whole(gpu.memory_gb) ?? "?"} GB each`] as const]),
    ["Type", type && /^(?:[a-z]{1,8}[_-]?)?\d{1,5}[a-z]{0,2}$/i.test(type) && !names.some(n => type.toLowerCase().includes(n)) ? type : null],
    ["Driver", version(gpu.driver) ?? HIDDEN],
    ["Driver module", gpu.module ? version(gpu.module) ?? HIDDEN : null],
    ["Runtime", gpu.runtime ? version(gpu.runtime) ?? HIDDEN : null],
    ["In use", r.gpus ? r.gpus.map(g => `GPU ${whole(g.index) ?? "?"} ${whole(g.memory_used_mib) ?? "?"} MiB${g.busy ? ", busy" : ""}`).join("; ") : "not read"],
  ];
}

export function supportReport(r: Report, b: Beside): string {
  const env = b.env ?? process.env, names = [...namesHere(env), ...(b.names ?? []).map(n => n.toLowerCase())], now = b.now ?? new Date();
  const c = b.computer ?? { arch: arch(), release: release(), processors: cpus().length, total: totalmem(), free: freemem() };
  const disk = whole(r.checks.find(x => x.id === "disk")?.value), user = r.checks.find(x => x.id === "user")?.value;
  const absent = r.gpu_driver ? `none that can be used. The driver's tool says: ${word(r.gpu_driver.state, names) ?? HIDDEN}` : r.gpu_without_driver ? `${whole(r.gpu_without_driver.count) ?? "some"} of ${word(r.gpu_without_driver.maker, names) ?? "one maker"} without a driver` : "none was read";
  const states = r.checks.flatMap(x => { const id = word(x.id, names), state = word(x.state, names), result = word(x.result, names); return id && state && result ? [[id, `${result} (${state})`] as const] : []; });
  return [
    "RightNow report for support",
    "Nothing was sent. Read all of it, then decide who gets it.",
    "It holds no name, folder, address, key, model or setting's value.",
    "",
    "Program",
    ...rows([
      ["rightnow", version(VERSION)], ["Built for", b.target && Object.hasOwn(TARGETS, b.target) ? b.target : "not known"], ["Installed", b.installed ? word(b.installed, names) : null],
      ["Written", now.toISOString().slice(0, 16) + "Z"],
    ]),
    "",
    "Computer",
    ...rows([
      ["System", `${kind(r.os, names) ?? HIDDEN} ${version(c.release) ?? ""}`.trim()], ["Processor", `${kind(c.arch, names) ?? HIDDEN}, ${whole(c.processors) ?? "?"} threads`],
      ["Memory", `${gb(c.free)} free of ${gb(c.total)}`], ["Free disk", disk === null ? "not read" : `${disk} GB in the home folder`],
      ["Runs as", user === "root" ? "root" : user === "not root" ? "not root" : null],
      ["Engine", r.engine ? `${word(r.engine.name, names) ?? HIDDEN} ${version(r.engine.version) ?? ""}`.trim() : "none was read"],
    ]),
    "",
    "GPUs, as the driver says",
    ...(r.gpu ? rows(gpuRows(r.gpu, r, names)) : [`  ${absent}`, ...(r.gpu_by_driver ? rows([...gpuRows(r.gpu_by_driver, { ...r, gpus: null, gpu_list: undefined }, names)].map(([k, v]) => [`${k}, by its files`, v] as const)) : [])]),
    ...(r.gpu_setting ? ["  A setting of this shell can hide GPUs from programs."] : []),
    "",
    "Checks of rightnow doctor",
    ...rows(states),
    ...(r.own_run ? [`  This computer cannot lend its GPUs now: ${word(r.own_run.reason, names) ?? "other"}`] : []),
    ...(r.own_python ? [`  Its Python is not ready for a run here: ${word(r.own_python.reason, names) ?? "other"}`] : []),
    "",
    "Last errors on this computer",
    ...(b.errors.length ? b.errors.flatMap(e => [`  ${e.utc}  rightnow ${e.command}  ${e.code}`, `    ${ERRORS[e.code].meaning}`]) : ["  None is noted."]),
  ].join("\n");
}
