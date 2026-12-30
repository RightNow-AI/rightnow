import type words from "./one-face-words.json";
import { utcTime } from "./api/client.ts";
import { hourAndDay } from "./core/clock.ts";
import { runPage } from "./core/errors.ts";
import { nextStep } from "./core/output.ts";
import { GB } from "./core/size.ts";
import { needsGb, type DiskShort } from "./disk.ts";
import { newerKnown } from "./newer.ts";

export const STEPS = ["record", "update", "other_place", "check_again", "run_page", "wait_until",
  "check_model", "change_setup", "prices", "settings", "this_computer", "run_again", "start_without"] as const;
export type Says = { fact: string; next: string };
export type Face = Says & { step: typeof STEPS[number]; /** Of an end alone: its key in the table, without the group. */ end?: string };
type Line = { line: string };
declare const OWN_ROAD_LEFT_OUT: true | undefined;
/** Some of these sentences name the command that lends a computer, so a release that keeps that road shut carries none of them and says its own words. */
const table: typeof words = typeof OWN_ROAD_LEFT_OUT === "undefined" ? require("./one-face-words.json") : { form: 1, names: [], words: {} } as unknown as typeof words;
const row = (v: unknown): Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {};

/** Counts of requests and of an answer's numbers are written with commas. A size in GB never is: one of them stands in a command to type. */
const COUNTED: readonly string[] = ["numbers", "most", "requests", "files"], SIZES: readonly string[] = ["gpus", "gb", "lacks_gb", "given_gb"];
/** A figure that is not a whole number above zero says nothing, so its sentence is not used. Only what a disk was given can be zero. */
const figure = (name: string, v: unknown): string | null =>
  typeof v !== "number" || !Number.isSafeInteger(v) || v < (name === "given_gb" ? 0 : 1) ? null
    : COUNTED.includes(name) ? v.toLocaleString("en-US") : SIZES.includes(name) ? String(v) : null;

/** The table is part of this command. Nothing in a reply can supply a template or a step. */
export function faceOf(key: unknown, values?: unknown): Face | Line | null {
  if (typeof key !== "string" || key.length > 48 || !/^[a-z_]+\.[a-z_]+$/.test(key) || !Object.hasOwn(table.words, key)) return null;
  const word = table.words[key as keyof typeof table.words], numbers = row(values);
  const fill = (text: string): string | null => {
    const result = text.replace(/\{(\w+)\}/g, (hole: string, name: string) => {
      if (name !== "until_utc" && name !== "day_utc") return figure(name, numbers[name]) ?? hole;
      const time = utcTime(numbers[name]), when = time && hourAndDay(time);
      return when ? when[name === "day_utc" ? "day" : "hour"] : hole;
    });
    return result.length <= 90 && !/[{}]/.test(result) ? result : null;
  };
  if ("line" in word) {
    const line = fill(word.line);
    return line ? { line } : null;
  }
  const step = STEPS.find(x => x === word.step), fact = fill(word.fact), next = fill(word.next);
  return step && fact && next ? { fact, next, step } : null;
}

export const sentences = ({ fact, next }: Face): Says => ({ fact, next });
// The installer is a terminal command. No tool can run it.
export const updateLine = () => ({ ...nextStep(["upgrade"], null), tool: null });
export const noText = (face: Face): string => face.step === "wait_until" ? `${face.fact} ${face.next}` : `${face.next} ${face.fact}`;

export function readFace(input: unknown, group: "because" | "record" | "end"): Face | null {
  const v = row(input);
  if (typeof v.face !== "string" || !v.face.startsWith(group + ".")) return null;
  const values = row(v.face_values);
  // The hour and the day are one moment. The reopening time of this very refusal goes first.
  const moment = utcTime(v.reopens_utc) ?? utcTime(values.until_utc) ?? utcTime(values.day_utc);
  const face = faceOf(v.face, { ...values, until_utc: moment, day_utc: moment });
  if (face && "step" in face && v.face === "because.way_update_first") {
    return { ...face, next: "Update the RightNow CLI, then run the same check again." };
  }
  return face && "step" in face ? face : null;
}

/** A pause of ours, by the command's own word for it: the same check goes through later, and nothing about the model or the GPU stands in the way. */
const PAUSES = ["because.starts_closed", "because.own_closed", "because.updating", "because.updating_until"];
export const isPause = (because: unknown): boolean => PAUSES.includes(row(because).face as string);
/** A release of ours is under way, said by its key alone. */
export const isUpdating = (because: unknown): boolean => PAUSES.slice(2).includes(row(because).face as string);
/** An error that already says its reason in these words. */
export const explained = (data: unknown): boolean => typeof row(row(data).says).fact === "string";

export type No = Face & { also?: Face[]; also_left_out?: number; reopens_utc?: string };
export const updateFirst = (no: No) => no.step === "update" ? no : no.also?.find(f => f.step === "update");
export const needsRecord = (no: No) => !updateFirst(no) && (no.step === "record" || !!no.also?.some(f => f.step === "record"));
export function readNo(raw: Record<string, unknown>): No | null {
  const because = row(raw.because), more = because.also ?? raw.also;
  const reason = (value: unknown) => {
    const item = row(value);
    return readFace(item, "because") ?? (typeof item.line === "string" ? readFace({ ...item, face: `because.${item.line}` }, "because") : null);
  };
  // A lone legacy reason keeps its own wording, also beside an unreadable shared key.
  const primary = Array.isArray(more) && more.length ? reason(because) : readFace(because, "because");
  const needs = (places: unknown) => Array.isArray(places) && places.some(p => {
    const place = row(p);
    return place.where === "theirs" && place.open === false && place.why === "needs_recording";
  });
  const places = [raw.places, ...(Array.isArray(raw.candidates) ? raw.candidates.map(c => row(c).places) : [])];
  const record = !primary && raw.start_open !== true && places.some(needs) &&
    !places.some(list => Array.isArray(list) && list.some(p => row(p).open === true));
  const main = primary ?? (record ? readFace({ face: "because.way_record_it" }, "because") : null);
  // The new reader must check again before it can ask about recording. Even a reason
  // beyond the display budget can require that update.
  if (main?.step === "update") return main;
  const also: Face[] = [];
  // Prepare can carry the same reasons three times, beside the check and its commands.
  let bytes = 0, omitted = 0;
  if (Array.isArray(more)) for (const item of more) {
    const face = reason(item);
    if (!face) continue;
    if (face.step === "update") return face;
    if (!main) continue;
    bytes += Buffer.byteLength(JSON.stringify(sentences(face))) + 1;
    if (bytes <= 1200) also.push(face);
    else omitted++;
  }
  if (!main) return null;
  const time = main.step === "wait_until" && utcTime(because.reopens_utc);
  return { ...main, ...(also.length && { also }), ...(omitted && { also_left_out: omitted }), ...(time && { reopens_utc: time }) };
}
export function refusalFace(body: unknown): No | null {
  const top = row(body), data = row(row(top.error).data);
  return readNo(row(top.refusal)) ?? readNo(row(data.refusal)) ?? readNo(data) ?? readNo(top);
}
export const noSays = (no: No): string => [no, ...(no.also ?? [])].map(noText).join(" ");
export const noData = (no: No) => ({ says: sentences(no),
  // The original reason can still ask for a recording when the update was secondary.
  ...(no.step === "update" && { because: undefined }),
  ...(no.also && { also: no.also.map(sentences) }),
  ...(no.also_left_out && { also_left_out: no.also_left_out }),
  ...(no.reopens_utc && { reopens_utc: no.reopens_utc }) });

/**
 * RightNow keeps a recording beside such a GPU now (`record_any_card`, true beside the check and in its list), and this version has no
 * road for one: it says so with the step that opens it, and never that RightNow can't.
 */
export const RECORDS_NEWER: No = { step: "update", next: "Update rightnow, then run the same line again.", fact: "This version can't record a call for this GPU, and a newer one can." };
/** For a key that this version does not know. */
export const PAGE_SAYS: Face = { fact: "Your run's page says why.", next: "Open your run's page.", step: "run_page" };
export function endFace(input: unknown): Face | null {
  if (row(input).face == null) return null;
  const face = readFace(input, "end");
  return face ? { ...face, end: (row(input).face as string).slice("end.".length) } : PAGE_SAYS;
}
/** The keys that speak of our agent's own end. Every other one names an end that came from somewhere else. */
export const ofAgent = (face: Face): boolean => face.end === undefined || /^(?:agent|start|call|looser)_/.test(face.end);
export const endNext = (face: Face, id: string, here: boolean): string | null =>
  face.step === "run_page" ? (here ? null : runPage(id)) : face.next;

/** The words of these two lists are the file's own keys, so a newer file brings its words along. */
const inFile = (group: string): string[] => Object.keys(table.words).flatMap(key => key.startsWith(group + ".") ? [key.slice(group.length + 1)] : []);
export const NO_KIT = inFile("no_kit");
/** A word that only goes on from another one says whose GPU it is about. */
export const WAITS = inFile("kit_waits").filter((word, _, all) => !all.some(other => word.startsWith(other + "_")));
export type KitWaits = { for: string; line: string };
export function noKit(input: unknown) {
  const why = NO_KIT.find(key => key === row(input).why), word = why && faceOf("no_kit." + why);
  return why && word && "line" in word ? { why, line: word.line } : null;
}
/** An update is named only where a newer release is known to be out. Without one the kit is made, and that is all that is sure. */
const NEWER = "newer_command", waitLine = (wait: string, line: string): KitWaits => ({ for: wait, line: wait === NEWER && !newerKnown() ? "Your kit is made." : line });
export function kitWaits(order: Record<string, unknown>): KitWaits | null {
  const given = row(order.kit_waits), where = row(order.kit_start).where;
  const named = typeof given.face === "string" && given.face.startsWith("kit_waits.") ? given.face : null, own = named && faceOf(named, given.face_values);
  const wait = WAITS.find(key => key === given.for) ?? WAITS.find(key => named === "kit_waits." + key || named?.startsWith("kit_waits." + key + "_"));
  if (wait && own && "line" in own) return waitLine(wait, own.line);
  // Whose GPU it starts on is part of the sentence. Without that word neither of the two is sure.
  if (wait === "last_start" && where !== "ours" && where !== "theirs") return null;
  const word = wait && faceOf("kit_waits." + wait + (wait === "last_start" && where === "theirs" ? "_theirs" : ""));
  return wait && word && "line" in word ? waitLine(wait, word.line) : null;
}

const detail = (key: string, values: object): string | null => {
  const word = faceOf("end." + key, values);
  return word && "line" in word ? word.line : null;
};
/** What a person's own machine said of its end: how many of the model's files never came, or the disk that the kit's last start needs. */
export interface EndFigures { end_why?: string; end_missing?: { file: string; count: number }; disk?: DiskShort }
type Files = NonNullable<EndFigures["end_missing"]>;
const filesFact = ({ count }: Files): string | null => detail(count === 1 ? "missing_file" : "missing_files", { files: count });
/** The same with the first file's name, for a terminal alone: whoever published the model chose it, and an agent takes our sentences as ours. */
export const withFile = (fact: string, missing: Files | undefined): string => !missing || fact !== filesFact(missing) ? fact
  : `${fact} Missing: \`${missing.file}\`${missing.count > 1 ? ` and ${missing.count - 1} more` : ""}.`;
/** A text for an agent, without that name. */
export const withoutFile = (text: string, missing: Files | undefined): string => {
  const files = missing && filesFact(missing);
  return files ? text.replaceAll(withFile(files, missing), files) : text;
};
/** The sentence of an end with those figures. They belong to the machine's own word alone, so beside another end they say nothing. */
export function endFact(own: EndFigures | undefined, fact: string, named: boolean): string {
  const said = own?.end_why && faceOf("end.own_" + own.end_why);
  if (!said || !("fact" in said) || said.fact !== fact) return fact;
  const { end_missing: missing, disk } = own;
  if (missing) {
    const files = filesFact(missing) ?? fact;
    return named ? withFile(files, missing) : files;
  }
  return (disk && detail("disk", { gb: needsGb(disk), given_gb: Math.floor(disk.given_bytes / GB) })) ?? fact;
}
