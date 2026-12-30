import type { Env } from "../auth/session.ts";
import { CliError } from "../core/errors.ts";
import { BUSY_MIB, type Report } from "../machine/doctor.ts";
import { besideRoom, checkFile } from "./beside.ts";
import { visibleCards, type StepKit } from "./local.ts";
import { checkTime, timeWords } from "./step-time.ts";

/**
 * Whether a kit has room on this machine's GPUs, by the two numbers that the kit itself says: the most that one program of
 * its check held on a chip (`check.memory_bytes`), and the most that its own server held (`how.kit_bytes` of its check.json).
 * The check runs one program at a time, first the original and then the kit, so a kit can be checked wherever the original
 * runs. Where another program fits too, the answers alone can be compared.
 */
const GIB = 2 ** 30, MIB = 2 ** 20;
type Kit = Pick<StepKit, "dir" | "step" | "manifest">;
/**
 * One card's memory. A report rounds it to a whole number, so it is half of one more at the most and half of one less at the
 * least. A start is held to the least: the driver keeps some of a card for itself, and a server that finds too little ends
 * whatever else is on it. Null where it was not read, or the cards differ.
 */
const cardBytes = (m: Pick<Report, "gpu">, rounded: 0.5 | -0.5 = -0.5): number | null => (m.gpu?.memory_gb && Number.isFinite(m.gpu.memory_gb) && m.gpu.memory_gb > 0 ? (m.gpu.memory_gb + rounded) * GIB : null);
/**
 * What stays free where the chip has no memory of its own. A kit's figure is what its server holds on the chip. There the
 * server's own program, its libraries and what it reads the model with come out of the same memory, with the system and
 * all that is open on it, and a system that finds none left ends programs or stands still. A tenth is what serving
 * engines leave free on a chip by themselves. On a small computer that program alone needs more.
 */
const KEPT_FREE = { share: 0.1, least_bytes: 4 * GIB } as const;
const keptFree = (m: Pick<Report, "gpu">, whole: number): number => (m.gpu?.shared ? Math.max(whole * KEPT_FREE.share, KEPT_FREE.least_bytes) : 0);
/** A need is rounded up and what is there down, so no sentence reads as if it fitted. */
const gb = (bytes: number, to: (n: number) => number = Math.ceil): string => `${(to(bytes / 1e8) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 })} GB`;
/** What the kit's own server takes of each card, or null where the kit cannot say it. */
export const needsBytes = (kit: Kit): number | null => besideRoom(checkFile(kit)) ?? kit.step.check.memory_bytes;

/** What there is beside stopping a program that holds the GPU: it may serve people. */
export const ELSEWHERE = "Run it when the GPU is free, on another GPU, or on another computer with the same GPU. If this is your server, you can choose to stop it first.";
/** What a person has to do before the check of a model that fills their card, a sentence a line. Null where both fit side by side, or where a number is missing. */
export function fillsCard(kit: Kit, m: Pick<Report, "gpu">, whole = false): string[] | null {
  const { check, serve, engine } = kit.step, card = cardBytes(m, 0.5), most = check.memory_bytes;
  if (card === null || most === null || check.full_s === null || most + (needsBytes(kit) ?? most) <= card) return null;
  // A length with no second figure stands without "about", so that the line stays within a screen.
  const time = checkTime(kit.step, !whole);
  return [`This model fills the ${kit.manifest.order.gpu_count === 1 ? "card" : "cards"}.`, `If you choose to stop your ${serve || engine ? "server" : "program"}, the check takes ${time.most_s === null ? "" : "about "}${timeWords(time, "minutes")}.`, "Or check it at another time, or on another computer with the same GPU."];
}

/**
 * What a check needs of a card and does not find there now, though the card would hold it alone. `used`: what is held on
 * it, or null where the chip has no memory of its own. `free`: at most, since the card's size is read rounded.
 * Null: enough is free, or a number is missing. Where fewer cards are needed than there are, those with the most room count.
 */
export interface Taken { used: number | null; free: number; needs: number }
export function takenNow(kit: Kit, m: Pick<Report, "gpu" | "gpus" | "available_mib">, env: Env): Taken | null {
  const needs = kit.step.check.memory_bytes, card = cardBytes(m, 0.5), { chosen } = visibleCards(m, env), shared = m.gpu?.shared === true;
  const cards = [...(chosen?.cards ?? m.gpus ?? [])].sort((a, b) => a.memory_used_mib - b.memory_used_mib), g = cards[kit.manifest.order.gpu_count - 1];
  if (needs === null || card === null || g === undefined || (chosen?.unknown ?? 0) > 0 || (shared && m.available_mib === undefined) || needs + keptFree(m, card) > card) return null;
  const free = Math.max(0, Math.min(card - g.memory_used_mib * MIB, shared ? m.available_mib! * MIB : Infinity) - keptFree(m, card));
  return needs <= free ? null : { used: shared ? null : g.memory_used_mib * MIB, free, needs };
}
/**
 * Whether the kit's check fits beside what holds these GPUs now: on every card that this shell shows, for nobody can tell
 * which of them it takes. The card's size is taken at its least. Null: a number is missing, or the chip has no memory of its
 * own, so nothing is said of it. `used`: the most that is held on one card. `free`: the least. Read it again at launch.
 */
export interface RoomBeside { used: number; free: number; needs: number; fits: boolean }
export function roomBeside(kit: Kit, m: Pick<Report, "gpu" | "gpus">, env: Env, needs = kit.step.check.memory_bytes): RoomBeside | null {
  const card = cardBytes(m), { chosen, unmapped } = visibleCards(m, env), cards = chosen?.cards ?? m.gpus ?? [];
  if (!needs || card === null || m.gpu!.shared || unmapped || cards.length === 0 || (chosen?.unknown ?? 0) > 0 ||
      cards.some(g => !Number.isSafeInteger(g.memory_used_mib) || g.memory_used_mib < 0)) return null;
  const used = Math.max(...cards.map(g => g.memory_used_mib)) * MIB, free = Math.max(0, card - used);
  return { used, free, needs, fits: needs <= free };
}
export const roomWords = (r: RoomBeside): string => `About ${gb(r.used)} of the GPU's memory are in use, and about ${gb(r.free, Math.floor)} are free. The kit's check needs about ${gb(r.needs)} at a time.${r.fits ? " It fits beside what is running." : ` It needs about ${gb(r.needs - r.free)} more free.`}`;
export const roomData = (r: RoomBeside) => ({ used_bytes: r.used, free_bytes: r.free, check_needs_bytes: r.needs, fits_beside: r.fits, ...(!r.fits && { missing_bytes: r.needs - r.free }) });
export function requireAnswerRoom(kit: Kit, m: Pick<Report, "gpu" | "gpus">, env: Env): void {
  const room = roomBeside(kit, m, env);
  if (!room) throw new CliError("gpu_unread", "Free GPU memory could not be confirmed.", "machine", "Nothing was started. Check again when the GPU is free.");
  if (!room.fits) throw new CliError("gpu_busy", "The kit's check does not fit beside what uses the GPU now.", "machine", `Nothing was started. ${roomWords(room)} ${ELSEWHERE}`, { data: roomData(room) });
}
export const takenWords = (t: Taken): string => `its memory is taken at the moment: ${t.used === null ? "" : `about ${gb(t.used)} in use, `}at most ${gb(t.free)} free. The check needs about ${gb(t.needs - t.free)} more free`;

const NOT = "Nothing was started.", PEOPLE = "If it serves people, start the kit at another time or on another computer.";
/** Why nothing says that the kit's server fits on these cards, or null: held before a start that no check stands behind. `same`: the very card that the kit was made on. */
export function noRoom(kit: Kit, m: Pick<Report, "gpu">, fits: "true" | "false" | "unknown", same: boolean): CliError | null {
  const card = cardBytes(m), need = needsBytes(kit);
  if (fits !== "true" || card === null) return new CliError("gpu_unread", "This machine's GPU could not be read, so nothing says that the kit fits on it.", "machine", `${NOT} rightnow doctor says what it can read here.`);
  if (need === null) return same && !m.gpu!.shared ? null : new CliError("kit_does_not_fit", `This kit does not say how much memory it takes, and ${same ? "this GPU shares the computer's" : "it was made on another card"}.`, "machine", `${NOT} Only its own check says whether it fits here.`);
  const kept = keptFree(m, card);
  if (need + kept <= card) return null;
  return new CliError("kit_does_not_fit", kept > 0
    ? `The kit's server needs about ${gb(need)} of the ${m.gpu!.memory_gb} GB that this GPU shares with the computer, which needs about ${gb(kept)} for all else.`
    : `The kit's server needs about ${gb(need)} of the GPU's memory, and this one has ${m.gpu!.memory_gb} GB in all.`, "machine", `${NOT} Use a machine with a larger GPU.`);
}
/**
 * The same for what is free there now, on every card that this shell shows, for nobody can tell which of them the server
 * takes. No yes and no flag goes past it. `checked`: the kit's own check passed here. On a card with a memory of its own
 * that check stands for it, as ever. Memory that the computer shares fills with programs that no GPU tool lists, so there
 * the number is held before such a start too, wherever there is one.
 */
export function noneFree(kit: Kit, m: Pick<Report, "gpu" | "gpus" | "available_mib">, env: Env, checked = false): CliError | null {
  const shared = m.gpu?.shared === true, need = needsBytes(kit);
  if (checked && (!shared || need === null)) return null;
  const card = cardBytes(m), { name, chosen } = visibleCards(m, env), cards = chosen?.cards ?? m.gpus ?? [];
  if (card === null || cards.length === 0 || (chosen?.unknown ?? 0) > 0 || (shared && m.available_mib === undefined)) return checked ? null
    : new CliError("gpu_unread", "What is free on this machine's GPU could not be read, so nothing says that the kit fits.", "machine", `${NOT} Without the kit's own check that has to be known.`);
  const used = Math.max(...cards.map(g => g.memory_used_mib)), free = Math.max(0, Math.min(card - used * MIB, shared ? m.available_mib! * MIB : Infinity) - keptFree(m, card)), stop = `Stop what holds it, your own server for example, or name a free GPU in ${name}. ${PEOPLE}`;
  if (need === null) return cards.every(g => !g.busy && g.memory_used_mib <= BUSY_MIB) ? null
    : new CliError("gpu_busy", `This kit does not say how much memory it takes, and about ${gb(used * MIB)} of the GPU's are held already.`, "machine", `${NOT} ${stop}`);
  if (need <= free) return null;
  return shared
    ? new CliError("gpu_busy", `The kit's server needs about ${gb(need)} of the memory that this GPU shares with the computer, and about ${gb(free, Math.floor)} of it can go to it now.`, "machine", `${NOT} Close programs that hold much of it, your own server for example, and start it again. ${PEOPLE}`)
    : new CliError("gpu_busy", `The kit's server needs about ${gb(need)} of the GPU's memory, and about ${gb(free, Math.floor)} are free.`, "machine", `${NOT} ${stop}`);
}
