import { busAddresses, gpuList, readBeside, readGpus, totalMiB, typeAt, type Gpu, type GpuUse, type Report, type Run } from "./doctor.ts";

/** Bus keys join two local observations. They are never part of setup, even in JSON. */
export const busKey = (s: string) => s.toLowerCase().replace(/^0+(?=[0-9a-f]{4}:)/, "");
type Peer = { index: number; read: boolean | null; write: boolean | null };
export interface ToolCard {
  bus: string | null; tool: string | null; index: number; maker: string; name: string; driver: string | null; runtime: string | null;
  memory: number | null; shared: boolean | null; used: number | null; free: number | null; busy: boolean | null;
  count: number | null; peers: Peer[]; instances: number | null; type: string | null;
}

export function fromReport(gpu: Gpu, usage: GpuUse[] | null | undefined, tool: string | null, list?: Report["gpu_list"]): ToolCard[] {
  // The private inventory stays in the worker. The report carries each card across that boundary.
  const cards = list ?? gpuList(gpu) ?? Array.from({ length: gpu.count }, (_, index) => ({ index, name: gpu.name, memory_gb: gpu.memory_gb }));
  return cards.map(c => {
    const use = usage?.find(u => u.index === c.index);
    const total = totalMiB(gpu, c.index);
    const bytes = total !== undefined ? total * 2 ** 20 : c.memory_gb === null ? null : Math.floor(c.memory_gb * 2 ** 30);
    return { bus: null, tool, index: c.index, maker: gpu.vendor, type: typeAt(gpu, c.index), name: c.name, driver: gpu.driver === "unknown" ? null : gpu.driver,
      runtime: gpu.runtime, shared: gpu.shared ?? null, memory: bytes !== null && Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null,
      used: use ? use.memory_used_mib * 2 ** 20 : null, free: null, busy: use?.busy ?? list?.find(g => g.index === c.index)?.busy ?? null,
      count: null, peers: [], instances: null };
  });
}

/** Only the driver's explicit answers count. Shared bridges or fast links do not establish peer access. */
function peerRows(text: string, cards: ToolCard[], direction: "read" | "write") {
  const rows = text.trim().split(/\r?\n/).map(l => l.trim().split(/\s+/));
  const header = rows.find(r => r.length && r.every(w => /^GPU\d+$/.test(w)));
  if (!header) return;
  for (const [label, ...values] of rows) {
    if (values.length !== header.length || !/^GPU\d+$/.test(label ?? "")) continue;
    const card = cards.find(c => "GPU" + c.index === label);
    if (!card) continue;
    values.forEach((value, i) => {
      const index = Number(header[i]!.slice(3));
      if (index === card.index || !cards.some(c => c.index === index)) return;
      let peer = card.peers.find(p => p.index === index);
      if (!peer) card.peers.push(peer = { index, read: null, write: null });
      peer[direction] = value === "OK" ? true : /^(NS|TNS|CNS|GNS)$/.test(value) ? false : null;
    });
  }
}

/** The existing selection reader takes its first answer. A display reads the independent interfaces together. */
export async function toolCards(run: Run, platform: string, show: (cards: ToolCard[]) => void) {
  if (platform === "darwin") return;
  await Promise.all(["nvidia-smi", "amd-smi"].map(async first => {
    let tool = first;
    const only: Run = async (args, ms) => {
      if (args[0] !== first && args[0] !== "cat" && !(first === "amd-smi" && args[0] === "rocm-smi")) return { ok: false, out: "" };
      if (args[0] === "rocm-smi") tool = args[0];
      return run(args, ms);
    };
    const { gpu, gpus } = await readGpus(only, platform, null, undefined, false, false);
    if (!gpu) return;
    const cards = fromReport(gpu, gpus, tool);
    // The other tool's numbering cannot place these rows. Retain just what this tool said.
    show(cards);
    if (tool === "rocm-smi") return;
    const query = async (args: string[]) => {
      const r = await only(args, 1000);
      return r.ok && !r.timedOut ? r.out : "";
    };
    const places = busAddresses(gpu, cards.map(c => c.index), only);
    const usage = readBeside(gpu, only);
    const topology = first === "nvidia-smi" && cards.length > 1 ? ["r", "w"].map(d =>
      query([first, "topo", "-p2p", d]).then(text => peerRows(text, cards, d === "r" ? "read" : "write"))) : [];
    const partitions = first === "nvidia-smi" ? query([first, "-L"]) : "";
    const at = await places;
    cards.forEach((c, i) => { c.bus = at?.[i] ? busKey(at[i]!) : null; });
    if (at) show(cards);
    const beside = await usage;
    for (const card of cards) {
      const other = beside.get(card.index);
      if (!other) continue;
      card.free = other.free_mib === null ? null : other.free_mib * 2 ** 20;
      card.count = other.count;
    }
    if (beside.size) show(cards);
    let current: ToolCard | undefined;
    for (const line of (await partitions).split(/\r?\n/)) {
      const n = /^GPU (\d+):/.exec(line);
      if (n) current = cards.find(c => c.index === Number(n[1]));
      if (current && /^\s+MIG\s+.+Device\s+\d+:/.test(line)) current.instances = (current.instances ?? 0) + 1;
    }
    await Promise.all(topology);
    show(cards);
  }));
}
