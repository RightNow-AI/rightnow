import { posix } from "node:path";
import { amount, busKey, checkedName, checkedSpace, namesHere, numberRead, type Reads } from "./setup-read.ts";
import type { ToolCard } from "./setup-tools.ts";

const PCI = /^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$/i;
const NODE = /^(?:card\d+|renderD\d+|accel\d+)$/;
const pci = "/sys/bus/pci/devices/", platform = "/sys/bus/platform/devices/";
const drm = "/sys/class/drm/", accel = "/sys/class/accel/";
const hex = (s: string | null) => s && /^0x[0-9a-f]{4}$/i.test(s) ? s.toLowerCase() : null;
const pciClass = (s: string | null) => s && /^0x[0-9a-f]{4,6}$/i.test(s) ? s.toLowerCase() : null;
const eventClass = (s: string | null) => {
  const code = /^PCI_CLASS=([a-f0-9]{1,6})$/im.exec(s ?? "")?.[1];
  return code ? "0x" + code.toLowerCase().padStart(6, "0") : null;
};
const acceleratorClass = (code: string | null) => /^0x(?:03|12|0b40)/.test(code ?? "");
const label = (s: string | null | undefined) => s && /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,63}$/.test(s) &&
  !/\d{8}|[a-f0-9]{12}|\d+\.\d+\.\d+\.\d+|^unknown$/i.test(s) ? s : null;
const speed = (s: string | null) => {
  const n = /^(\d+(?:\.\d+)?) GT\/s\b/.exec(s ?? "");
  return n && Number(n[1]) > 0 ? Number(n[1]) : null;
};
const last = (path: string | null) => path ? posix.basename(path.replaceAll("\\", "/")) : null;

interface Site {
  at: string; bus: string | null; kind: "pci" | "platform"; classCode: string | null; nodes: string[];
}
interface Pool { kind: string; total_bytes: number | null; used_bytes: number | null }
interface Device {
  unplaced?: true;
  id: number; source: Site["kind"] | "tool" | "driver"; name: string | null; maker: string | null; type: string | null;
  pci_class: string | null; vendor_id: string | null; device_id: string | null;
  seen: true; driver_loaded: boolean | null; reachable: boolean | null; runtime_works: boolean | null; kernel_tried: boolean;
  driver: string | null; driver_version: string | null; tool: string | null; tool_index: number | null; runtime_version: string | null;
  memory_bytes: number | null; free_bytes: number | null; used_bytes: number | null; shared: boolean | null; pools: Pool[];
  guest: boolean | null; parent: number | null; virtual_functions: number | null; partitions: number | null; partition_mode: string | null;
  screen: boolean | null; busy: boolean | null; /** Local screen only. */ program_count: number | null;
  link: { gt_s: number | null; width: number | null; max_gt_s: number | null; max_width: number | null; switch: number | null };
  memory_node: number | null; peers: { id: number; read: boolean | null; write: boolean | null }[] | null;
}
function blank(source: Device["source"]): Device {
  return { id: -1, source, name: null, maker: null, type: null, pci_class: null, vendor_id: null, device_id: null,
    seen: true, driver_loaded: null, reachable: null, runtime_works: null, kernel_tried: false,
    driver: null, driver_version: null, tool: null, tool_index: null, runtime_version: null,
    memory_bytes: null, free_bytes: null, used_bytes: null, shared: null, pools: [],
    guest: null, parent: null, virtual_functions: null, partitions: null, partition_mode: null,
    screen: null, busy: null, program_count: null,
    link: { gt_s: null, width: null, max_gt_s: null, max_width: null, switch: null }, memory_node: null, peers: null };
}

interface Observation {
  device: Device; bus: string | null; parent: string | null; bridge: string | null;
  /** Local only. A render node alone leaves compute unknown. A display alone is not an accelerator. */
  compute?: boolean | null | "display";
}
export interface SystemDevices { observations: Observation[]; known: boolean; incomplete?: boolean; timedOut?: boolean }

/** Check a pool before it can supply the card's own figures. A known zero use is valid. */
function pool(p: Pool, whole: number | null): Pool {
  const { total_bytes, free_bytes: used_bytes } = checkedSpace(p.total_bytes, p.used_bytes);
  if (whole !== null && ((total_bytes !== null && total_bytes > whole) || (used_bytes !== null && used_bytes > whole)))
    return { kind: p.kind, total_bytes: null, used_bytes: null };
  return { kind: p.kind, total_bytes, used_bytes };
}

function unknownMemory(d: Device) {
  return { memory_bytes: null, free_bytes: null, used_bytes: null,
    pools: d.pools.map(p => ({ kind: p.kind, total_bytes: null, used_bytes: null })) };
}

/** Compare raw sizes, including child devices that were listed before their parent. */
export function deviceMemory(cards: Device[]) {
  const sizes = new Map(cards.map(c => [c.id, c.memory_bytes]));
  return cards.map(c => {
    const parent = c.parent === null ? null : sizes.get(c.parent) ?? null;
    const { total_bytes: memory_bytes, free_bytes } = checkedSpace(c.memory_bytes, c.free_bytes);
    if ((c.memory_bytes !== null && memory_bytes === null) ||
        (parent !== null && (memory_bytes ?? free_bytes ?? 0) > parent)) return { ...c, ...unknownMemory(c) };
    const bound = memory_bytes ?? parent;
    const used_bytes = amount(c.used_bytes) && (bound === null || c.used_bytes <= bound) ? c.used_bytes : null;
    return { ...c, memory_bytes, free_bytes, used_bytes, pools: c.pools.map(p => pool(p, bound)) };
  });
}

/** A board need not have PCI. DRM and the kernel accelerator class also point straight at platform devices. */
async function discover(f: Reads, entries: string[], boards: string[], classes: string[], inWindows: boolean) {
  const sites = new Map<string, Site>();
  const add = (at: string, bus: string | null, classCode: string | null) => {
    const key = bus ?? at;
    if (!sites.has(key)) sites.set(key, { at, bus, classCode, nodes: [], kind: bus ? "pci" : "platform" });
    return sites.get(key)!;
  };
  const [codes, attached, nodes] = await Promise.all([
    Promise.all(entries.filter(n => PCI.test(n)).map(async b => ({
      b, code: pciClass(await f.text(pci + b + "/class")) ?? eventClass(await f.text(pci + b + "/uevent")),
    }))),
    Promise.all(boards.map(async n => {
      const at = platform + n;
      const [event, dir] = await Promise.all([f.text(at + "/uevent"), f.names(at)]);
      if (dir?.some(x => x === "drm" || x === "accel") || /^(?:OF_NAME=(gpu|npu|accelerator)|DEVNAME=accel\/accel\d+)$/m.test(event ?? "")) return at;
      if (dir?.includes("of_node")) {
        const name = await f.text(at + "/of_node/name");
        if (/^(gpu|npu|accelerator)\0?$/.test(name ?? "")) return at;
      }
      return null;
    })),
    Promise.all(classes.filter(n => NODE.test(n)).map(async node => {
      const at = (node.startsWith("accel") ? accel : drm) + node + "/device";
      const path = await f.real(at) ?? await f.link(at);
      const event = await f.text(at + "/uevent");
      const bus = /^PCI_SLOT_NAME=(.+)$/m.exec(event ?? "")?.[1] ?? last(path);
      return { at, node, path, bus: bus && PCI.test(bus) ? busKey(bus) : null };
    })),
  ]);
  for (const { b, code } of codes) if (acceleratorClass(code)) add(pci + b, busKey(b), code);
  for (const at of attached) if (at) add(at, null, null);
  for (const { at, node, path, bus } of nodes) {
    // The kernel that Windows brings has a display of its own making on the bus for devices that no hardware stands behind.
    if (inWindows && path?.startsWith("/sys/devices/faux/")) continue;
    const board = last(path);
    // The class entry may be visible in a container even when the PCI directory is hidden.
    // An already discovered PCI site still wins by its bus key in add().
    const location = bus ? at : board && boards.includes(board) ? platform + board : path?.startsWith("/sys/") ? path : at;
    add(location, bus, null).nodes.push(node);
  }
  return { sites: [...sites.values()], incomplete: codes.some(c => !c.code) };
}

async function observe(f: Reads, site: Site, connectors: string[], privateNames: string[]): Promise<Observation> {
  const { at, bus } = site, read = (name: string) => f.text(at + "/" + name);
  const d = blank(site.kind);
  const [vendor, device, event, driver, name, version, real, numa, rate, width, maxRate, maxWidth, physical, vfs, mode,
    nodes, others, info, pools, maker, model, treeName, treeMaker, units, code, deviceName, manufacturer, partitions] = await Promise.all([
    read("vendor"), read("device"), read("uevent"), f.link(at + "/driver"), read("product_name"), read("driver/module/version"),
    f.real(at), read("numa_node"), read("current_link_speed"), read("current_link_width"), read("max_link_speed"), read("max_link_width"),
    f.link(at + "/physfn"), read("sriov_numvfs"), read("current_compute_partition"),
    f.names(at + "/drm"), f.names(at + "/accel"), bus && f.text("/proc/driver/nvidia/gpus/" + bus + "/information"),
    Promise.all(["vram", "vis_vram", "gtt"].map(async kind => {
      const [size, used] = await Promise.all([read("mem_info_" + kind + "_total"), read("mem_info_" + kind + "_used")]);
      return { kind, total_bytes: numberRead(size), used_bytes: numberRead(used) };
    })),
    read("vendor_name"), read("of_node/model"), read("of_node/name"), read("of_node/vendor"), read("compute_units"),
    site.classCode ?? read("class"), read("name"), read("manufacturer"), read("available_compute_partition"),
  ]);
  const ids = /^PCI_ID=([a-f\d]{4}):([a-f\d]{4})$/im.exec(event ?? "");
  d.pci_class = pciClass(code) ?? eventClass(event);
  d.vendor_id = hex(vendor) ?? hex("0x" + ids?.[1]);
  d.device_id = hex(device) ?? hex("0x" + ids?.[2]);
  const safe = (s?: string | null) => {
    const name = checkedName(s?.replace(/\0$/, "") ?? null, privateNames);
    return name && !/^(none|not[ -]?supported|unavailable)$/i.test(name) ? name : null;
  };
  d.maker = (safe(maker) ?? safe(manufacturer) ?? safe(treeMaker) ?? (/^(0x|\d+$)/i.test(vendor ?? "") ? null : safe(vendor)))?.toLowerCase()
    ?? (d.vendor_id && (site.kind === "pci" || ids) ? "pci:" + d.vendor_id.slice(2) : null);
  const ofName = /^OF_NAME=(.+)$/m.exec(event ?? "")?.[1];
  const tree = safe(treeName) ?? safe(ofName);
  d.name = safe(name) ?? safe(/^Model:\s*(.+)$/m.exec(info ?? "")?.[1]) ?? safe(model) ?? safe(deviceName)
    ?? (tree && !/^(gpu|npu|accelerator)$/i.test(tree) ? tree : null);
  const bound = last(driver) ?? /^DRIVER=(.+)$/m.exec(event ?? "")?.[1]?.trim();
  d.driver = label(bound);
  d.driver_loaded = bound || info ? true : event !== null && !f.late ? false : null;
  d.driver_version = label(version);
  const vram = pool(pools[0]!, null);
  d.memory_bytes = vram.total_bytes;
  d.used_bytes = vram.used_bytes;
  d.pools = pools.filter(p => p.total_bytes !== null || p.used_bytes !== null).map(p => pool(p, d.memory_bytes));
  d.memory_node = numberRead(numa);
  d.link = { gt_s: speed(rate), width: numberRead(width), max_gt_s: speed(maxRate), max_width: numberRead(maxWidth), switch: null };
  const path = (real ?? "").split("/").filter(p => PCI.test(p));
  // Downstream ports of one switch have different addresses. Their upstream port is common.
  const bridge = path.at(path.length >= 4 ? -3 : -2) ?? null;
  const parent = last(physical);
  if (parent) d.guest = true;
  d.virtual_functions = numberRead(vfs);
  d.partition_mode = label(mode);
  const all = [...new Set([...site.nodes, ...(nodes ?? []), ...(others ?? [])].filter(n => NODE.test(n)))];
  const display = connectors.filter(n => all.includes(n.split("-")[0]!));
  const status = await Promise.all(display.map(n => f.text(drm + n + "/status")));
  d.screen = status.includes("connected") ? true : status.length && status.every(s => s === "disconnected") ? false : null;
  const files = new Set(all.filter(n => !n.startsWith("card")).map(n => n.startsWith("render") ? "dri/" + n : "accel/" + n));
  const minor = /^Device Minor:\s*(\d+)$/m.exec(info ?? "")?.[1];
  if (minor) files.add("nvidia" + minor);
  const dev = /^DEVNAME=([a-zA-Z0-9_/-]+)$/m.exec(event ?? "")?.[1];
  if (dev && !dev.startsWith("/")) files.add(dev);
  const access = await Promise.all([...files].map(async node => ({ node, open: await f.reachable(node) })));
  const reach = (nodes: typeof access) => nodes.some(n => n.open) ? true : nodes.length && nodes.every(n => n.open === false) ? false : null;
  // Never borrow access to a primary display node for a different, blocked compute node.
  const processing = /^0x(?:12|0b40)/.test(d.pci_class ?? "") ||
    (site.kind === "platform" && [treeName, ofName].some(n => /^(npu|accelerator)\0?$/i.test(n ?? "")));
  const partition = d.partition_mode && !/^(?:none|disabled|not[ _-]?supported|unsupported|off|0)$/i.test(d.partition_mode)
    && partitions?.split(/[,\s]+/).includes(d.partition_mode);
  const unitsOrPartition = partition || (numberRead(units) ?? 0) > 0;
  const compute = access.filter(({ node }) => /^accel\/accel\d+$/.test(node) ||
    (processing && !/^dri\/card\d+$/.test(node)) ||
    (/^dri\/renderD\d+$/.test(node) && unitsOrPartition));
  const primary = all.some(n => n.startsWith("card")) || /^dri\/card\d+$/.test(dev ?? "");
  const graphics = primary || (d.driver_loaded && d.pci_class?.startsWith("0x03"));
  const ownMemory = pools.some(p => p.kind !== "gtt" && (p.total_bytes ?? 0) > 0);
  if (!f.late && graphics && !processing && !unitsOrPartition && !ownMemory && !minor &&
      !compute.length && !access.some(({ node }) => /^dri\/renderD\d+$/.test(node)))
    return { device: d, bus, parent, bridge, compute: "display" };
  d.reachable = reach(compute.length ? compute : access);
  const open = bound && compute.length ? d.reachable : null;
  if (open) { d.name ??= "unknown"; d.maker ??= "unknown"; }
  return { device: d, bus, parent, bridge, compute: open };
}

export async function systemDevices(f: Reads, /** A Linux inside Windows that RightNow's word opened. */ inWindows = false): Promise<SystemDevices> {
  const [buses, boards, cards, accelerators] = await Promise.all([f.names(pci), f.names(platform), f.names(drm), f.names(accel)]);
  const { sites, incomplete } = await discover(f, buses ?? [], boards ?? [], [...cards ?? [], ...accelerators ?? []], inWindows);
  const privateNames = namesHere(), connectors = (cards ?? []).filter(n => /^card\d+-/.test(n));
  const observations = await Promise.all(sites.map(s => observe(f, s, connectors, privateNames)));
  return { observations, known: [buses, boards, cards, accelerators].some(x => x !== null), incomplete, timedOut: f.late };
}

/** Keep a display's screen and link readings if a tool independently found a GPU on that bus. */
export function acceleratorRows(system: SystemDevices, tools: readonly ToolCard[] = []) {
  return system.observations.filter(r => r.compute !== "display" || (r.bus && tools.some(card => card.bus === r.bus)));
}

/** Without a bus, join only a single pair with corroborating readings and no contradictions. */
export function devices(rows: Observation[], tools: ToolCard[]): Device[] {
  const buses = new Map(rows.filter(r => r.bus).map(r => [r.bus!, r.device]));
  const single = rows.length === 1 && tools.length === 1 && rows[0]!.device.source === "pci" ? rows[0]!.device : null;
  const matches = (d: Device, c: ToolCard) => {
    const named = d.name && d.name !== "unknown" && c.name !== "unknown";
    const sized = d.memory_bytes !== null && c.memory !== null;
    return (named || sized) && (!named || d.name === c.name) && (!sized || d.memory_bytes === c.memory);
  };
  const system = rows.slice();
  const placed = new Map<ToolCard, Device>();
  for (const card of tools) {
    let d = card.bus ? buses.get(card.bus) : single && matches(single, card) ? single : undefined;
    if (!d) {
      d = blank(card.tool ? "tool" : "driver");
      if (system.some(r => !r.bus || !card.bus)) d.unplaced = true;
      rows.push({ device: d, bus: card.bus, parent: null, bridge: null });
      if (card.bus) buses.set(card.bus, d);
    }
    placed.set(card, d);
    d.name = label(card.name) ?? d.name;
    d.maker = label(card.maker);
    d.type = card.type;
    d.tool = card.tool;
    d.tool_index = card.index;
    d.driver_version = label(card.driver) ?? d.driver_version;
    d.runtime_version = label(card.runtime);
    d.driver_loaded = card.tool ? true : d.driver_loaded;
    // A bigger system reading cannot rescue a tool's contradictory pair.
    if (card.memory !== null && card.free !== null && card.free > card.memory) Object.assign(d, unknownMemory(d));
    else {
      d.memory_bytes ??= card.memory;
      d.free_bytes = card.free;
      d.used_bytes ??= card.used;
    }
    d.shared = card.shared;
    d.busy = card.busy;
    d.program_count = card.count;
    d.partitions = card.instances;
  }
  rows.forEach(({ device }, index) => { device.id = index; });
  const switches = new Map<string, number>();
  for (const { device, parent, bridge } of rows) {
    if (parent) device.parent = buses.get(busKey(parent))?.id ?? null;
    if (bridge && rows.some(r => r.device !== device && r.bridge === bridge)) {
      if (!switches.has(bridge)) switches.set(bridge, switches.size);
      device.link.switch = switches.get(bridge)!;
    }
  }
  for (const [card, d] of placed) if (card.peers.length) d.peers = card.peers.flatMap(p => {
    const other = tools.find(c => c.tool === card.tool && c.index === p.index);
    const id = other && placed.get(other)?.id;
    return id === undefined ? [] : [{ id, read: p.read, write: p.write }];
  });
  return deviceMemory(rows.map(r => r.device));
}
