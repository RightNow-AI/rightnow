import { marks } from "../core/style.ts";
import { commandLine, fitHint } from "../core/output.ts";
import { IN_WINDOWS, macToday, nameOf, systemWord } from "../own/able.ts";
import { DISK_GUIDE, driverNotice, generalGpuAdvice, gpuToolName, migNotice, onMacChip, ROOT_CHECK } from "./doctor.ts";
import { LANGUAGES } from "./gpu-languages.ts";
import { checkNote, fixWords, shownAs } from "./ready.ts";
import { checkedName, gpuName, namesHere, version } from "./report.ts";
import { deviceMemory } from "./setup-devices.ts";
import { checkedSpace, diskGiB, memoryBytes, neededGiB } from "./setup-read.ts";
import type { LocalSetup } from "./setup.ts";

type Card = LocalSetup["setup"]["accelerators"][number];
type Role = LocalSetup["setup"]["volumes"][number]["roles"][number];
const folders: Record<Role, string> = { home: "home folder", hub: "model files", model: "model files",
  work: "work folder", kit: "kit folder", cache: "RightNow's cache" };
const roles = (list: Role[]) => [...new Set(list.map(r => folders[r]))].join(", ");
const unknown = "not known";
const size = (bytes: number | null, memory = false, round = Math.floor) => {
  if (bytes === null) return unknown;
  const unit = memory ? 1024 : 1000;
  if (bytes < unit) return bytes + " B";
  const power = bytes >= unit ** 3 ? 3 : bytes >= unit ** 2 ? 2 : 1;
  const precision = memory ? 100 : 10;
  const value = round(precision * bytes / (unit ** power)) / precision;
  return value + " " + (memory ? ["B", "KiB", "MiB", "GiB"] : ["B", "KB", "MB", "GB"])[power];
};
const yes = (v: boolean | null) => v === null ? unknown : v ? "yes" : "no";
const range = (ids: number[]) => ids.length > 2 && ids.at(-1)! - ids[0]! === ids.length - 1 ? ids[0] + " to " + ids.at(-1) : ids.join(", ");
const label = (c: Card) => c.name ?? (c.vendor_id && c.device_id ? "PCI " + c.vendor_id + " " + c.device_id : c.maker ?? "accelerator");
const group = (cards: Card[], by: (c: Card) => string) => {
  const groups = new Map<string, Card[]>();
  for (const c of cards) {
    const key = by(c);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
};

function cardLines(cards: Card[]) {
  const lines: string[] = [];
  for (const same of group(cards, c => JSON.stringify([c.name, c.vendor_id, c.device_id, c.memory_bytes, c.shared, c.maker, c.guest]))) {
    const many = same.length > 1, first = same[0]!;
    const title = (many ? same.length + " devices " : "Device ") + range(same.map(c => c.id));
    const memory = size(first.memory_bytes, true) + (first.shared ? " shared" : many ? " each" : "");
    lines.push(title + "  " + label(first) + ", memory " + memory);
    const show = (read: (c: Card) => string) => {
      const sets = group(same, read);
      for (const rows of sets) {
        const text = read(rows[0]!);
        const prefix = sets.length > 1 ? "Device " + range(rows.map(c => c.id)) + "  " : "";
        if (text || prefix) lines.push("  " + prefix + (text || unknown));
      }
    };
    show(c => {
      const driver = [c.driver, c.driver_version].filter(Boolean).join(" ") ||
        (c.driver_loaded === true ? "loaded" : c.driver_loaded === false ? "not loaded" : unknown);
      const index = c.tool_index !== null && c.tool_index !== c.id ? " GPU " + c.tool_index : "";
      const tool = c.tool ? ", tool " + c.tool + index : "";
      const name = "Driver " + driver + tool, access = "this user can open it: " + yes(c.reachable);
      return name + (name.length + access.length > 76 ? "\n  " : ", ") + access;
    });
    show(c => [
      c.busy === null ? "In use: not known" : c.busy ? "In use" : "Idle",
      c.program_count === null ? "" : c.program_count + (c.program_count === 1 ? " program" : " programs"),
      c.screen ? "screen attached" : "", c.free_bytes === null ? "free memory not known" : size(c.free_bytes, true) + " free",
      c.guest ? "virtual function" : "", c.virtual_functions ? c.virtual_functions + " virtual functions" : "",
      c.partitions ? c.partitions + (c.partitions === 1 ? " MIG slice" : " MIG slices") : c.partition_mode,
    ].filter(Boolean).join(", "));
    show(c => [
      c.link.width !== null || c.link.gt_s !== null ? "Link x" + (c.link.width ?? "?") + " at " + (c.link.gt_s ?? "?") + " GT/s" : many ? "Link not known" : "",
      c.link.switch === null ? "" : "switch " + c.link.switch, c.memory_node === null ? "" : "memory node " + c.memory_node,
      c.peers?.some(p => p.read === false || p.write === false) ? "limited peer access" : "",
    ].filter(Boolean).join(", "));
  }
  return lines;
}

export function setupNext({ machine, setup, ready, retry }: LocalSetup, shared = false) {
  const cards = setup.accelerators, blocked = cards.find(c => c.reachable === false);
  const missing = cards.find(c => c.driver_loaded === false);
  if (missing) return "Check the driver and compute tool for device " + missing.id + ".";
  if (blocked) return "Check this user's access to device " + blocked.id + ".";
  if (setup.timed_out || (!setup.readings_complete && !setup.model?.partial)) {
    const args = ["rightnow", "doctor"];
    if (retry?.model) args.push("--for", retry.model + (retry.revision ? "@" + retry.revision : ""));
    if (retry?.kitDir) args.push("--kit-dir", shared ? "KIT_DIR" : retry.kitDir);
    const folder = shared && retry?.kitDir ? " Use the same approved folder for KIT_DIR." : "";
    return "Run " + commandLine(args) + " again to retry the missing readings." + folder;
  }
  if (setup.model?.partial) return "Check the local model files and their index.";
  if (ready?.fix_first === "not_linux") return fixWords(ready.fix_first, ready.model).next;
  if (cards.length && !machine.gpu) return "Check the accelerator driver and its compute tool.";
  if (!cards.length) return "Check device access on the computer that runs the model.";
  const needed = (role: Role) => role === "work" || role === "kit" || (role === "hub" && !!setup.model?.missing);
  const disk = setup.volumes.find(v => v.read_only_for.some(needed));
  if (disk) return "Choose a writable location for the " + roles(disk.read_only_for.filter(needed)) + ".";
  const low = setup.volumes.find(v => v.short_bytes || v.short_at_least_bytes);
  if (low) return shared ? "Free space on disk " + low.id + "." : "Free at least " + (low.short_bytes ?? low.short_at_least_bytes) + " bytes on disk " + low.id + ".";
  if (shared && (ready?.fix_first === "weights_missing" || ready?.fix_first === "weights_incomplete")) return "Download the missing model files.";
  if (ready?.fix_first) return fixWords(ready.fix_first, ready.model, ready.download_line).next;
  if (ready) return "Review the model and GPU with rightnow check.";
  return "Run rightnow doctor --for ORG/NAME with your model ID.";
}

const rate = (v: number | null) => v !== null && Number.isFinite(v) ? Number(v.toPrecision(2)) : null;
const modes = new Set(["SPX", "DPX", "TPX", "QPX", "CPX", "MIG"]);
function sharedCard(c: Card, names: string[]) {
  const tool = gpuToolName(c.tool);
  return {
    id: c.id, source: c.source, name: !tool && c.name === "unknown" ? "unknown" : gpuName(c.name, c.type, names),
    maker: c.maker && /^(?:pci:[a-f0-9]{4}|unknown)$/.test(c.maker) ? c.maker : checkedName(c.maker, names),
    pci_class: c.pci_class, vendor_id: c.vendor_id, device_id: c.device_id,
    seen: c.seen, driver_loaded: c.driver_loaded, reachable: c.reachable, runtime_works: c.runtime_works, kernel_tried: c.kernel_tried,
    driver: checkedName(c.driver, names), driver_version: version(c.driver_version), runtime_version: version(c.runtime_version),
    tool, tool_index: tool ? c.tool_index : null, memory_bytes: memoryBytes(c.memory_bytes), free_bytes: memoryBytes(c.free_bytes),
    used_bytes: memoryBytes(c.used_bytes), shared: c.shared,
    pools: c.pools.map(p => ({ kind: p.kind, total_bytes: memoryBytes(p.total_bytes), used_bytes: memoryBytes(p.used_bytes) })),
    guest: c.guest, parent: c.parent, virtual_functions: c.virtual_functions, partitions: c.partitions,
    partition_mode: c.partition_mode && modes.has(c.partition_mode) ? c.partition_mode : null,
    screen: typeof c.screen === "boolean" ? c.screen : null, busy: typeof c.busy === "boolean" ? c.busy : null,
    link: { ...c.link, gt_s: rate(c.link.gt_s), max_gt_s: rate(c.link.max_gt_s) }, memory_node: c.memory_node, peers: c.peers,
  };
}

/** Only group after removing local fields and rounding. Small differences must not affect which fields are shared. */
export function setupData(look: LocalSetup, next?: string) {
  const { setup: s } = look, { memory, cgroup, service, model } = s;
  const names = namesHere(), cards = deviceMemory(s.accelerators).map(c => sharedCard(c, names));
  const slices = migNotice(s.accelerators);
  const host = checkedSpace(memory.total_bytes, memory.available_bytes), limit = checkedSpace(memory.limit_bytes, memory.free_bytes);
  const group = checkedSpace(cgroup.memory_bytes, cgroup.remaining_bytes);
  const data = {
    privacy: s.privacy, timed_out: s.timed_out, readings_complete: s.readings_complete, devices_read: s.devices_read,
    ...(slices && { gpu_says: slices }),
    processors: { ...s.processors, effective: s.processors.effective === cgroup.cpu_quota ? rate(cgroup.cpu_quota) : s.processors.effective },
    memory: { total_bytes: memoryBytes(host.total_bytes), available_bytes: memoryBytes(host.free_bytes),
      limit_bytes: memoryBytes(limit.total_bytes), free_bytes: memoryBytes(limit.free_bytes) },
    cgroup: { ...cgroup, cpu_quota: rate(cgroup.cpu_quota), memory_bytes: memoryBytes(group.total_bytes),
      memory_high_bytes: memoryBytes(cgroup.memory_high_bytes), remaining_bytes: memoryBytes(group.free_bytes) },
    service: { ...service, address_space_bytes: memoryBytes(service.address_space_bytes), locked_bytes: memoryBytes(service.locked_bytes),
      data_bytes: memoryBytes(service.data_bytes) },
    volumes: s.volumes.map(v => {
      const disk = checkedSpace(v.total_bytes, v.free_bytes);
      return { id: v.id, roles: v.roles, read_only: v.read_only, read_only_for: v.read_only_for, network: v.network,
        removable: v.removable, container_layer: v.container_layer, total_gib: diskGiB(disk.total_bytes), free_gib: diskGiB(disk.free_bytes),
        model_gib: diskGiB(v.model_bytes), missing_gib: neededGiB(v.missing_bytes), short_gib: neededGiB(v.short_bytes),
        short_at_least_gib: neededGiB(v.short_at_least_bytes ?? null), copy_gib: neededGiB(v.copy_bytes), short_with_copy_gib: neededGiB(v.short_with_copy_bytes) };
    }),
    model_and_work_share: s.model_and_work_share,
    model: model && { found: model.found, files: model.files, listed: model.listed, partial: model.partial, missing: model.missing,
      size_gib: diskGiB(model.bytes), missing_gib: neededGiB(model.missing_bytes), missing_at_least_gib: neededGiB(model.missing_at_least_bytes) },
    next_step: next && !look.ready && !look.retry?.model ? next : setupNext(look, true),
  };
  if (cards.length < 3) return { ...data, accelerators: cards };
  type SharedCard = typeof cards[number];
  const fields = Object.keys(cards[0]!) as (keyof SharedCard)[];
  const common = fields.filter(key => cards.every(c => JSON.stringify(c[key]) === JSON.stringify(cards[0]![key])));
  const select = (c: SharedCard, same: boolean): Partial<SharedCard> => Object.fromEntries(fields.filter(key => common.includes(key) === same).map(key => [key, c[key]]));
  return { ...data, accelerator_defaults: select(cards[0]!, true), accelerators: cards.map(c => select(c, false)) };
}

export function setupText(look: LocalSetup, intro = "", counts = "", next = setupNext(look)) {
  const { setup: s, machine, ready } = look, cards = s.accelerators;
  const check = (id: string) => machine.checks.find(c => c.id === id);
  const python = check("python3"), seen = check("engine")?.value, gpu = check("gpu");
  const engine = machine.engine ? machine.engine.name + " " + machine.engine.version : seen ? seen + ", version not known" : unknown;
  const system = check("os")?.why === IN_WINDOWS + "." ? IN_WINDOWS : nameOf(systemWord(machine.os));
  const ram = "RAM " + size(s.memory.limit_bytes, true) + (s.memory.free_bytes === null ? ", free memory not known" : ", " + size(s.memory.free_bytes, true) + " free");
  const lines = ["This machine  (read here, nothing sent)",
    [system, "CPU " + (s.processors.effective ?? unknown), ram].join("  "),
    "Python " + (python?.state === "false" ? "3 not confirmed" : python?.state === "true" ? python.value : unknown) + "  Engine " + engine,
    ...(!cards.length ? ["Accelerators " + (s.devices_read ? "none listed" : unknown)] : cardLines(cards)),
  ];
  if (cards.length) {
    const slices = migNotice(cards);
    if (slices) lines.push(slices);
    const test = !generalGpuAdvice(machine) && LANGUAGES.some(row => row.on.includes(machine.os))
      && cards.some(c => c.reachable !== false && c.driver_loaded !== false);
    lines.push(test ? "Seen, not tried: rightnow gpu-test runs a small test on it." : "Seen, not tried.");
  }
  const details: string[] = [];
  const notice = driverNotice(machine);
  if (notice) lines.push(notice);
  if (!machine.own_run && onMacChip(machine) && macToday()) lines.push(macToday());
  if (check("os")?.state === "false") details.push("A kit runs on Linux. You can order here.");
  if (check("user")?.value === "root") lines.push(ROOT_CHECK);
  for (const c of machine.checks) {
    if (["agent_skill", "tools_entry", "bun_env"].includes(c.id) && c.result !== "pass") details.push(c.value + ": " + checkNote(c, machine));
    if (c.id === "own_python" || (c.id === "compiler" && !machine.own_run?.says.includes(c.why))) lines.push(c.why);
  }
  if (machine.checks.length) {
    const count = (result: string) => machine.checks.filter(c => shownAs(c, machine) === result).length;
    const sd = check("systemd")?.state;
    const service = sd ? "systemd " + (sd === "true" ? "running" : sd === "false" ? "not needed" : unknown) + "  " : "";
    details.push(service + count("pass") + " pass, " + count("warn") + " warn, " + count("fail") + " fail");
  }
  if (machine.gpu_setting) lines.push(machine.gpu_setting + " can hide GPUs from programs.");
  if (machine.lending) lines.push(machine.lending.says);
  if (counts && !counts.replace(/\s+/g, " ").includes(next)) lines.push(counts);
  if (machine.own_python) lines.push(machine.own_python.says);
  if (machine.own_wall) lines.push(machine.own_wall);
  if (machine.own_run) lines.push(machine.own_run.says);
  if (check("disk")) details.push(DISK_GUIDE);
  if ([gpu, check("engine")].some(c => c && c.state !== "true")) {
    details.push("You can still benchmark a running endpoint. With permission, inspect it with rightnow detect --url URL.");
  }
  const volumes = s.volumes.filter(v => v.roles.length);
  const disks: string[] = [];
  for (const v of volumes) {
    const flags = [v.read_only === true ? "read only" : v.read_only_for.length ? "read only for " + roles(v.read_only_for) : "",
      v.removable ? "removable" : "", v.network ? "network" : "", v.container_layer ? "container layer" : ""];
    const head = "Disk " + v.id + "  " + (v.free_bytes === null ? "free space not known" : size(v.free_bytes) + " free");
    const note = [roles(v.roles), ...flags].filter(Boolean).join(", ");
    disks.push(head + (head.length + note.length > 78 ? "\n  " : ", ") + note);
  }
  const summary: string[] = [];
  if (ready && s.model) {
    const m = s.model;
    const why = ready.fix_first === "no_gpu" ? "GPU access is unconfirmed"
      : ready.fix_first === "weights_incomplete" && m.partial ? "some files could not be checked"
      : ready.fix_first && fixWords(ready.fix_first, ready.model).why;
    summary.push(why ? marks().wait + " Not ready for " + ready.model + ": " + why + "." : marks().done + " Ready for " + ready.model);
    summary.push("Files " + (m.files ?? unknown) + ", " + size(m.bytes) + " here, missing " + (m.missing ?? unknown) +
      (m.missing ? " (" + (m.missing_bytes === null && m.missing_at_least_bytes ? "at least " + size(m.missing_at_least_bytes, false, Math.ceil) : size(m.missing_bytes, false, Math.ceil)) + ")" : ""));
    if (m.stays_here.missing.length) summary.push("Missing files  " + m.stays_here.missing.join(", "));
    if (s.model_and_work_share !== null) summary.push(s.model_and_work_share ? "The model files and work folder share a disk." : "The model files and work folder use different disks.");
    for (const v of volumes) {
      if (v.short_bytes) summary.push("Disk " + v.id + " needs " + size(v.short_bytes, false, Math.ceil) + " more for the missing files.");
      if (v.short_at_least_bytes) summary.push("Disk " + v.id + " needs at least " + size(v.short_at_least_bytes, false, Math.ceil) + " more for the missing files.");
      if (v.short_with_copy_bytes) summary.push("With a work copy, disk " + v.id + " needs " + size(v.short_with_copy_bytes, false, Math.ceil) + " more.");
    }
    if (ready.library) details.push("Python has " + ready.library.name + " " + ready.library.version + ".");
    if (ready.ways) details.push(ready.ways);
    if (ready.disk.ok !== true || ready.disk.kit_free_gb !== undefined) details.push("Pull checks space for download and unpacking.");
    if (ready.download_help) summary.push(ready.download_help);
  }
  if (!s.readings_complete) summary.push("Some readings are not known.");
  const wrap = (words: string[]) => words.filter(Boolean).flatMap(line => fitHint(line, 80).split("\n"));
  const lead = wrap([intro]), body = wrap(lines), end = wrap([...disks, ...summary, "Next: " + next]);
  const notes = details.map(line => wrap([line]));
  const all = [...lead, ...body, ...notes.flat(), ...end];
  if (cards.length > 1 || all.length <= 20) return all.join("\n");
  // Keep whole notes where they fit. Reserve the verdict and the next step even on a very full screen.
  const room = Math.max(1, 19 - end.length);
  const kept = lead.length + body.length <= room ? [...lead, ...body] : body.slice(0, room);
  for (const note of notes) if (kept.length + note.length <= room) kept.push(...note);
  return [...kept, "More details in rightnow doctor --json.", ...end.slice(-18)].join("\n");
}
