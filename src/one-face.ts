import type words from "./one-face-words.json";
import { utcTime } from "./api/client.ts";
import { reasonOf } from "./can-start.ts";
import { hourAndDay } from "./core/clock.ts";
import { runPage } from "./core/errors.ts";
import { nextStep } from "./core/output.ts";
import { GB } from "./core/size.ts";
import { needsGb, type DiskShort } from "./disk.ts";
import { isModelId } from "./machine/hf.ts";
import { newerKnown } from "./newer.ts";
import { ownersWay } from "./why-exact.ts";

export const STEPS = ["record", "update", "other_place", "check_again", "run_page", "wait_until",
  "check_model", "change_setup", "prices", "settings", "this_computer", "run_again", "start_without"] as const;
export type Says = { fact: string; next: string };
export type Face = Says & { step: typeof STEPS[number]; /** Of an end alone: its key in the table, without the group. */ end?: string;
  /** Another model to check instead: the one that the page of the checked model names as its source. A stranger wrote it, so only the form of a model's name is taken. */ original?: string };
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

/** The most signs of one sentence. One that a reply's figures fill stays short, whatever they are. One of the table alone may say its whole fact. */
const FILLED_MOST = 90, WHOLE_MOST = 160;
/** The table sends the reader of these to another version of the model. Often none ever had other files: it holds another engine's alone, or an adapter. */
const ONE_VERSION: readonly string[] = ["because.missing_weights", "because.no_config", "because.config_path"];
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
    return result.length <= (result === text ? WHOLE_MOST : FILLED_MOST) && !/[{}]/.test(result) ? result : null;
  };
  if ("line" in word) {
    const line = fill(word.line);
    return line ? { line } : null;
  }
  const step = STEPS.find(x => x === word.step), fact = fill(word.fact), next = fill(ONE_VERSION.includes(key) ? "Check another model." : word.next);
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
  const face = faceOf(v.face, { ...values, until_utc: moment, day_utc: moment }), own = ownersWay(v.face);
  if (!face || !("step" in face)) return null;
  if (own) return { ...face, next: own };
  const original = group === "because" && face.step === "check_model" && typeof v.base_model === "string" && isModelId(v.base_model) ? v.base_model : undefined;
  return original ? { ...face, next: v.face === "because.adapter" ? `Check ${original}.` : `Check the original model, ${original}.`, original } : face;
}

/** A pause of ours, by the command's own word for it: the same check goes through later, and nothing about the model or the GPU stands in the way. */
const PAUSES = ["because.starts_closed", "because.own_closed", "because.updating", "because.updating_until"];
export const isPause = (because: unknown): boolean => PAUSES.includes(row(because).face as string);
/** A release of ours is under way, said by its key alone. */
export const isUpdating = (because: unknown): boolean => PAUSES.slice(2).includes(row(because).face as string);
/** An error that already says its reason in these words. */
export const explained = (data: unknown): boolean => typeof row(row(data).says).fact === "string";

export type No = Face & { also?: Face[]; also_left_out?: number; reopens_utc?: string };
/** Only these two local sentences ask for the first recording, possibly after an update. */
export const asksForCall = (says?: Says, also: readonly Says[] = []) => [says, ...also].some(one => typeof one?.next === "string" &&
  (one.next === table.words["because.way_record_it"]?.next || one.next === table.words["because.way_update_first"]?.next));
/** A reason whose own step is one more recording, whatever it says of the last one. */
export const asksAnother = (says: Says) => Object.values(table.words).some(one => "step" in one && one.step === "record" && one.fact === says.fact && one.next === says.next);
export const updateFirst = (no: No) => no.step === "update" ? no : no.also?.find(f => f.step === "update");
export const needsRecord = (no: No) => !updateFirst(no) && (no.step === "record" || !!no.also?.some(f => f.step === "record"));
// These reasons describe a guess about a call. A recorded use can answer them. A hardware or access fact still stands.
const CALL_UNKNOWN = new Set(["written_text", "rows", "parts", "large_answers", "text_read", "sounds", "films",
  "picture_size", "maps_out", "no_request", "model_waits", "own_code", "own_code_plain", "no_config"]);
const causeKey = (item: Record<string, unknown>) => typeof item.face === "string" ? item.face : typeof item.line === "string" ? "because." + item.line : "";
const callReason = (face: Face, key: string) => face.step === "record" || CALL_UNKNOWN.has(key.slice(8));
export function recordReasons(raw: Record<string, unknown>, requested: boolean): string[] | null {
  const candidates = Array.isArray(raw.candidates) ? raw.candidates.map(row) : [];
  const answers = [raw, ...candidates];
  const places = answers.flatMap(c => Array.isArray(c.places) ? c.places.map(row).filter(p => p.where === "theirs" && p.open === false) : []);
  // RightNow's own word goes before our lists: beside a no that a recording lifts today stands record_lifts.
  const lifts = (c: Record<string, unknown>) => c.record_lifts === true;
  if ([...answers, ...places].some(lifts)) requested = true;
  const reasons = [...answers, ...places].filter(c => !lifts(c)).flatMap(c => [c.why, c.why_exact, c.not_yet, c.declined_reason]).filter((key): key is string => typeof key === "string");
  const guesses = reasons.some(key => reasonOf(key) === "kind" || ["architecture", "remote_code", "custom_code", "second_model", "no_root_config"].includes(key));
  if (guesses || reasons.includes("needs_recording") || raw.step === "record") requested = true;
  const facts = new Set<string>();
  if (raw.region_closed === true || raw.open_order_id != null || raw.start_pending != null || raw.start_stop != null ||
      raw.signature != null || raw.model_public === false || raw.record_may_go === false ||
      places.some(place => place.disk || place.fact) ||
      reasons.some(key => ["size", "count", "shop", "access", "load", "engine"].includes(reasonOf(key) ?? "") ||
        ["weights_do_not_fit", "too_large", "params_over_limit", "size_over_limit", "over_size", "trillion", "no_gpu", "region_closed",
          "gpu_kind_not_offered", "engine_card", "weights_pickle_only", "pickle_weights", "weights_gguf_only", "revision_not_found", "model_not_found"].includes(key))) return null;
  const causes = [...answers, ...places].flatMap(answer => {
    const why = row(answer.because), more = why.also ?? answer.also;
    return [why, ...(Array.isArray(more) ? more.map(row) : [])].map(item => lifts(answer) ? { ...item, record_lifts: true } : item);
  });
  for (const item of causes) {
    if (item.record === "needed" || item.step === "record" || lifts(item)) requested = true;
    const key = causeKey(item);
    if (!key.startsWith("because.")) continue;
    const face = readFace({ ...item, face: key }, "because");
    if (!face) {
      // Missing figures cannot turn a known hardware or access reason into permission to record.
      if (Object.hasOwn(table.words, key) && !lifts(item)) return null;
      continue;
    }
    if (!callReason(face, key) && !lifts(item)) return null;
    requested = true;
    if (key !== "because.way_record_it") facts.add(face.fact);
  }
  if (guesses && !facts.size) facts.add("The check could not tell how your program uses this model.");
  return requested ? [...facts].slice(0, 4) : null;
}
/** A reason whose page names the checked model itself leads in a circle, so that name is left out. */
export function notItself(because: unknown, model: unknown): unknown {
  const named = row(because).base_model;
  return typeof named === "string" && typeof model === "string" && named.toLowerCase() === model.toLowerCase() ? { ...row(because), base_model: undefined } : because;
}
export function readNo(raw: Record<string, unknown>, factsFirst = false): No | null {
  const other = (item: Record<string, unknown>) => row(notItself(item, raw.model));
  const because = other(row(raw.because)), more = because.also ?? raw.also;
  const reason = (value: unknown) => {
    const item = other(row(value));
    return readFace(item, "because") ?? (typeof item.line === "string" ? readFace({ ...item, face: `because.${item.line}` }, "because") : null);
  };
  // The two recording keys also came as a lone line on older replies.
  const primary = (Array.isArray(more) && more.length) || because.line === "way_record_it" || because.line === "way_update_first"
    ? reason(because) : readFace(because, "because");
  const needs = (places: unknown) => Array.isArray(places) && places.some(p => {
    const place = row(p);
    return place.where === "theirs" && place.open === false && place.why === "needs_recording";
  });
  const places = [raw.places, ...(Array.isArray(raw.candidates) ? raw.candidates.map(c => row(c).places) : [])];
  const record = !primary && raw.start_open !== true && places.some(needs) &&
    !places.some(list => Array.isArray(list) && list.some(p => row(p).open === true));
  const main = primary ?? (record ? readFace({ face: "because.way_record_it" }, "because") : null);
  // A recording cannot fix a hardware or access limit. Let that fact lead even if the server put it second.
  if (factsFirst && main && callReason(main, causeKey(because)) && !recordReasons(raw, false)) {
    const hard = (Array.isArray(more) ? more : []).flatMap(item => {
      const face = reason(item);
      return face && !callReason(face, causeKey(row(item))) ? [face] : [];
    });
    return hard.find(face => face.step === "update") ?? hard[0] ?? null;
  }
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
export const noData = (no: No) => ({ says: sentences(no), ...(no.original && { original: no.original }),
  // The original reason can still ask for a recording when the update was secondary.
  ...(no.step === "update" && { because: undefined }),
  ...(no.also && { also: no.also.map(sentences) }),
  ...(no.also_left_out && { also_left_out: no.also_left_out }),
  ...(no.reopens_utc && { reopens_utc: no.reopens_utc }) });

export const RECORD_PAIR = "RightNow can't check this GPU and a recorded call together yet.";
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
export type KitWaits = { for: string; line: string; /** Until when that start can still happen on the customer's own machine. */ until?: string };
/** RightNow starts it on a GPU of ours, and on theirs where none of ours comes. */
const EITHER_GPU = "Your kit is made. It starts once more on our GPU, or on yours if none of ours is free.";
export function noKit(input: unknown) {
  const why = NO_KIT.find(key => key === row(input).why), word = why && faceOf("no_kit." + why);
  return why && word && "line" in word ? { why, line: word.line } : null;
}
/** An update is named only where a newer release is known to be out. Without one the kit is made, and that is all that is sure. */
const NEWER = "newer_command", waitLine = (wait: string, line: string): KitWaits => ({ for: wait, line: wait === NEWER && !newerKnown() ? "Your kit is made." : line });
export function kitWaits(order: Record<string, unknown>): KitWaits | null {
  const given = row(order.kit_waits), start = row(order.kit_start), where = start.where;
  const named = typeof given.face === "string" && given.face.startsWith("kit_waits.") ? given.face : null, own = named && faceOf(named, given.face_values);
  const wait = WAITS.find(key => key === given.for) ?? WAITS.find(key => named === "kit_waits." + key || named?.startsWith("kit_waits." + key + "_"));
  if (wait === "last_start" && where === "ours" && start.else === "theirs") return { for: wait, line: EITHER_GPU };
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
