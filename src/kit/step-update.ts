import { basename, dirname, join } from "node:path";
import { authed, current } from "../auth/session.ts";
import { CliError, runPage, usage } from "../core/errors.ts";
import { commandLine, nextLine, nextStep, selfBin, type Io, type Result } from "../core/output.ts";
import { marks } from "../core/style.ts";
import { includedReady, includedShut, NO_OLD_COPY, NOT_ASKED, TAKEN_BACK } from "./delivery.ts";
import { homeKit, locate, writeHome } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { kitOpensOnce, openAnyKit, recheckStepKit, withHomeLock, type StepKit } from "./local.ts";
import { downloadEvents, pullKit } from "./pull.ts";
import { checkKit, lastVerifyNext, PULL_AFTER_MISMATCH, systemRuns, verifyKit, type KitDeps } from "./run.ts";
import { besideNext } from "./beside.ts";
import { answerWords, lastAnswer, passedHere } from "./step-check.ts";
import { confirmFiles, recheckFiles } from "./step-lay.ts";
import { timeData, timeWords, type CheckTime } from "./step-time.ts";
import { ROWS_ASK, ROWS_SAYS } from "./step-rows.ts";
import { SOUNDS_ASK, SOUNDS_SAYS } from "./step-sounds.ts";
import { callWords, everyLength, lengthsData, paperData, sizeData, type Lengths, type SizeData } from "./step-papers.ts";
import { callsOf, takesSizes, useData, type UseIn } from "./step.ts";
import { wordLines, wordNotes, wordsOf, type EngineWords } from "./step-engine.ts";
import { programOf } from "../own/road.ts";
import { homeFor, newestKit, offerChanged, REASON_WORDS, type UpdateOptions } from "./update.ts";
import { readRun } from "./verification-post.ts";

/**
 * `rightnow update` for a step kit (kit/step.ts). Look (--check), then take: the newer kit is pulled beside the one in
 * use, its own check runs on this machine, and only its pass (a first look's or the whole test's) lets the home name it. The kit before stays whole for
 * --back, which asks the same of it. Such a kit changes nothing of the person's server, so there is no engine to match,
 * nothing to warm and no folder to bind: its check holds the model's files itself, and `kit serve` asks for that check
 * again at each start.
 *
 * In a terminal one call does it all. For an agent a call never waits for a check: it answers `needs_check` with the
 * check's own line, and the same call made again (`finish`) switches once that check passed: in a first look or in the whole test.
 */

/** What kit check says of a kit on this machine, as far as this command needs it (kit/run.ts checkStepKit). */
interface Facts { uses_gpus?: { gpus: number[]; in_front: string; says: string }; checked_here: string | null; whole_needed?: boolean; /** Its model hears: the person's own recordings are part of its check. */ needs_sounds?: boolean; /** It was judged on the buyer's own requests, and its check needs them. */ needs_rows?: boolean; /** Null: only its own check says it. */ runs_here: boolean | null; this_machine: { gpu: string; engine: string }; model_folder: string | null; verify_s: number; verify_most_s?: number | null; /** Why its length has a second end. */ verify_why?: string; /** Null: its one look is beside a server that runs already. */ verify_whole_s: number | null; verify_gpus: number; /** The Python for the person's own program, where it is not theirs (UseIn). */ use_python?: string; use_needs?: string }

const MODEL_ASK = "<model folder>";
/** What only the older kits' update needs, by its option and its flag. */
const OLDER = [["fromSelection", "--from-selection"], ["fromOffer", "--from-offer"], ["retryCheck", "--retry-check"], ["finishUpdate", "--finish-update"], ["backgroundWarm", "--background-warm"], ["post", "--post"]] as const;

/** How the person uses a kit that its own check verified here: a server by its start line, a library call by its folder, their own engine by the word in front. */
function useOf(k: StepKit, f: Facts, at: string): { data: SizeData & { serve: string[]; uses_gpus?: Facts["uses_gpus"]; before_use?: string; use?: string[]; use_python?: string; use_needs?: string; use_step?: string; way_back?: string; lengths?: Lengths; words?: EngineWords; adds?: string[] }; lines: string[] } {
  if (!passedHere(f.checked_here)) return { data: { serve: [] }, lines: [] };
  const e = k.step.engine, gpu = f.uses_gpus, selection = gpu ? { uses_gpus: gpu } : {};
  if (e) {
    const words = wordsOf(k.dir, e);
    return { data: { serve: [], ...selection, words, adds: e.adds }, lines: [...(gpu ? [gpu.says] : []), "An engine that runs now keeps the kit it was started with. To use this one, start it anew with this kit's word:", ...wordLines(words, e), ...wordNotes(words, e, process.env)] };
  }
  if (k.step.serve) {
    const serve = [selfBin(), "kit", "serve", at, ...(f.model_folder ? ["--model", f.model_folder] : [])];
    return { data: { serve, ...selection }, lines: ["A server that runs now keeps the kit it was started with. To use this one, stop it and start in your own terminal:", `  ${gpu ? gpu.in_front + " " : ""}${commandLine(serve)}`] };
  }
  const where: UseIn = { ...(f.use_python !== undefined && { use_python: f.use_python }), ...(f.use_needs !== undefined && { use_needs: f.use_needs }) }, its = useData(k.dir, f.model_folder ?? MODEL_ASK, where, callsOf(k));
  const sizes = sizeData(k.step.papers);
  return { data: { serve: [], ...selection, ...its, ...lengthsData(k.step.papers), ...sizes }, lines: [...(f.uses_gpus ? [f.uses_gpus.says] : []), its.before_use, "Your own code keeps the kit whose folder it names. To use this one:", ...its.use.map(l => `  ${l}`), ...takesSizes(sizes).lines, its.way_back, ...everyLength(k.step.papers.lengths), ...callWords(paperData(k.step.papers))] };
}

export const updateStep = (dir: string, o: UpdateOptions, io: Io, d: KitDeps): Promise<Result> => kitOpensOnce(() => update(dir, o, io, d));

async function update(dir: string, o: UpdateOptions, io: Io, d: KitDeps): Promise<Result> {
  const older = OLDER.filter(([k]) => o[k]).map(([, flag]) => flag);
  if (older.length) throw usage(`This kind of kit is updated without ${older.join(", ")}.`, "Nothing was changed. Run rightnow update KIT_DIR --check and use the line it gives.");
  if ((o.expectPrevious !== undefined && !o.back) || (o.expectKit !== undefined && (o.back || o.check))) throw usage("--expect-previous goes with --back, and --expect-kit with neither --back nor --check.");
  const keys = d.keys ?? KIT_KEYS, env = d.env ?? process.env, loc = locate(dir), seen = loc.file ?? loc.otherHome ?? null;
  const open = async (at: string, run?: string): Promise<StepKit> => {
    const k = (await openAnyKit(at, keys)).step;
    if (!k || (run !== undefined && k.manifest.run_id !== run)) throw new CliError("kit_home_invalid", "The other kit is of another run or another kind.", "refused", "Nothing was switched. Look at both kit folders with rightnow kit check.");
    return k;
  };
  const named = await open(loc.current), run = named.manifest.run_id;
  homeFor(loc, run);
  // The kit in use is the one the home names, also when another kit's folder was given.
  const cur = loc.otherHome ? await open(homeKit(loc.home, loc.otherHome.current), run) : named, root = dirname(cur.dir);
  const program = programOf(cur);
  if (program) throw program.noSwitch(root, run);
  const ref = (k: StepKit) => ({ kit_id: k.manifest.kit_id, dir: k.dir });
  type Checked = Facts & { modelFiles?: { held: StepKit; folder: string; files: Map<string, string> } };
  const facts = async (k: StepKit): Promise<Checked> => {
    let modelFiles: Checked["modelFiles"];
    const result = await checkKit(k.dir, { model: o.model, tell: true, io,
      compared: (held, folder, files) => { modelFiles = { held, folder, files }; },
    }, d);
    return { ...(result.data as unknown as Facts), modelFiles };
  };
  const look = nextStep(["update"], { name: "dir", value: cur.dir }, { check: true, model: o.model, "no-send": o.noSend || undefined });
  const again = (k: StepKit, f: Facts) => passedHere(f.checked_here) ? {} : { next: [nextStep(["kit", "check"], { name: "dir", value: k.dir }, { model: f.model_folder ?? undefined })] };
  const kept = `Nothing was switched: kit ${cur.manifest.kit_id} stays in use.`;
  /** Written only while the home still names what this call read, and `sure` still holds. */
  const select = (next: StepKit, { modelFiles }: Checked, sure: () => void) => withHomeLock(root, async () => {
    // The same final comparison applies to an update and to --back. The earlier check
    // resolved private model file names. The kit itself uses kitOpensOnce's signed list.
    const model = modelFiles && await recheckFiles(modelFiles.held.step.model.files, modelFiles.folder, modelFiles.files, io.signal);
    await recheckStepKit(next, keys);
    const now = locate(dir);
    if ((modelFiles && modelFiles.held.manifest_sha256 !== next.manifest_sha256) ||
        now.current !== loc.current || JSON.stringify(now.file ?? now.otherHome ?? null) !== JSON.stringify(seen)) {
      throw new CliError("kit_home_invalid", "The kit in use changed during this update.", "refused", `This update switched nothing. Look again: ${nextLine(look)}`);
    }
    if (model) confirmFiles(model);
    sure();
    if (io.signal?.aborted) throw new CliError("call_cancelled", "Stopped the update before switching kits.", "stopped", kept, { retry: false });
    writeHome(root, { run_id: run, current: basename(next.dir), previous: basename(cur.dir) });
  });
  const base = { kit_kind: "step", run_id: run, home: root, current: ref(cur), previous: seen?.previous ? { kit_id: seen.previous.slice(4), dir: join(root, seen.previous) } : null };

  if (o.back) {
    const why = loc.otherHome ? "That kit is not the one in use." : !seen?.previous ? "There is no kit from before the last update to go back to."
      : o.expectPrevious !== undefined && seen.previous !== `kit-${o.expectPrevious}` ? "The kits here no longer match this step back." : null;
    if (why !== null) throw new CliError("no_previous_kit", why, "refused", `Nothing was switched. Look at the kits here: ${nextLine(look)}`);
    const prev = await open(homeKit(root, seen!.previous!), run), f = await facts(prev), use = useOf(prev, f, root);
    // As for a kit sold before: a step back is a switch too, so the kit's own check has to stand here (kit/run.ts unverifiedSwitch).
    const verify = nextStep(["kit", "verify"], { name: "dir", value: prev.dir }, { model: f.model_folder ?? MODEL_ASK, whole: f.whole_needed || undefined, sounds: f.needs_sounds ? SOUNDS_ASK : undefined, requests: f.needs_rows ? ROWS_ASK : undefined });
    const unverified = () => {
      const pull = f.verify_whole_s === null && lastAnswer(prev, env)?.word === "different_answers";
      return new CliError("start_refused", "The kit before is returned to only once its own check passed on this machine as it is now.", "refused",
        pull ? `${kept} ${PULL_AFTER_MISMATCH}` : `${kept} With the person's yes, check it on a free GPU: ${f.uses_gpus ? f.uses_gpus.in_front + " " : ""}${nextLine(verify)}`,
        { ...(!pull && { next: [verify] }), data: { state: "withheld", ran: false, reason: f.checked_here === "gpu_changed" || f.checked_here === "driver_changed" ? f.checked_here : "not_verified" } });
    };
    if (!passedHere(f.checked_here)) throw unverified();
    await select(prev, f, () => { if (!passedHere(lastAnswer(prev, env)?.verdict)) throw unverified(); });
    return { command: "update", data: { ...base, state: "switched_back", current: ref(prev), previous: ref(cur), newest: null, verify: null, checked_here: f.checked_here, not_asked: NOT_ASKED, ...use.data },
      text: [`${marks().done} Back to kit ${prev.manifest.kit_id}. Nothing was started or stopped, and kit ${cur.manifest.kit_id} stays in its folder.`, NOT_ASKED, ...use.lines].join("\n") };
  }

  const session = await (d.session ?? current)();
  const status = (await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${run}`, signal: io.signal })).body;
  if (!status || status.id !== run) throw new CliError("run_identity_mismatch", "The reply did not identify the requested run.", "failed", "Nothing was downloaded or switched. Confirm the original workspace and run ID.");
  const listed = newestKit(status.kit);
  if (!listed) throw new CliError("server", "The run did not identify a kit to update.", "network", `Nothing was switched. Check the original run with ${nextLine(readRun(run))}`, { next: [readRun(run)] });
  // The listing's own gain says neither its load nor what it counts from, so it is left out here.
  const newest = { kit_id: listed.kit_id, state: listed.state, reason: listed.reason, created_utc: listed.created_utc };
  if (o.expectKit !== undefined && newest.kit_id !== o.expectKit) throw offerChanged(look);
  const here = await facts(cur);
  if (newest.kit_id === cur.manifest.kit_id) {
    // The run still lists a kit that is no longer given out. Newest alone would say that all is well with it.
    const shut = includedShut(status), locked = shut === "locked" || newest.state === "locked";
    if (shut === "called_back") return { command: "update", data: { ...base, state: "up_to_date", newest, verify: null, checked_here: here.checked_here, serve: [], kit_note: `${TAKEN_BACK} ${NO_OLD_COPY}` },
      text: `${marks().failed} Kit ${newest.kit_id} is the one in use, and run ${run} lists no newer one.\n${TAKEN_BACK}\n${NO_OLD_COPY} Nothing was changed.` };
    return { command: "update", data: { ...base, state: "up_to_date", newest, verify: null, checked_here: here.checked_here, ...useOf(cur, here, seen ? root : cur.dir).data }, ...again(cur, here),
      text: locked ? `${marks().going} Kit ${newest.kit_id} is the one in use, and run ${run} lists no newer one.\nIt is locked there now, so it cannot be pulled again. Nothing was changed.`
        : `${marks().done} Kit ${newest.kit_id} is the newest kit of run ${run}, and it is the one in use. Nothing was changed.` };
  }

  // Such a kit comes with its run's price. The download asks for access again, so this only says what the listing says.
  const revision = typeof status.hf_revision === "string" ? status.hf_revision : undefined;
  const back = seen?.previous === `kit-${newest.kit_id}`, ready = !back && newest.state === "ready" && newest.reason !== "first" && newest.reason !== "unknown" && includedReady(status, newest.kit_id, revision);
  const what = `kit ${newest.kit_id} (${REASON_WORDS[newest.reason]})`;
  if (o.check) {
    const take = ready && here.runs_here !== false ? nextStep(["update"], { name: "dir", value: cur.dir }, { model: here.model_folder ?? undefined, "expect-kit": newest.kit_id, "no-send": true }) : null;
    const step = take ? "Show the person both kit IDs. Only with their yes to the download, use data.take unchanged." : null;
    return { command: "update", data: { ...base, state: "available", newest, ready_to_take: ready, checked_here: here.checked_here, ...useOf(cur, here, seen ? root : cur.dir).data, ...(back && { update_blocked: "previous_kit" }),
      ...(here.runs_here === false && { runs_here: false }), ...(!ready && !back && { run_page: runPage(run) }), ...(take && { take, next_step: step }) }, ...(!ready && !back && { next: [readRun(run)] }),
      text: [`Run ${run} lists ${what}. In use here: kit ${cur.manifest.kit_id}. Nothing was changed.`,
        ...(back ? ["It is the kit from before the last step back. Only --back returns to it."] : !ready ? [`It is not ready to take. Read the run: ${runPage(run)}`]
          : take ? ["With your yes, this downloads it beside the one in use, runs its own check on a free GPU, and switches only when that passes:", `  ${nextLine(take)}`]
            : ["This machine does not run the kit. Update it on the one that does."])].join("\n") };
  }
  if (back) throw new CliError("kit_not_newest", "The run lists the previous kit as an update.", "network", `${kept} Only --back returns to the previous kit.`, { retry: false });
  if (!ready) throw new CliError("kit_not_paid", "Access to the listed kit is unconfirmed.", "payment", `Nothing was downloaded or switched. Check the original run with ${nextLine(readRun(run))}`, { data: { run_page: runPage(run) }, next: [readRun(run)] });
  if (loc.otherHome) throw offerChanged(look);
  if (basename(cur.dir) !== `kit-${cur.manifest.kit_id}`) throw new CliError("kit_home_invalid", "The folder of the kit in use no longer has the name it was pulled under.", "refused", `Nothing was changed. Name it kit-${cur.manifest.kit_id} again, then run the same update.`);
  // Another GPU is told below, by the GPU that the new kit was made for.
  if (here.runs_here === false && !await systemRuns(cur, d)) throw new CliError("kit_os", "This machine does not run the kit in use.", "machine", "Nothing was downloaded or switched. Run the same update on the machine that does.");

  const pulled = await pullKit({ session, id: run, dir: root, keys, expectKit: newest.kit_id, signal: io.signal, progress: downloadEvents(io), ...(o.shared ? { shared: true } : {}),
    // Both times are signed, in one form to the second. The listing's own is another moment.
    checkUpdate: m => { if (m.created_utc < cur.manifest.created_utc) throw new CliError("kit_not_newest", "The listed kit is older than the kit in use.", "network", kept, { retry: false }); } });
  const next = await open(pulled.kit_dir, run), its = next.manifest.order;
  let f = await facts(next), fresh: Result | null = null;
  if (f.this_machine.engine === "false") throw new CliError("kit_does_not_fit", `The new kit is for ${its.engine} ${next.step.engine!.versions.join(" or ")}, and this Python has another one.`, "machine", `${kept} The new kit is in ${next.dir}.`);
  if (f.this_machine.gpu === "false") throw new CliError("kit_does_not_fit", `The new kit was made for ${its.gpu_count}x ${its.gpu_name} on ${next.step.systems.map(s => s.os).join(" or ")}, and this machine is another one.`, "machine", `${kept} The new kit is in ${next.dir}.`);

  const last = lastVerifyNext(next.dir, f.model_folder ?? undefined);
  const notVerified = (): CliError => {
    const a = lastAnswer(next, env), words = a && !passedHere(a.verdict) ? answerWords(a).replace(/\.$/, "") : "its GPUs or their driver changed since";
    const step = f.verify_whole_s === null && a?.word === "different_answers" ? PULL_AFTER_MISMATCH
      : (fresh?.data as { next_step?: unknown } | undefined)?.next_step;
    return new CliError("update_not_verified", `The new kit's own check did not pass on this machine: ${words}.`, "failed", [kept, ...(typeof step === "string" ? [step] : []), `Its result: ${nextLine(last)}`].join("\n"),
      { data: { new_kit: ref(next), checked_here: f.checked_here, reason: a?.word ?? null }, next: [last], retry: false });
  };
  if (!passedHere(f.checked_here)) {
    if (o.verify && !o.detach && !io.json && io.waitCapS === undefined && f.verify_whole_s !== null && !f.needs_sounds && !f.needs_rows) {
      fresh = await verifyKit(next.dir, { model: o.model, post: false, last: false, allowUnread: o.allowUnread, whole: f.whole_needed }, io, { ...d, stepGpus: f.uses_gpus?.gpus }).catch((e: unknown) => {
        throw e instanceof CliError ? new CliError(e.code, e.message, e.exit, `${kept} The new kit is in ${next.dir}.${e.hint ? `\n${e.hint}` : ""}`, { data: e.data, human: e.human, next: e.next, retry: e.retry }) : e;
      });
      f = await facts(next);
    } else if (f.checked_here !== "failed" && f.checked_here !== "below_our_measure") {
      // No check that says something about this kit on this machine yet: it is a step of its own, after its own yes.
      const takes: CheckTime = { s: f.verify_s, most_s: f.verify_most_s }, model = f.model_folder, theirs = f.verify_whole_s === null, check = theirs ? besideNext(next.dir, model) : nextStep(["kit", "verify"], { name: "dir", value: next.dir }, { model: model ?? MODEL_ASK, sounds: f.needs_sounds ? SOUNDS_ASK : undefined, requests: f.needs_rows ? ROWS_ASK : undefined });
      const prefix = f.uses_gpus ? f.uses_gpus.in_front + " " : "";
      const finish = nextStep(["update"], { name: "dir", value: cur.dir }, { model: model ?? undefined, "expect-kit": newest.kit_id, "no-send": o.noSend || undefined });
      const free = theirs ? `the server that you run already to compare it with, which runs on and gets made-up requests for about ${timeWords(takes)}` : `its GPU${f.verify_gpus === 1 ? "" : "s"} free for about ${timeWords(takes)} to measure speed. If a server is running, you can choose another time`;
      const ask = model === null ? "Ask the person for the folder with this model's files. Then run kit check on data.new_kit.dir with it."
        : `Ask the person first: the new kit's own check needs ${free}. ${f.verify_why ? `${f.verify_why}. ` : ""}${f.needs_sounds ? `${SOUNDS_SAYS} ` : ""}${f.needs_rows ? `${ROWS_SAYS} ` : ""}${theirs ? `The line for it, with that server's port in it: ${prefix}${nextLine(check)}. ` : "After a yes run data.if_yes. "}Only once it passed, show its result and ask before data.finish, which switches.`;
      return { command: "update", data: { ...base, state: "needs_check", ...(f.uses_gpus && { uses_gpus: f.uses_gpus }), newest, new_kit: ref(next), verify: null, checked_here: f.checked_here, ...timeData("verify", takes), serve: [], finish, next_step: ask }, ...(model !== null && !theirs ? { ifYes: check } : { next: [check] }),
        text: [`${marks().going} Kit ${newest.kit_id} is here, beside the one in use. ${kept}`, ...(f.verify_why ? [`${f.verify_why}.`] : []), `Its own check needs ${free}:`, `  ${prefix}${nextLine(check)}`, "Once it passes, this switches:", `  ${prefix}${nextLine(finish)}`].join("\n") };
    }
  }
  if (!passedHere(f.checked_here)) throw notVerified();
  await select(next, f, () => { if (!passedHere(lastAnswer(next, env)?.verdict)) throw notVerified(); });
  const use = useOf(next, f, root), stepBack = nextStep(["update"], { name: "dir", value: next.dir }, { back: true, "expect-previous": cur.manifest.kit_id });
  return { command: "update", data: { ...base, state: "switched", current: ref(next), previous: ref(cur), newest, verify: { verdict: f.checked_here, posted: false, server: null }, checked_here: f.checked_here, ...use.data },
    text: [...(fresh ? [fresh.text] : []), `${marks().done} Updated run ${run}: kit ${cur.manifest.kit_id} -> ${what}. Nothing was started or stopped.`,
      // The check's own words end with the same lines for a library call.
      ...(fresh && use.data.use ? ["Your own code keeps the kit whose folder it names, until it names this one."] : use.lines), `One step back, to kit ${cur.manifest.kit_id} in its folder:`, `  ${nextLine(stepBack)}`].join("\n") };
}
