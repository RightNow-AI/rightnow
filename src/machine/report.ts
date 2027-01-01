import { arch, cpus, release } from "node:os";
import { ERRORS } from "../core/codes.ts";
import { TARGETS } from "../core/platform-targets.ts";
import { GB } from "../core/size.ts";
import { rows } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import type { LastError } from "../last-errors.ts";
import { freeMemory, wholeMemory } from "../own/able.ts";
import { gpuList, totalMiB, typeAt, typeOf, type Gpu, type Report } from "./doctor.ts";
import { deviceMemory } from "./setup-devices.ts";
import { amount, checkedName, checkedSpace, diskGiB, memoryBytes, namesHere } from "./setup-read.ts";
import type { LocalSetup } from "./setup.ts";
declare const OWN_ROAD_LEFT_OUT: true | undefined;
export { checkedName, namesHere };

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
export function version(v: string | null | undefined): string | null {
  const n = /^v?(\d{1,6}(?:\.\d{1,6}){0,4})(?!\d)/.exec(v ?? "")?.[1] ?? null, parts = n?.split(".") ?? [];
  // Four small numbers are how an address looks.
  return parts.length === 4 && parts.every(p => Number(p) < 256) ? null : n;
}
/** A word of ours: short parts of letters, and none of the names. So a key or a name cannot stand where a word is expected. */
const word = (v: unknown, names: readonly string[]): string | null => typeof v === "string" && v.length <= 40 && /^[a-z]{1,14}(?:[_-][a-z]{1,14})*$/.test(v) && !names.includes(v) ? v : null;
/** The system or the processor as the runtime says it: win32, x64, arm64. */
const kind = (v: unknown, names: readonly string[]): string | null => typeof v === "string" && /^[a-z]{1,8}\d{0,3}[a-z]{0,2}$/.test(v) && !names.includes(v) ? v : null;
const whole = (v: unknown): number | null => typeof v === "number" && v >= 0 && Number.isSafeInteger(Math.round(v)) ? Math.round(v) : null;
const unknown = "not known";
const memory = (bytes: number | null) => amount(bytes) ? memoryBytes(bytes)! / 2 ** 30 + " GiB" : unknown;
const space = (bytes: number | null) => amount(bytes) ? diskGiB(bytes) + " GiB" : unknown;
const yes = (v: boolean) => v === true ? "yes" : v === false ? "no" : null;
function total(values: (number | null)[]) {
  const rounded = values.map(memoryBytes);
  return rounded.length && rounded.every(amount) ? rounded.reduce((a, b) => a + b, 0) : null;
}

// Never copy a setup row. Even the numbers on a device, its bus and a disk are local identifiers.
// If a reading is missing, the total is unknown.
type Setup = LocalSetup["setup"];
function setupRows(s: Setup): string[] {
  const cards = s.accelerators, disks = s.volumes;
  const limit = checkedSpace(s.memory.limit_bytes, s.memory.free_bytes);
  const count = (values: (boolean | null)[]) => values.every(v => typeof v === "boolean") ? values.filter(v => v === true).length : null;
  const seen = !cards.some(c => c.unplaced) && (cards.length > 0 || s.devices_read === true);
  const shared = cards.length > 1 && cards.some(c => c.shared);
  return rows([
    ["Readings complete", yes(s.readings_complete)], ["Timed out", yes(s.timed_out)],
    ["CPU threads allowed", amount(s.processors.allowed) ? s.processors.allowed : null],
    ["Memory limit", memory(limit.total_bytes)], ["Memory free within limit", memory(limit.free_bytes)],
    ["Accelerators seen", seen ? cards.length : unknown],
    ["Drivers loaded", seen ? count(cards.map(c => c.driver_loaded)) : null],
    ["This user can open", seen ? count(cards.map(c => c.reachable)) : null],
    ["Accelerators in use", seen ? count(cards.map(c => c.busy)) : null],
    ["Accelerator memory", !seen || shared ? unknown : memory(total(cards.map(c => c.memory_bytes)))],
    ["Accelerator memory free", !seen || shared ? unknown : memory(total(cards.map(c => c.free_bytes)))],
    ["Disks listed", disks.length], ["Read only disks", count(disks.map(v => v.read_only))],
    ["Removable disks", count(disks.map(v => v.removable))], ["Network disks", count(disks.map(v => v.network))],
    ["Container layers", count(disks.map(v => v.container_layer))],
    ["Free for model files", space(disks.find(v => v.roles.includes("hub"))?.free_bytes ?? null)],
    ["Free for work folder", space(disks.find(v => v.roles.includes("work"))?.free_bytes ?? null)],
    ["Free for kit folder", space(disks.find(v => v.roles.includes("kit"))?.free_bytes ?? null)],
    ["Free for RightNow's cache", space(disks.find(v => v.roles.includes("cache"))?.free_bytes ?? null)],
  ]);
}

const checkedType = (type: string | null, names: readonly string[]) =>
  type && /^(?:[a-z]{1,8}[_-]?)?\d{1,5}[a-z]{0,2}$/i.test(type) && !names.some(n => type.toLowerCase().includes(n)) ? type : null;
export const gpuName = (name: string | null, type: string | null, names: readonly string[]) =>
  checkedName(name, names) ?? ["GPU", checkedType(type, names)].filter(Boolean).join(" ");

function gpuRows(gpu: Gpu, r: Report & { setup?: Setup }, names: readonly string[]): (readonly [string, string | null])[] {
  const type = checkedType(typeOf(gpu), names), list = r.gpu_list ?? gpuList(gpu);
  // A worker's identifying inventory stays private. Use the checked tool reading, including a rejected size.
  const cards = r.setup?.accelerators.filter(c => c.maker === gpu.vendor) ?? [];
  const describe = (g: Pick<Gpu, "name" | "memory_gb">, index?: number) => {
    const card = index === undefined ? cards.length === 1 ? cards[0] : undefined : cards.find(c => c.tool_index === index);
    const mib = totalMiB(gpu, index ?? 0);
    const bytes = card ? card.memory_bytes : mib !== undefined ? mib * 2 ** 20
      : g.memory_gb && g.memory_gb > 0 ? Math.floor(g.memory_gb * 2 ** 30) : null;
    const target = card?.type ?? (index === undefined ? type : typeAt(gpu, index));
    return `${gpuName(g.name, target, names)}, ${bytes === null ? "memory not known" : memory(bytes)}`;
  };
  const descriptions = list?.map(g => describe(g, g.index)) ?? [];
  return [
    // A person can be called like the maker. The driver's own name of the GPU says then that it is the maker.
    ["Maker", word(gpu.vendor, gpu.name.toLowerCase().includes(gpu.vendor) ? [] : names) ?? HIDDEN],
    ...(descriptions.length && (gpu.mixed || new Set(descriptions).size > 1) ? descriptions.map(d => ["GPU", d] as const)
      : [["GPU", `${whole(gpu.count) ?? "?"} x ${descriptions[0] ?? describe(gpu)} each`] as const]),
    ["Type", type],
    ["Driver", version(gpu.driver)],
    ["Driver module", gpu.module ? version(gpu.module) ?? HIDDEN : null],
    ["Runtime", gpu.runtime ? version(gpu.runtime) ?? HIDDEN : null],
    ["In use", r.gpus ? `${r.gpus.filter(g => g.busy).length} of ${r.gpus.length}` : "not read"],
    ["Memory in use", r.gpus && !gpu.shared ? memory(total(r.gpus.map(g => amount(g.memory_used_mib) ? g.memory_used_mib * 2 ** 20 : null))) : null],
  ];
}

export function supportReport(r: Report & { setup?: Setup }, b: Beside): string {
  const env = b.env ?? process.env, names = [...namesHere(env), ...(b.names ?? []).map(n => n.toLowerCase())], now = b.now ?? new Date();
  const c = b.computer ?? { arch: arch(), release: release(), processors: cpus().length, total: wholeMemory(), free: freeMemory() };
  const host = checkedSpace(c.total, c.free);
  if (r.setup) r = { ...r, setup: { ...r.setup, accelerators: deviceMemory(r.setup.accelerators),
    volumes: r.setup.volumes.map(v => ({ ...v, ...checkedSpace(v.total_bytes, v.free_bytes) })) } };
  const legacy = r.checks.find(x => x.id === "disk")?.value, user = r.checks.find(x => x.id === "user")?.value;
  const python = r.checks.find(x => x.id === "python3");
  const disk = r.setup ? r.setup.volumes.find(v => v.roles.includes("home"))?.free_bytes ?? null : typeof legacy === "number" ? legacy * GB : null;
  const absent = r.gpu_driver?.state === "no_access" ? "The device could not be opened."
    : r.gpu_driver?.state === "compute_unknown" ? "The system lists accelerators. Compute access is not known."
    : r.gpu_driver ? `none that can be used. The driver's tool says: ${word(r.gpu_driver.state, names) ?? HIDDEN}`
    : r.gpu_without_driver ? `${whole(r.gpu_without_driver.count) ?? "some"} of ${word(r.gpu_without_driver.maker, names) ?? "one maker"} without a driver`
    : r.setup?.accelerators.length ? "The system lists accelerators. Compute access is not known." : "none was read";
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
      ["Memory", host.total_bytes === null && host.free_bytes === null ? unknown : `${memory(host.free_bytes)} free of ${memory(host.total_bytes)}`],
      ["Free disk", `${space(disk)} in the home folder`],
      ["Runs as", user === "root" ? "root" : user === "not root" ? "not root" : null],
      ["Python", python ? version(typeof python.value === "string" ? python.value : null) ?? unknown : null],
      ["Engine", r.engine ? `${word(r.engine.name, names) ?? HIDDEN} ${version(r.engine.version) ?? ""}`.trim() : unknown],
    ]),
    "",
    "GPUs, as the driver says",
    ...(r.gpu ? rows(gpuRows(r.gpu, r, names)) : [`  ${absent}`, ...(r.gpu_by_driver ? rows([...gpuRows(r.gpu_by_driver, { ...r, gpus: null, gpu_list: undefined }, names)].map(([k, v]) => [`${k}, by its files`, v] as const)) : [])]),
    ...(r.other_gpus ? rows(gpuRows(r.other_gpus.gpu, { ...r, ...r.other_gpus, gpu_list: undefined }, names)) : []),
    ...(r.gpu_setting ? ["  A setting of this shell can hide GPUs from programs."] : []),
    ...(r.setup ? ["", "Local readings", ...setupRows(r.setup)] : []),
    "",
    "Checks of rightnow doctor",
    ...rows(states),
    ...(r.own_run ? [`  ${r.own_run.open === null && typeof OWN_ROAD_LEFT_OUT === "undefined" ? "Only rightnow connect can tell whether this computer can lend its GPUs" : "This computer cannot lend its GPUs now"}: ${word(r.own_run.reason, names) ?? "other"}`] : []),
    ...(r.own_python ? [`  ${r.own_python.unheard && typeof OWN_ROAD_LEFT_OUT === "undefined" ? "Only rightnow connect can tell whether a run can use its Python" : "Its Python is not ready for a run here"}: ${word(r.own_python.reason, names) ?? "other"}`] : []),
    "",
    "Last errors on this computer",
    ...(b.errors.length ? b.errors.flatMap(e => [`  ${e.utc}  rightnow ${e.command}  ${e.code}`, `    ${ERRORS[e.code].meaning}`]) : ["  None is noted."]),
  ].join("\n");
}
