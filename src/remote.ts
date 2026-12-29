import { changedOnPage, changedSay, linkNotice, linkReview, runNotice, runReview } from "./start-review.ts";
import { endedSay as endedPressSay, hostedStart, newStartAttempt, OPENING_PAGE, openingSay, PAYMENT_PAGE, pendingStart, readRegisteredStart, registeredStart, startAskDigest, startRef, stoppedBeforeStart, validStartAttempt, WORKS_SAY, type EndedWhy, type Opening, type StartRead } from "./start-return.ts";
import { addressOf, differs, keepPage, openPages, registeredPage, type OpenPage } from "./open-pages.ts";
import { besideOriginal } from "./original-settings.ts";
import { chosenCopy, COPY_GONE, COPY_QUESTION, copyFlags, copyIsGone, copyLeads, MAKE_COPY, measuredCopy, olderFiles, readCopy, takesCopy, type ConvertedCopy, type MeasuredCopy } from "./converted-copy.ts";
import { copyTaken, noteCopyTaken } from "./copy-taken.ts";
import { settingsCopy } from "./better-settings.ts";
import { activeProfile } from "./profiles/context.ts";
import { personalTerminal, personHere, PROFILE_CHOSE } from "./profiles/profiles.ts";
import { FIRST_THERE, kitLengths, lendLonger, lentNeeds, lentPressSay, lentShortSay, ownTakes, readCardHours, readLentShort, readReads, type CardHours, type LentShort, type Reads } from "./core/own-takes.ts";
import { asTaken, chooseGpus, gpuForm, lendLine, lendsHere, lendsOne, ownStops, linkHours, onTheirSpot, openOnTheirs, OURS, ownRoadHere, saysSpot, spotBody, spotOf, stopFirst, unlistedGuide, type Spot } from "./place.ts";
import { RESUME_PARAMS, resumableRead, saveConfirmedRun } from "./profiles/run-resume.ts";
import { spawn } from "node:child_process";
import { LOGIN_DETAILS } from "./agent/text.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { answeredYes, quietKeys } from "./core/yes.ts";
import { atLoad, callLoad, loadWords, requestLoad } from "./core/load.ts";
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { ownUpdate, updateRefusal, type OwnUpdate, actionAdvice, apiBase, askedS, call, doubled, fullIs, ONLY_FULL, gpuUnread, hearsBusy, IN_THE_WAY, IN_THE_WAY_MS, inTheWay, mayHaveReached, pauseAfter, repeatKey, requestClosed, payStop, spreadMs, startStop, startStopError, startStopHint, startStopMeaning, startUrlOf, stopOf, unreadable4xx, upgradeAdvice, signInTime, utcTime, waitWords, waysOf, withoutPaying, type StartStop } from "./api/client.ts";
import { FUNDS_STEP, fundsFirst, PAY_HERE, PAY_PLACE, payStep, paysAtStart, readFundsFirst, readPaysAtStart, type PaysAtStart, type PayWay } from "./pay-ways.ts";
import { BrowserEnded, ParRefused, REQUEST_ID, REQUEST_WINDOW_S, browserLines, browserHere, openBrowser, openerFailed, openRunPage, requestWindow, startBrowser, type Opened, type BrowserOutcome, type BrowserWait } from "./auth/browser.ts";
import { END_SESSION_URL, ERRORS, retrySafe, START_CLOSED } from "./core/codes.ts";
import { signIn } from "./core/human.ts";
import { keepHandles } from "./core/own-handles.ts";
import { hfThere } from "./core/packages.ts";
import { GB } from "./core/size.ts";
import type { Env, Stands } from "./auth/session.ts";
import type { BrowserPending } from "./auth/store.ts";
import { agentLabel, codeHere, defaultLabel, holdsOrderScope, LABEL, loginRetry, pendingHere, PLAIN_SCOPE, poll, signInEnded, spentHere, start, type LoginChoice, type Polled, type SignInScope } from "./auth/login.ts";
import { authed, clean, current, endedSignIn, endOnServer, isKitKey, kitKeyOnly, kitKeySet, refusedPair, REQUEST_SCOPE, revokeResult, settleLegacy, signOut, type Admit, type Session } from "./auth/session.ts";
import { type OwnMachine, beforeYes, bodySha, checkQuestion, companyWords, HERE_SENDS, hereSendsLess, originalQuestion, sends, startQuestion, THEN_NEXT, workspaceSaid, YES_COVERS_SIGN_IN } from "./ask-first.ts";
import { offersPlace } from "./place-line.ts";
import { listBeside, listSays, look, lookList, lookModel, lookResult, nameUnknown, notLooked } from "./look.ts";
import { agentShell, hostLabel } from "./core/agent.ts";
import { checkedWorkspaceId, checkRunPage, downloadCommand, expectedRunRevision, expectedWorkspace, matchesRunModel, nameRun, observedSettings, orderFollowups, pinOf, readCommand, readFlags, readPosition, readWorkspaceId, readWorkspaceSlug, rememberPosition, rememberRead, rememberSettings, resolvedRevision, scopedRead, selectedRunModel, DOWNLOAD_WORKSPACE_PARAMS, READ_WORKSPACE_PARAMS, SLUG, type RunScope } from "./core/read-workspace.ts";
import { answersAt, answersStop, askedLoad, BY_KIND, countWords, gpusOf, INSTEAD_STEP, insteadAgain, insteadWords, loadToday, offerAnswers, offerFor, offerOf, openWords, orderToday, ownCountHere, ownCountWords, ownCounts, readInstead, severalToday, startsOn, stopToday, unknownGpu, type AskedLoad, type Instead, type Offer, type Stop } from "./offer.ts";
import { byBest, BY_ASK, exitOf, FULL_BESIDE, heldByStop, MORE, noMeans, nothingOnTheirs, nothingToday, oneForAll, placesReason, readOwnSeveral, reasonOf, refused, SAYS_WHAT_STARTS, takesSetup, type CheckReason, type OwnSeveral } from "./can-start.ts";
import { GATED, licenceNoteSay, licenceSay, nextLook, readLicence, readLicenceNote, readSignature, REGION_CLOSED, signatureLines, signatureStep, type Signature } from "./signature.ts";
import { type KitLastStart, kitLastStart, lastStartRow, lastStartWords, addLastStart } from "./core/last-start.ts";
import { atMostMeans, fixedPart, kitMadeFor, kitPayment, MONEY_RULE, NO_KIT_BUILD, NO_KIT_LINES, ownRestart, STOP_COSTS, type KitPayment, usd } from "./core/money.ts";
import { FOCUS_STEP, focusSay, focusText, goalWords, holdFocus, NO_OWN_ENGINE, parseFocus, readFocusOffer, readReached, type Reached, withFocus, type Goal, type GoalOffer, GOALS } from "./focus.ts";
import { readKitInputs, type KitInput } from "./kit-inputs.ts";
import { AGENT_WAIT_S, atWorkSays, eventNews, NEED_TOLD, NEWS_STEP, NEWS_WORDS, newsSays, newsSince, readNewsCursor, RUN_NEWS, TOLD, type NewsCursor, type NewsStage, type RunNews, type Told } from "./run-news.ts";
import { callsOf, holdSizes, measuredForSaid, parseSizes, readSizesMost, SIZES_STEP, sizesAsCalls, sizesOnOwn, sizesList, sizesSaid, sizesText, sizesTooLarge, sizesUnread, TOO_LARGE, TOO_LARGE_AGENT, tooLargeWords, withSizes, saysSeveral, unnamedSaid, type Size, type SizesSaid } from "./sizes.ts";
import { boardElsewhere, boardsSay, otherBoardSays, otherBoardStep, OWN_CARDS_CHECKED, OWN_CARDS_STEP, ownCardsOpen, ownCardsSay, readStartsNow, startsNowSay, type StartsNow } from "./open-cards.ts";
import { kitAnswers, namesMore, oneNamed, ownCallQuestion, ownSizesMost, sizesHere, sizesLinesOf, sizesTaken, takesText } from "./own-sizes.ts";
import { CARD_STEP, cardNotTaken, cardSays, HALF_STEP, halfNotTaken, halfSays, halfText, parseHalf, parseSharedCard, readHalf, readSharedCard, type CardWord, type HalfWord } from "./shared-card.ts";
import { benchFits, callQuestion, oneOnOwn, oneOnOwnStep, CALL_MEASURED, IN_PYTHON, PYTHON_ASK, recordedStep, forgetNoTarget, knownNoTarget, knownText, readNoTarget, noTargetLooked, readNoTargetKinds, rememberNoTarget, targetNotTaken, writesNoText } from "./no-target.ts";
import { modelsParams, mostIn, mostSaid, namesRecord, RECORD, withModels } from "./models/road.ts";
import { forOrder, saidLoad } from "./brief/form.ts";
import { flagsOf, offeredSettings, propose } from "./brief/order.ts";
import type { SpeedRow } from "./brief/command.ts";
import { beforeCheck, closedWord, forgetList, refuseUnknown, refuseUnlisted, rememberList, seenList, unknownWord, type Words } from "./known-words.ts";
import { PREFERENCES } from "./job/job.ts";
import { GPU_WORDS, listNames, NAMES_MS } from "./list-words.ts";
import { becauseStep, noAction, onlyPage, readBecause, type Because, withCheck, withPage } from "./because.ts";
import { type Says, type Face, type KitWaits, type No, endFace, endFact, explained, endNext, kitWaits, needsRecord, noData, noSays, ofAgent, PAGE_SAYS, readNo, RECORDS_NEWER, refusalFace, sentences, withoutFile } from "./one-face.ts";
import { CHECKED_STEP, checkedError, checkedOf, hasMemory, hasNo, readChecks, specificFit, type CheckedRow } from "./checked.ts";
import { noteNewest } from "./newer.ts";
import { ANSWER_RULES, askRule, answersFor, answersHeldRows, answersHeldSay, answersName, answersSay, readAnswers, readAnswersHeld, ruleSays, rulesOf, withAnswers, type AnswerRule, type AnswersHeld, type AnswersOffer } from "./answers.ts";
import { cardFacts, handedText, measuredOf, parseWhy, preparedBody, readShown, shownText, WHY, withPrepared, type Measured, type Shown } from "./prepared.ts";
import { backOnly, backWord, MOST_FIXED, MOST_FIXED_THEIRS, moneyBack, moneyNote, noGainReturns } from "./money-back.ts";
import { asNamed, clauseOf, exactFact, exactStep, MODEL_STEP, whyExact, type WhyExact } from "./why-exact.ts";
import { isFileCause, LARGER_GPUS, leftOut, originalFacts, originalStep, originalTooLarge, readPackedOf, type PackedOf, whoseOriginal } from "./packed-copy.ts";
import { hasRunDetail, runSettings as compareRunSettings } from "./core/run-settings.ts";
import { GPU_KIND, gpuName, fitWords, targetSaidWords, askFlags, atMostCents, atMostData, candidatesOf, longGpuChoices, candidateWords, countedStep, refuseLocalBench, holdsWords, kitLine, ownFirst, PLACES, placeRows, readPlaces, wayWords, type Place, type PlaceFact, MAX_ORDER_CHOICES, NOT_YET, NOT_YET_REPOSITORY, notYetNext, notYetWords, oneJobAsk, oneJobRows, orderBody, RANGE_ONLY, outputAdvice, readCandidates, readQuote, readRunOneJob, runOneJobLines, TARGET_MS_MAX, targetOf, unnamedGpu, type Candidate, type RunOneJob, type Target, targetWords, utcWords } from "./one-job.ts";
import { keychainUnread, store, withOneUser } from "./auth/store.ts";
import { processStartedMs } from "./auth/winsec.ts";
import type { Command } from "./commands.ts";
import { readTries, triesSaid } from "./run-tries.ts";
import { bool, KIT_RUN_SELECTION_HINT, num, only, parse, req, requireRunId, requireRunSelection, isRunPart, LAST_RUN, RUN_PLACEHOLDER, RUN_SELECTION_HINT, STATUS_SELECTION_HINT, str, type Parsed } from "./core/args.ts";
import { blocksRetry, CliError, EXIT, isRunMismatch, OPTIMIZATIONS_PAGE, PRICING_TEXT, reportTo, runPage, signedOut as signedOutLine, supportPage, usage, type ExitName } from "./core/errors.ts";
import { pathArg, positional } from "./core/files.ts";
import { STILL_ASKING_MS } from "./core/slow.ts";
import { aboutStart, approveInBrowser, approveTerminal, pendingStep, unseenStep, FETCHES_MODEL, FIND_PRESS, lostStart, NO_RETURN, orderPage, pay, runUntilDone, startPageSay, suppliedOrderPage, TEST_DATA, type OwnerPress } from "./core/human.ts";
import { RENEWS, signInDay } from "./sign-in-day.ts";
import { CALL_TODAY, hubName, hubNameLine, nameNeeded, sameModel, singleName } from "./model-check.ts";
import { isModelId, modelOfLink } from "./machine/hf.ts";
import { answersWith, goalSays, MODEL_KINDS, type AnswersWith, type ModelKind } from "./goal-words.ts";
import { deviceLabel, knownCardAs, otherSpellings, sized, spelledAs, typedKind, writtenAlike } from "./gpu-spelling.ts";
import { allWorking, freeNumbers, gpuKinds, gpuLines, gpuList, gpusNamed, hidesGpus, hidesSays, homeFreeBytes, NONE_FREE, numbersWords, readGpus, selectedGpu, typeOf, unreadAdvice, unreadData, type Gpu, type GpuUse } from "./machine/doctor.ts";
import { ALL_GPUS, closedToday, freeMemory, sharedGpuFile, startsHere, systemHere, WSL_ROAD, type Closed } from "./own/able.ts";
import { foldersOpen, lentBeside, keepsRunHere, offerEndsHere, offeredCard, ownCommand, ownRefusesToday, someLook, standsHere, standsRefused, unusedEndsHere } from "./own/road.ts";
import { approveLines, asTask, awayLine, awayStep, beforeStart, checkedLines, checkedRefusal, event, fitHint, fitsAnswer, fmt, GPU_MACHINE, humanLines, humanLoginLine, humanWaitLine, MCP_CALL_WAIT_S, NEWS_EXIT, nextLine, nextStep, ownLine, personHint, personsScreen, selfArgv, table, terminalWidth, waitFor, type Human, type Io, type Next, type Result } from "./core/output.ts";
import { colourOn, dimLine, marks, paintLines, rows, type RunSign } from "./core/style.ts";
import { runsList, untilTime, type ListShown } from "./runs-list.ts";
import { createHome, readHome } from "./kit/home.ts";
import { ID } from "./kit/manifest.ts";
import type { Made } from "./kit/step-made.ts";
import type { PulledThere } from "./kit/run.ts";
import { checkExpectedKit, downloadEvents, dropEmpty, EXPECT_KIT_PARAM, foldersToMake, gpuNamed, pullKit, reuseOrPull, shareLines, SHARED_PARAM, type Pulled } from "./kit/pull.ts";
import { foldersAboveSafe, pullFolderUnsafe, SELF } from "./kit/owner.ts";
import { stopPressed, includedMaking, includedReady, includedSay, includedShut, NO_OLD_COPY, noIncludedConflict, separateKitSale, TAKEN_BACK, wonBeforeStop } from "./kit/delivery.ts";
import { agentGainMissing, bestParts, differ, GAIN_HELD, GAIN_UNREAD, NO_KIT_GAIN_HELD, NO_KIT_GAIN_UNREAD, partsMissing, type BestParts } from "./gain-figure.ts";
import { nowUtc } from "./trace/trace.ts";
import { BUSY, CTRL_C, liveLine, motionOn, type LiveLine, type LiveTerminal, type Ticker } from "./core/live.ts";
import { monoOf, onWhen, realClock, shortTime, sleep, span, unnamedPause, whenHere, type WaitClock } from "./core/clock.ts";
import type { Answer, Call } from "./api/client.ts";
import { Early } from "./api/early.ts";
import { backLine, logsStep, lostLine, pageFrom, passing, readEvent, restartLine, runClock, trackAttempts, RECONNECT_FIRST_MS, RECONNECT_GIVE_UP_MS, RECONNECT_MAX_MS, RUN_STAGES, RUN_STATUSES, RUN_STEPS, type RunEvent } from "./logs/logs.ts";
import { LOOK_HEAD, LOOKING, lookLines, missingLine, OUR_END_HEAD, OUR_END_PAGE, ourEndLines, ourEndNext, ourEndWords, OWN_NO_RESULT_SAID, readOurEnd, readOurLook, readOwnNoResult, OUR_END_BACK, OUR_END_NAME, type OurEnd, type OurLook, type OwnNoResult } from "./run-look.ts";
import { ATTEMPT_LOST, atWorkFigures, bestRows, END_NAMES, FAILED_END_REASONS, freeSettings, IN_LINE_AGAIN, LIVE_NO_GAIN_WHY, liveEnd, noGainWords, orderEnd, quietNote, PACKS_NOW, OUTPUTS_IDENTICAL, OUTPUTS_TINY, readBest, readEndName, readRunLive, runLiveLines, stagePhrase, stopNote, triedSaid, untriedEnd, wholeBack, whyNote, withIdenticalMeans, cutWords, type EndName, type LiveBest, type LiveSay, type RunLive } from "./run-live.ts";
import { checksFiles, onOwnMachine, OWN_STATE_WORDS, ownEnd, ownEndUnsaid, ownLastSay, ownMove, ownNeverBegan, ownRunSay, ownStateWord, lastLookSay, readLastLook, readOwnRun, type LastLook, type OwnRun } from "./run-own.ts";
import { isQuestionId, questionSay, questionWords, readLastQuestion, readQuestion, readAsked, type LastQuestion, type RunQuestion, type Asked } from "./run-question.ts";
import { readLastSign, readSaid, saidSince, silentSays, type RunSaid } from "./run-said.ts";
import { beyondWords } from "./run-why.ts";
import { laterSeen, NO_STEP, nextStepSeen, stepAdvice, stepLive, stepOfPage, stepSays, stepTimeOf, usualPhrase, type StepSeen, type StepTime, type UsualMinutes, type UsualStep } from "./run-usual.ts";
import { lineAdvice, lineSays } from "./run-line.ts";
import { triedSays } from "./run-tried.ts";
import { AGENT_HEADS, CHECK_NOT_PASSED, OTHER, agentGainSays, agentNow, endWords as agentEndWords, gainOnTheirs, NOTHING_PASSED, originalSays, readAgentEnd, readAgentGain, readCannotStart, readSlowLine, OTHER_RULE, TRY_ANOTHER, UNPACKED, UNPACKED_LINE, UNTRIED, SAME, needsAnother, withoutWhy, workSays, workStep, nothingTried, leastSays, type AgentEnd, type AgentGain, type CannotStart, type EndWords, type WorkStep } from "./run-agent.ts";
import { skillInPlace, skillOlder, SKILL_DIFF, type InstalledSkill } from "./setup/agent.ts";

export { runUntilDone };

/**
 * The commands that talk to RightNow (contracts/cli-api.md). Each sends only what its contract names: no host name,
 * address, serial or environment value. Server text shown in a terminal is cleaned of control characters, and only
 * the members named here are read from an answer: nothing else the server sends reaches a terminal or an agent.
 */

function runId(p: Parsed, at: number, short = false): string {
  const id = positional(p, at, "run id");
  const hint = kitKeySet(process.env) ? KIT_RUN_SELECTION_HINT : p.flags.has("status-only") ? STATUS_SELECTION_HINT : undefined;
  requireRunSelection(id, hint);
  // A key for a server lists no runs, so there the whole ID is needed.
  if (short && !kitKeySet(process.env) && isRunPart(id)) return id;
  requireRunId(id, hint ?? (scopedRead() ? RUN_SELECTION_HINT : "Run `rightnow runs --json` for your runs (data.items[].id)."));
  return id;
}

/** How many runs that begin alike are named in one refusal. */
const ALIKE_SHOWN = 5;
/**
 * The whole ID of a run that was named by the first part of its ID, or by the word for the newest run. Two runs that begin
 * alike, or none, name no run. `acts`: the command ends a run or fetches a kit. There the newest run counts only for a person
 * at their own terminal, because somebody else in the workspace may have started one since the caller last looked.
 */
export async function wholeRunId(typed: string, io: Io, acts = false): Promise<string> {
  if (kitKeySet(process.env) || !isRunPart(typed)) return typed;
  const newest = typed === LAST_RUN, list = [nextStep(["runs"], null)], where = "`rightnow runs --json` lists them (data.items[].id).";
  if (newest && acts && !personHere(io, process.env)) {
    throw Object.assign(new CliError("usage", `Here "${LAST_RUN}" names a run only for a person at their own terminal.`, "usage",
      `Somebody else in the workspace may have started a run meanwhile. Give the ID of the run that is meant. ${where}`, { next: list }),
      { person: `Somebody else in your workspace may have started a run meanwhile.\nTake the ID of the run you mean:\n${ownLine("runs")}` });
  }
  const session = await current(), found: RunRow[] = [];
  let after: string | undefined, unread = false;
  for (let page = 0; page < 5; page++) {
    const { all, cursor } = await readRunPage(session, after, io.signal);
    found.push(...(newest ? all.sort(newestFirst).slice(0, 1) : all.filter(x => x.id.startsWith(typed))));
    // A prefix can also match another run on an older page.
    unread = !newest && !!cursor;
    if (newest || !cursor) break;
    after = cursor;
  }
  // Older runs that nobody looked at can begin like that too. What ends or fetches a run never goes by such a match.
  if (acts && unread && found.length === 1) {
    throw Object.assign(new CliError("usage", "That is not a whole run id.", "usage", `Not every run was looked at, and an older one can begin like that too. Ask whether ${found[0]!.id} is meant and give its whole ID.`,
      { data: { runs: [found[0]!.id] }, next: list }), { person: `You have more runs than were looked at, and another one can begin like that.\nTake the whole ID of the one you mean:\n  ${found[0]!.id}  ${(found[0]!.model ?? "").slice(0, 38)}`.trimEnd() });
  }
  if (found.length === 1) {
    nameRun(typed, found[0]!.id);
    return found[0]!.id;
  }
  if (newest) {
    throw Object.assign(new CliError("not_found", "No run is listed for this sign-in yet.", "not_found", `Check the workspace with \`rightnow whoami --json\`. ${where}`, { next: list }),
      { person: `You have no run yet. Order one:\n${startLine()}` });
  }
  if (!found.length) {
    throw Object.assign(new CliError("usage", "That is not a whole run id.", "usage", `None of the newest runs begins like that. ${where}`, { next: list }),
      { person: `None of your newest runs begins like that.\nSee your runs:\n${ownLine("runs")}` });
  }
  const shown = found.slice(0, ALIKE_SHOWN), more = found.length - shown.length;
  throw Object.assign(new CliError("usage", "That is not a whole run id.", "usage",
    `${found.length} runs begin like that: ${shown.map(x => x.id).join(", ")}${more ? ` and ${more} more` : ""}. Ask which one is meant and give its whole ID.`, { data: { runs: shown.map(x => x.id) }, next: list }),
    { person: [`${found.length} of your runs begin like that. Take the whole ID of the one you mean:`,
      ...shown.map(x => `  ${x.id}  ${(x.model ?? "").slice(0, 38)}`.trimEnd()), ...(more ? [`All of them: ${ownLine("runs").trim()}`] : [])].join("\n") });
}

const s = (v: unknown, max = 80) => (typeof v === "string" ? clean(v, max) : null);
/** `rightnow runs` shows RUNS_DEFAULT matches unless --limit asks for more, up to one server page. */
const RUNS_DEFAULT = 50;
const RUNS_MAX = 100;
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A request that changes something on RightNow (an order, a withdraw), from a call that may be stopped
 * from outside (an MCP cancel sets io.signal). The sign-in is refreshed first, and that refresh is never cut: it rotates
 * the pair. Each send goes only while the call still runs: the first one, and the one sent again after RightNow refused
 * the token and the pair was renewed or taken up from another process (authed). A call cancelled meanwhile sends nothing
 * more. Once sent, a request is never cut either.
 */
export async function sendUnlessStopped<T>(session: Session, io: Io, c: Omit<Call, "token" | "signal" | "beforeSend">,
  { sameSignIn }: { sameSignIn?: () => void } = {}): Promise<Answer<T>> {
  const go = (): void => {
    if (!io.signal?.aborted) return;
    throw new CliError("call_cancelled", "The call was cancelled before its request was sent. Nothing was sent.", "stopped", ERRORS.call_cancelled.next);
  };
  // A call already cancelled starts no refresh either.
  go();
  return authed<T>(session, c, () => {
    go();
    sameSignIn?.();
    // Leave credential renewal alone. Only a write that has reached the send
    // boundary can be outstanding when an interrupt arrives.
    if (c.method === "POST" && c.path === "/optimizations") io.order = "submitting";
  });
}

// "waiting": the run has not started measuring yet (requested, quoted, being checked or queued for its GPU).
// verified: the kit passed its own verify on the customer's machine (once 2.0.0 is the oldest release answered).
// stopped, cancelled and ended: a run that ended before a result, by its own word, once RightNow sends it (until then
// such a run reads failed, and endedKind() reads which end it was from its reason, its step and its end facts: endFacts).
const STATES = ["waiting", "measuring", "provisional", "confirmed", "verified", "no_gain", "failed", "stopped", "cancelled", "ended"] as const;
const KIT_STATES = ["locked", "payment_pending", "ready", "none"] as const;
// Who a run waits on before it measures (the API's waiting_on, 2.1.1): RightNow's quote or review, the owner's payment,
// a GPU to start on, or nothing.
const WAITING_ON = ["quote", "review", "payment", "start", "none"] as const;
type WaitingOn = (typeof WAITING_ON)[number] | "unknown" | null;
const waitingOn = (v: unknown): WaitingOn => (v === undefined || v === null ? null : word(v, WAITING_ON));
const word = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" => (list.includes(v as T) ? (v as T) : "unknown");

// The next step of an order or a run (2.2.0): one closed code, who it waits on, and by when (UTC). Any other code or
// who reads "unknown", a time that is not a real UTC one reads null, and no step at all reads null.
const STEP_CODES = ["approve_terminal", "quote_by_hand", "add_funds", "cannot_run", "pay_run", "start_run", "quote_ended", "in_review", "queued", "held", "measuring", "settling", "kit_clearing", "kit_locked", "sale_not_open", "buy_kit", "pull_kit", "verify_kit", "check_below", "done", "no_kit", "ended"] as const;
type StepCode = (typeof STEP_CODES)[number];
const STEP_WHO = ["owner", "us", "timer", "customer", "nobody"] as const;
type StepWho = (typeof STEP_WHO)[number];
/** `ending`: this hold ends the run at until_utc and its payment returns. Present only when RightNow says so. */
export type Step = { code: StepCode | "unknown"; who: StepWho | "unknown"; until_utc: string | null; ending?: true } | null;
// Who each step waits on, the API's own table: a step sent as its bare code (POST /check answers one) reads its who here.
const STEP_WHO_OF: Readonly<Record<StepCode, StepWho>> = {
  approve_terminal: "owner", quote_by_hand: "us", add_funds: "owner", cannot_run: "nobody", pay_run: "owner", start_run: "owner",
  quote_ended: "timer", in_review: "us", queued: "us", held: "us", measuring: "timer", settling: "us", kit_clearing: "timer",
  kit_locked: "owner", sale_not_open: "us", buy_kit: "customer", pull_kit: "customer", verify_kit: "customer", check_below: "customer", done: "nobody", no_kit: "nobody", ended: "nobody",
};
const readStep = (v: unknown): Step => {
  if (typeof v === "string") {
    const code = word(v, STEP_CODES);
    return { code, who: code === "unknown" ? "unknown" : STEP_WHO_OF[code], until_utc: null };
  }
  if (v === null || v === undefined || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return { code: word(o.code, STEP_CODES), who: word(o.who, STEP_WHO), until_utc: utcTime(o.until_utc),
    ...(o.code === "held" && o.ending === true ? { ending: true as const } : {}) };
};
/**
 * Who a run waits on, held beside its step. A paid run in the line waits on nobody: an older RightNow says "start" of it,
 * which reads as the owner's own press. Without a step the word stays as it was sent.
 */
const waitsOn = (v: unknown, step: Step): WaitingOn => {
  const who = waitingOn(v);
  return step?.who === "us" && (step.code === "queued" || step.code === "held") && (who === "start" || who === "unknown") ? "none" : who;
};
// Why an order the workspace withdrew or RightNow declined ended (2.2.0), as closed words only.
export const WITHDRAWN_REASONS = ["person", "replaced", "quote_lapsed", "unquoted_lapsed"] as const;
export const DECLINED_REASONS = ["not_supported", "gpu_unavailable", "model_unreadable", "operator"] as const;

// ---- an order asked from this terminal (POST /optimizations, 2.1.1): what the console's order form takes, checked here
// so a typo never reaches RightNow, and the order's answer as closed words, numbers and RightNow's own run page.
const ENGINE = /^[a-z][a-z0-9_-]{0,23}$/;
/** What Windows takes in no name of a file or folder. A drive's own colon is cut off before. */
const WINDOWS_NEVER = /[<>:"|?*]/;
const ENGINE_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
// Run review compares these values with the requested runtime. A truncated prefix is never an identity.
// "?" is the existing replacement for unreadable text and cannot be requested as a name or version.
const runtimeField = (v: unknown, max: number) => typeof v === "string" && v.length > max ? "?" : s(v, max);
// A preference as a word: which ones RightNow takes is the catalog's to say (GET /catalog preferences). A word that this
// version does not know either is looked up there first, and refused before a question or a model leaves (known-words.ts).
const PREFERENCE_WORD = /^[a-z][a-z0-9_]{0,31}$/;
const ORDER_STATES = ["requested", "quoted", "declined"] as const;
// Why no run can take an order (the road's closed words), on a check and on an order declined at its ask; private_model
// is the ask's own refusal of a private model. Any other word reads "unknown".
const CANNOT_RUN_WHY = ["engine_card", "engine_other", "gated_model", "not_a_text_model", "weights_do_not_fit", "listing_files", "custom_code", "second_model",
  "config_path", "gpus_do_not_split", "gpu_count_off_road", "params_over_limit", "private_model", "weights_gguf_only",
  "weights_pickle_only"] as const;
// Each of those words as a person reads it, on a check's reach row and an order's declined row. The JSON keeps the code.
type FileReason = "weights_format" | "listing_paths";
function fileReason(word: string | null | undefined, why: unknown): why is FileReason {
  return word === "pickle_weights" && (why === "weights_format" || why === "listing_paths");
}

const CANNOT_RUN_WORDS: Readonly<Record<(typeof CANNOT_RUN_WHY)[number] | FileReason, string>> = {
  weights_format: notYetWords("weights_format"),
  listing_paths: "the file paths did not pass the check. Choose another revision or model",
  engine_card: "this run needs another GPU type",
  engine_other: notYetWords("engine_not_offered"),
  gated_model: "the model is gated on Hugging Face",
  private_model: notYetWords("internal"),
  not_a_text_model: `${notYetWords("not_text")}. Name ${NOT_YET_REPOSITORY.not_text}`,
  weights_do_not_fit: "this model's weights do not fit on these GPUs",
  listing_files: notYetWords("pickle_weights"),
  custom_code: "this model needs its own Python code, and a run loads no code from a repository",
  // The same facts and step as the not_yet words, so a cannot-run row and a not-yet row say one thing.
  second_model: `${notYetWords("second_model")}. Choose ${NOT_YET_REPOSITORY.second_model}`,
  config_path: `${notYetWords("config_path")}. Choose ${NOT_YET_REPOSITORY.config_path}`,
  gpus_do_not_split: "it does not split across this many GPUs",
  gpu_count_off_road: "this run needs another number of GPUs",
  params_over_limit: "it is larger than this run takes",
  // A cannot-run row prints no Next line, so its words carry the step too.
  weights_gguf_only: `${notYetWords("weights_gguf_only")}. Choose ${NOT_YET_REPOSITORY.weights_gguf_only}`,
  weights_pickle_only: `${notYetWords("weights_pickle_only")}. Choose ${NOT_YET_REPOSITORY.weights_pickle_only}`,
};
/** engine_card covers the engine too. Only an ask that named one can have met that, so only it says so. */
const cannotRunWords = (why: Exclude<CheckData["why"], null | "unknown">, engine: unknown): string =>
  why === "engine_card" && engine != null ? "this run needs another GPU type or engine" : CANNOT_RUN_WORDS[why];

/** The one step after such a fact, in the words the dashboard and the mails say too (kernel-words.v2, engine_refusals_1222). */
const CANNOT_RUN_STEP: Partial<Readonly<Record<string, string>>> = {
  engine_card: "Choose another GPU type.",
  weights_do_not_fit: "Choose more GPU memory or a smaller model.",
  gpus_do_not_split: "Choose another count.",
  gpu_count_off_road: "Choose another count.",
  custom_code: "Choose another model.",
};
// The cannot-run words another GPU count may answer differently: a check that meets one names the count to try.
const OTHER_COUNT_WHY: readonly string[] = ["weights_do_not_fit", "gpus_do_not_split", "gpu_count_off_road"];
// Why a stored order carries no quote yet: a request in the largest sizes (quoted on its run page), or (engine_cannot_run) never.
const UNQUOTED = ["prices_unpublished", "size_unreadable", "gpu_unlisted", "band_unpriced", "engine_cannot_run", "engine_by_hand"] as const;
const GAIN_STATES = ["measured", "none_yet"] as const;

// ---- the GPU types and counts a run can be asked on (GET /catalog, 2.2.0): RightNow's one catalog, the same object the
// console's form draws, so this CLI holds no GPU list of its own. Only GPU types, counts, preferences and output limits are
// read: GPU kinds and makers by pattern, preferences as closed words, whole numbers in range. Anything else (a model list,
// an architecture) is dropped, never shown. A GPU's name is its kind in capitals (b200 is B200): the API's own name is
// never read.
const MAKER = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const MAX_GPUS = 64;

type CatalogGpu = { kind: string; name: string; vendor: string | null; counts: number[]; places?: Place["where"][]; memory_gb?: number;
  /** The counts a run on RightNow's GPUs can start with today. Beside places, counts says only which ones have a total. */
  open_counts?: number[] };
type VendorClaim = Pick<CatalogGpu, "kind" | "vendor">;
/** What the answers of a run can be held to, in the catalog's words: each rule of the Start page, and the older word for every one that is not identical. */
export const CATALOG_OUTPUTS = [...ANSWER_RULES, "near_identical"] as const;
/** `kinds`: RightNow has that rule for these kinds of model alone, those that this CLI knows. Absent: for every model. The check of the very model says it for that one. */
type OutputLimit = { outputs: (typeof CATALOG_OUTPUTS)[number]; max_load: number | null; kinds?: ModelKind[] };

/** `counts` is absent where RightNow does not say it of this card. */
interface OwnStart { card: string; counts?: readonly number[] }

export interface Catalog {
  gpus: CatalogGpu[];
  preferences: string[];
  /** Absent on older servers. Null is an unreadable list and stays local. */
  outputs?: OutputLimit[] | null;
  /** What a run can aim for. Absent where RightNow says nothing of it. */
  focus?: GoalOffer[];
  /** How many sizes of their own requests a check may name. Absent where RightNow takes none. */
  sizesMost?: number;
  /** The same for a run on the person's own GPUs, by RightNow's own word for that place (own-sizes.ts). */
  ownSizesMost?: number;
  /** The whole names of the GPUs that a run on a person's own computer has a price for, as words. Absent where RightNow names none. */
  readonly ownCards?: ReadonlySet<string>;
  /** The same names as RightNow writes them, by those words. */
  readonly ownBoards?: ReadonlyMap<string, string>;
  /** A run on a person's own computer may start on a card that is on no list. */
  readonly anyOwnCard?: true;
  /** A recording is kept beside a GPU of no list too. This version can't make one there (one-face.ts RECORDS_NEWER). */
  readonly recordAnyCard?: true;
  /** With how many GPUs of each of those cards such a run starts today. Absent where RightNow says it of none. */
  readonly ownStarts?: readonly OwnStart[];
  /** Those cards with RightNow's word on whether a kit starts for the last time on the person's own GPU. Absent where it says so of none. */
  readonly ownLast?: readonly (OwnStart & { last?: KitLastStart })[];
  /** RightNow rents no computer like this one, so a listed card too has its first and its last start here (startsHere). */
  readonly firstHere?: true;
  /** RightNow says that a computer with several GPUs may lend some of them. */
  readonly lendOne?: true;
  /** Present where the forms for a person's own computer take the type of its GPU (doctor.ts typeOf), and a memory that nobody read as null. */
  readonly takesTarget?: true;
  readonly takesModelHere?: true;
  /** Present where a registration of a Start takes the finished order beside its reference (prepared.ts). */
  readonly startPrepared?: true;
  /** A check takes whether other programs share the card, and shows it (shared-card.ts). */
  readonly sharedCard?: true;
  /** A check takes whether their own program loads the model in half precision. */
  readonly halfPrecision?: true;
  /** A check takes the place of the run beside its purpose. Absent where RightNow does not say so. */
  checkRunsOn?: true;
  /** How many models of one program an order holds. Absent where RightNow takes no list of models. */
  modelsMost?: number;
  /** A check takes the record of a real call. Absent where RightNow does not say so. */
  takesRecord?: { days: number; hours: number };
  /** RightNow's words of the way in by a record, held against the reason of a no. They are never shown. */
  callWay?: string;
  takesOwnFiles?: string;
  /** For local matching only. A named but unrecognized vendor cannot match. */
  readonly suppliedVendors?: readonly VendorClaim[];
  /** The kinds of model that take no target, as words. Absent where RightNow names none. */
  readonly noTokenTarget?: readonly string[];
  /** What starts today, as the answer of a check says it too. */
  readonly startsNow?: StartsNow;
}

/** Doctor and the first screen use the same list as a check, without going online. */
export function doctorCounts(gpu: Gpu | null, open: boolean, use: readonly GpuUse[] | null = null): { text?: string; hint?: string; next?: Next[] } {
  if (!gpu || gpu.mixed || gpu.count < 2 || !ownRoadHere()) return {};
  const list = listAtHand(undefined, true), counts = startsWith(list, sameCard(gpu.name, gpu.vendor));
  const some = open && someHere(gpu, use, list);
  const fact = ownCountWords(counts, { here: gpu.count });
  if (some && !stopFirst(some.gpus)) return { text: fitHint([fact, some.says].filter(Boolean).join(" "), 80), hint: some.says,
    ...(some.gpus && { next: [lendStep(some.gpus)] }) };
  return counts?.some(n => n < gpu.count) && !counts.includes(gpu.count) ? { text: fitHint(fact, 80) } : {};
}

const gpuCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_GPUS;
const countsOf = (v: unknown): number[] => [...new Set((Array.isArray(v) ? v : []).filter(gpuCount))].sort((a, b) => a - b);
const kindOf = (v: unknown): string | null => (typeof v === "string" && GPU_KIND.test(v) ? v : null);
const objects = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x));
/** A GPU's whole name as words, by RightNow's own rule: capitals and signs make no difference, one word more or less does. */
const cardWords = (name: string): string => name.toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean).join(" ");
/** Some tools put the maker's own word in front of a card's name and some leave it out. Nothing else is let go. */
const sameCard = (name: string, maker: string) => {
  const word = `${cardWords(maker)} `, bare = (words: string): string => (word.length > 1 && words.startsWith(word) ? words.slice(word.length) : words), mine = bare(cardWords(name));
  return (card: string): boolean => mine !== "" && bare(card) === mine;
};
/** A card's name as RightNow or a driver writes it, for a sentence: no sign in it moves a cursor or ends a quote. */
const plainCard = (name: string): string => name.replace(/[^A-Za-z0-9 ._+-]/g, " ").replace(/ +/g, " ").trim().slice(0, 64);
export const listedCard = (cards: ReadonlySet<string>, name: string, maker: string): boolean => [...cards].some(sameCard(name, maker));
function cardRows(list: unknown) {
  return objects(list).slice(0, 4096).flatMap(row => {
    const card = typeof row.chip === "string" && row.chip.length <= 64 ? cardWords(row.chip) : "", counts = ownCounts(row.own_counts);
    return card ? [{ card, ...(counts && { counts }), row }] : [];
  });
}
function agreedRow<T extends OwnStart>(rows: readonly T[]): T | undefined {
  const first = rows[0];
  return first && rows.every(r => r.counts?.join() === first.counts?.join()) ? first : undefined;
}
/** A named card with conflicting rows is known, but none of those rows decides the lend. */
export function ownCardRow(list: unknown, name: string, maker: string) {
  const same = sameCard(name, maker), rows = cardRows(list).filter(r => same(r.card));
  if (!rows.length) return null;
  const match = agreedRow(rows);
  return { counts: match?.counts, row: match?.row };
}
/**
 * RightNow's word for exactly the GPU that was read here, by all that its driver says: where a new version starts first. It stands before the
 * list's, which knows a GPU by its name alone. A word that doesn't read, or one for another GPU, is none.
 */
export function ownCardSaid(said: unknown, gpu: Pick<Gpu, "name" | "vendor"> | null | undefined): KitLastStart | "ours" | undefined {
  const { chip, first_start } = obj(said);
  if (!gpu || typeof chip !== "string" || chip.length > 64 || !sameCard(gpu.name, gpu.vendor)(cardWords(chip))) return undefined;
  return first_start === "ours" ? "ours" : kitLastStart(first_start);
}
/** With how many GPUs of a card a run on the person's own computer starts today. Entries that do not all say the same are no answer. */
const startsWith = (c: Catalog | null | undefined, is: (card: string) => boolean): readonly number[] | undefined => {
  return ownRoadHere() ? agreedRow((c?.ownStarts ?? []).filter(row => is(row.card)))?.counts : undefined;
};

// A partial list could turn an unknown option into an apparent refusal.
// Never substitute the legacy overall maximum for a per-output limit.
function outputLimits(value: unknown): OutputLimit[] | null {
  if (!Array.isArray(value) || value.length > CATALOG_OUTPUTS.length) return null;
  const limits: OutputLimit[] = [];
  for (const row of value) {
    const raw = obj(row);
    const outputs = CATALOG_OUTPUTS.find(o => o === raw.outputs);
    const max_load = raw.max_load;
    if (!outputs || limits.some(o => o.outputs === outputs)) return null;
    if (max_load !== null && (typeof max_load !== "number" || !Number.isInteger(max_load) || max_load < 1 || max_load > 256)) return null;
    limits.push({ outputs, max_load, ...(raw.kinds !== undefined && { kinds: MODEL_KINDS.filter(k => Array.isArray(raw.kinds) && raw.kinds.includes(k)) }) });
  }
  return limits;
}

export function readCatalog(v: unknown): Catalog {
  noteNewest(v);
  const noTokenTarget = readNoTargetKinds(obj(v).no_token_target);
  return { ...readOffered(v), ...(noTokenTarget && { noTokenTarget }) };
}
function readOffered(v: unknown): Catalog {
  const o = objects([v])[0] ?? {};
  const gpus: CatalogGpu[] = [];
  const suppliedVendors: VendorClaim[] = [];
  for (const g of objects(o.gpus)) {
    const kind = kindOf(g.kind);
    if (kind === null) continue;
    const vendor = typeof g.vendor === "string" && MAKER.test(g.vendor) ? g.vendor : null;
    // Keep all supplied constraints, even when a duplicate or its counts would hide the row.
    if (g.vendor != null) suppliedVendors.push({ kind, vendor });
    const counts = countsOf(g.counts);
    if (counts.length === 0 || gpus.some((x) => x.kind === kind)) continue;
    // Where a run on this GPU can happen at all. Absent on an older server.
    const places = Array.isArray(g.places) ? PLACES.filter(p => (g.places as unknown[]).includes(p)) : [];
    const memory = typeof g.memory_gb === "number" && g.memory_gb > 0 && g.memory_gb <= 1e5 ? g.memory_gb : null;
    gpus.push({ kind, name: gpuName(kind), vendor, counts, ...(places.length && { places }), ...(memory !== null && { memory_gb: memory }), ...(Array.isArray(g.open_counts) && { open_counts: countsOf(g.open_counts) }) });
  }
  const offered = Array.isArray(o.preferences) ? o.preferences : [];
  const boards = new Map<string, string>(), rowsOwn = cardRows(o.own_cards), own = rowsOwn.map(({ row, ...start }) => { boards.set(start.card, plainCard(String(row.chip))); return start; }), named = own.map(row => row.card);
  const last = rowsOwn.map(({ row, ...start }) => ({ ...start, last: kitLastStart(row.first_start) }));
  return { gpus, preferences: [...new Set(offered.filter((p): p is string => typeof p === "string" && PREFERENCE_WORD.test(p)))].slice(0, 16),
    ...(o.outputs !== undefined && { outputs: outputLimits(o.outputs) }), ...(o.record_any_card === true && { recordAnyCard: true as const }), ...((f => f?.length && { focus: f })(readFocusOffer(o.focus_offered))), ...((most => most !== undefined && { sizesMost: most })(readSizesMost(o.sizes_most))), ...((most => most !== undefined && { ownSizesMost: most })(ownSizesMost(o))), ...mostIn(o), ...(named.length && { ownCards: new Set(named), ownBoards: boards }), ...(o.any_own_card === true && { anyOwnCard: true as const }), ...(startsHere(o.own_twin_computers) && { firstHere: true as const }), ...(own.some(row => row.counts) && { ownStarts: own }), ...(last.some(row => row.last) && { ownLast: last }), ...(o.lend_one === true && { lendOne: true as const }),
    ...(o.takes_model_here !== undefined && ownCommand()?.takesModelHere(o) && { takesModelHere: true as const }),
    ...(o.takes_target === true && { takesTarget: true as const }), ...(o.check_runs_on === true && { checkRunsOn: true as const }), ...(o.start_prepared === true && { startPrepared: true as const }), ...(o.shared_card === true && { sharedCard: true as const }), ...(o.half_precision === true && { halfPrecision: true as const }), ...((now => Object.keys(now).length && { startsNow: now })(readStartsNow(o))), suppliedVendors };
}

/** The list as `catalog` prints it, or its refusal: an answer that holds none of it was not read, which is not "none listed". */
function listOf(body: unknown): Catalog {
  const o = objects([body])[0] ?? {};
  if (!Array.isArray(o.gpus) && !Array.isArray(o.preferences)) throw new CliError("server", "RightNow answered, but its list of what can start could not be read.", "network", "Wait a minute, then run the same command again.");
  return readCatalog(body);
}
/** The list that a command read, with its sign-in and its moment. One command asks for it once: only after a longer wait may it be another. */
const JUST_READ = new WeakMap<Session, { list: Catalog; creds: Session["creds"]; at: number }>();
export const A_MOMENT_MS = 15_000;
export const justRead = (session: Session, now = performance.now()): Catalog | undefined => {
  const read = JUST_READ.get(session);
  return read && read.creds === session.creds && now - read.at < A_MOMENT_MS ? read.list : undefined;
};
export async function readCatalogOf(session: Session, signal?: AbortSignal, help?: Pick<Call, "retry" | "timeoutMs" | "beforeSend">): Promise<Catalog> {
  const verified = activeProfile() ? session.creds : undefined, asked = session.creds;
  const early = EARLY_LIST.getStore();
  const r = await authed<unknown>(session, { method: "GET", path: "/catalog", ...(signal && { signal }), ...help, ...(early && { early }) }, verified && (() => {
    if (session.creds !== verified) throw new CliError("workspace_unverified", "The sign-in changed after the workspace check.", "auth", ERRORS.workspace_unverified.next);
  }));
  const list = rememberList(listOf(r.body), Date.now(), asked?.workspace?.name);
  // A sign-in that was renewed on the way may be another one: such a list is used, and not kept.
  if (session.creds === asked) JUST_READ.set(session, { list, creds: asked, at: performance.now() });
  return list;
}

/** The list that leaves beside the look at the workspace, for this one command. It carries nothing of the ask. */
const EARLY_LIST = new AsyncLocalStorage<Early>();
const mayAskEarly = (run: Command["run"]): Command["run"] => async (p, io) => {
  const early = new Early(A_MOMENT_MS);
  try { return await EARLY_LIST.run(early, () => run(p, io)); } finally { early.drop(); }
};
/** How a check asks for the list where it can go on without it. */
const LIST_BESIDE = { retry: false, timeoutMs: 5_000 } as const;

/** RightNow's list without a word to anybody: the one that this very process read, else what a person read here within the hour, or either within `most` (list-words.ts). Null: none is at hand. */
function listAtHand(most?: number, own = false): Catalog | null {
  const seen = seenList(Date.now(), most)?.list, names = seen ? null : listNames(most), list = seen ?? (names === null ? null : readOffered(names));
  return list?.gpus.length || own && (list?.ownStarts?.length || list?.lendOne) ? list : null;
}

/** The list beside a check, or null where it could not be read. One that this command read a moment ago is the answer. */
const listOnce = async (session: Session, sameSignIn: () => void, signal?: AbortSignal): Promise<Catalog | null> => {
  try {
    const read = justRead(session);
    if (read) sameSignIn();
    return read ?? await readCatalogOf(session, signal, { ...LIST_BESIDE, beforeSend: sameSignIn });
  } catch { return null; }
};

/** Whether this RightNow takes the place in a check, as its catalog says. A list that could not be read is no answer, so it is asked again,
 * once at once: without it a check of the person's own GPUs would be one of RightNow's. */
const PLACE_LIST = new WeakMap<Session, Catalog>();
/** It was asked for once already, before the check, and did not come. */
const LIST_MISSED = new WeakSet<Session>();
async function takesPlace(session: Session, sameSignIn: () => void, signal?: AbortSignal): Promise<boolean> {
  const list = PLACE_LIST.get(session) ?? await listOnce(session, sameSignIn, signal) ?? (signal?.aborted || LIST_MISSED.has(session) ? null : await listOnce(session, sameSignIn, signal));
  signal?.throwIfAborted();
  if (list) PLACE_LIST.set(session, list);
  return list?.checkRunsOn === true;
}

/** `oursOpen`: GPUs that RightNow rents start this very run today. Only this answer may name them as another way. `weRent`: this answer says that RightNow rents this kind of GPU, whether a run starts there today or not. */
type PlaceAnswer = Answer<Record<string, unknown>> & { oursOpen?: true; weRent?: true; update?: OwnUpdate };
/** RightNow's words for a model whose files it could not read this time. They are true of every place. */
export const MODEL_UNREAD: ReadonlySet<unknown> = new Set(["hub_unanswered", "listing_unread", "unreadable", "size_unknown"]);
/**
 * The check of one place. An ask for GPUs that RightNow rents goes out and comes back as ever. One for the person's own GPUs
 * comes back as an answer about those alone: an answer about anything else would be a total for GPUs that they did not ask about.
 */
async function checkAt(session: Session, spot: Spot, body: Record<string, unknown>, sameSignIn: () => void, signal?: AbortSignal, /** What takesPlace said right before, where the list was needed for the GPU's name too: it is not asked twice. */ said?: boolean, /** What is left of a wait that this check is a look of: no pause for another try is longer. */ left?: () => number, /** The asked line names the record of a real call, also where this body leaves it out. */ recorded = false): Promise<PlaceAnswer> {
  const takes = !!RECORD.folder(body) || (said ?? (body.runs_on !== undefined && await takesPlace(session, sameSignIn, signal)));
  const r = RECORD.heard(body, await authed<Record<string, unknown>>(session, { method: "POST", path: "/check", body: asTaken(body, takes), signal, ...(left && { retryWindow: { left, signal } }), ...RECORD.pass(body) }, sameSignIn));
  const asked = body.hf_repo, answer = r.body?.model;
  if (typeof asked === "string" && !r.body?.open_order_id) {
    if (singleName(asked) && (spot.runs_on === "theirs" || r.body?.start_open === true) && !(typeof answer === "string" && isModelId(answer))) throw nameNeeded(asked);
    // A folder of their own goes by a name of RightNow's. What is no name at all is read as none, as every other member is.
    if (typeof answer === "string" && hubName(answer) && !RECORD.folder(body) && !sameModel(asked, answer)) throw singleName(asked) ? nameNeeded(asked) : checkMismatch();
  }
  await RECORD.seen(body, r);
  const update = ownUpdate(r.body ?? {}, spot.runs_on === "theirs");
  if (spot.runs_on === "ours") return update ? { ...r, update } : r;
  // What stops the model itself is true for every place. Such an answer has no place and no figure.
  const raw = r.body ?? {}, { why, checked } = readCheck(raw), named = typeof body.runs_on === "string", places = readPlaces(raw.places);
  const stopped = raw.places == null && why !== null && !BY_GPU_WHY.includes(why) && atMostCents(readQuote(raw.quote_v2 ?? raw.quote), runPrice(raw)) === null;
  // Nobody read the model this time, so nobody looked at a place either: that is said, and never that the road to their GPUs is shut.
  const unread = raw.places == null && (copyLeads(raw) || (olderFiles(raw) && body.converted_copy !== undefined) || MODEL_UNREAD.has(raw.why_exact) || MODEL_UNREAD.has(raw.not_yet)) && atMostCents(readQuote(raw.quote_v2 ?? raw.quote), runPrice(raw)) === null;
  // Asked about several GPU types, RightNow says the places of each one in its own row. All of them have to say it, or this is no answer about their GPUs.
  const each = named && raw.places == null && Array.isArray(raw.candidates) && raw.candidates.length > 1 ? raw.candidates.map(one => readPlaces((one as { places?: unknown } | null)?.places)) : null;
  const placed = each ? each.every(rows => rows?.some(place => place.where === "theirs")) : named ? places?.some(place => place.where === "theirs") : places?.every(place => place.where === "theirs");
  if ((raw.kind != null && raw.kind !== spot.kind) || (takes && raw.runs_on != null && raw.runs_on !== "theirs")) throw notOnTheirsYet();
  if (update) return { ...r, update, body: onTheirSpot(raw, takes) };
  // No place in the answer, and often why: it is about the very question, so its reason is said.
  if (!stopped && !unread && raw.why_exact !== TOO_LARGE && !raw.signature && !placed && !(raw.start_open === false && readNo(raw))) throw checkedError(notOnTheirsYet(readBecause(raw.because, PLACE_LIST.get(session)?.lendOne, recorded)), checked);
  return { ...r, ...(places?.some(place => place.where === "ours" && place.open) && { oursOpen: true as const }), ...(places?.some(place => place.where === "ours" && (place.open || place.why === "paused" || place.why === "awaits_first_run")) && { weRent: true as const }), body: named ? onTheirSpot(raw, takes) : { ...raw, kind: undefined, runs_on: undefined } };
}

const CATALOG_NEXT = (): Next => nextStep(["catalog"], null);

/** This machine's GPU as a GPU type, in RightNow's shape for one (gpu-spelling.ts): its name as doctor reads it. */
export function deviceKind(name: string): string | null {
  return kindOf(deviceLabel(name));
}

// A catalog kind must have a separate word in the device name for each part, including repeats.
function matchesParts(parts: string[], words: string[]): boolean {
  const remaining = [...words];
  return parts.length > 0 && parts.every((part) => {
    const index = remaining.indexOf(part);
    if (index < 0) return false;
    remaining.splice(index, 1);
    return true;
  });
}

/** Whether a word of RightNow's list can be this very GPU: each part of it stands in the name that the driver gives, and one of them holds a number. */
const namesGpu = (word: string, name: string): boolean => { const parts = word.split(/[_-]+/u).filter(Boolean); return parts.some(part => /\d/.test(part)) && matchesParts(parts, deviceLabel(name).split(/[_-]+/u).filter(Boolean)); };

const noType = (): CliError => usage("--gpu here could not identify a single matching GPU type.", "Choose the GPU type and count with --gpu KIND --count N.");
/** Stands for an unlisted GPU whose own name is too long for a kind. A check names the machine in its place, and nothing else takes it. */
const NO_KIND = "this-gpu";

/**
 * --gpu here: the GPU type and count this machine reads (rightnow doctor). A type of RightNow's catalog is named when
 * every part of its name (a100-80gb reads A100 and 80GB) is a whole word of the device's name, the one with the most parts
 * when several match. With no such type, two that read equally well, or no catalog to read (a sign-in that may not read
 * it), the device's own kind is sent (deviceKind), and RightNow's own answer says whether a run starts on it. The CLI
 * holds no card list. Ask for an explicit choice when a full name contradicts the catalog, the machine is mixed or
 * its name would be truncated.
 * The parts of a listed name also stand in the name of its sister, which is another card. Where RightNow says the whole
 * names of the cards that it knows on a person's own computer, a card that is not among them is `unlisted`: no kind of the
 * list stands for it, unless a run on that kind never happens on a person's own computer.
 */
export function gpuHere(c: Catalog | null, gpu: Gpu | null, asked?: Parsed): { kind: string; count: number; device: string; unlisted?: true } {
  if (gpu === null) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so --gpu here has nothing to name.", "machine",
      "Nothing was asked. Name the GPU type with --gpu, or run this on the machine with the GPUs.", { next: [CATALOG_NEXT()] });
  }
  if (gpu.count > 1 && sharedGpuFile() && (gpu.mixed || Number(asked?.flags.get("count") ?? gpu.count) < gpu.count))
    throw new CliError("usage", ALL_GPUS, "usage", gpu.mixed ? "Run the check on another computer." : "Leave --count out to check all GPUs.", { data: { gpus: gpuList(gpu), sent: false } });
  if (gpu.mixed === true) throw differentHere(c, gpu, asked);
  if (gpu.name === "unknown") throw usage("--gpu here could not read the full GPU name.", "Choose the GPU type and count with --gpu KIND --count N.");
  const label = deviceLabel(gpu.name);
  const words = label.split(/[_-]+/u).filter(Boolean);
  const claims = c?.suppliedVendors ?? c?.gpus.filter((g) => g.vendor !== null) ?? [];
  const conflicts = new Set(claims.filter((g) => g.vendor !== gpu.vendor).map((g) => g.kind));
  const hits = (c?.gpus ?? [])
    .filter((g) => !conflicts.has(g.kind))
    .map((g) => ({ kind: g.kind, parts: g.kind.split(/[_-]+/u).filter(Boolean) }))
    .filter((h) => matchesParts(h.parts, words));
  const most = Math.max(0, ...hits.map((h) => h.parts.length));
  const best = hits.filter((h) => h.parts.length === most);
  const near = best.length === 1 ? c!.gpus.find((g) => g.kind === best[0]!.kind) : undefined;
  const unlisted = !!c?.ownCards && !listedCard(c.ownCards, gpu.name, gpu.vendor) && (!near || !!near.places?.includes("theirs"));
  const kind = near && !unlisted ? near.kind : kindOf(label) ?? (unlisted ? NO_KIND : null);
  // A shorter matching word cannot override an explicit conflict on the full device name.
  if (kind === null || conflicts.has(label)) throw noType();
  return { kind, count: gpu.count, device: gpu.name, ...(unlisted && { unlisted: true as const }) };
}

/**
 * GPUs of different kinds were read, and --gpu names one. So every GPU is said, and each kind as --gpu and --count name it. `asked`: the check that asked,
 * for one whole line each, first as a preview, since another kind is another question. The person's own numbers stay out of such a line.
 */
function differentHere(c: Catalog | null, gpu: Gpu, asked?: Parsed): CliError {
  const gpus = gpuList(gpu), local = c?.lendOne && lendsOne() && asked?.words[0] === "check";
  const own = !!asked && (local || bool(asked, "own") || bool(asked, "personal"));
  const kinds = (gpuKinds(gpu) ?? []).flatMap(({ numbers }) => {
    try {
      const some = selectedGpu(gpu, numbers)!, { kind, count } = gpuHere(c, some), starts = own ? startsWith(c, sameCard(some.name, some.vendor)) : undefined;
      return kind === NO_KIND ? [] : [{ gpu: kind, count: local && starts?.includes(1) ? 1 : starts?.filter(n => n <= count).at(-1) ?? count }];
    } catch (e) {
      if (e instanceof CliError) return [];
      throw e;
    }
  });
  const whole = asked?.words[0] === "check" && asked.words[1] !== undefined && !COMPARISON_FLAGS.some(name => asked.flags.has(name));
  const next = whole ? kinds.map(k => nextStep(["check"], { name: "model", value: asked.words[1]! }, { ...lineAgain(asked), ...(local && !bool(asked, "personal") && { own: true }), ...k, "dry-run": true })) : [];
  return new CliError("usage", "This computer has GPUs of different kinds, so --gpu here cannot pick one.", "usage", !gpus || !kinds.length ? "Choose the GPU type and count with --gpu KIND --count N."
    : ["It has:", ...gpuLines(gpus), "Name one kind in place of --gpu here:", ...(next.length ? next.map(n => nextLine(n)) : kinds.map(k => `--gpu ${k.gpu} --count ${k.count}`))].join("\n"),
  { ...(gpus && { data: { gpus } }), ...(next.length && { next }) });
}
export const CARD_DIFFERENCE = {
  type: "RightNow does not list this GPU type",
  memory: "RightNow lists this GPU type with a different amount of memory",
};
/** By RightNow's own rule for the two, in whole GB: a driver says a little less than the card has, and its number is cut to a whole one. */
export const otherMemory = (gpu: Pick<Gpu, "memory_gb"> | null, listed: { memory_gb?: number } | undefined): boolean => {
  const own = Math.round(gpu?.memory_gb ?? 0), card = listed?.memory_gb ?? 0;
  return own > 0 && card > 0 && !((own + 1) * 10 > card * 9 && own * 10 < card * 11);
};

/** Whether RightNow is asked about this GPU as its driver describes it: its list says where a run happens, and holds no such card with that memory. */
function onNoList(list: Catalog, found: ReturnType<typeof gpuHere>, gpu: Gpu): "type" | "memory" | undefined {
  if (!list.gpus.some(g => g.places)) return;
  const listed = found.unlisted ? undefined : list.gpus.find(g => g.kind === found.kind);
  return !listed ? "type" : otherMemory(gpu, listed) ? "memory" : undefined;
}

/**
 * A GPU that the list names with another memory than its driver says, as of a part of a card. Where any GPU may start, RightNow goes by
 * what the driver says of it, as of one that no list names: no row of that name speaks for it.
 */
export function byItsDriver(list: Catalog, gpu: Gpu): boolean {
  return !!list.anyOwnCard && !!list.takesTarget && typeOf(gpu) !== null && otherMemoryHere(list, gpu);
}
function otherMemoryHere(list: Catalog, gpu: Gpu): boolean {
  try {
    const found = gpuHere(list, gpu);
    return !found.unlisted && otherMemory(gpu, list.gpus.find(g => g.kind === found.kind));
  } catch (e) {
    if (e instanceof CliError) return false;
    throw e;
  }
}

/** Only a whole list of cards can rule out one by name. The type's memory can rule out a card even when its whole name matches. */
export function ownCardDifference(list: Catalog, cards: unknown, gpu: Gpu): "type" | "memory" | undefined {
  if (gpu.mixed || gpu.name === "unknown" || !cardWords(gpu.name) || !list.ownCards || !Array.isArray(cards) || cardRows(cards).length !== cards.length) return;
  if (!listedCard(list.ownCards, gpu.name, gpu.vendor)) return "type";
  return otherMemoryHere(list, gpu) ? "memory" : undefined;
}

/**
 * This computer's GPU in a preview and in the check that its yes is for. `label`: its own name for it, whole, which stands in the body
 * until a list was read. `settled`: a list was at hand, and the name and the number are RightNow's. `typed`: the person gave the number.
 */
interface NamedHere { gpu: Gpu; use: GpuUse[] | null; label: string; settled: boolean; typed: boolean }
const NAMED_HERE = new WeakMap<Parsed, NamedHere>();
/** This computer has several GPUs, nobody named a number, and no list was at hand: the check asks about as many of them as a run takes. */
const mayTakeFewer = (p: Parsed): boolean => { const n = NAMED_HERE.get(p); return n !== undefined && !n.settled && !n.typed && n.gpu.count > 1 && (bool(p, "own") || bool(p, "personal")) && lendsOne(); };
/** A name too long for a kind is shown as it is, up to here. It is never sent as one. */
const SHOWN_NAME = 64;
/** The listed type of this computer's GPU, and with how many a run starts, by one list. Null: the list holds no such card, or another one of its name. */
function settledBy(list: Catalog, p: Parsed, here: Pick<NamedHere, "gpu" | "use" | "typed">): { kind: string; count: number; some: SomeHere | null } | null {
  let found: ReturnType<typeof gpuHere>;
  try { found = gpuHere(list, here.gpu, p); } catch (e) {
    if (e instanceof CliError) return null;
    throw e;
  }
  const listed = found.unlisted ? undefined : list.gpus.find(g => g.kind === found.kind);
  const some = someHere(here.gpu, here.use, list, here.typed ? Number(p.flags.get("count")) : undefined, str(p, "between"));
  if (otherMemory(here.gpu, listed) || !listed && (!some || found.kind === NO_KIND)) return null;
  return { kind: found.kind, count: here.typed ? Number(p.flags.get("count")) : some?.asked?.asked ?? found.count, some };
}

/** For rightnow prepare: its first question named this computer's GPU by the name that it gives itself, and this list holds no such card. */
function namedOnNoList(p: Parsed, list: Catalog | null | undefined): "type" | "memory" | undefined {
  const here = NAMED_HERE.get(p);
  if (!here || !list) return;
  try { return onNoList(list, gpuHere(list, here.gpu, p), here.gpu); } catch (e) {
    if (e instanceof CliError) return;
    throw e;
  }
}

/** A PCI address cannot name a GPU for a check or an order. The next step is on this computer. */
async function readHere() {
  const read = await gpusNamed(undefined, undefined, undefined, undefined, true);
  const inside = WSL_ROAD.open && !!systemHere().inWindows;
  const why = read.gpu ? null : unreadAdvice(read, false, undefined, undefined, inside);
  if (why) throw new CliError("no_gpu", why[0], "machine", why[1], { data: { ...unreadData(read), sent: false }, ...(!inside && { next: [nextStep(["doctor"], null)] }) });
  return read;
}

/**
 * --gpu here in a preview, and in the check that its yes is for. A preview sends nothing and asks nobody. With a list at hand the GPU
 * has the name and the number that the check would send. Without one it is shown by the name that it gives itself, and the check
 * settles what RightNow calls it. `shown`: the digest that the person said yes to, so the GPU is named as it was in that preview.
 */
async function nameHere(p: Parsed, io?: Io, shown?: string): Promise<{ says: string; shut: Closed | undefined; settled: boolean }> {
  // Their own computer, as for a check with --gpu here.
  if (ownRoadHere() && !bool(p, "personal")) p.flags.set("own", true);
  const { gpu, gpus: use } = await readHere(), typed = p.flags.has("count"), list = listAtHand(undefined, true);
  let found: ReturnType<typeof gpuHere>;
  // A name that is no kind only because it is so long was read all the same. The check knows the card by its parts.
  const long = gpu !== null && gpu.mixed !== true && gpu.name !== "unknown" && deviceLabel(gpu.name) !== "" && kindOf(deviceLabel(gpu.name)) === null;
  try { found = long ? { kind: NO_KIND, count: gpu.count, device: gpu.name } : gpuHere(gpu?.mixed && list?.lendOne ? list : null, gpu, p); } catch (e) {
    if (!(e instanceof CliError) || sharedGpuFile() || e.next?.some(n => n.tool === "rightnow_check")) throw e;
    const line = shellLine(nextStep(["check"], { name: "model", value: p.words[1]! }, { ...lineAgain(p), gpu: "KIND", count: "N", "dry-run": true }), io);
    throw new CliError(e.code, e.message, e.exit, `${e.hint}\nWith the GPU named: ${line}`, { data: { ...e.data, sent: false }, ...(e.next && { next: e.next }) });
  }
  const label = deviceLabel(gpu!.name).slice(0, SHOWN_NAME).replace(/[-_]+$/, "");
  const named = (kind: string, count: number, settled: boolean): void => {
    NAMED_HERE.set(p, { gpu: gpu!, use, label, settled, typed });
    p.flags.set("gpu", kind);
    if (!typed) p.flags.set("count", String(count));
  };
  named(found.kind, found.count, false);
  // rightnow prepare asks once and comes back again and again. A list that was read in between, or grew old, must not rename the GPU of that question.
  const by = !io?.agentOrder || shown !== undefined ? list && settledBy(list, p, { gpu: gpu!, use, typed }) : null;
  if (by && shown === undefined) named(by.kind, by.count, true);
  else if (by && shown !== bodyOf(p)) {
    named(by.kind, by.count, true);
    if (shown !== bodyOf(p)) named(found.kind, found.count, false);
  }
  const { settled } = NAMED_HERE.get(p)!, asked = Number(p.flags.get("count")), has = candidateWords([{ gpu_kind: label, gpu_count: found.count }]), few = settled ? by!.some?.asked?.says : undefined;
  if (settled && by?.some) {
    SOME_HERE.set(p, by.some);
    READ_HERE.set(p, gpu!);
  }
  // A computer that can lend nothing today gets no line to lend with.
  const shut = ofThisModel(p, closedToday(systemHere(), gpu?.vendor, namesRecord(p.flags))) ?? undefined;
  const says = [`Read on this computer, nothing sent: ${has}.`, ...(settled && label !== by!.kind ? [`It is ${by!.kind} in RightNow's list.`] : []), ...(few ?? (asked === found.count ? [] : [`This asks about ${asked}.`])),
    ...(settled && by?.some?.says && !shut ? [by.some.says] : []),
    ...(settled || namesRecord(p.flags) ? [] : [mayTakeFewer(p) ? "The GPU name can change and the check may ask about fewer GPUs." : "The GPU name can change. The count stays the same."])].join(" ");
  return { says, shut, settled };
}
/**
 * What a recorder's line takes along of the check in front of it. A recorded run is on the person's own GPUs, so a GPU and a number that
 * were named for rented ones are none of theirs. This computer stays `here`, and its number is said where the person gave one.
 */
const recordWith = (again: Readonly<Record<string, string | number | true | undefined>>, p?: Parsed): Record<string, string | number | true | undefined> => {
  const { gpu: _gpu, count: _count, ...rest } = again;
  if (!again.own && !again.personal) return rest;
  if (!p || !(READ_HERE.has(p) || NAMED_HERE.has(p))) return { ...again };
  return { ...rest, gpu: "here", ...((NAMED_HERE.get(p)?.typed ?? p.flags.has("count")) && { count: again.count }) };
};
/** The digest of the check that a line with a named GPU sends, as its preview showed it. */
const bodyOf = (p: Parsed): string => {
  const input = orderInput(p, "check"), body = { ...input.build().body, ...spotBody(input.spot) };
  return RECORD.yes(body, expectedWorkspace(p) ?? "") ?? bodySha(body);
};
/** One of each kind that this computer has. None where GPUs of several kinds were read and not told apart. */
const cardsOf = (gpu: Gpu | null): Gpu[] => !gpu ? [] : gpu.mixed ? (gpuKinds(gpu) ?? []).flatMap(k => selectedGpu(gpu, k.numbers) ?? []) : [gpu];
/**
 * The name that RightNow's list has for a card of this very computer. `kind` was typed as this computer names its card, letter for
 * letter, so the list is read as --gpu here reads it, and not as a name that a person may have cut short. Undefined: another
 * computer's card, one that is on no list, or one with another memory than the listed type.
 */
async function listedHere(kind: string, list: () => Promise<Catalog | null>): Promise<string | undefined> {
  const card = cardsOf((await gpusNamed()).gpu).find(c => deviceKind(c.name) === kind), catalog = card ? await list() : null;
  if (!card || !catalog) return undefined;
  try {
    const found = gpuHere(catalog, card), listed = catalog.gpus.find(g => g.kind === found.kind);
    return found.unlisted || !listed || otherMemory(card, listed) ? undefined : listed.kind;
  } catch (e) {
    if (e instanceof CliError) return undefined;
    throw e;
  }
}

/**
 * Turns --gpu here into this machine's type (and its count unless --count names one), in place, before the ask is read.
 * The GPU tool reads the cards while the catalog is asked. The checks for lending this computer start no compiler.
 * A sign-in that may not read the catalog reads it as none: the device's own kind goes out.
 */
/** The step of a no about this computer, with the model that was just asked about in place of ORG/NAME. */
const ofThisModel = <T extends { says: readonly string[] }>(p: Parsed, shut: T | null): T | null =>
  shut && p.words[0] === "check" && isModelId(p.words[1] ?? "") ? { ...shut, says: shut.says.map(s => s.replaceAll("ORG/NAME", p.words[1]!)) } : shut;

export async function resolveGpuHere(p: Parsed, session: Session, read?: () => Promise<Gpu | null>, signal?: AbortSignal): Promise<string | null> {
  if (p.flags.get("gpu") !== "here") return null;
  let use: GpuUse[] | null = null;
  const [catalog, gpu] = await Promise.all([
    readCatalogOf(session, signal).catch((e: unknown) => {
      if (e instanceof CliError && e.code === "insufficient_scope") return null;
      throw e;
    }),
    read ? read() : readHere().then(r => { use = r.gpus; return r.gpu; }),
  ]);
  // One good read of the list serves the whole check: whether the check takes the place, and a name that is on no list.
  if (catalog) PLACE_LIST.set(session, catalog);
  const found = gpuHere(catalog, gpu, p);
  // A GPU that no list of RightNow's holds is asked about as it is: a run on the person's own GPUs needs no rent of it.
  // The same goes for one that shares a listed type's name and not its memory: a laptop's card, a part of a card, a Mac with
  // more. A driver keeps a little of the memory for itself, so a tenth is no difference.
  if (gpu && catalog && onNoList(catalog, found, gpu)) {
    // A form of RightNow's that does not know the type refuses the whole check for it, so it goes only where the catalog says that it is taken.
    const target = catalog.takesTarget ? typeOf(gpu) : null;
    OWN_MACHINE.set(p, { maker: plainCard(gpu.vendor), name: plainCard(gpu.name), count: gpu.count, memory_gb: catalog.takesTarget && !gpu.memory_gb ? null : gpu.memory_gb, ...(target !== null && { target }), ...roomHere() });
  }
  // Without a kind the machine itself has to be named, and an answer without places takes no machine.
  if (found.kind === NO_KIND && !OWN_MACHINE.has(p)) throw noType();
  if (gpu) READ_HERE.set(p, gpu);
  const here = p.words[0] === "check" && ownRoadHere(), own = bool(p, "own") || bool(p, "personal");
  const some = gpu && (own || here) ? someHere(gpu, use, catalog, p.flags.has("count") ? Number(p.flags.get("count")) : undefined, str(p, "between")) : null;
  if (some) SOME_HERE.set(p, some);
  p.flags.set("gpu", p.flags.has("count") ? found.kind : `${found.kind}:${some?.asked?.asked ?? found.count}`);
  const closed = closedToday(systemHere(), gpu?.vendor, namesRecord(p.flags)), refuses = !closed && gpu && (own || here) ? await ownRefusesToday(process.env, gpu) : [];
  const shut = ofThisModel<Shut>(p, closed ?? (refuses[0] ? { reason: refuses[0].reason, says: refuses.flatMap(x => fitHint(lentBeside(x.says), 78).split("\n")) } : null));
  if (shut) CLOSED_HERE.set(p, shut);
  return [`This machine: ${found.count}x ${found.device}.`, ...(some?.asked?.says ?? []), ...(shut?.says ?? [])].join("\n");
}
/** This computer has more GPUs than the run that is asked about takes. `gpus`: the ones to lend, as --gpus names them. `asked`: nobody named a number, so this one was asked about, and why. */
interface SomeHere { gpus?: string; choose?: number; between?: string; busy: boolean; available: string; says: string; forModel(model: string, revision: string): string; asked?: { here: number; asked: number; says: readonly string[] } }
const SOME_HERE = new WeakMap<Parsed, SomeHere>();
/** The catalog permits a subset. A count the person chose stands. */
function someHere(gpu: Gpu, use: readonly GpuUse[] | null, list: Catalog | null, typed?: number, between?: string): SomeHere | null {
  if (gpu.count < 2 || gpu.mixed || !list?.lendOne || !lendsOne()) return null;
  const starts = startsWith(list, sameCard(gpu.name, gpu.vendor));
  // Its own row without a clear number is no word on it. A card that no row names is asked about alone.
  if (typed === undefined && !starts && list.ownCards && listedCard(list.ownCards, gpu.name, gpu.vendor)) return null;
  const n = typed ?? (!starts || starts.includes(1) ? 1 : ownCountHere(starts, gpu.count));
  if (n === undefined || n >= gpu.count || !(starts ?? [1]).includes(n)) return null;
  const free = use ? freeNumbers(use) : [], busy = allWorking(gpu, use);
  const choice = free.length >= n ? lendsHere(n, gpu, use)?.split(",").map(Number) : undefined;
  const gpus = choice?.every(i => free.includes(i)) ? choice.join(",") : undefined;
  const available = free.length && free.length < gpu.count ? `${numbersWords(free)} ${free.length === 1 ? "is" : "are"} free.` : "";
  const spot = spotOf({ own: true, between });
  const forModel = (model?: string, revision?: string) => busy ? NONE_FREE : [available, gpus && choice ? `To lend ${numbersWords(choice)}, run ${lendLine(spot, gpus, model, revision)}.` : chooseGpus(n, lendLine(spot, undefined, model, revision) ?? "")].filter(Boolean).join(" ");
  const words = [ownCountWords(starts, { here: gpu.count }), `This asks about ${n} of them.`, "For another number add --count."].filter(Boolean);
  return { gpus, ...(!busy && !gpus && { choose: n }), between: spot.between, busy, available, says: forModel(), forModel, ...(typed === undefined && { asked: { here: gpu.count, asked: n, says: words } }) };
}
/** A lend has no MCP tool. This first call asks the person. */
export function lendStep(gpus?: string, between?: string, model?: string, revision?: string): Next {
  return { ...nextStep(["connect"], null, { gpus, between, "fetch-model": model, revision }), tool: null };
}
const LEND_FIRST = "Use the connect line in next only for the GPUs the person chose. Follow rightnow guide --own --part 3. Only the person agrees to lend.";
/** Keep the page and the lend separate. Neither step agrees to the other. */
function withLend(r: Result, p: Parsed): Result {
  const some = SOME_HERE.get(p), data = r.data as Record<string, unknown> | null;
  if (!some?.says || !data || data.dry_run || data.this_computer || data.lent_press_by || ALREADY_LENT.has(p)) return r;
  const listed = data.startable && r.next?.some(n => n.arguments["start-only"]);
  const unlisted = OWN_MACHINE.has(p) && data.not_startable === "choice" && data.start_url;
  const look = data.signed_in === false && data.not_startable === "sign_in" && openOnTheirs(readPlaces(data.places));
  if (!listed && !unlisted && !look) return r;
  const stop = stopFirst(some.gpus);
  const revision = resolvedRevision(p.flags.get("revision") ?? data.requested_revision ?? data.model_revision);
  const step = !look && !stop && some.gpus ? lendStep(some.gpus, some.between, p.words[1], revision) : null;
  const note = stop ? "This computer is offered already. Only the person can end that offer." : revision ? some.forModel(p.words[1]!, revision) : some.says;
  const page = step && listed ? "For the Start page, use only the optimize step in next." : "";
  const next = some.busy ? [note, unlisted ? "Check again when a GPU is free." : data.next_step] : [page, data.next_step, note, step && LEND_FIRST];
  return { ...r, data: { ...data, next_step: next.filter(Boolean).join(" ") },
    ...(!unlisted && { text: (some.busy ? [note, r.text] : [r.text, note]).filter(Boolean).join("\n"), cardNote: [r.cardNote, note].filter(Boolean).join(" ") }),
    ...(step && { next: [...(r.next ?? []), step] }) };
}
/** Why a run on the person's own GPUs cannot happen on this computer now, where this release knows it: the words of rightnow connect (own/able.ts, own/command.ts refusesHere). */
interface Shut { reason: string; says: readonly string[] }
const CLOSED_HERE = new WeakMap<Parsed, Shut>();
const ALREADY_LENT = new WeakSet<Parsed>();
export const closedHereOf = (p: Parsed) => CLOSED_HERE.get(p);
const rootOnly = (shut: Closed | null): Closed | undefined => shut?.reason.startsWith("root_") ? shut : undefined;
/** A check can name another computer. Only a refusal for root on this one belongs beside it. */
async function rootHere(read: () => Promise<Gpu | null> = async () => (await readGpus()).gpu, here = systemHere()): Promise<Closed | undefined> {
  const gpu = here.root ? await read() : null;
  return gpu ? rootOnly(closedToday(here, gpu.vendor)) : undefined;
}
/** Whether an answer is about a run on the person's own GPUs: they asked for one, or it can start there. */
const onTheirs = (personal: boolean, places: unknown): boolean => personal || !!readPlaces(places)?.some(place => place.where === "theirs" && place.open);
const thisComputer = (shut: Shut) => ({ this_computer: { open: false, reason: shut.reason, says: shut.says.join(" ") } });
/** One answer with that word above it. A coding agent reads the step first, so it stands before the question that it is about to ask. */
function besideHere(r: Result, shut: Shut | undefined): Result {
  if (!shut) return r;
  const data = r.data as Record<string, unknown>, step = data.next_step;
  return { ...r, data: { ...data, ...thisComputer(shut), ...(typeof step === "string" && { next_step: `Tell the person first: ${shut.says.join(" ")} ${step}` }) }, text: `${shut.says.join("\n")}\n${r.text ?? ""}` };
}

/** A link can name a branch, and a check is held to one commit or to the main branch. So the branch is left out, and that is said once. */
const LINK_SAYS = new WeakMap<Parsed, string>();
export const BRANCH_LEFT_OUT = "The link names no full commit, so this is about the model's main branch.";
export const linkSays = (p: Parsed): string | undefined => LINK_SAYS.get(p);
/** One answer with that word above it, for a coding agent in its step as well. A page that was made anew from the answer gets it back. */
export function besideLink(r: Result, p: Parsed): Result {
  const data = r.data as Record<string, unknown> | null, told = data?.link_says, says = typeof told === "string" ? told : LINK_SAYS.get(p), text = r.text ?? "";
  if (!data || !says) return r;
  const step = told === undefined && typeof data.next_step === "string" ? { next_step: `${says} Tell the person. ${data.next_step}` } : {};
  return { ...r, data: { ...data, link_says: says, ...step }, text: text.includes(says) ? text : `${says}\n${text}` };
}
/** While RightNow is busy a check asks again by itself. Its person sees one line that says so and counts, from the first such answer on. Nobody else is told more than the end. */
const tellsBusy = (run: Command["run"]): Command["run"] => async (p, io) => {
  let since: number | undefined;
  return await hearsBusy(!motionOn(io) ? null : () => {
    const line = liveLine(io), from = since ??= Date.now();
    line.set(frame => `${frame} ${BUSY}   ${Math.floor((Date.now() - from) / 1000)} s`, () => CTRL_C.login);
    return () => line.stop();
  }, () => run(p, io));
};
/** A link and its repository name have the same spelling for this comparison. */
function besideModel(r: Result, typed: string): Result {
  const data = obj(r.data), model = data.model;
  if (model === typed || !sameModel(typed, model)) return r;
  const says = hubNameLine(model), text = r.text ?? "";
  if (r.human?.action === "start_run" && typeof data.next_step !== "string") {
    return r.human.say.includes(says) ? r : { ...r, human: { ...r.human, say: `${says} ${r.human.say}` } };
  }
  const before = typeof data.next_step === "string" ? data.next_step : "", step = before.includes(says) ? {} : { next_step: [says, "Tell the person.", before].filter(Boolean).join(" ") };
  return { ...r, data: { ...data, ...step }, text: text.includes(says) ? text : `${says}\n${text}` };
}
const saysTheLink = (run: Command["run"]): Command["run"] => async (p, io) => {
  const name = str(p, "made-from") ?? p.words[1]?.trim() ?? "", typed = modelOfLink(name, true)?.model ?? name;
  const gpu = p.flags.get("gpu"), long = typeof gpu === "string" && longGpuChoices(gpu);
  if (long) await nameLongGpu(p, long, io.signal);
  let result = besideLink(besideName(besideModel(await run(p, io), typed), p), p);
  const read = NAMED_HERE.get(p)?.gpu ?? READ_HERE.get(p) ?? null, setting = p.words[0] === "check" && hidesGpus(read);
  if (read && p.words[0] === "check" && !obj(result.data).this_computer && !closedToday(systemHere(), read.vendor) && !obj(result.data).lent_press_by && !ALREADY_LENT.has(p)) {
    const own_wall = ownCommand()?.wallBefore(process.env);
    if (own_wall) {
      const lines = (result.text ?? "").split("\n"), workspace = lines.findIndex(s => s.startsWith("Workspace: "));
      lines.splice(workspace + 1, 0, fitHint(own_wall, 80));
      result = { ...result, data: { ...obj(result.data), own_wall }, text: lines.join("\n") };
    }
  }
  if (!setting) return result;
  const data = obj(result.data), notice = hidesSays(setting, read?.count, read?.count === 1 || !!closedToday(systemHere(), read?.vendor) || !!data.lent_press_by || ALREADY_LENT.has(p));
  return { ...result, data: { ...data, gpu_says: [notice, data.gpu_says].filter(Boolean).join("\n") }, text: `${notice}\n${result.text ?? ""}` };
};
/** One answer with the name that RightNow's list has for the GPU above it, where another one was typed. */
function besideName(r: Result, p: Parsed): Result {
  const says = NAME_SAYS.get(p), data = r.data as Record<string, unknown> | null;
  return !says || !data || data.gpu_says !== undefined ? r : { ...r, data: { ...data, gpu_says: says }, text: `${says}\n${r.text ?? ""}` };
}

/** The GPU of this machine as `--gpu here` read it, for a check of a GPU that is in no list. Its name goes nowhere else. */
const OWN_MACHINE = new WeakMap<Parsed, OwnMachine>();
/** The local reading stays separate from the count named in the check. */
const READ_HERE = new WeakMap<Parsed, Gpu>();
/** A name is counted with a usual memory. Where this machine was read and has that very memory, nothing about it is assumed: the no is its own. */
function countedHere(places: Place[] | null, read: number | undefined): Place[] | null {
  if (read === undefined) return places;
  return places && places.map(p => {
    const { counted_with: by, ...fact } = p.fact ?? {};
    return by && Math.abs(read / by.memory_gb - 1) <= 0.1 ? { ...p, fact: fact as PlaceFact } : p;
  });
}
/** Free memory of the computer and free disk below the home folder, in whole GB: whether weights could wait there. Left out when not read. */
function roomHere(): Pick<OwnMachine, "host_gb" | "disk_gb"> {
  const gb = (bytes: number) => Math.floor(bytes / GB), host = gb(freeMemory());
  let disk = 0;
  try { disk = gb(homeFreeBytes()); } catch { /* not read */ }
  return { ...(host > 0 && { host_gb: host }), ...(disk > 0 && { disk_gb: disk }) };
}
export const ownMachineOf = (p: Parsed) => OWN_MACHINE.get(p);

function outputLines(limits: Catalog["outputs"]): string[] {
  if (limits === undefined) return [];
  if (limits === null) return ["  Output limits unconfirmed."];
  if (!limits.length) return ["  No output options listed."];
  return limits.flatMap(({ outputs, max_load, kinds }) => {
    const limit = (max_load === null ? "no separate load limit" : (max_load === 1 ? "" : "up to ") + requestLoad(max_load)) + (kinds ? ", for some models" : "");
    // The older word is said as the rules it stands for. A rule with a row of its own keeps that one alone.
    return rulesOf(outputs).filter(rule => rule === outputs || !limits.some(o => o.outputs === rule))
      .map(rule => `  ${rule === "identical" ? "Identical outputs" : answersName(rule)}: ${limit}`);
  });
}

/** The check of a model nobody named yet, for a person to fill in. It needs no target: without one the check says what is measured. */
const newCheck = (scope: Record<string, string | true | undefined> = {}, gpu = "KIND", count = "N"): Next =>
  nextStep(["check"], { name: "model", value: "ORG/NAME" }, { gpu, count, ...scope });

/**
 * The listed types that a run can start on today on a person's own GPUs, by RightNow's own word for today. The cards that it can work with
 * (own_cards) are many more, and are never read as open. An empty list says none. A missing list says nothing.
 */
function onOwnToday(c: Catalog): ReadonlySet<string> | null {
  const list = c.startsNow?.starts_today_gpus;
  return list && ownRoadHere() ? new Set(list.theirs) : null;
}
function listedType(c: Catalog, card: string): CatalogGpu | undefined {
  const hits = c.gpus.map(g => ({ g, parts: g.kind.split(/[_-]+/u).filter(Boolean) })).filter(h => matchesParts(h.parts, card.split(" ")));
  const most = Math.max(0, ...hits.map(h => h.parts.length)), best = hits.filter(h => h.parts.length === most);
  return best.length === 1 ? best[0]!.g : undefined;
}
/** With how many GPUs of a listed type a run on the person's own computer starts today. */
const typeStarts = (c: Catalog | null | undefined, kind: unknown): readonly number[] | undefined => c ? startsWith(c, card => typesOf(c).get(card) === kind) : undefined;
/** The listed type of each card, looked up once for a list: RightNow knows many of both. */
const TYPES = new WeakMap<Catalog, ReadonlyMap<string, string | undefined>>();
function typesOf(c: Catalog): ReadonlyMap<string, string | undefined> {
  let types = TYPES.get(c);
  if (!types) TYPES.set(c, types = new Map([...c.ownCards ?? []].map(card => [card, listedType(c, card)?.kind])));
  return types;
}
/**
 * What RightNow's list calls a GPU that somebody typed: the one type that is written alike, and for a run on a person's own computer
 * the type of the card that the list knows there by that whole name. Two that fit, or none: the name goes out as it was typed, and
 * RightNow's answer decides.
 */
function listName(c: Catalog, typed: string, theirs: boolean): string {
  const alike = writtenAlike(typed, c.gpus.map(g => g.kind));
  if (alike.length) return alike.length === 1 ? alike[0]! : typed;
  return (theirs && ownRoadHere() && c.ownCards && knownCardAs(typed, [...c.ownCards], c.gpus, name => listedType(c, cardWords(name)))) || typed;
}
/**
 * The boards of a typed GPU type that a run on the person's own computer starts on, as RightNow's list names them. Every one that starts, too.
 * No boards: the list names none for that type. Null: it knows no such type, or it holds nobody to a board.
 */
function boardsOf(c: Catalog | null | undefined, typed: string): { kind: string; boards: string[]; all: string[] } | null {
  if (!c?.ownBoards || c.anyOwnCard || !ownRoadHere()) return null;
  const kind = listName(c, typed, true), today = onOwnToday(c), types = typesOf(c);
  if (!c.gpus.some(g => g.kind === kind)) return null;
  const open = [...c.ownBoards].filter(([card]) => !today || today.has(types.get(card) ?? ""));
  return { kind, boards: open.filter(([card]) => types.get(card) === kind).map(([, name]) => name), all: open.map(([, name]) => name) };
}
/** The one GPU type that somebody typed for a run on their own GPU. */
function typedOwn(p: Parsed): string | null {
  const gpu = p.flags.get("gpu");
  return ownRoadHere() && (p.flags.has("own") || p.flags.has("personal")) && typeof gpu === "string" && !gpu.includes(",") && !isHere(gpu) ? gpu.split(":")[0]!.trim() : null;
}
/** The list that was read for the boards before a check asked anything, so that the check does not read it again. */
const BOARD_LIST = new WeakMap<Parsed, { list: Catalog; token: string; at: number }>(), BOARD_ASKED = new WeakSet<Parsed>();
const BOARD_HERE = new WeakSet<Parsed>();
const BOARD_LIST_MS = 5_000;
/** A preview asks nobody. A check asks for the list of this moment, since an older one may lack a board that starts by now. Nothing of what was typed stands in that question, and a list that did not come says nothing. */
async function boardList(p: Parsed, signal?: AbortSignal): Promise<Catalog | null> {
  if (p.flags.has("dry-run")) return listAtHand();
  BOARD_ASKED.add(p);
  try {
    const session = await current().catch((e: unknown) => { if (e instanceof CliError && e.code === "signed_out") return null; throw e; });
    if (!session) return seenList(Date.now(), A_MOMENT_MS)?.list ?? await lookList(apiBase(process.env), AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(BOARD_LIST_MS)])).then(list => list && rememberList(readCatalog(list)));
    if (isKitKey(session)) return null;
    const list = await readCatalogOf(session, signal, { retry: false, timeoutMs: BOARD_LIST_MS });
    BOARD_LIST.set(p, { list, token: session.creds.access_token, at: performance.now() });
    return list;
  } catch { return null; }
}
/** What a refusal hands on of a long list. The sentence names fewer. */
const BOARDS_TOLD = 24;
/**
 * A typed type, held against the GPU in this computer before anything is asked or sent. `stop`: this computer has another board of that type,
 * which rightnow connect would refuse only after the sign-in and the yes. `says`: it has a GPU of another type, so the check is for another
 * computer and goes on. `right`: the board is here. `bound`: the run is for this very computer. Null: nothing is known.
 */
async function boardHere(p: Parsed, signal?: AbortSignal, bound = false, command: "check" | "prepare" = "check"): Promise<{ stop?: CliError; says?: string; right?: true } | null> {
  const typed = typedOwn(p);
  if (typed === null) return null;
  // From a copy, since reading adds to it. A slip in the line is said first, in its own words.
  const asked: Parsed = { ...p, words: [...p.words], flags: new Map(p.flags) };
  const recorded = namesRecord(p.flags);
  if (!recorded) try { orderInput(asked, p.flags.has("dry-run") ? "preview" : "check").build(); } catch (e) { if (e instanceof CliError) return null; throw e; }
  // A preview asks nobody for a list. Where none is at hand that knows this type, nothing could be held against it, so no GPU is read either.
  if (p.flags.has("dry-run") && !boardsOf(listAtHand(), typed)) return null;
  const cards = cardsOf(await readGpus().then(read => read.gpu, () => null)).filter(card => plainCard(card.name) && card.name !== "unknown");
  signal?.throwIfAborted();
  const list = cards.length ? await boardList(p, signal) : null, of = boardsOf(list, typed);
  signal?.throwIfAborted();
  if (!list || !of) return null;
  // The type of a board is the one that the list gives it. Where two fit it alike, it is of both.
  const { kind, boards, all } = of, parts = kind.split(/[_-]+/u).filter(Boolean);
  const alike = cards.filter(card => { const words = cardWords(card.name), its = listedType(list, words); return its ? its.kind === kind : matchesParts(parts, words.split(" ")); });
  if (alike.some(card => listedCard(list.ownCards!, card.name, card.vendor))) return { right: true };
  if (!alike.length && !boards.length) return null;
  const here = [...new Set((alike.length ? alike : cards).map(card => plainCard(card.name)))].join(" and "), says = otherBoardSays(here, gpuName(kind), boards);
  if (!alike.length && !bound) return { says: [says, boardElsewhere(boards, recorded)].filter(Boolean).join(" ") };
  const count = Number(p.flags.get("count") ?? String(p.flags.get("gpu")).split(":")[1] ?? 1), open = list.gpus.find(g => g.kind === kind)?.open_counts, today = list.startsNow?.starts_today_gpus?.ours;
  // A personal run and a recorded call are never on RightNow's GPUs. For any other one all that the list says of them has to allow it.
  const ours = !recorded && !p.flags.has("personal") && !!(open || today) && (!open || open.includes(count)) && (!today || today.includes(kind));
  // The digests of a preview hold for its own request alone. A board that no list has takes no recording along, so the step is the check without it.
  // Each step is a preview, and a preview takes no numbers of theirs. A line without them would lose them unsaid, so there is none.
  const { between, own: _own, call: _call, "record-sha256": _sha, "record-kept": _kept, ...rest } = lineAgain(asked), whole = isModelId(asked.words[1] ?? "") && !COMPARISON_FLAGS.some(name => asked.flags.has(name)), step = (...more: [string, string | true][]) => checkLine(asked, [...Object.entries(rest), ...more], command === "check" ? { "dry-run": true } : {}, command);
  return { stop: new CliError("start_refused", says, "machine", otherBoardStep(boards, all, ours, recorded), { retry: false, data: { reason: "card_not_yet", gpu: kind, here, starts_on: (boards.length ? boards : all).slice(0, BOARDS_TOLD), sent: false },
    ...(whole && { next: [step(["gpu", "here"], ...(p.flags.has("own") ? [["own", true] as [string, true]] : []), ...(typeof between === "string" ? [["between", between] as [string, string]] : [])), ...(ours ? [step(["gpu", kind], ["count", String(count)])] : [])] }) }) };
}
/** For rightnow prepare, before its first question: it would lend this very computer. */
export async function holdsBoard(p: Parsed, signal?: AbortSignal): Promise<void> {
  const stop = (await boardHere(p, signal, true, "prepare"))?.stop;
  if (stop) throw stop;
}
/** Around a check of a typed type for their own GPU. Before it: the board in this computer, where it is another one. Beside an answer that can start there: which boards do. */
const namesBoard = (run: Command["run"]): Command["run"] => async (p, io) => {
  const typed = typedOwn(p);
  if (typed === null) return run(p, io);
  const at = await boardHere(p, io.signal, !!io.agentOrder);
  if (!p.flags.has("made-from") && (at?.stop || at?.says)) {
    const given = p.words[1]?.trim() ?? "", model = modelOfLink(given, true)?.model ?? given;
    if (singleName(model)) throw nameNeeded(model);
  }
  if (at?.stop) throw at.stop;
  if (at?.right) BOARD_HERE.add(p);
  if (at?.says && !io.json) io.err(fitHint(at.says, 78));
  const r = await run(p, io), data = r.data as Record<string, unknown> | null, session = CHECKED_BY.get(p);
  if (!data) return r;
  const list = (session && PLACE_LIST.get(session)) ?? seenList()?.list, boards = at?.right || !openOnTheirs(readPlaces(data.places)) ? [] : boardsOf(list, typed)?.boards ?? [];
  const says = at?.says ? io.json ? at.says : "" : boards.length ? boardsSay(boards) : "";
  if (!says) return r;
  // What the list calls the GPU that they typed comes first, as besideName would put it.
  const named = data.gpu_says === undefined ? NAME_SAYS.get(p) : undefined;
  return { ...r, data: { ...data, gpu_says: [named ?? data.gpu_says, says].filter(Boolean).join(" "), ...(typeof data.next_step === "string" && { next_step: `${says} Tell the person. ${data.next_step}` }) }, text: [named, fitHint(says, 78), r.text].filter(Boolean).join("\n") };
};
interface Asks { ask: ReturnType<typeof oneJobAsk>; body: Record<string, unknown>; again: OrderFlags }
/** The very same question with other names for its GPUs, and for the ones that a measurement was made on. Nothing is read anew, and every member keeps its place, so the digest is that of the line which carries these names. */
function renamed({ ask, body, again }: Asks, to: (g: Candidate) => Candidate): Asks {
  const candidates = ask.candidates.map(to), yours = ask.yoursToday && { ...ask.yoursToday, ...to(ask.yoursToday as unknown as Candidate) };
  const next = { ...ask, candidates, yoursToday: yours, todayGpu: ask.todayGpu && to(ask.todayGpu) }, flags = askFlags(next, again["yours-today"]);
  return { ask: next, body: { ...body, ...("gpu_kind" in body && candidates[0]), ...("candidates" in body && { candidates }), ...("yours_today" in body && { yours_today: yours }) },
    again: { ...again, gpu: flags.gpu, count: flags.count, "today-gpu": flags["today-gpu"] } };
}
/** What a person hears where the name that went out is another one than theirs. It stands above the answer (saysTheLink). */
const NAME_SAYS = new WeakMap<Parsed, string>();
/** Only a whole, unique match can replace a long label. Otherwise candidatesOf gives the usual refusal. */
async function nameLongGpu(p: Parsed, long: NonNullable<ReturnType<typeof longGpuChoices>>, signal?: AbortSignal): Promise<void> {
  // A local preview never asks for a list. A signed-in lookup sends no part of the request.
  const list = listAtHand() ?? (p.flags.has("dry-run") ? null : await current().then(s =>
    isKitKey(s) ? null : readCatalogOf(s, signal, { retry: false, timeoutMs: 5_000 })).catch(() => null));
  signal?.throwIfAborted();
  if (!list) return;
  const kinds = list.gpus.map(g => g.kind), names = new Map<string, string>();
  for (const name of long.names) {
    const matches = writtenAlike(name, kinds);
    if (matches.length !== 1 || !GPU_KIND.test(matches[0]!)) return;
    names.set(name, matches[0]!);
  }
  p.flags.set("gpu", long.parts.map(part => part.replace(/^[^:]+/, name => names.get(name) ?? name)).join(","));
  NAME_SAYS.set(p, [...names].map(([name, kind]) => `${gpuName(name)} is ${kind} in RightNow's list.`).join(" "));
}
/** The question by the names of RightNow's list, where one is at hand right before it goes. Null: every name stands. */
function asListed(p: Parsed, list: Catalog | null | undefined, asks: Asks, theirs: boolean): Asks | null {
  if (!list) return null;
  const typed = [...new Set([...asks.ask.candidates, ...(asks.ask.todayGpu ? [asks.ask.todayGpu] : [])].map(g => g.gpu_kind))], names = new Map(typed.map(kind => [kind, listName(list, kind, theirs)]));
  const other = typed.filter(kind => names.get(kind) !== kind), kinds = new Set(asks.ask.candidates.map(g => names.get(g.gpu_kind)));
  // One type under two names is one question twice: RightNow says what it makes of that.
  if (!other.length || kinds.size < asks.ask.candidates.length) return null;
  NAME_SAYS.set(p, [NAME_SAYS.get(p), ...other.map(kind => `${gpuName(kind)} is ${names.get(kind)} in RightNow's list.`)].filter(Boolean).join(" "));
  const next = renamed(asks, g => ({ gpu_kind: names.get(g.gpu_kind) ?? g.gpu_kind, gpu_count: g.gpu_count }));
  // Whoever reads the line again, for another question about it, reads the names that went out.
  p.flags.set("gpu", next.ask.candidates.map(g => (p.flags.has("count") ? g.gpu_kind : `${g.gpu_kind}:${g.gpu_count}`)).join(","));
  if (next.ask.todayGpu) p.flags.set("today-gpu", `${next.ask.todayGpu.gpu_kind}:${next.ask.todayGpu.gpu_count}`);
  return next;
}
/** The same for this computer's own GPU, after the yes to a preview that had no list: it goes by the name and with the number that a check of this computer has. */
function asListedHere(p: Parsed, list: Catalog | null | undefined, asks: Asks): Asks | null {
  const here = NAMED_HERE.get(p);
  if (!here) return null;
  if (here.settled) {
    if (SOME_HERE.has(p) && !list?.lendOne) SOME_HERE.delete(p);
    return null;
  }
  const by = list ? settledBy(list, p, here) : null;
  if (!by) {
    // Its own name makes no kind, so nothing but the whole card can be asked about. That is more than the yes was given to.
    if (!GPU_KIND.test(asks.ask.candidates[0]!.gpu_kind)) throw new CliError("usage", `${list ? "RightNow's list holds no GPU" : "RightNow's list could not be read, to look for a GPU"} named ${gpuName(here.label)}.`, "usage",
      RECORD.folder(asks.body) ? `Nothing was sent. Run rightnow catalog and ask the person which GPU is theirs. If it is listed, preview the folder with --gpu KIND --count N ${bool(p, "personal") ? "--personal" : "--own"}. Show the new list and ask again.`
        : `The model was not sent. rightnow check with --gpu here and without --body-sha256 describes the card itself. Before that tell the person: "${HERE_SENDS}" Wait for a yes.`,
      { data: { sent: false, gpu: here.label }, ...(RECORD.folder(asks.body) && { next: [CATALOG_NEXT()] }) });
    return null;
  }
  if (by.some) SOME_HERE.set(p, by.some);
  READ_HERE.set(p, here.gpu);
  p.flags.set("gpu", by.kind);
  p.flags.set("count", String(by.count));
  const says = [...(by.kind === here.label ? [] : [`${gpuName(here.label)} is ${by.kind} in RightNow's list.`]), ...(by.some?.asked?.says ?? [])];
  if (says.length) NAME_SAYS.set(p, says.join(" "));
  return renamed(asks, () => ({ gpu_kind: by.kind, gpu_count: by.count }));
}
/** Use the whole name wherever the driver supplied one, even when a listed type covers several cards. */
const ownStarts = (p: Parsed, c: Catalog | undefined, kind: string | null): readonly number[] | undefined => { const gpu = READ_HERE.get(p); return gpu ? startsWith(c, sameCard(gpu.name, gpu.vendor)) : typeStarts(c, kind); };
/**
 * Whether the finished kit of this very GPU has its last start on the person's own (core/last-start.ts). `gpu`: the one that was read here, held
 * against the list as the question of the lend holds it, so that both read the same row. Else the type that was typed: each card that the list
 * has of it, or the card of that whole name, has to say so. Cards of one type that differ in it, and a list without the word, say nothing.
 * `said`: RightNow's word for exactly that GPU, which stands before all of these.
 */
function lastStartOf(c: Catalog | null | undefined, spot: Spot, kind: string | null, gpu?: Gpu, said?: KitLastStart | "ours"): KitLastStart | undefined {
  if (spot.runs_on !== "theirs") return undefined;
  if (said) return kitLastStart(said);
  if (!c) return undefined;
  const rows = c.ownLast ?? [];
  const says = (is: (card: string) => boolean): KitLastStart | undefined => {
    const matches = rows.filter(row => is(row.card)), last = agreedRow(matches)?.last;
    return matches.every(row => row.last === last) ? last : undefined;
  };
  // A GPU that no list names is one that RightNow doesn't rent. Where any may start, its kit has that start there too.
  const unrented = !!c.anyOwnCard && !c.gpus.some(g => g.kind === kind);
  if (gpu) {
    const listed = !!c.ownCards && listedCard(c.ownCards, gpu.name, gpu.vendor);
    // On a computer that RightNow rents none like, each GPU that may start has it there, whatever its row says and whether a list names it or not.
    if (c.firstHere && (listed || c.anyOwnCard) || byItsDriver(c, gpu)) return "theirs";
    return says(sameCard(gpu.name, gpu.vendor)) ?? (unrented && !listed ? "theirs" : undefined);
  }
  if (kind === null) return undefined;
  const all = [...new Set(rows.map(row => row.card))], types = typesOf(c), typed = all.filter(card => types.get(card) === kind);
  const cards = typed.length ? typed : all.filter(card => types.get(card) === undefined && writtenAlike(deviceLabel(kind), [deviceLabel(card)]).length === 1);
  const known = [...c.ownCards ?? []].some(card => types.get(card) === kind || writtenAlike(deviceLabel(kind), [deviceLabel(card)]).length === 1);
  if (!cards.length) return unrented && !known ? "theirs" : undefined;
  const last = cards.map(card => says(own => own === card));
  return last.every(word => word === last[0]) ? last[0] : undefined;
}
/** The same for a command that may have read the GPU here itself. */
export const lastStartFor = (p: Parsed, c: Catalog | null | undefined, spot: Spot, kind: string): KitLastStart | undefined => lastStartOf(c, spot, kind, READ_HERE.get(p));
/** Asked about one setup that starts on no such computer, a smaller number of its GPUs that does. */
const fewerOf = (asked: readonly Candidate[], starts: readonly number[] | undefined): number | undefined => {
  const count = asked.length === 1 ? asked[0]!.gpu_count : null;
  return count === null || starts?.includes(count) ? undefined : starts?.filter(n => n < count).at(-1);
};
/** What to add to the line that lends a computer, where a run starts on so many GPUs and that computer may have more. */
const lendFewer = (count: number | null, starts: readonly number[] | undefined, open: boolean): string => count === null || !starts?.includes(count) ? ""
  : ownCountWords(starts, { count, lendOne: open && lendsOne() });

/** Where a person or their agent reads what can start, when the catalog gave no list to nobody's sign-in. */
const PAGE_INSTEAD = { public_page: PRICING_TEXT, without_sign_in: `Read ${PRICING_TEXT}: a short text with the GPU types, the number of each and the load that a run takes today, and what a run costs at the most. Where it does not name the goals that a run can aim for, tell the person that you do not know them, and never that a run cannot aim for one: only RightNow's list says which there are.` };
/** No list, because nobody reached RightNow, or it failed or asked to wait. The answer's code is that one: a sign-in would mend none of them. The page still answers the question, and is named once, after what the stop itself needs. */
function noListCame(why: CliError, signedOut: CliError): CliError {
  const page = `What can start today: ${PRICING_TEXT}`, own = (why as CliError & { person?: string }).person ?? why.hint;
  return Object.assign(new CliError(why.code, why.message, why.exit, [why.hint, page].filter(Boolean).join(" "),
    { ...(why.retry === false && { retry: false as const }), data: { ...signedOut.data, ...why.data, public_page: PRICING_TEXT } }),
    { ...(why.title !== undefined && { title: why.title }), person: [own, page].filter(Boolean).join("\n") });
}

/** The first check a catalog leads to: a type and a count that can be ordered today, where the list says which. Only when it is consistent with the stated choices. */
function catalogFirst(c: Catalog): Next | null {
  if (c.outputs !== undefined && !c.outputs?.some(o => o.outputs === "identical")) return null;
  const open = c.gpus.find(g => g.open_counts?.length), own = onOwnToday(c), theirs = open ? undefined : c.gpus.find(g => own?.has(g.kind));
  const gpu = open ?? theirs ?? (c.gpus.some(g => g.open_counts) ? undefined : c.gpus[0]);
  return gpu ? newCheck({ own: theirs && true }, gpu.kind, String((open?.open_counts ?? gpu.counts)[0])) : null;
}

/** The first of them by name and the number of the others: a sentence that names every GPU type is read by nobody. The rows hold each one. */
const firstFew = (names: readonly string[], most = 8): string => names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", ");
/** What starts now, first and in few words, each place by itself. The rows name every type that a run can be asked about, and a reader takes such a row for an offer. The list knows no full shop: whether there is room, the check says. */
function startsToday(c: Catalog, whose: "their" | "your" = "their", most = 8): string | null {
  const model = whose === "your" ? "your model" : "the model";
  const told = c.gpus.filter(g => g.open_counts), open = told.filter(g => g.open_counts!.length > 0), kinds = onOwnToday(c), own = c.gpus.filter(g => kinds?.has(g.kind));
  // With how many of them in one computer, where RightNow says it of the type.
  const withN = (g: CatalogGpu) => { const n = typeStarts(c, g.kind); return g.name + (n ? ` with ${startsOn(n)} in one computer` : ""); };
  const theirs = own.length ? `On ${whose} own GPUs a run can start today on: ${firstFew(own.map(withN), most)}. The check of ${model} says whether ${whose === "your" ? "it" : "that model"} can start now.`
    : kinds && c.gpus.length ? `On ${whose} own GPUs, none of these types can start a run yet.` : "";
  const unsaid = unsaidToday(c, model, most);
  if (!told.length) return [theirs || (c.startsNow?.starts_today_gpus && c.gpus.length && !unsaid ? `For ${whose} own GPUs the check of ${model} says it.` : ""), unsaid].filter(Boolean).join(" ") || null;
  const step = own.length || !kinds && !open.length ? "On the computer with the GPUs, run rightnow check ORG/NAME --gpu here."
    : open.length ? "Check the model with one of these: rightnow check ORG/NAME --gpu KIND --count N."
    : "For another GPU, run rightnow check ORG/NAME --gpu here on the computer that has it.";
  return `${theirs && `${theirs} `}${open.length ? `On GPUs that RightNow rents a run starts today on: ${firstFew(open.map(g => `${g.name} with ${countWords(g.open_counts!)}`), most)}.` : "No run starts today on GPUs that RightNow rents."} ${step}${unsaid && ` ${unsaid}`}${theirs ? "" : ` For ${whose} own GPUs the check of ${model} says it.`}`;
}
/** The types of which RightNow's list says nothing for today. The check says it, so that is said here first: a row alone reads as an offer. */
function unsaidToday(c: Catalog, model: string, most = 8): string {
  const own = onOwnToday(c), unsaid = c.gpus.filter(g => !g.open_counts && !own?.has(g.kind));
  // More of them than a person reads are no names but a number.
  return !unsaid.length ? "" : `This list does not say what starts today${unsaid.length === c.gpus.length ? "" : unsaid.length > most ? ` on ${unsaid.length} of these GPU types` : ` on ${unsaid.map(g => g.name).join(", ")}`}. The check of ${model} says it.`;
}

/** The list for one type as somebody typed it. Two that are written alike both stand there, and none says that RightNow's list has no such type. */
function catalogOf(c: Catalog, typed: string): Catalog {
  const alike = writtenAlike(typed, c.gpus.map(g => g.kind)), kinds = alike.length ? alike : [listName(c, typed, true)];
  const one = { ...c, gpus: c.gpus.filter(g => kinds.includes(g.kind)) };
  // Which card is which type is decided against the whole list: with its siblings gone, another card could pass for this one.
  TYPES.set(one, typesOf(c));
  return one;
}
/** The most bytes that the data of the first answer takes. The envelope comes on top. */
const FIRST_LIST_MOST = 5_600;
/**
 * The list as an agent gets it first. Its host cuts a long output in the middle, and then nobody can say whether a type is open.
 * A list that fits stays whole. A longer one keeps every member and every type that a run starts on today, and says how many
 * other types it leaves out. RightNow lists hundreds, and most of them start nothing.
 */
function firstList<T extends { today?: string; gpus: object[] }>(c: Catalog, whole: T): object {
  const size = (v: object): number => Buffer.byteLength(JSON.stringify(v));
  if (size(whole) <= FIRST_LIST_MOST) return whole;
  const own = onOwnToday(c), opens = (g: CatalogGpu): boolean => Boolean(g.open_counts?.length || own?.has(g.kind));
  const rows = c.gpus.map((g, i) => ({ open: opens(g), row: whole.gpus[i]! })), open = rows.filter(r => r.open);
  const today = [40, 8, 1].map(most => startsToday(c, "their", most)).find(said => said === null || Buffer.byteLength(said) <= 1_500) ?? whole.today;
  const { today: _today, gpus: _gpus, ...rest } = whole;
  const gpus: object[] = [], first = { ...(today && { today }), ...rest, gpus, gpu_count: rows.length, gpus_left_out: rows.length,
    more: { gpu: ownLine("catalog", "--gpu", "KIND", "--json"), all: ownLine("catalog", "--all", "--json") } };
  let left = FIRST_LIST_MOST - size(first);
  for (const { row } of [...open, ...rows.filter(r => !r.open).slice(0, Math.max(0, MANY_ROWS - open.length))]) {
    left -= size(row) + 1;
    if (left < 0) break;
    gpus.push(row);
  }
  first.gpus_left_out = rows.length - gpus.length;
  return first;
}
const MANY_ROWS = 12;
function catalogText(c: Catalog, io: Io, all = false): string {
  const first = catalogFirst(c), own = onOwnToday(c), unsaid = unsaidToday(c, "your model"), starts = (g: CatalogGpu) => Number(Boolean(g.open_counts?.length || own?.has(g.kind))), rows = [...c.gpus].sort((a, b) => starts(b) - starts(a));
  const today = (g: CatalogGpu) => {
    const rented = g.open_counts ? `RightNow's GPUs: ${countWords(g.open_counts) || "none"}` : "";
    if (!own) return rented ? `. Today on ${rented}` : "";
    const there = rented ? `. On ${rented}` : "";
    if (!own.has(g.kind)) return ". On your own GPUs: not yet" + (there || ".");
    const counts = typeStarts(c, g.kind);
    return `. Today on your own GPUs: yes${counts ? `, with ${startsOn(counts)} in one computer` : ""}${there}`;
  };
  // A person at a terminal reads first what an agent reads in data.today: a row says "yes" of a card, and not for which model.
  const says = !io.json && io.tty?.out ? startsToday(c, "your") : null;
  // They read what starts. Hundreds of rows with "none" behind it would push that out of sight, so they stand behind one line.
  const shown = says && !all && rows.length > MANY_ROWS ? rows.filter(starts) : rows, rest = rows.length - shown.length;
  return [
    ...(says ? [fitHint(says, Math.min(80, terminalWidth(io.tty?.outColumns))), ""] : []),
    "The GPU types and counts a run can be asked on:",
    // One GPU type a line: its name, the flag that names it, and how many of it one run takes. What can be ordered today comes first.
    ...(c.gpus.length ? ["  GPUs:", ...shown.map((g) => `    ${g.name} (--gpu ${g.kind}): ${countWords(g.counts)} ${Math.max(...g.counts) === 1 ? "GPU" : "GPUs together"}${today(g)}`), ...(rest ? [`    ${rest} ${shown.length ? "more types" : "types"} in the whole list: ${ownLine("catalog", "--all")}`] : [])] : ["  GPUs: none listed"]),
    ...(unsaid && !says ? [`  ${unsaid}`] : []),
    ...(!says && rows.some(g => own?.has(g.kind)) ? ["  On your own GPUs the check of your model says whether it can start."] : []),
    `  preferences: ${c.preferences.length ? c.preferences.join(", ") : "none listed"}`,
    ...outputLines(c.outputs),
    ...(c.focus ? ["  What a run can aim for (--focus), the most important first:", ...c.focus.map(g => `    ${g.goal}: ${g.says}${g.unit ? `, a number in ${g.unit}` : ""}`)] : []),
    ...sizesLinesOf(c),
    ...(c.sharedCard ? ["  Other programs on the same card: --shared-card yes, or unknown."] : []),
    ...(c.halfPrecision ? ["  How your program loads the model: --half-precision yes, no or unknown."] : []),
    ...(first ? ["Use your Hugging Face model ID for ORG/NAME.",
      "Have a speed to reach? Add --target-ms MS --at-load LOAD.",
      ...(c.noTokenTarget ? ["This target is for a model that writes text."] : []),
      ...(first.arguments.own ? [OWN_OR_PERSONAL] : []),
      `Next: ${shellLine(first, io)}`] : []),
  ].join("\n");
}

// ---- the order form's fields, as `optimize` sends them and `check` asks about them. Every field is checked here, so a
// typo never reaches RightNow, and only these fields are sent.
const WORKSPACE_PARAM: Command["params"][number] = {
  name: "workspace",
  type: "string",
  description: "Require the slug from rightnow whoami --json (data.workspace.slug). A mismatch blocks submission (other_workspace, exit 4).",
};

/** A sign-in's own answer, or its refusal: one that names no workspace at all was not read, and says of nobody who is signed in. */
function meOf(answer: unknown): Record<string, unknown> {
  const body = obj(answer), ws = obj(body.workspace);
  if (!checkedWorkspaceId(ws.id) && !s(ws.name, 120) && !slugOf(body)) throw new CliError("server", "RightNow answered, but which workspace is signed in could not be read.", "network", "The sign-in on this computer stays as it is. Wait a minute, then run the same command again.");
  return body;
}

/** The slug RightNow names for this sign-in's workspace (GET /me), or null when it does not say. */
function slugOf(body: Record<string, unknown> | null | undefined): string | null {
  const ws = obj(body?.workspace);
  return typeof ws.slug === "string" && SLUG.test(ws.slug) ? ws.slug : null;
}

/** Both facts must come from this token's own /me. The profile is an
 * assertion, never a source for a missing workspace, role or grant. */
function checkProfileIdentity(body: Record<string, unknown>, issued?: string): void {
  const profile = activeProfile();
  if (!profile) return;
  const id = checkedWorkspaceId(obj(body?.workspace).id);
  const slug = slugOf(body);
  if (!id || !slug) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth", ERRORS.workspace_unverified.next);
  if (slug !== profile.workspace || id !== profile.workspaceId || (issued !== undefined && issued !== id)) {
    throw new CliError("other_workspace", "The workspace does not match the selected profile.", "auth", ERRORS.other_workspace.next);
  }
}

/**
 * The workspace pin: before a call that orders (or right after a sign-in), this sign-in's workspace must be the one
 * --workspace names. A sign-in elsewhere is refused (other_workspace), and so is one RightNow does not name
 * (workspace_unverified): the call is never sent on a guess.
 */
async function checkPin(session: Session, pin: string | null, expectedId?: string, signal?: AbortSignal): Promise<string | undefined> {
  if (pin === null && expectedId === undefined) return checkedWorkspaceId(session.creds.workspace.id);
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", ...(signal && { signal }) });
  checkProfileIdentity(r.body);
  pinHolds(slugOf(r.body), pin);
  return matchWorkspaceId(r.body, session, expectedId);
}

/** A workspace somebody typed that is not this sign-in's own: nothing changed, so the message names the one signed in here. */
const notYourWorkspace = (signedIn: string, stopped: string): CliError =>
  new CliError("other_workspace", `That is not your workspace: this sign-in is for ${signedIn}. ${stopped}`, "auth", ERRORS.other_workspace.next);

function matchWorkspaceId(body: Record<string, unknown> | null | undefined, session: Session, expectedId?: string): string | undefined {
  const id = checkedWorkspaceId(obj(body?.workspace).id), saved = session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id);
  if (expectedId !== undefined && !id) throw new CliError("workspace_unverified", "Workspace ID unavailable. The command did not continue.", "auth", ERRORS.workspace_unverified.next);
  if (expectedId !== undefined && id !== expectedId && (!saved || saved === id)) throw notYourWorkspace(slugOf(body) ?? id!, "The command did not continue.");
  if (expectedId !== undefined && id !== expectedId) throw new CliError("other_workspace", "The workspace ID changed. The command did not continue.", "auth", ERRORS.other_workspace.next);
  return id;
}

/** The pin against the slug RightNow named for this sign-in (checkPin's refusals). */
export function pinHolds(slug: string | null, pin: string | null): void {
  if (pin === null) return;
  if (slug === null) throw new CliError("workspace_unverified", "RightNow did not say which workspace this sign-in is in, so nothing was sent.", "auth", ERRORS.workspace_unverified.next);
  if (slug !== pin) throw new CliError("other_workspace", `This machine is signed in to another workspace, not ${pin}. Nothing was sent.`, "auth", ERRORS.other_workspace.next);
}

/** What a stop or a withdraw is, in its refusal's words. */
const END_WORDS = {
  stop: { needs: "Stopping a run needs a sign-in authorized for it.", page: "Stop it on the run's page" },
  withdraw: { needs: "Withdrawing a run needs a sign-in authorized for it.", page: "Withdraw it on the run's page" },
} as const;

/**
 * Before a stop or a withdraw, and before the question a terminal asks: the pin, and the ordering scope held now. RightNow
 * lets a sign-in made with --request ask for one order, then reads it as a plain sign-in, so the sign-in that asked can
 * neither stop nor withdraw that order (S3). Such a call gets its refusal here, for its caller to give once the run can be
 * ended at all, with nothing asked or sent: the run's page does it, or one new sign-in that may order, in this same
 * workspace. login --request starts that sign-in because this one does not hold the scope, so the advice never comes
 * round again.
 */
async function endScope(session: Session, pin: string | null, id: string, act: keyof typeof END_WORDS, expectedId?: string): Promise<{ keyWorkspace: string; read: RunScope; refused: CliError | null }> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
  const slug = slugOf(r.body);
  pinHolds(slug, pin);
  // The workspace's id, as RightNow names it (RIGHTNOW_TOKEN holds none of its own), for a withdraw's key.
  const named = obj(r.body?.workspace).id;
  const checked = matchWorkspaceId(r.body, session, expectedId);
  // Preserve the existing withdrawal key. Only a checked /me ID belongs on a recovery command.
  const keyWorkspace = typeof named === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(named) ? named : session.creds.workspace.id;
  const place = { keyWorkspace, read: { "workspace-id": checked, workspace: slug ?? undefined } };
  if (scopesOf(r.body?.scope).includes(REQUEST_SCOPE)) return { ...place, refused: null };
  const w = END_WORDS[act];
  if (session.fixed) {
    return { ...place, refused: new CliError("insufficient_scope", w.needs, "auth",
      `Nothing was sent. Leave RIGHTNOW_TOKEN unchanged. Check the workspace and run ID on the page before deciding.\n${runPage(id)}`) };
  }
  const login = nextStep(["login"], null, { request: true, workspace: pin ?? slug ?? undefined });
  const line = nextLine(login, true);
  return { ...place, refused: Object.assign(new CliError("insufficient_scope", w.needs, "auth",
    `Nothing was sent. ${w.page}: ${runPage(id)}. Or ask the person, then run ${line} and show them its human block: the workspace owner authorizes it once. Then run the same command again.`,
    { human: signIn(true, pin ?? slug ?? undefined), next: [login] }),
  { person: `${w.page}: ${runPage(id)}\nOr sign in for it: ${nextLine(login)}` }) };
}

/**
 * A stop or a withdraw RightNow refused for its scope after /me said this sign-in holds it: another sign-in would read
 * the same, so the run's page is the one way left, and no sign-in is advised (nothing comes round again).
 */
function endRefused(e: unknown, id: string, act: keyof typeof END_WORDS, scope: RunScope): unknown {
  if (e instanceof CliError && mayHaveReached(e, `/optimizations/${id}/${act}`)) return endUnknown(id, act, scope, e.data);
  if (act === "withdraw" && e instanceof CliError && (e.code === "idempotency_key_reused" || e.code === "request_not_open")) return endStatus(id, act, scope, e);
  if (e instanceof CliError) {
    const advice = actionAdvice(e);
    if (advice || e.code === "rate_limited" || e.code === "server" || e.code === "network") {
      const wait = e.data?.retry_after_s;
      const note = typeof wait === "number" ? `Wait ${wait} s. ` : "";
      const read = scope["workspace-id"] ? nextStep(["run"], { name: "id", value: id }, scope) : undefined;
      const check = read ? nextLine(read, true) : runPage(id);
      return new CliError(e.code, e.message, e.exit, note + (advice ? advice + " " : "") +
        "Confirm the original workspace and check the run before deciding what to do.\n" + check,
        { next: read ? [read] : undefined, data: e.data, retry: false });
    }
  }
  if (!(e instanceof CliError) || e.code !== "insufficient_scope") return e;
  const w = END_WORDS[act];
  return Object.assign(new CliError("insufficient_scope", w.needs, "auth", `Nothing changed. ${w.page}: ${runPage(id)}. Tell the person.`),
    { person: `${w.page}: ${runPage(id)}` });
}

/**
 * A stop or a withdraw that may have reached RightNow with no answer back whole (client.ts mayHaveReached: its answer was
 * cut off or never came, came from something on the way, or was not the run): RightNow may have ended the run, so the
 * same act again could read as a refusal of what it already did. The run read says which, so it comes first, and
 * retry_safe is false. Like every refusal of a stop or a withdraw it names no line that ends a run: the run's page,
 * where the person ends it if it did not end. The cause the call named, when it named one, stays in error.data.
 */
function endUnknown(id: string, act: keyof typeof END_WORDS, scope: RunScope, data?: Record<string, unknown>): CliError {
  const message = `The ${act} may have reached RightNow, but its answer did not come back whole.`;
  return endStatus(id, act, scope, { code: "answer_lost", message, exit: "network", data });
}

function endStatus(id: string, act: keyof typeof END_WORDS, scope: RunScope, error: Pick<CliError, "code" | "message" | "exit" | "data">): CliError {
  const { code, message, exit, data } = error;
  if (!scope["workspace-id"]) {
    const hint = `Confirm the original workspace and check run ${id} on its page: ${runPage(id)}`;
    return Object.assign(new CliError(code, message, exit, hint, { data }), { person: hint });
  }
  const read = nextStep(["run"], { name: "id", value: id }, scope);
  if (code === "request_not_open") return new CliError(code, message, exit, `See where it stands: ${nextLine(read)}`, { next: [read], data });
  const page = act === "stop" ? `If it still runs, stop it on its page: ${runPage(id)}` : `If it is not paid yet, withdraw it on its page: ${runPage(id)}`;
  return Object.assign(
    new CliError(code, message, exit, `Read the run first: ${nextLine(read, true)}\n${page}`, { next: [read], ...(data ? { data } : {}) }),
    { person: `See where it stands first: ${nextLine(read)}\n${page}` },
  );
}

/** A failed run alone does not confirm a withdrawal. Older replies may omit the run ID. */
function endAnswer(id: string, body: unknown, scope: RunScope): RunData {
  const b = obj(body);
  if (Object.hasOwn(b, "id") && b.id !== id) throw endUnknown(id, "withdraw", scope);
  // Validate the actual reply before the display hides stale payment steps on ended runs.
  if (b.waiting_on != null && b.waiting_on !== "none") throw endUnknown(id, "withdraw", scope);
  const run = runFrom(id, b);
  if (run.state !== "failed" || run.step?.code !== "ended" || !run.withdrawn_reason || run.withdrawn_reason === "unknown" ||
      (b.order_state != null && b.order_state !== "withdrawn") ||
      run.declined_reason !== null || run.buyer_stopped || run.run_cancelled || run.kit_not_taken) {
    throw endUnknown(id, "withdraw", scope);
  }
  return run;
}

/** Bind the validated console address independently of the API workspace ID. */
function startAddressHash(address: string): string {
  return createHash("sha256").update(address).digest("hex");
}

/** Local change detection only. The digest grants no permission or proof of a Start press. */
function checkedAsk(api: string, id: string, slug: string | undefined, body: Record<string, unknown>, wait: boolean, start?: string, attempt?: string, startOnly = false, spot: Spot = OURS, prepared?: string, checkedHere = false): string {
  // Preserve the exact digest format of existing commands when no return was registered, of every run on our GPUs, and where nothing goes along with it.
  const operation = [...(startOnly ? ["start-only", ...(prepared ? [prepared] : [])] : attempt ? [attempt] : []), ...(spot.runs_on === "theirs" ? [spot.runs_on, spot.kind, ...(spot.between === undefined ? [] : [spot.between])] : [])];
  // The generated line names a type even after --gpu here. Keep that distinction local, with no machine details.
  if (checkedHere) operation.push("here");
  return createHash("sha256").update(JSON.stringify([api, id, slug, RECORD.asWritten(body), wait, start, ...operation])).digest("hex");
}

type OrderFlags = Awaited<ReturnType<typeof orderAsk>>["again"];

/** Use only the checked slug or the original API ID, never an ID from a browser link. */
function orderWorkspace(flags: OrderFlags): string {
  return flags.workspace ? "Workspace: " + flags.workspace
    : flags["workspace-id"] ? "API workspace ID: " + flags["workspace-id"] : "Workspace unconfirmed.";
}

/** Never read /me to produce a suggestion. A token alone has no saved workspace ID. */
function continueOrder(session: Session, model: string, body: Record<string, unknown>, flags: OrderFlags, wait: boolean, address?: string | null, attempt?: string, startOnly = false, prepared?: string, checkedHere = false): Next {
  const id = flags["workspace-id"];
  if (!id) return nextStep(["whoami"], null);
  const start = address ? startAddressHash(address) : undefined;
  return nextStep(["optimize"], { name: "model", value: RECORD.folder(body) ?? model }, { ...flags,
    // The digest covers the line as it is printed, and that names the workspace by its ID alone (nextStep).
    "check-sha256": checkedAsk(session.base, id, undefined, body, wait, start, attempt, startOnly, spotOf(flags), prepared, checkedHere),
    "start-only": startOnly || undefined, prepared: startOnly ? prepared : undefined,
    "start-sha256": start, "start-attempt": attempt, wait: wait || undefined });
}

const startLeaves = (body: Record<string, unknown>) => ({ engine: body.engine != null || body.engine_version != null, goal: body.preference !== undefined && body.preference !== "speed_per_user" });
/** The day on which the next line was last held against RightNow's own Start. Whoever reads it again there moves the day. */
const START_READ = "2026-12-23";
/** The same before a check, where only this version can say it. A day stands beside it, so it stays true when Start takes more. */
function startTakesNot(body: Record<string, unknown>, load: number | undefined): string | null {
  const { engine, goal } = startLeaves(body);
  const no = [(goal || body.focus) && "no other goal than speed for each user", engine && "no engine of your choice", (load ?? 1) > 1 && "no more than one request at a time for identical answers"].filter(Boolean);
  return no.length ? `On ${START_READ} Start took ${no.join(",\n").replace(/,\n([^\n]*)$/, "\nand $1")}.` : null;
}
/** What Start takes nowhere today, in the dashboard neither, and the settings that the check without it leaves out. Null when nothing of the kind was asked. */
function startLeavesOut(body: Record<string, unknown>): { said: string; without: Record<string, undefined> } | null {
  const { engine, goal } = startLeaves(body);
  if (!engine && !goal) return null;
  const said = engine && goal ? "Start takes no engine of your choice and no other goal than speed for each user today. RightNow picks the engine, and the run's page names it."
    : engine ? NO_OWN_ENGINE : "Start takes no other goal than speed for each user today.";
  return { said, without: { ...(engine && { engine: undefined, "engine-version": undefined }), ...(goal && { preference: undefined }) } };
}

/** The one thing that kept a Start page out of this check, for a person and an agent to read. Fixed words only. */
function startGap(c: { at_most_cents?: number }, read: CheckData, elsewhere: boolean): string {
  if (elsewhere) return "this version of rightnow has no page for your own GPUs";
  if (!read.start_url) return "RightNow named none for this workspace";
  if (c.at_most_cents === undefined) return "the price is not available yet";
  return read.model_public === true ? "the answer differs from what was asked" : "RightNow did not say that the model is public";
}

/** What the person wished for beside the setup, as the Start page reads it: the goals, then the sizes of their requests. */
const wishedLink = (link: string, body: Readonly<Record<string, unknown>>): string => RECORD.link(withSizes(withFocus(link, (body.focus ?? null) as Goal[] | null), (body.sizes ?? null) as Size[] | null), body);
/** The Start page holds no measurements of the person's own. The steps that lead there leave them out: the check already
 * compared them, no file is read again and they are sent no second time. */
function startPageAsk(body: Record<string, unknown>, flags: OrderFlags): [Record<string, unknown>, OrderFlags] {
  const { yours_today, candidates, target, kind, runs_on, ...rest } = body as { yours_today?: unknown; candidates: Candidate[]; target?: Target; kind?: unknown; runs_on?: unknown };
  if (yours_today === undefined) return [body, flags];
  // Without them the same choice may be one GPU and nothing else, and its body is then the plain one, as the next command builds it.
  const plain = { candidates, target: target ?? null, yoursToday: null, todayGpu: null, oneJob: candidates.length > 1 || target !== undefined };
  // The place stands last, as the next command puts it (spotBody): the digest is of the very order of the members.
  return [{ ...orderBody(rest, plain), ...(kind !== undefined && { kind }), ...(runs_on !== undefined && { runs_on }) }, { ...flags, ...Object.fromEntries(COMPARISON_FLAGS.map(flag => [flag, undefined])) }];
}
const MEASUREMENTS_LEFT_OUT = "The Start page does not include your measurements. The run measures the stock engine itself.";
/** Where they go to the page, the next command holds them already, and no file is read again. */
const MEASUREMENTS_SHOWN = "The Start page shows your measurements to your workspace for 24 hours.\nThe run measures the stock engine itself.";

const REVISION_REVIEW = "This CLI cannot confirm the requested revision on the Start page. Keep the revision and stop here.";

/** The most the Start page's own field takes. */
const USUAL_LOAD_MAX = 1_024;
const ORDER_PARAMS: Command["params"] = [
  { name: "model", type: "string", positional: true, required: true, description: "The Hugging Face model, as org/name." },
  { name: "from-brief", type: "string", description: "Local file from rightnow brief. Read the public catalog for missing settings. Typed flags win. The file stays here." },
  { name: "revision", type: "string", description: "Only if chosen, the full Hugging Face commit (40 lowercase hex digits). Keep it on retries. A request cannot confirm the run's commit." },
  { name: "converted-copy-of", type: "string", unoffered: true, waits: true, description: "After a yes, the original commit with --revision set to the copy." },
  { name: "gpu", type: "string", completes: ["here", GPU_WORDS], required: true, description: "Use types from rightnow catalog or --gpu here for this machine's GPU type and count. For unlisted GPUs it also sends maker, name, type, memory, free memory and free disk. List up to four comma-separated types with --count or give each as KIND:N. RightNow checks each fit and suggests the best." },
  { name: "count", type: "number", numeric: { integer: true, minimum: 1, maximum: MAX_GPUS }, description: "GPUs per type. Required unless using here or a count per type." },
  { name: "target-ms", type: "number", numeric: { minimum: 0.1, maximum: TARGET_MS_MAX }, description: `With --at-load, target ms per token after the first (0.1 to ${TARGET_MS_MAX}). Omit both without a target or text output. A stop rule, never a promise.` },
  { name: "at-load", type: "number", numeric: { integer: true, minimum: 1, maximum: 256 }, description: "Concurrent requests for --target-ms. See rightnow catalog for limits." },
  { name: "yours-today", type: "string", description: "Send only an approved rightnow-bench.v1 file as Yours today. Include --today-engine and --today-engine-version. Never called stock and never used for a price." },
  { name: "today-gpu", type: "string", description: "With --yours-today: the GPUs it was measured on, as kind:count (default: the first --gpu)." },
  { name: "today-engine", type: "string", description: "For --yours-today only, use data.engine from rightnow detect. This never selects the kit engine." },
  { name: "today-engine-version", type: "string", description: "For --yours-today, use data.engine_version from rightnow detect." },
  { name: "focus", type: "string", completes: GOALS, description: "Up to five catalog goals in priority order, such as whole_answer,at_once:32. Use goal names with optional numbers. Default goal is faster answers. No promise." },
  { name: "sizes", type: "string", description: "Use request sizes if the catalog allows. Separate them with commas and no spaces. Include each share as a percentage, as in length:512@80. In rows:8-high:480-wide:640 rows counts inputs per call. high and wide are pixels before image processing. The check lists sizes to measure." },
  { name: "answers", type: "string", completes: ANSWER_RULES, description: "If offered, how strictly the answers are held to the original's: identical, as_accurate or written. Start defaults to the recommendation or the current rule. You can change it there." },
  { name: "shared-card", type: "string", unoffered: true, description: "Only when asked: do other programs share the card? yes, no or unknown." },
  { name: "half-precision", type: "string", unoffered: true, description: "Only when asked: is the model loaded in half precision? yes, no or unknown." },
  { name: "usual-load", type: "number", numeric: { integer: true, minimum: 1, maximum: USUAL_LOAD_MAX }, description: "Without a target, use usual concurrent requests as stated or measured with permission. On GPUs RightNow rents, count inputs per call if there is no text output. Sent only to the Start page, where it can change. The check names the rule for the answers that takes that many." },
  { name: "preference", type: "string", completes: PREFERENCES, description: "Choose a preference from rightnow catalog (default speed_per_user). The check says which goals are available." },
  { name: "engine", type: "string", unoffered: true, description: "Leave it out. RightNow picks the engine, and the run's page names it." },
  { name: "engine-version", type: "string", unoffered: true, description: "Leave it out, as --engine. It is read only with --engine." },
  WORKSPACE_PARAM,
];

/** Whose GPUs the run is on, where this version carries such runs. Without either word they are GPUs that RightNow rents. */
const OWN_PARAM: Command["params"] = !ownRoadHere() ? [] : [{ name: "own", type: "boolean",
  description: "Run on the company's GPUs instead of renting through RightNow. Only if requested." },
  { name: "between", type: "string", description: "With --own or --personal, use only the hours specified, local time (20:00-06:00). Not sent with the check." }];
/** Only for a person's own `optimize MODEL --gpu here`, which lends that very computer in the same window (person-order.ts). No other form of the command takes it. */
const NO_LEND: Command["params"] = !ownRoadHere() ? [] : [{ name: "no-lend", type: "boolean", mcp: false,
  description: "At your terminal with --gpu here, show Start without lending this computer. Use for a run on another computer you control." }];
const NO_LEND_HINT = "It is for a person at their own terminal, in rightnow optimize MODEL --gpu here. Leave it out. Nothing was sent.";
/** On the generated lines of such a run. */
const OWN_PLACES: Command["params"] = OWN_PARAM.length ? [...["own", "personal"].map(name => ({ name, type: "boolean" as const, generated: true as const, description: "As checked." })),
  { name: "between", type: "string", generated: true, description: "As checked." }] : [];

// A typed preview never resolves a file or device. Keep its allowlist shared
// with the restricted MCP view. Workspace selectors only guard service calls.
export const PREVIEW_SETTINGS = ["revision", "converted-copy-of", "gpu", "count", "answers", "focus", "sizes", "shared-card", "half-precision", "preference", "engine", "engine-version", "target-ms", "at-load", "usual-load"] as const;
export const COMPARISON_FLAGS = ["yours-today", "today-gpu", "today-engine", "today-engine-version"] as const;

/** Explain an unsupported measure only when it was the argument actually refused.
 * Never turn it into a supported target or infer numbers for the person. */
export function previewGoalHint(name: string): string | undefined {
  const timing = /^(?:p[1-9]\d?|percentile|first-(?:visible(?:-text)?|output|token)|ttft)(?:-ms)?$/;
  const arrivals = /^(?:rps|(?:requests|rate)-per-sec(?:ond)?)$/;
  if (!timing.test(name) && !arrivals.test(name)) return;
  return "Leave rates, percentiles and first-output deadlines in your plan. A target pairs ms per token after the first with requests at once.";
}

/** Describe only the typed inputs the local builder reads. The restricted
 * tool supplies dry-run itself and cannot accept workspace selectors. */
export function previewParams(params: Command["params"], surface: "cli" | "tool"): Command["params"] {
  const wording: Record<string, string> = {
    gpu: "One to four requested types in order, separated by commas. Use --count or give each as kind:N." + (surface === "cli" ? " Or use here alone to read local GPUs. Nothing is sent." : ""),
    count: "Whole GPUs per type. Which ones can be ordered is unknown here. Omit with per-type counts." + (surface === "cli" ? " With here, the CLI reads the count." : ""),
    "target-ms": `With --at-load, target ms per token after the first (0.1 to ${TARGET_MS_MAX}). Use at most one decimal place.`,
    "at-load": "With --target-ms, the whole number of requests at once. How many can be ordered is unknown here. Keep requests per second separate.",
    "usual-load": "Without a target, use the stated concurrent request count. On GPUs RightNow rents, count inputs per call if there is no text output. For Start only.",
    preference: "Requested preference. The default is speed_per_user. Availability is unknown.",
    engine: "Leave it out. RightNow picks the engine, and the run's page names it.",
    workspace: "Optional workspace slug. Only the format is checked.",
    "workspace-id": "Optional API workspace ID. Only the format is checked.",
    "dry-run": surface === "cli" ? `Preview typed settings locally without sign-in or files. Only --gpu here${ownRoadHere() ? ", --own and --personal read" : " reads"} GPUs. Ask before sharing.` : "Preview locally. No sign-in, file or GPU lookup. Ask before sharing.",
  };
  return params.filter(p => p.name === "model" || PREVIEW_SETTINGS.some(name => name === p.name) ||
    (surface === "cli" && ["dry-run", "workspace", "workspace-id", "from-brief"].includes(p.name)))
    .map(p => ({ ...p, description: wording[p.name] ?? p.description }));
}

/** The typed line read by itself, so a slip in it is said before anything is asked of RightNow. It throws the usage error. */
export const typedOrder = (p: Parsed): void => {
  orderInput(p, "check");
  if (p.flags.has("made-from")) RECORD.prepare(pathArg(p.words[1]!));
};

/** Expand before the terminal, record, workspace and digest paths diverge. Neither
 * the path nor the local evidence can enter the request or any retry command. */
export function withBrief(c: Command): Command {
  if (c.words.length !== 1 || !["check", "optimize"].includes(c.words[0]!)) return c;
  return { ...c, async run(p, io) {
    const path = str(p, "from-brief");
    if (path === undefined) return c.run(p, io);
    if (p.flags.has("models")) throw usage("--from-brief goes with one model.");
    const name = p.words[1]?.trim() ?? "", model = modelOfLink(name)?.model ?? name;
    const { evidence, brief, bench } = forOrder(path, model);
    const { proposals, gaps } = propose(evidence, (brief.today as SpeedRow[] | null)?.find(r => r.open === bench), saidLoad(brief));
    const flags = new Map(p.flags);
    flags.delete("from-brief");
    const theirs = bool(p, "personal") || bool(p, "own") || str(p, "gpu")?.trim().toLowerCase() === "here" && ownRoadHere();
    const wanted = proposals.filter(x => !flags.has(x.flag) && !(x.flag === "sizes" && flags.has("call")));
    // A list request names no model, GPU, file or proposed number. The signed-in
    // check still holds the resulting body to its own catalog before sending.
    const list = !wanted.length ? null : seenList()?.list ?? await lookList(apiBase(process.env), io.signal).then(raw => raw && readCatalog(raw));
    const { added, skipped } = list ? offeredSettings(wanted, flags, list, theirs, evidence) :
      { added: [], skipped: wanted.length ? ["The catalog was unavailable. No measured settings were added."] : [] };
    for (const setting of added) flags.set(setting.flag, String(setting.value));
    const lines = [...added.map(x => `From the brief (${x.from}): ${flagsOf([x])}. ${x.says}`), ...skipped, ...gaps];
    // Without a person at the terminal nobody saw these settings yet, in JSON or in
    // plain text. Return the check first, even when the caller already knows the
    // workspace. No file is needed on the approved line.
    const unseen = io.json || !personHere(io, process.env);
    if (unseen && c.words[0] === "check" && !flags.has("body-sha256")) flags.set("dry-run", true);
    if (unseen && c.words[0] === "optimize" && added.length && !flags.has("check-sha256")) throw usage("Preview these measured settings before ordering.",
      "Use rightnow check with --from-brief and --dry-run first. Show the settings and follow the approved next line.");
    if (!io.json && !flags.has("dry-run")) for (const line of lines) io.err(line);
    const expanded = { ...p, flags };
    const result = await c.run(expanded, io);
    const data = result.data as Record<string, unknown>;
    const preview = data?.dry_run === true;
    const step = String(data?.next_step).replace("Nothing was looked up.", wanted.length ? "Only the catalog was requested for the suggestions." : "Nothing was looked up.")
      .replace(/Whether a run takes \d+ requests at once today was not looked up either:[^.]+\./, list ? "The check confirms whether this model takes the requested load." : "Check the requested load in the catalog before you ask.");
    return { ...result, data: { ...data, from_brief: added, brief_notes: [...skipped, ...gaps],
      ...(preview && { next_step: `Show data.from_brief and data.brief_notes. ${step}` }) },
      ...(preview && { text: [result.text, ...lines].filter(Boolean).join("\n") }) };
  } };
}

const OWN_NOT_TODAY = "This version of rightnow cannot start runs on your own GPUs yet. Nothing was sent. The same line without that flag checks the model for GPUs that RightNow rents. rightnow bench measures what your own engine does today, and sends nothing. Ask before either.";

/** One part of --gpu that means this very computer, with a count behind it or none. */
const isHere = (part: string): boolean => part.split(":")[0]!.trim().toLowerCase() === "here";
/** A local preview reads one GPU type. An explicit number goes in --count. */
export function previewGpuHere(gpus: string | undefined): boolean {
  if (gpus?.trim().toLowerCase() === "here") return true;
  if (gpus?.split(",").some(isHere)) throw usage("A local preview takes --gpu here only by itself.", "Leave out the other GPU types, and give another number with --count. No hardware was read.");
  return false;
}
/** They gave the address of the model's page, or its full commit: then the name is the one of Hugging Face, whatever lies on this computer. */
const NAMED_THERE = new WeakSet<Parsed>();
/** A folder or a file of theirs that is written like a model's name, such as out/checkpoint. Its name may say what they work on, so it goes to nobody. Where nobody can look, it may be one. */
export function nameHereOnDisk(name: string): "folder" | "file" | "unread" | null {
  try { const s = statSync(name, { throwIfNoEntry: false }); return s === undefined ? null : s.isDirectory() ? "folder" : "file"; }
  catch (e) { return ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "") ? null : "unread"; }
}

/** Only where RightNow's own list takes the form. */
const ownFolderHint = (): string => seenList(Date.now())?.list.takesOwnFiles ? "For your own model, add --made-from ORG/NAME and use your own GPUs.\n" : "";

/** Validate the typed settings before any sign-in, hardware lookup or comparison file read. */
function orderInput(p: Parsed, action: "check" | "optimize" | "preview", readsHere = false) {
  const checking = action !== "optimize", places = [...(checking || ownRoadHere() ? ["personal"] : []), ...(ownRoadHere() ? ["own", "between"] : [])];
  const extra = action === "preview" ? ["dry-run", "why", ...places] : [...COMPARISON_FLAGS, ...places, ...(checking ? ["body-sha256", "wait", "timeout", "why"] : ["wait", "timeout", "check-sha256", "start-sha256", "start-attempt", "start-only", "payment-shown", "until", NEWS_EXIT, "prepared"])];
  if (action === "preview") {
    if (!bool(p, "dry-run")) throw usage("A local preview requires --dry-run.", "Leave off the value. Nothing was sent.");
    if (COMPARISON_FLAGS.some(name => p.flags.has(name))) {
      throw usage("A local preview cannot include a benchmark comparison.", "Leave out the comparison options. No file was read.");
    }
    const gpus = str(p, "gpu");
    if (readsHere && previewGpuHere(gpus)) p.flags.set("gpu", "here");
    else if (gpus?.split(",").some(isHere)) {
      throw usage("A local preview cannot use --gpu here.", "Name the GPU type and count. No hardware was read. On the computer with the GPU, rightnow doctor reads its name and sends nothing. Ask before you run it.");
    }
  }
  only(p, [...PREVIEW_SETTINGS, "workspace", "workspace-id", ...extra, ...RECORD.flags(p)], name => {
    // Their own words for the place, before this version takes one: why there is none, and what can be done today.
    if (name === "own" || name === "personal" || name === "between") return OWN_NOT_TODAY;
    if (name === "no-lend") return NO_LEND_HINT;
    const goal = action === "preview" ? previewGoalHint(name) : undefined;
    return goal && "Keep --dry-run. " + goal;
  });
  // A copied name often brings a space or a line's end with it. No model's name has one, so the name is the same without.
  const parent = str(p, "made-from");
  if (!parent && p.words[1] !== undefined) p.words[1] = p.words[1].trim();
  // The link of the model's page says the same as its name, and the commit in it is the one they picked.
  const converted = chosenCopy(str(p, "converted-copy-of"), str(p, "revision"));
  const linked = parent ? null : modelOfLink(p.words[1] ?? "", true);
  if (linked) {
    // `org/name/` is what a shell completes to for a folder, so it is no address.
    if (p.words[1] !== `${linked.model}/`) NAMED_THERE.add(p);
    const given = str(p, "revision");
    if (linked.revision !== undefined && given !== undefined && given !== linked.revision) throw usage("The link and --revision name two different revisions.", "Keep one of them.");
    if (linked.left_out && given === undefined) LINK_SAYS.set(p, BRANCH_LEFT_OUT);
    p.words[1] = linked.model;
    if (linked.revision !== undefined) p.flags.set("revision", linked.revision);
  }
  const revision = str(p, "revision");
  if (revision !== undefined && !resolvedRevision(revision)) {
    throw usage("--revision takes the full Hugging Face commit.", "Use exactly 40 lowercase hexadecimal characters.");
  }
  const here = p.flags.get("gpu") === "here";
  // This computer's own GPU is theirs by itself. Without --personal it is the company's.
  const spot = spotOf({ own: bool(p, "own") || (here && ownRoadHere()), personal: bool(p, "personal"), between: str(p, "between") });
  if (here && p.words.length === 1) throw usage("Name the model.", "Use org/name before --gpu here.");
  const given = positional(p, 1, "model"), model = parent ?? given;
  if (parent !== undefined && !hubName(parent)) throw usage("Give the model folder and --made-from ORG/NAME.", "Nothing was sent.");
  if (parent && spot.runs_on !== "theirs") throw usage("A model in a folder runs on your own GPUs.", "Use --own, --personal or --gpu here. Nothing was sent.");
  if (model.length > 193 || !hubName(model)) throw usage("That is not a Hugging Face model name.", ownFolderHint() + "Give it as org/name, or as the link of its Hugging Face page.");
  // A check asks the page about a name without an owner. An order takes none, so it is refused here, before anything is sent.
  if (!checking && singleName(model)) throw usage("An order needs the model's whole name.", nameNeeded(model).hint);
  const folder = !parent && !NAMED_THERE.has(p) && revision === undefined ? nameHereOnDisk(model) : null;
  if (folder) {
    throw usage(`${folder !== "unread" ? `That is a ${folder} on this computer.` : "That may be a folder on this computer: it could not be looked at."} Nothing was sent, not even its name.`, ownFolderHint() + "A run takes a model by its name on Hugging Face. If the model of this very name there is meant, give the link of its page instead: https://huggingface.co/ORG/NAME.");
  }
  // "here" would have to read and describe the GPU before it could ask about the name.
  if (here && spot.runs_on === "theirs" && singleName(model)) throw nameNeeded(model);
  const gpuArg = req(p, "gpu", "the GPU type, as rightnow catalog lists it");
  const countArg = num(p, "count", 1, MAX_GPUS, RANGE_ONLY);
  if (countArg !== undefined && !Number.isInteger(countArg)) throw usage("--count takes a whole number of GPUs.", `Give it without a fraction, such as --count ${Math.max(1, Math.round(countArg))}.`);
  if (!here && countArg === undefined && !gpuArg.includes(":")) throw usage("--count is required: how many GPUs of that type, such as --count 1.");
  const preference = str(p, "preference") ?? "speed_per_user";
  if (!PREFERENCE_WORD.test(preference)) throw usage(action === "preview"
    ? "--preference takes up to 32 lowercase letters, digits or underscores. Start with a letter."
    : "--preference takes one word that rightnow catalog lists, such as speed_per_user.");
  // The kit's engine: only the one the person names (--engine). The engine Yours today was measured on has flags of its
  // own (--today-engine, --today-engine-version, as rightnow detect reads them) and goes with Yours today alone.
  const engine = str(p, "engine");
  const engineVersion = str(p, "engine-version");
  if (engine !== undefined && !ENGINE.test(engine)) throw usage("--engine takes an engine's name, such as vllm.");
  if (engineVersion !== undefined && (engine === undefined || !ENGINE_VERSION.test(engineVersion))) throw usage("--engine-version takes a version, and only with --engine.");
  const todayEngine = str(p, "today-engine");
  const todayVersion = str(p, "today-engine-version");
  if ((todayEngine !== undefined || todayVersion !== undefined) && str(p, "yours-today") === undefined) throw usage("--today-engine and --today-engine-version go with --yours-today.");
  if (todayEngine !== undefined && !ENGINE.test(todayEngine)) throw usage("--today-engine takes an engine's name, as rightnow detect reads it.");
  if (todayVersion !== undefined && (todayEngine === undefined || !ENGINE_VERSION.test(todayVersion))) throw usage("--today-engine-version takes a version, and only with --today-engine.");
  const local = action === "preview" ? "preview" : undefined;
  const workspace = pinOf(p, local);
  const expected = expectedWorkspace(p, local);
  const reviewed = str(p, "check-sha256");
  const addressHash = str(p, "start-sha256");
  const attempt = str(p, "start-attempt");
  const startOnly = bool(p, "start-only");
  if (startOnly && (action !== "optimize" || bool(p, "wait") || !reviewed || !addressHash || !expected)) {
    throw usage("Use --start-only only on the exact command returned by check. Nothing was submitted.");
  }
  const handed = str(p, "prepared"), prepared = handed !== undefined && startOnly ? readShown(handed) : null;
  if (handed !== undefined && !prepared) throw usage("Keep --prepared as check printed it, only with --start-only. Nothing was submitted.");
  if (revision && reviewed && bool(p, "wait") && !attempt) {
    const lost = lostStart({ workspace, "workspace-id": expected });
    throw Object.assign(usage("This CLI cannot resume a Start wait for a selected revision without its original attempt.", lost.hint), { person: lost.person });
  }
  if (attempt !== undefined && (action !== "optimize" || !bool(p, "wait") || !reviewed || !addressHash || !expected || !validStartAttempt(attempt))) {
    throw usage("Keep --start-attempt only with the original Start wait. Do not submit again.");
  }
  if (bool(p, "payment-shown") && attempt === undefined) throw usage("Keep --payment-shown only with the original Start wait. Do not submit again.");
  const until = action === "optimize" ? str(p, "until") : undefined;
  if (until !== undefined) {
    closedWord("until", until, ["done"]);
    if (attempt === undefined || p.flags.has("timeout")) throw usage("Keep --until done only with the original Start wait, without --timeout. Do not submit again.");
  }
  if (action === "optimize") newsExit(p);
  if (addressHash !== undefined && (!reviewed || !/^[a-f0-9]{64}$/.test(addressHash))) throw usage("Keep --start-sha256 with the checked command.");
  if (reviewed && bool(p, "wait") && !addressHash) throw usage("Keep the original Start address digest with the wait command.");
  if (!checking && (expected === undefined) !== (reviewed === undefined)) throw usage("Keep --workspace-id and --check-sha256 together from the original command.",
    "Run rightnow check first. It prints the optimize command to use.");
  if (here && reviewed !== undefined) throw usage("Keep the GPU type and count from the original command. No hardware was read.");
  // A run on their own GPUs starts on the Start page alone, never by an order that this command sends itself.
  if (!checking && spot.runs_on === "theirs" && !startOnly && attempt === undefined) throw usage("A run on your own GPUs starts on its Start page. Nothing was submitted.",
    "Run rightnow check first. It prints the optimize command to use.");
  if (reviewed !== undefined && !/^[a-f0-9]{64}$/.test(reviewed)) throw usage("--check-sha256 takes the digest from the checked command.");
  const answers = str(p, "answers");
  if (answers !== undefined) closedWord("answers", answers, ANSWER_RULES);
  // A wish for the Start page alone: it stands in no body and no digest, so it changes nothing that was checked.
  const usual = num(p, "usual-load", 1, USUAL_LOAD_MAX);
  if (usual !== undefined && !Number.isInteger(usual)) throw usage("--usual-load takes a whole number of requests at once.");
  if (usual !== undefined && (p.flags.has("target-ms") || p.flags.has("at-load"))) throw usage("--usual-load goes without a target.", "A target names its own requests at once with --at-load. Keep one of the two.");
  // Said to the Start page alone as well, by one of its closed words.
  const why = parseWhy(str(p, "why"), p.flags.has("target-ms"));
  const goals = parseFocus(str(p, "focus")), sizes = parseSizes(str(p, "sizes")), shared = parseSharedCard(str(p, "shared-card")), half = parseHalf(str(p, "half-precision"));
  const yoursToday = str(p, "yours-today");
  const todayGpu = str(p, "today-gpu");
  if (todayGpu !== undefined && yoursToday === undefined) throw usage("--today-gpu goes with --yours-today.");
  // With --gpu here the target GPU is the only part of the input needing the catalog or this machine.
  if (here) {
    targetOf(p);
    if (yoursToday !== undefined) refuseLocalBench(yoursToday);
    if (yoursToday !== undefined && (!todayEngine || !todayVersion)) {
      throw usage("--yours-today needs --today-engine and --today-engine-version.");
    }
    if (todayGpu !== undefined) {
      if (todayGpu.includes(",")) throw usage("--today-gpu takes one measured GPU type and count, such as kind:2.");
      candidatesOf(todayGpu, todayGpu.includes(":") ? undefined : countArg);
    }
  }
  // A service call can resolve "here" first. A preview reaches only this builder with typed values.
  const build = () => {
    const typed = oneJobAsk(p, here ? str(p, "gpu")! : gpuArg, countArg, todayEngine, todayVersion);
    if (!GPU_KIND.test(typed.candidates[0]!.gpu_kind)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
    // This computer's own name for its GPU can be longer than a kind. It is shown whole, and no check goes out with it.
    const long = typed.candidates[0]!.gpu_kind === NO_KIND ? NAMED_HERE.get(p)?.label : undefined, ask = long ? { ...typed, candidates: [{ ...typed.candidates[0]!, gpu_kind: long }] } : typed;
    const gpu = ask.candidates[0]!.gpu_kind;
    const count = ask.candidates[0]!.gpu_count;
    // Bind the exact explicit choice to both the checked request and the order key.
    const body = RECORD.with(p, orderBody({ hf_repo: model, ...(revision ? { hf_revision: revision } : {}), ...(converted && { converted_copy: converted }), preference, ...(engine ? { engine } : {}), ...(engineVersion ? { engine_version: engineVersion } : {}), ...(goals && { focus: goals }), ...(sizes && { sizes }), ...(shared !== undefined && { shared_card: shared }), ...(half !== undefined && { half_precision: half }) }, ask));
    // What the order takes besides the GPU, as it was read: the preference when not the default, the engine and its
    // version, and the workspace pin, which guards the order as it guarded the check.
    const kept = { revision, "converted-copy-of": converted?.model_commit, preference: preference === "speed_per_user" ? undefined : preference, engine, "engine-version": engineVersion, answers, "usual-load": usual, focus: goals ? focusText(goals) : undefined, sizes: sizes ? sizesText(sizes) : undefined, "shared-card": shared === true ? "yes" : shared, "half-precision": half === undefined ? undefined : halfText(half), workspace: workspace ?? undefined, ...RECORD.kept(p) };
    // The same ask again, every flag as it was read, for check's next: following it orders the body this check sent. Yours
    // today goes by its full path, with the engine it was measured on, so the line runs from any folder and over MCP.
    const today = ask.yoursToday !== null ? { "today-engine": todayEngine, "today-engine-version": todayVersion } : {};
    // A Start that was prepared already is only read, never refused for what it was asked with.
    if (ask.target && attempt === undefined && !(reviewed && bool(p, "wait")) && knownNoTarget(model, revision)) {
      throw withoutTarget(RECORD.folder(body) ?? model, { ...askFlags(ask, yoursToday), ...today, ...kept, ...(OWN_MACHINE.has(p) && { gpu: "here", count: p.flags.has("count") ? count : undefined }),
        ...placeFlags(spot), "workspace-id": expected ?? undefined, "dry-run": bool(p, "dry-run") || undefined }, undefined, false);
    }
    if (yoursToday !== undefined && attempt === undefined && !(reviewed && bool(p, "wait")) && knownNoTarget(model, revision)) {
      throw noTextMeasured(RECORD.folder(body) ?? model, { ...askFlags(ask, yoursToday), ...kept, ...(OWN_MACHINE.has(p) && { gpu: "here", count: p.flags.has("count") ? count : undefined }),
        ...placeFlags(spot), "workspace-id": expected ?? undefined, "dry-run": bool(p, "dry-run") || undefined }, undefined, false);
    }
    return { model, gpu, count, preference, body, ask, kept, today, yoursToday };
  };
  // The whole line reads by here, so the one without the copy does too. A recording stays out of it, because it goes with a commit.
  copyTaken(model, p.flags, () => checkLine(p, Object.entries(RECORD.none(Object.fromEntries(p.flags)))
    .filter(([name]) => name !== "revision" && name !== "converted-copy-of" && ["dry-run", "own", "personal", "between", "workspace", ...PREVIEW_SETTINGS, ...COMPARISON_FLAGS].includes(name)), {}));
  return { here, workspace, expected, reviewed, addressHash, attempt, startOnly, spot, prepared, why, build };
}

/** The place of a run as its two flags. A personal run says it by itself. */
const placeFlags = (spot: Spot) => ({ personal: spot.kind === "personal" ? true as const : undefined, own: spot.kind !== "personal" && spot.runs_on === "theirs" ? true as const : undefined, between: spot.between });
/**
 * The target goes, every other setting stays, and it is a check again: a changed ask has its own cost and needs its own yes.
 * `again` never holds a digest of the ask that was refused.
 */
const targetLeft = (model: string, again: Record<string, string | number | true | undefined>): Next =>
  nextStep(["check"], { name: "model", value: model }, { ...again, "target-ms": undefined, "at-load": undefined });
function withoutTarget(model: string, again: Record<string, string | number | true | undefined>, io?: Io, sent = true): CliError {
  // RightNow said it about this very model, so the same target does not leave a second time.
  if (sent) rememberNoTarget(model, again.revision === undefined ? undefined : String(again.revision), true);
  const step = targetLeft(model, again);
  return targetNotTaken(step, shellLine(step, io), sent);
}
/** `rightnow bench` measures a server that writes text, so its numbers are of another program than a model that writes none. They go, every other setting stays, and it is a check again. `measured`: the numbers left before that was known. */
function noTextMeasured(model: string, again: Record<string, string | number | true | undefined>, io?: Io, sent = true, measured = false): CliError {
  const step = nextStep(["check"], { name: "model", value: model }, { ...again, ...Object.fromEntries(COMPARISON_FLAGS.map(name => [name, undefined])) });
  return Object.assign(new CliError("usage", "This model writes no text, so the measurement of a text server is not of it.", "usage",
    "Tell the person, and leave those numbers out: next is the same check without them. For such a model time ten calls of their own program instead, and keep those times here.", { next: [step], data: { sent, measurement_sent: measured } }),
    { person: `${!sent ? "Nothing was sent." : measured ? "Nothing was ordered." : "Nothing was ordered, and your measurement was not sent."}\nNext: ${shellLine(step, io)}` });
}

/** For a coding agent, so that it never takes a preview for a yes to the names. */
/** A check for the person's own GPUs that carries no measurement of theirs: its next line asks nothing of them. */
const THEIR_PAGE_NEXT = "Tell the person data.about_run. Then run next without another question, data.ask is not asked here: it prepares the Start page. It sends what this check sent once more, and for that page also the usual load, the rule for the answers, the hours and the reasons that next names. It places no order and costs nothing. Give them its link. Only they press Start.";
const namesUnchecked = (load = 1, here?: "listed" | "here", signed = false): string => "Nothing was looked up. Whether RightNow knows this model and this GPU type shows only in the check. " +
  (load > 1 ? `Whether a run takes ${load} requests at once today was not looked up either: rightnow catalog shows it, so read it before you ask. ` : "") +
  "Show the person data.ask word for word, with no other question beside it. Wait for a yes." + THEN_NEXT +
  (here === "listed" ? ". It names the GPU that was read here, so it sends exactly what data.ask says" : here ? ". It reads the same GPU again and sends what data.ask says, with the name that RightNow's list has for it" : "") + (signed ? "." : ". That yes covers a sign-in too, so never ask for one on its own.") +
  (here ? ` Only where the answer says that RightNow does not know a GPU of that name: --gpu here without --dry-run describes the card itself. Before that tell the person: "${HERE_SENDS}" Wait for a yes.` : "");

/** The words of a built check that RightNow takes from a list. */
const wordsOf = (body: Record<string, unknown>): Words => ({ preference: String(body.preference), focus: body.focus as Goal[] | undefined });

/** A local hint, never proof of access. Never open the keychain or substitute the default for an override. */
export function localSignIn(): { signed_in: string | false; id?: string } {
  try {
    if (process.env.RIGHTNOW_TOKEN || process.env.RIGHTNOW_PROFILE) return { signed_in: "unread" };
    const saved = store.savedWorkspace();
    // The store also returns null for an existing record it could not decode.
    if (!saved) return { signed_in: statSync(store.credentialsPath(process.env), { throwIfNoEntry: false }) ? "unread" : false };
    if (saved.api !== apiBase()) return { signed_in: false };
    const id = checkedWorkspaceId(saved.id);
    if (!id || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'+_-]{0,59}$/u.test(saved.name)) return { signed_in: "unread" };
    return { signed_in: saved.name, id };
  } catch { return { signed_in: "unread" }; }
}

export function checkPreview(p: Parsed, io?: Io): Result { return besideLink(checkPreviewOf(p, io), p); }
/** The check that was typed, as a step: these flags of it, a number as a number, and what is added. One order of them, the command's own, so a shell and a tool hand out the same line. */
export function checkLine(p: Parsed, flags: Iterable<readonly [string, string | true]>, more: Record<string, string | true | undefined>, command: "check" | "prepare" = "check"): Next {
  const numbers = new Set(ORDER_PARAMS.filter(param => param.type === "number").map(param => param.name)), place = (name: string) => (ORDER_PARAMS.findIndex(param => param.name === name) + 1 || ORDER_PARAMS.length + 1);
  return nextStep([command], { name: "model", value: p.words[1]! }, { ...Object.fromEntries([...flags].sort(([a], [b]) => place(a) - place(b)).map(([name, value]) => [name, numbers.has(name) ? Number(value) : value])), ...more });
}

/**
 * Which types start any run today is the catalog's answer, and reading that sends nothing of theirs. So a check that is too long for an
 * agent's output leaves that list to it. Everything else of a check is about this model, a price, a reason, a question or a step, and stays.
 */
function listLeft(run: Command["run"]): Command["run"] {
  return async (p, io) => {
    const answer = await run(p, io);
    if (!io.json || fitsAnswer(answer)) return answer;
    const { starts_today_gpus: starts, ...data } = answer.data as Record<string, unknown>;
    return starts ? { ...answer, data: { ...data, more: ownLine("catalog", "--json") } } : answer;
  };
}
/** A preview of a check for this very computer. The typed settings are held first, then its GPU is read here. Nothing is sent. */
async function previewHere(p: Parsed, io: Io): Promise<Result> {
  orderInput(p, "preview", true);
  if (namesRecord(p.flags)) {
    const show = await recordGpuHere(p, io);
    return show(checkPreview(p, io));
  }
  const { says, shut, settled } = await nameHere(p, io), r = checkPreview(p, io), data = r.data as Record<string, unknown>;
  // A numbered suggestion needs a fresh reading when the check goes out. The count shown stays in the line.
  const some = SOME_HERE.get(p), local = !settled || !!(some && (some.busy || some.gpus || some.available));
  const flags = [...p.flags].filter(([name]) => !["dry-run", "json", "human"].includes(name) && (settled || name !== "count" || NAMED_HERE.get(p)!.typed)).map(([name, value]) => [name, local && name === "gpu" ? "here" : value] as const);
  const id = r.ifYes?.arguments["workspace-id"];
  const line = (sha?: string) => checkLine(p, flags, { "body-sha256": sha, ...(typeof id === "string" && { "workspace-id": id }) });
  return besideHere({ ...r, data: { ...data, gpu_says: says, next_step: `${says} Tell the person. ${namesUnchecked(orderInput(p, "preview").build().ask.target?.at_load, local ? "here" : "listed", !!id)}` },
    text: `${says}\n${r.text ?? ""}\n\n${settled && !local ? "To send exactly this" : "To check this GPU"}: ${shellLine(line(), io)}`, ifYes: line(String(data.body_sha256)) }, shut);
}
/**
 * This computer's GPU as it is now, where the command asks about that one: by `here`, or by the type that this GPU goes by. Else null.
 * `list` is RightNow's own as this command just read it. Nothing is sent and no command ends here (models/here.ts).
 */
export async function askedHere(p: Parsed, list?: Record<string, unknown>): Promise<{ gpu: Gpu; gpus: GpuUse[] | null } | null> {
  const known = NAMED_HERE.get(p), asked = str(p, "gpu") ?? "", { gpu, gpus } = known ? { gpu: known.gpu, gpus: known.use } : await gpusNamed(undefined, undefined, undefined, undefined, true);
  if (!gpu || gpu.mixed) return null;
  if (known || asked === "here") return { gpu, gpus };
  const { kind } = gpuHere(listAtHand(undefined, true) ?? (list ? readOffered(list) : null), gpu, p);
  return kind !== NO_KIND && asked.split(",").some(one => one.split(":")[0] === kind) ? { gpu, gpus } : null;
}
/**
 * A record preview has its own question and next line. Pin the type and count read here before it signs that body. The list for everybody
 * names nothing of theirs, and with it both are what the check without a record asks about.
 */
export async function recordGpuHere(p: Parsed, io: Io): Promise<(r: Result) => Result> {
  if (!listAtHand(undefined, true)) await lookList(apiBase(process.env), io.signal).then(list => list && rememberList(readCatalog(list))).catch(() => null);
  io.signal?.throwIfAborted();
  const count = p.flags.get("count"), { says: read, shut } = await nameHere(p, io), none = namedOnNoList(p, listAtHand(undefined, true));
  // Without the recording the check describes such a GPU by what it is. That helps a model that needs none, and only such a one.
  const { call: _call, "record-sha256": _sha, "record-kept": _kept, ...rest } = lineAgain(p), withoutRecord = Object.entries(rest);
  const plain = none && isModelId(p.words[1] ?? "") ? checkLine(p, [...withoutRecord, ["gpu", "here"], ...(count === undefined ? [] : [["count", count] as const])], { "dry-run": true }) : null;
  const newer = listAtHand(undefined, true)?.recordAnyCard === true, goesOn = `${newer ? `${RECORDS_NEWER.fact} ${RECORDS_NEWER.next}` : "Check with a GPU of your own from RightNow's list to use it."} ${plain ? `If the model needs no recording, the same check without it goes on with this GPU: ${shellLine(plain, io)}` : "Models that need no recording go on with this GPU: check them one by one with --gpu here."}`;
  if (p.flags.get("gpu") === NO_KIND) throw none ? new CliError("usage", "This GPU is on no list of RightNow's yet, so the recording stays on this computer.", "usage", `Nothing was sent. ${goesOn}`, { data: { sent: false }, ...(plain && { next: [plain] }) }) : noType();
  const says = none ? `${read} This GPU is on no list of RightNow's yet, so the recording may stay on this computer. ${goesOn}` : read;
  return r => {
    const data = r.data as Record<string, unknown>;
    return besideHere({ ...r, data: { ...data, gpu_says: says, next_step: `${says} Tell the person. ${data.next_step}` }, text: `${says}\n${r.text ?? ""}` }, shut);
  };
}
function checkPreviewOf(p: Parsed, io?: Io): Result {
  const input = orderInput(p, "preview"), { spot, why } = input, { body: typed, ask, preference } = input.build(), personal = spot.kind === "personal", body: Record<string, unknown> = { ...typed, ...spotBody(spot) };
  const words = wordsOf(typed);
  // No io is the restricted, typed-only MCP preview. It cannot read the local workspace or offer a sending step.
  const saved = io && !io.agentOrder ? localSignIn() : undefined;
  const id = expectedWorkspace(p, "preview");
  if (saved?.id && id && id !== saved.id) throw new CliError("other_workspace", "The saved workspace differs. No model details were sent.", "auth", ERRORS.other_workspace.next);
  const workspace = saved?.id && saved.signed_in || undefined;
  const flags = [...p.flags].filter(([name]) => !["dry-run", "json", "human"].includes(name));
  const sha = bodySha(body);
  // A word that nobody knows ends here: a preview that shows it as fine asks the person for a yes to nothing.
  refuseUnknown(words);
  const load = Math.max(ask.target?.at_load ?? 1, ...(words.focus ?? []).map(g => (g.goal === "at_once" ? g.value ?? 1 : 1)));
  const known = [CALL_TODAY, ...beforeCheck({ ...words, candidates: ask.candidates, load, theirs: personal || spot.runs_on === "theirs" }, startTakesNot(body, load))];
  // The proposed body includes a default even when the person left the goal open.
  const namedGoal = p.flags.has("preference");
  const unspecified = [
    !p.flags.has("revision") && "revision",
    !ask.target && "target, load",
  ].filter(Boolean);
  const width = !io?.json && io?.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
  // A full-width device name leaves no room for a comma.
  const hardware = width && ask.candidates.some(c => c.gpu_kind.length >= width)
    ? ask.candidates.map(c => candidateWords([c])).join(" or ") : candidateWords(ask.candidates);
  const prose = (line: string) => width ? fitHint(line, width) : line;
  const previewRow = (prefix: string, value: string) => {
    if (!width || prefix.length + value.length <= width) return prefix + value;
    const room = width - prefix.length;
    const lines = fitHint(value, room).split("\n");
    // Keep a long name intact below its label instead of splitting it.
    if (lines.some(line => line.length > room)) return prefix.trimEnd() + "\n" + fitHint(value, width);
    return prefix + lines.join("\n" + " ".repeat(prefix.length));
  };
  return {
    command: "check",
    // Everything that was typed, and the digest of what is shown: the line that sends exactly this, after the yes.
    ...(saved && { ifYes: checkLine(p, flags, { "body-sha256": sha, ...(saved.id && { "workspace-id": saved.id }) }) }),
    data: { dry_run: true, sent: false, ...(saved && { signed_in: saved.signed_in }), workspace_checked: false, names_checked: false, preference_source: namedGoal ? "supplied" : "default", body, body_sha256: sha,
      before_check: known.join(" ").replaceAll("\n", " "),
      // A wish for the Start page alone: no member of what is sent, so it is named beside it.
      ...((p.flags.has("answers") || p.flags.has("usual-load") || p.flags.has("why") || spot.between) && { for_start_page: { ...(spot.between && { between: spot.between }), ...(p.flags.has("answers") && { answers: str(p, "answers") }), ...(p.flags.has("usual-load") && { usual_load: Number(str(p, "usual-load")) }), ...(p.flags.has("why") && { why }) } }),
      ask: io?.agentOrder ? sends(body, undefined, mayTakeFewer(p)) : checkQuestion({ body, agent: hostLabel(), fewer: mayTakeFewer(p), workspace }), next_step: namesUnchecked(ask.target?.at_load, undefined, !!workspace) },
    text: [
      prose("Local preview. Nothing sent."),
      ...rows([
        ["Hardware", hardware],
        ["Place", body.runs_on === "theirs" ? personal ? "your own computer" : "your own GPUs" : null],
        ["Hours", spot.between ? `${spot.between} by its own clock (for the Start page alone)` : null],
        ["Goal", namedGoal ? preference : "Faster answers (default)"],
        ["Target", ask.target ? `${ask.target.value} ms per token after the first` : null],
        ["Load", ask.target ? `${ask.target.at_load} ${ask.target.at_load === 1 ? "request" : "requests"} at once` : null],
        ["Usual", p.flags.has("usual-load") ? `${knownNoTarget(String(typed.hf_repo), str(p, "revision")) ? callLoad(Number(str(p, "usual-load"))) : `${str(p, "usual-load")} ${str(p, "usual-load") === "1" ? "request" : "requests"} at once`} (for the Start page alone)` : null],
        ["Aims for", body.focus ? (body.focus as Goal[]).map(goalWords).join(", then ") : null],
        ["Sizes", body.sizes ? sizesList(body.sizes as Size[]) : null],
        ["Card", body.shared_card === undefined ? null : cardSays(body.shared_card === true ? "shared" : "unknown")],
        ["Half", body.half_precision === undefined ? null : `precision: ${halfText(body.half_precision as HalfWord)}`],
        ["Answers", p.flags.has("answers") ? answersName(str(p, "answers") as AnswerRule) : null],
        ["Why", p.flags.has("why") ? `${str(p, "why")} (for the Start page alone)` : null],
        ["Not set", unspecified.join(", ")],
      ], "  ", previewRow),
      "",
      ...(ask.target ? [prose("No percentile is specified. Keep any percentile goal separate.")] : []),
      ...known.map(prose),
      prose("The CLI saves no draft. To edit, reuse your full --dry-run command."),
      "",
      prose("Proposed RightNow check body"),
      JSON.stringify(body, null, 2),
    ].join("\n"),
  };
}

/** A stored login is a constraint on the destination, never proof of the
 * current workspace. Capture its ID before a refresh can replace it. */
export async function modelWorkspace(session: Session, pin: string | null, expected: string | undefined, signal?: AbortSignal, sameSignIn?: () => void, stopped = sameSignIn ? "The next status check was not sent." : "No model details were sent.", beside?: () => void) {
  const saved = session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id);
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", signal, ...(beside && { beforeSend: beside }) }, sameSignIn);
  signal?.throwIfAborted();
  const id = checkedWorkspaceId(obj(r.body?.workspace).id);
  const slug = slugOf(r.body);
  const currentId = session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id);
  if (!id || (!session.fixed && (!saved || !currentId)) || (!slug && (pin || !expected))) {
    throw new CliError("workspace_unverified", "The workspace could not be confirmed. " + stopped, "auth", ERRORS.workspace_unverified.next);
  }
  if ((saved && saved !== id) || (currentId && currentId !== id)) throw new CliError("other_workspace", "The workspace changed. " + stopped, "auth", ERRORS.other_workspace.next);
  if ((expected && expected !== id) || (pin && slug !== pin)) throw notYourWorkspace(slug ?? id, stopped);
  // The name as this same answer gives it, for the questions a person reads. It decides nothing.
  return { id, slug, name: obj(r.body?.workspace).name };
}

/** Never read a pipe or the MCP transport as a person's answer. The next
 * check carries both selectors. No process-wide approval survives a switch. */
async function confirmModelWorkspace(session: Session, io: Io, workspace: { id: string; slug: string }, name: unknown, action: "check" | "optimize", asked: Parsed, here: boolean, signal?: AbortSignal) {
  const { id, slug } = workspace;
  const line = `Workspace ${slug} (API ID ${id})`, sends = here && action === "check" ? HERE_SENDS : null;
  const env = session.env;
  const shell = io.entry === "shell" && !agentShell(env) && !hostLabel(env) && !env.AI_AGENT;
  if (shell && !io.json && process.stdin.isTTY && io.tty?.out && io.tty.err) {
    // The name a person typed stands only in what a person reads here, never in an error's own words below.
    io.err(`Workspace ${companyWords(name, slug)}, API ID ${id}`);
    if (sends) io.err(fitHint(sends, 78));
    const prompt = action === "check" ? "Send model details here for a check? [y/N] " : "Submit this optimization request here? [y/N] ";
    if (await answeredYes(prompt, signal)) return;
    throw new CliError("call_cancelled", "Stopped before sending model details.", "stopped", "Check the workspace before continuing.");
  }
  // A script in CI goes on with the workspace of its key, only named in what it prints. The record of a real call never does: the
  // yes to it was for one workspace, so the line itself has to name that one.
  if (shell && session.fixed && !namesRecord(asked.flags) && !io.tty?.out && !io.tty?.err && (env.CI === "true" || env.CI === "1")) {
    if (io.json) event(io, { event: "workspace_confirmed", workspace });
    else io.err(line);
    return;
  }
  // The very check they typed, with the workspace named. An order starts from a check too.
  const typed = Object.fromEntries(ORDER_PARAMS.flatMap(param => {
    const value = param.positional ? undefined : asked.flags.get(param.name);
    // A number stays one, as the tool's own argument takes it.
    return typeof value === "string" ? [[param.name, param.type === "number" ? Number(value) : value]] : [];
  }));
  // Said yes to before the sign-in: the same check, with the same words of who it is for and the digest of what was shown.
  const named = { ...typed, personal: bool(asked, "personal") || undefined, own: bool(asked, "own") || undefined, between: str(asked, "between"), why: action === "check" ? str(asked, "why") : undefined, ...RECORD.kept(asked), workspace: slug, "workspace-id": id };
  const check = (more: Record<string, string | true | undefined>) => nextStep(["check"], { name: "model", value: asked.words[1]! }, { ...named, ...more });
  const said = action === "check" ? str(asked, "body-sha256") : undefined, again = check({ "body-sha256": said });
  // Only a check that a person said yes to goes on with its own line. Any other one goes on with its preview, which sends
  // nothing. A preview reads no card and no file, so where the check needs one of them there is no line to go on with.
  const next = action !== "check" ? undefined : said !== undefined ? [again]
    : here || COMPARISON_FLAGS.some(name => asked.flags.has(name)) ? undefined : [check({ "dry-run": true })];
  const line2 = shellLine(again, io);
  throw Object.assign(new CliError("workspace_confirmation_required", `Signed in. ${line} needs confirmation. No model details were sent.`, "refused",
    ERRORS.workspace_confirmation_required.next + (sends ? " Show error.data.sends too, word for word." : ""), { retry: false, data: { workspace, model_sent: false, ...(sends && { sends }) }, next, ...(said !== undefined && { ifYes: again }) }),
    { person: `${sends ? `${sends}\n` : ""}If this is the right workspace, run the check with it named:\n  ${line2}` });
}

/** What is held to RightNow's list before the model is sent. */
const asksOffer = (body: { focus?: unknown; sizes?: unknown; shared_card?: unknown; half_precision?: unknown }): boolean =>
  !!(body.focus || body.sizes || body.shared_card !== undefined || body.half_precision !== undefined || RECORD.is(body));

async function orderAsk(p: Parsed, action: "check" | "optimize", io: Io, signal?: AbortSignal) {
  const { here, workspace, expected, reviewed, addressHash, attempt, startOnly, spot, prepared, why, build } = orderInput(p, action), personal = spot.kind === "personal", kindOf = spotBody(spot);
  // Validate locally before reading a sign-in, except when "here" needs the
  // catalog. Neither hardware nor the catalog is read before confirmation, but for a word that nobody here knows.
  // A line that names its workspace needs no confirmation: there the catalog leaves beside the look at the workspace.
  const ready = here ? null : build(), words = ready && !attempt ? wordsOf(ready.body) : null;
  let session: Session;
  // Awaited here and nowhere in between: one turn more, and a Ctrl-C in this very turn is told as a wait that ended.
  try {
    session = await current();
  } catch (e) {
    // Nobody is asked to sign in for a word that nobody knows.
    if (words && e instanceof CliError && e.code === "signed_out") refuseUnknown(words);
    throw e;
  }
  if (isKitKey(session)) throw kitKeyOnly();
  // A printed line names the workspace by its ID alone. One from an older rightnow has the short address in its digest too.
  // A short address given beside the ID is compared with the sign-in's own below, whatever the digest holds.
  const matches = (local: boolean) => ready && expected && reviewed && [undefined, ready.kept.workspace].some(slug =>
    reviewed === checkedAsk(session.base, expected, slug, { ...ready.body, ...kindOf }, bool(p, "wait"), addressHash, attempt, startOnly, spot, prepared ? shownText(prepared) : undefined, local));
  const checkedHere = startOnly && spot.runs_on === "theirs" && !!matches(true);
  if (ready && expected && reviewed && !checkedHere && !matches(false)) {
    if (attempt || (addressHash && bool(p, "wait"))) {
      const lost = lostStart({ workspace: ready.kept.workspace, "workspace-id": expected });
      throw Object.assign(usage("The Start wait changed. Do not submit again.", lost.hint), { person: lost.person });
    }
    throw usage("The checked request, destination or action changed. Nothing was submitted.",
      "Review the current settings and measurements before sharing them. Run rightnow check again only with permission.");
  }
  signal?.throwIfAborted();
  // A newer RightNow may take a word that this version does not know. Its list says so, before the person is asked anything.
  if (words && unknownWord(words)) refuseUnlisted(words, await readCatalogOf(session, signal));
  signal?.throwIfAborted();
  // Only where the line itself names the workspace, so nobody is asked about it, and where the list is asked for in any case or by nearly
  // every such check. A profile asks for nothing before its workspace is known.
  const early = (workspace || expected) && !activeProfile() && !BOARD_ASKED.has(p) && !justRead(session) ? EARLY_LIST.getStore() : undefined;
  const how = !ready || asksOffer(ready.body) ? {} : kindOf.runs_on !== undefined || !ready.ask.target ? LIST_BESIDE : null;
  const { id: workspaceId, slug, name: company } = await modelWorkspace(session, workspace, expected, signal, undefined, undefined, early && how
    ? () => early.leave(session.base, { method: "GET", path: "/catalog", token: session.creds.access_token, signal, ...how }) : undefined);
  // The list that the same sign-in read for the boards a moment ago is this command's list.
  const boards = BOARD_LIST.get(p);
  if (boards && boards.token === session.creds.access_token) JUST_READ.set(session, { list: boards.list, creds: session.creds, at: boards.at });
  else if (!boards && BOARD_ASKED.has(p)) LIST_MISSED.add(session);
  const identity = session.creds;
  // authed also calls this before retrying a rejected token. A replacement
  // sign-in does not inherit permission to receive these model details.
  const sameSignIn = () => {
    if (session.creds !== identity) throw new CliError("workspace_unverified",
      "The sign-in changed after the workspace check. The command stopped.", "auth", ERRORS.workspace_unverified.next);
  };
  // A profile names the workspace, and nobody said yes to anything with it. So an agent's check of a model that no preview showed asks first.
  const unshown = action === "check" && PROFILE_CHOSE.has(p) && !p.flags.has("body-sha256") && !io.agentOrder?.described && !personHere(io, process.env);
  if (((!workspace && !expected) || unshown) && slug) await confirmModelWorkspace(session, io, { id: workspaceId, slug }, company, action, p, !!here, signal);
  // A sign-in can be held to a short address, never to an ID. One that a refusal names later is for the workspace just confirmed.
  if (!workspace && expected && slug) p.flags.set("workspace", slug);
  signal?.throwIfAborted();
  const machineLine = here ? await resolveGpuHere(p, session, undefined, signal) : null;
  signal?.throwIfAborted();
  sameSignIn();
  // Only a check can name the machine itself. Everything else needs a kind, and this GPU's name makes none.
  if (machineLine !== null && action !== "check" && str(p, "gpu")?.split(":")[0] === NO_KIND) throw noType();
  const built = ready ?? build(), { model, gpu, count, preference, ask, kept, today, yoursToday } = built, own = action === "check" ? OWN_MACHINE.get(p) : undefined;
  // A GPU that no list holds is named by the machine alone, never by a kind that nobody else knows.
  const { gpu_kind: _kind, gpu_count: _count, ...unnamed } = built.body as Record<string, unknown>;
  const body: Record<string, unknown> = { ...(own ? { ...unnamed, machine: { ...own, count } } : built.body), ...kindOf };
  // Only an existing registration may continue as a read, without sending this request.
  if (!attempt && !hostedStart(built.body)) throw differentRunLocation();
  // The goals and the sizes are held to what RightNow offers today before the model is sent. A wait that goes on asks nothing anew.
  const facts = { card: built.body.shared_card !== undefined, half: built.body.half_precision !== undefined };
  const offered = !attempt && asksOffer(built.body) ? justRead(session) ?? await readCatalogOf(session, signal).catch(e => {
    if (RECORD.folder(body) && !signal?.aborted && !(e instanceof CliError && e.exit === "auth")) RECORD.offered(body, {});
    throw e;
  }) : null;
  if (offered) RECORD.offered(body, offered);
  if (offered && facts.card && !offered.sharedCard) throw cardNotTaken();
  if (offered && facts.half && !offered.halfPrecision) throw halfNotTaken();
  if (offered && built.body.focus) holdFocus(built.body.focus as Goal[], offered.focus);
  const again = { ...askFlags(ask, yoursToday !== undefined ? resolve(pathArg(yoursToday)) : undefined), ...today, ...kept,
    // This machine's own card shares a listed name at the most. Asked again by that name, it would be another card.
    ...(own && { gpu: "here", count: p.flags.has("count") ? count : undefined }),
    personal: personal ? true as const : undefined, own: !personal && spot.runs_on === "theirs" ? true as const : undefined, workspace: slug ?? undefined, between: spot.between, "workspace-id": workspaceId };
  if (offered && built.body.sizes) {
    // Where no size is taken, how many go in one call is no loss: it goes as the usual load. On their own GPUs a run is measured with one, and that is said.
    const most = sizesTaken(offered, spot.runs_on === "theirs"), calls = most === undefined && !ask.target ? callsOf(built.body.sizes as Size[]) : undefined;
    if (calls !== undefined && spot.runs_on === "theirs") {
      const step = nextStep(["check"], { name: "model", value: RECORD.folder(body) ?? model }, { ...again, sizes: undefined });
      throw sizesOnOwn(step, shellLine(step, io), oneOnOwn());
    }
    if (calls !== undefined && calls <= USUAL_LOAD_MAX) {
      const step = nextStep(["check"], { name: "model", value: RECORD.folder(body) ?? model }, { ...again, sizes: undefined, "usual-load": kept["usual-load"] ?? calls });
      throw sizesAsCalls(step, shellLine(step, io));
    }
    holdSizes(built.body.sizes as Size[], most);
  }
  const label = slug ? companyWords(company, slug) : undefined;
  return { spot, model, gpu, count, preference, body, ask, again, kept, session, workspaceId, company: label, workspaceName: label && label !== slug && typeof company === "string" && label.includes(company) ? company : undefined, machineLine, addressHash, attempt, startOnly, checkedHere, prepared, why, guarded: reviewed !== undefined, sameSignIn };
}

/**
 * RightNow's own word of its list for a GPU that was asked about by another name, as its driver writes it: `gpu_in_list`, on the
 * answer and on each GPU of it, beside the word that the list has no such name. By the name that went out. Only a string in the
 * form of a kind counts, and whoever takes one looks for it in the list that was read here.
 */
function wordsInList(body: Record<string, unknown> | null | undefined, asked: readonly Candidate[]): ReadonlyMap<string, string> {
  const words = new Map<string, string>(), take = (kind: unknown, word: unknown): void => { if (typeof kind === "string" && typeof word === "string" && word !== kind && GPU_KIND.test(word) && !words.has(kind)) words.set(kind, word); };
  if (asked.length === 1 && body?.why_exact === UNKNOWN_KIND && (body.gpu === undefined || body.gpu === asked[0]!.gpu_kind)) take(asked[0]!.gpu_kind, body.gpu_in_list);
  for (const row of Array.isArray(body?.candidates) ? body.candidates.slice(0, MAX_ORDER_CHOICES) as unknown[] : []) {
    const c = typeof row === "object" && row !== null ? row as Record<string, unknown> : {};
    if (asked.some(a => a.gpu_kind === c.gpu_kind) && [c.why_exact, c.not_yet].some(word => BY_KIND.includes(String(word)))) take(c.gpu_kind, c.gpu_in_list);
  }
  return words;
}
const UNKNOWN_KIND = "gpu_kind_not_offered";
/** A check that was sent again with the listed spelling is never respelled a second time. */
const NOT_AGAIN = new WeakSet<Parsed>();
/**
 * The check of a GPU whose name is in no list. One clear match in RightNow's own list is the same card written another way:
 * the check goes again with that name, inside the yes to the first one, and the answer says so. Several, or one that could be
 * another card, are shown and asked about. Null: nothing in the list is near, or other types were asked about too that are in
 * it, and then the answer as RightNow gave it stands (offer.ts stopToday says that a name is unknown).
 */
async function spelledCheck(p: Parsed, io: Io, catalog: Catalog, offer: Offer, asked: readonly Candidate[], o: { /** RightNow's own words for the names, from its answer (wordsInList). */ words?: ReadonlyMap<string, string>; model: string; workspaceId: string; /** The run is on their own GPUs, so the card can be the one of this very computer. */ theirs: boolean; flags: Record<string, string | number | true | undefined> }, checked?: CheckedRow[]): Promise<Result | null> {
  const gpus = catalog.gpus;
  const read = asked.map(c => ({ ...c, ...(gpus.some(g => g.kind === c.gpu_kind) ? { clear: c.gpu_kind, near: [] } : spelledAs(c.gpu_kind, gpus)) }));
  const strange = read.filter(c => c.clear !== c.gpu_kind);
  if (!strange.length || NOT_AGAIN.has(p)) return null;
  // Neither a card here nor a suggestion can choose between two spellings in the list.
  for (const c of strange) {
    if (c.clear !== undefined || writtenAlike(c.gpu_kind, c.near).length > 1) continue;
    if (o.theirs) c.clear = await listedHere(c.gpu_kind, async () => catalog);
    if (c.clear === undefined) c.clear = gpus.find(g => g.kind === o.words?.get(c.gpu_kind))?.kind;
  }
  if (strange.every(c => c.clear !== undefined)) {
    // One type under two names is one question twice, and the answer as RightNow gave it stands.
    if (new Set(read.map(c => c.clear)).size < read.length) return null;
    const flags = new Map(p.flags);
    for (const name of ["body-sha256", "count", "workspace"]) flags.delete(name);
    flags.set("gpu", read.map(c => `${c.clear}:${c.gpu_count}`).join(","));
    flags.set("workspace-id", o.workspaceId);
    const again: Parsed = { ...p, flags };
    NOT_AGAIN.add(again);
    const says = [NAME_SAYS.get(p), ...strange.map(c => `${gpuName(c.gpu_kind)} is ${c.clear} in RightNow's list.`)].filter(Boolean).join(" ");
    const r = await REMOTE_COMMANDS.find(c => c.words.join(" ") === "check")!.run(again, io), data = r.data as Record<string, unknown>;
    return { ...r, data: { ...data, gpu_says: says }, text: `${says}\n${r.text ?? ""}` };
  }
  const lost = strange.filter(c => c.clear === undefined), near = [...new Set(lost.flatMap(c => c.near))].slice(0, 4), one = asked.length === 1 ? asked[0]! : null;
  if (!near.length || lost.length < asked.length) return null;
  const fact = `RightNow does not know a GPU named ${lost.map(c => gpuName(c.gpu_kind)).join(" or ")}.`, theirs = `Its list has ${near.map(kind => sized(gpus.find(g => g.kind === kind) ?? { kind })).join(", ")}.`, today = orderToday(offer);
  const next = one ? near.map(kind => nextStep(["check"], { name: "model", value: p.flags.has("made-from") ? p.words[1]! : o.model }, { ...o.flags, gpu: kind, count: one.gpu_count, "dry-run": true })) : [];
  return { command: "check", data: { model: o.model, gpu: one?.gpu_kind ?? null, count: one?.gpu_count ?? null, ...refused("gpu"), ...(checked && { checked }), gpu_unknown: lost.map(c => c.gpu_kind), gpu_near: near,
    next_step: `${fact} ${theirs} Show the person these names and ask which one is their card. Another word in a name can be another card, so never pick one for them. Then run its line in next, and ask again.${today && ` ${today}`} Nothing was ordered.` },
    text: checkedRefusal(checked, [`${hasNo(checked) ? "" : marks().going + " "}${fact} Nothing was ordered.`, `  ${theirs} Which one is it?`, "  Check again with that name after --gpu.", ...(today ? [`  ${today}`] : [])]).map(line => fitHint(line, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined))).join("\n"),
    next: next.length ? next : [CATALOG_NEXT()] };
}

/**
 * RightNow named the original of a packed copy (packed-copy.ts): its facts, the one question about it and the check that follows a
 * yes. The line holds the digest of the very body it sends, so no yes to the copy ever carries the original. What was given for the
 * copy alone, its commit and its measurements, stays with it. No line: the original is too large for the person's own computer.
 */
function originalOf(of: PackedOf, cause: WhyExact, o: { model: string; body: Record<string, unknown>; ask: { candidates: readonly Candidate[] }; again: OrderFlags; card?: string | undefined; io: Io }, at: "data" | "error.data") {
  const { revision, "converted-copy-of": _copy, "yours-today": numbers, "today-gpu": _gpu, "today-engine": _engine, "today-engine-version": _version, "made-from": _parent, "files-sha256": _files, ...flags } = RECORD.none(o.again) as OrderFlags & { "made-from"?: string; "files-sha256"?: string };
  const told = (lines: readonly string[]) => lines.map(line => fitHint(line, terminalWidth(o.io.tty?.out ? o.io.tty.outColumns : undefined))).join("\n");
  const fact = exactFact(cause), sized = originalFacts(of, o.card ?? candidateWords([o.ask.candidates[0]!]));
  if ("personal" in flags && flags.personal && of.fit === "does_not_fit") return { data: { packed_of: of }, step: null, next_step: originalTooLarge(fact, sized, at), text: told([`RightNow names ${of.hf_repo} as the original.`, ...sized, "Choose a smaller model."]) };
  const left = leftOut(o.model, { revision: revision !== undefined, numbers: numbers !== undefined });
  const facts = [whoseOriginal(of), ...sized, ...(of.fit === "does_not_fit" ? [LARGER_GPUS] : []), ...(left ? [left] : [])];
  const plain = nextStep(["check"], { name: "model", value: of.hf_repo }, flags), own = o.body.machine !== undefined;
  // This machine's free memory and disk are read again by the check itself, so its body has no digest yet.
  let body: Record<string, unknown>;
  if (own) {
    const { hf_revision: _commit, converted_copy: _copy, yours_today: _numbers, own_files: _files, ...rest } = RECORD.none(o.body);
    body = { ...rest, hf_repo: of.hf_repo };
  } else {
    const line = parse(plain.argv.slice(1), new Set(REMOTE_COMMANDS.find(c => c.words.join(" ") === "check")!.booleans)), input = orderInput(line, "check");
    // Whose GPUs they are goes out with it, just as that check will say it.
    body = { ...input.build().body, ...spotBody(input.spot) };
  }
  const step = own ? plain : nextStep(["check"], { name: "model", value: of.hf_repo }, { ...flags, "body-sha256": bodySha(body) });
  const ask = originalQuestion({ copy: o.model, original: of.hf_repo, fact, facts, body });
  // At their own terminal the person reads the question here, and typing the line is the yes. Anybody else brings it from them.
  const text = personsScreen()
    ? `${told([`RightNow names ${of.hf_repo} as the original.`, ...facts, "Its total comes with its own check.", `Check ${of.hf_repo} in its place?`])}\nNext: ${shellLine(plain, o.io)}`
    : `${told(["Ask the person this, word for word, and wait for the answer:", ask])}\nOnly after a yes: ${shellLine(step, o.io)}`;
  return { data: { packed_of: of, ask }, step, next_step: originalStep(fact, at, !own), text };
}
/** The yes covers the same settings at exactly this pair of commits. Never reuse the previous preview digest. */
function offerCopy(command: "check" | "optimize", copy: ConvertedCopy, model: string, body: Record<string, unknown>,
  flags: Record<string, string | number | true | undefined>, io: Io, facts: object): Result {
  const { hf_repo, hf_revision: _revision, converted_copy: _previous, ...rest } = body;
  const { model_commit, copy_commit } = copy;
  noteCopyTaken(model);
  const sha = body.machine || flags.call ? undefined : bodySha({ hf_repo, hf_revision: copy_commit, converted_copy: { model_commit, copy_commit }, ...rest });
  const ifYes = nextStep(["check"], { name: "model", value: model }, { ...flags, ...copyFlags(copy),
    "record-sha256": undefined, "record-kept": undefined, "body-sha256": sha });
  return { command, data: { ...facts, ...(command === "check" && refused("model")), converted_copy: copy, ask: COPY_QUESTION,
    next_step: "Ask the person data.ask word for word. Run data.if_yes only after a yes." }, ifYes,
    text: `${COPY_QUESTION}\nOnly after a yes: ${shellLine(ifYes, io)}` };
}

/** The yes holds for one pair of commits. Where that pair is gone and no other copy stands beside the answer, the line in next checks the model itself, without the yes. */
function copyGone(command: "check" | "optimize", model: string, flags: Record<string, string | number | true | undefined>, io: Io, facts: object): Result {
  const again = nextStep(["check"], { name: "model", value: model }, { ...flags, revision: undefined, "converted-copy-of": undefined,
    "record-sha256": undefined, "record-kept": undefined, "body-sha256": undefined });
  return { command, data: { ...facts, ...(command === "check" && refused("model")), next_step: COPY_GONE }, next: [again],
    text: `${COPY_GONE} Nothing was ordered.\nNext: ${shellLine(again, io)}` };
}

function acceptedCopy(raw: Record<string, unknown>, body: Record<string, unknown>) {
  if (olderFiles(raw)) return {};
  const copy = readCopy(raw.converted_copy, false), selected = obj(body.converted_copy);
  return copy && copy.copy_commit === body.hf_revision && copy.copy_commit === selected.copy_commit && copy.model_commit === selected.model_commit
    ? { converted_copy: copy } : {};
}

/** The cause in the model's files beside which an original counts: RightNow's first reason, and no other one. */
const fileCause = (read: CheckData, notYetWord: string | null): WhyExact | null => {
  const first = read.why_exact ?? read.why ?? notYetWord;
  return isFileCause(first) ? whyExact(first) : null;
};

/** The flags of a check for the same check with another GPU. */
const lineAgain = (p: Parsed): Record<string, string | true> => Object.fromEntries([...p.flags].filter(([name]) => !["gpu", "count", "json", "human", "body-sha256", "wait", "timeout"].includes(name)));
/**
 * A GPU typed without its letters is refused before anything is read (one-job.ts unnamedGpu). With a sign-in at hand
 * RightNow's list is read too, so the question comes with the listed types that hold the number. That read names no model.
 */
async function withListed(p: Parsed, e: unknown, signal?: AbortSignal): Promise<unknown> {
  const half = e instanceof CliError && Array.isArray(e.data?.gpu_unnamed) ? e.data.gpu_unnamed as string[] : null;
  if (!half) return e;
  const gpus = await current().then(s => isKitKey(s) ? [] : readCatalogOf(s, signal, { retry: false, timeoutMs: 5_000 }).then(c => c.gpus)).catch(() => []);
  const kinds = new Set(half.flatMap(name => spelledAs(name, gpus).near)), near = [...kinds].slice(0, 4).map(kind => gpus.find(g => g.kind === kind)!);
  if (!near.length) return e;
  const typed = str(p, "gpu")!;
  return unnamedGpu(half, near, typed.includes(",") || COMPARISON_FLAGS.some(name => p.flags.has(name)) ? [] : near.map(g => nextStep(["check"], { name: "model", value: p.words[1]! },
    { ...lineAgain(p), gpu: g.kind, count: Number(str(p, "count") ?? typed.split(":")[1]), "dry-run": true })));
}

/** What only a signed-in check can hold: the person's own workspace and their own numbers. Every other wish waits, and the answer says so (look.ts notLooked). */
const NEEDS_SIGN_IN = ["workspace", "workspace-id", ...COMPARISON_FLAGS];
const WISHES = ["focus", "sizes", "shared-card", "half-precision", "target-ms", "at-load", "engine", "engine-version", "preference", "answers"];
/** Said where a check would send a model's name without a sign-in, and nobody is known to sit there: an editor's terminal is an agent's too. */
const OWN_TERMINAL = "In your own terminal outside an editor or agent, you may not need to sign in.";

/** Said where several GPU types were asked about at once, and nobody is signed in. */
const ONE_AT_A_TIME = "Check one GPU type at a time: RightNow may answer that without a sign-in.";

/** Where a coding agent reads what can be ordered, before it asks for one model. No sign-in and no question for the person. */
export const ORDERABLE = `rightnow catalog --json lists the GPUs, how many, the requests at once and the goals. ${PRICING_TEXT} says it in public.`;

/** Nobody is signed in, and an agent asked. The way without a sign-in comes first: a block with a page to press would send it to the sign-in before that. */
function previewFirst(p: Parsed, e: CliError): CliError {
  const preview = checkLine(p, [...p.flags].filter(([name]) => !["json", "human", "wait", "timeout"].includes(name)), { "dry-run": true });
  return signedOutLine(new CliError(e.code, e.message, e.exit, "The first line of next needs no sign-in and sends nothing. data.without_sign_in says what follows it. To order, sign in: run rightnow login --json. While pending, do data.next_step.", { next: [preview, nextStep(["login"], null)], data: { ...e.data, sent: false, orderable_today: ORDERABLE, without_sign_in: "RightNow may answer this without a sign-in. Run the same command with --dry-run, show data.ask word for word and wait. After the yes, run its data.if_yes." } }), e, undefined, OWN_TERMINAL);
}
/**
 * The same for the GPU of this very computer. At their own terminal it is read here and then asked about as if it had been typed, by the
 * name and with the number of the list for everybody. The question for that list names nothing.
 */
async function checkHereSignedOut(p: Parsed, io: Io): Promise<Result | null> {
  const { spot } = orderInput(p, "check");
  try { await current(); return null; } catch (e) {
    if (!(e instanceof CliError) || e.code !== "signed_out") throw e;
    if (!personHere(io, process.env)) throw previewFirst(p, e);
  }
  io.err(fitHint(hereSendsLess(p.flags.has("revision"), spot), 78));
  if (!listAtHand()) await lookList(apiBase(process.env), io.signal).then(list => list && rememberList(readCatalog(list))).catch(() => null);
  io.signal?.throwIfAborted();
  const { shut } = await nameHere(p, io), here = NAMED_HERE.get(p)!, r = await checkSignedOut(p, io);
  if (!r) return null;
  const data = r.data as Record<string, unknown>, few = SOME_HERE.get(p)?.asked?.says ?? [];
  const says = [`This machine: ${here.gpu.count}x ${here.gpu.name}.`, ...few].join(" ");
  return besideHere({ ...r, data: { ...data, here_says: says }, text: [says, r.text].filter(Boolean).join("\n") }, data.this_computer ? undefined : shut);
}

/**
 * A check with nobody signed in, for a public model on one GPU type: RightNow answers fit and most cost to anybody
 * (look.ts). null: somebody is signed in, the ask needs a sign-in, or this RightNow has no such address, and the check goes
 * the ordinary way, which says to sign in.
 */
async function checkSignedOut(p: Parsed, io: Io): Promise<Result | null> {
  if (NEEDS_SIGN_IN.some(name => p.flags.has(name)) || namesRecord(p.flags) || (foldersOpen() && p.flags.has("made-from"))) return null;
  if (p.flags.get("gpu") === "here") return checkHereSignedOut(p, io);
  const input = orderInput(p, "check");
  if (input.here) return null;
  const { model: typedModel, body, ask, kept } = input.build(), personal = bool(p, "personal"), shown = str(p, "body-sha256");
  let model = typedModel;
  // This computer's GPU by a name that is no kind: only a list knows it by its parts, and the check with a sign-in has one.
  if (ask.candidates.length > 1) {
    // Several GPU types in one check want a sign-in, and each of them alone does not. Nothing was sent.
    try { await current(); } catch (e) {
      if (!(e instanceof CliError) || e.code !== "signed_out") throw e;
      throw signedOutLine(new CliError(e.code, e.message, e.exit, e.hint, { human: e.human, data: { ...e.data, sent: false, without_sign_in: ONE_AT_A_TIME } }), e, undefined, ONE_AT_A_TIME);
    }
    return null;
  }
  if (ask.candidates.length !== 1 || !GPU_KIND.test(ask.candidates[0]!.gpu_kind)) return null;
  let signedOut: CliError;
  try {
    await current();
    return null;
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "signed_out") throw e;
    refuseUnknown(wordsOf(body));
    // A model's name can be a secret. Whoever types it at their own terminal has said it. An agent brings the person's yes, in
    // a terminal that it opened too: the same guard as the question of a check with a sign-in (confirmModelWorkspace).
    if (shown === undefined && !personHere(io, process.env)) {
      throw previewFirst(p, e);
    }
    signedOut = e;
  }
  // The yes was given to one body. What goes out here is less of the same.
  if (shown !== undefined && shown !== bodySha({ ...body, ...spotBody(input.spot) })) throw new CliError("usage", "This check is not the one that was shown to the person.", "usage", "Nothing was sent. Run the same command with --dry-run in place of --body-sha256, show data.ask again and wait for the answer.", { data: { sent: false } });
  // The look takes no yes to a copy and would offer the same one again. The check behind the sign-in takes it.
  if (body.converted_copy) return null;
  let typed = ask.candidates[0]!;
  const here = NAMED_HERE.get(p);
  if (shown && here && !here.settled && here.gpu.count > 1) {
    const list = await lookList(apiBase(process.env), io.signal).then(v => v && readCatalog(v)).catch(() => null);
    io.signal?.throwIfAborted();
    const by = list?.lendOne ? settledBy(list, p, here) : null;
    if (list && by?.some) {
      rememberList(list);
      typed = { gpu_kind: by.kind, gpu_count: by.count };
      SOME_HERE.set(p, by.some);
      if (by.some.asked) NAME_SAYS.set(p, by.some.asked.says.join(" "));
    }
  }
  const about = (gpu_kind: string, once?: { retry: false; timeoutMs: number }) => look(apiBase(process.env), { hf_repo: model, ...(kept.revision && { hf_revision: kept.revision }), gpu_kind, gpu_count: typed.gpu_count, ...(personal ? { kind: "personal" as const } : input.spot.runs_on === "theirs" && { runs_on: "theirs" as const }) }, io.signal, once);
  // That a company asks about its own GPUs stays named as not looked at: a RightNow of before takes no member for it.
  const wished = { ...Object.fromEntries([...WISHES, "usual-load"].map(name => [name, name === "preference" ? kept.preference : str(p, name)])), ...(input.spot.runs_on === "theirs" && !personal && { own: "true" }) }, goals = body.focus as Goal[] | undefined;
  // What a run can aim for stands in a list for everybody. It is asked for beside the model, with nothing in it.
  const beside = listBeside(apiBase(process.env), { ...wished, ...(input.spot.runs_on === "theirs" && !BOARD_ASKED.has(p) && { board: "" }) }, io.signal);
  // A list that is at hand anyway says at once how RightNow writes that name.
  const held = listAtHand();
  let raw: Awaited<ReturnType<typeof about>>, gpu_kind = held ? listName(held, typed.gpu_kind, input.spot.runs_on === "theirs") : typed.gpu_kind;
  try {
    raw = await about(gpu_kind);
    if (raw) model = lookModel(model, raw.model, input.spot.runs_on === "theirs");
  } catch (e) {
    beside.stop();
    if (singleName(model) && e instanceof CliError && e.code === "order_invalid") throw nameNeeded(model);
    throw limitSignedOut(e, signedOut);
  }
  // A computer writes the same card in more words than RightNow's list, and with other marks between them. The same question goes again with
  // those names, inside the yes to the first one, and the answer says which name it is for. A second question that fails takes nothing from the first.
  // This very computer's card is known by its whole name, so the list says at once what it is called there. The list is for everybody, and the question for it names nothing.
  let read = held;
  const known = raw && nameUnknown(raw) && input.spot.runs_on === "theirs" ? await listedHere(typed.gpu_kind, async () => read = await lookList(apiBase(process.env), io.signal).then(list => list && readCatalog(list)).catch(() => null)) : undefined;
  // RightNow's own word for the name counts where the list that was read here holds it too.
  const listed = known ?? (raw && read?.gpus.find(g => g.kind === wordsInList(raw, [{ ...typed, gpu_kind }]).get(gpu_kind))?.kind);
  io.signal?.throwIfAborted();
  const ambiguous = read && writtenAlike(typed.gpu_kind, read.gpus.map(g => g.kind)).length > 1;
  if (raw && nameUnknown(raw) && !ambiguous) for (const name of listed ? [listed] : otherSpellings(typed.gpu_kind)) {
    const again = await about(name, { retry: false, timeoutMs: 10_000 }).catch(() => null);
    io.signal?.throwIfAborted();
    if (!again || nameUnknown(again)) continue;
    model = lookModel(model, again.model, input.spot.runs_on === "theirs");
    [raw, gpu_kind] = [again, name];
    break;
  }
  if (!raw) beside.stop();
  if (raw) {
    p.words[1] = model;
    body.hf_repo = model;
    const none = readNoTarget(raw.no_token_target), untargeted = none ? { ...wished, "target-ms": undefined, "at-load": undefined } : wished;
    rememberNoTarget(model, kept.revision, none);
    // On their own GPUs a run is measured with one in a call, so their number is no usual load there and is not named as one.
    const noText = writesNoText(raw), onOwn = noText && input.spot.runs_on === "theirs", asks: Record<string, string | undefined> = onOwn ? { ...untargeted, "usual-load": undefined } : untargeted;
    const list = await beside.soon(), heard = list && listSays(list, asks, goals, body.sizes as Size[] | undefined, answersWith(raw.answers_with), noText && !onOwn, input.spot.runs_on === "theirs");
    io.signal?.throwIfAborted();
    // The names that stand on this computer are no whole list. This question too names nothing. One that does not come says nothing of the
    // model: it is asked for once more, and then the answer is that nobody could tell, never a reason about the model.
    const wholeList = (ms: number) => lookList(apiBase(process.env), AbortSignal.any([AbortSignal.timeout(ms), ...(io.signal ? [io.signal] : [])])).then(v => v && rememberList(readCatalog(v)));
    const record = await RECORD.lacks(raw, async () => list ?? seenList()?.list ?? await wholeList(2_000).catch(() => { io.signal?.throwIfAborted(); return wholeList(6_000); }).catch(() => {
      io.signal?.throwIfAborted();
      throw new CliError("server", "RightNow is busy.", "network", "Nothing was ordered. Run the same check again in a moment. It costs nothing.");
    }));
    io.signal?.throwIfAborted();
    // Without a list the usual load is not named: it is for the Start page alone.
    const looked = notLooked(lookResult(raw, { ...typed, gpu_kind, model, revision: kept.revision, copyOf: kept["converted-copy-of"], ...(input.spot.runs_on === "theirs" && !personal && { own: true as const }), ...(personal && { personal, between: input.spot.between }), ...(heard?.heard.some(h => h.word === "can_aim") && { aims: true }) }, typeStarts(list ?? read, gpu_kind), (list ?? read)?.lendOne, record),
      { ...asks, ...(!list && { "usual-load": undefined }) }, goals, heard, noText);
    // An update stops every run, one of the copy too, so it is told first.
    const offered = olderFiles(raw) && !ownUpdate(raw, personal || input.spot.runs_on === "theirs") && readCopy(raw.converted_copy, true);
    if (offered && !looked.human) return offerCopy("check", offered, model, { ...body, ...spotBody(input.spot) },
      { ...askFlags(ask, undefined), ...kept, ...placeFlags(input.spot) }, io, { signed_in: false, model, gpu: gpu_kind, count: typed.gpu_count, why: "weights_pickle_only" });
    // Only where the look itself says it: a shop that takes no run, or another count, comes first.
    if (record && io.agentOrder && String((looked.data as { next_step?: unknown }).next_step).includes(record)) io.agentOrder.recordFirst = record;
    const told = none ? noTargetLooked(looked, ask.target && shellLine(targetLeft(model, { ...askFlags(ask, undefined), ...kept, ...placeFlags(input.spot) }), io)) : looked, before = told.data as Record<string, unknown>;
    // Asked here already, so that the check after the sign-in is the last one before the Start page.
    const callsOpen = noText && before.places !== undefined && told.exit === undefined && askedLoad(null, goals, asks["usual-load"] === undefined ? undefined : kept["usual-load"]).load === undefined;
    // Whether a size can be named stands in the list, which was not asked for where the person named nothing that it answers.
    const takes = callsOpen && !beside.asked ? await listBeside(apiBase(process.env), { sizes: "" }, io.signal).soon() : list, most = takes?.sizesMost, here = sizesHere(takes, onOwn ? raw : null, most);
    io.signal?.throwIfAborted();
    // A recording says itself how many go into one call and what else goes in, so neither is a limit of that run.
    const callsStep = !callsOpen || record ? null : here.own ? (body.sizes ? null : ownCallQuestion(kept["usual-load"], true, takesText(raw))) : onOwn && !here.most ? oneOnOwnStep(kept["usual-load"], true) : body.sizes ? null : callQuestion(most, true);
    // Their program is asked about wherever a run can come of it, also where the number is given already.
    const steps = [callsStep, noText && before.places !== undefined && told.exit === undefined && (record ? IN_PYTHON : PYTHON_ASK)].filter(Boolean);
    const by = readPlaces(before.places)?.some(place => place.where === "theirs" && place.open) && lentPressBy(raw.lent_press_by);
    const hours = by && readCardHours(before.card_hours);
    // The preview has already folded the hours for a terminal. The agent reads the same words on one line.
    const besideHours = (text: string, gap: string) => {
      if (!by) return text;
      const line = gap + lentPressSay(by);
      const duration = hours && ownTakes(hours).at(-1);
      const found = duration && new RegExp(duration.replaceAll(".", "\\.").replaceAll(" ", "\\s+")).exec(text);
      if (!found) return text + line;
      const end = found.index + found[0].length;
      return text.slice(0, end) + line + text.slice(end);
    };
    const next = typeof before.next_step === "string" ? besideHours(before.next_step, " ") : before.next_step;
    const data = { ...before, ...acceptedCopy(raw, body), ...requestedCommit(kept.revision), ...(by && { lent_press_by: by }), next_step: steps.length ? [next, ...steps].join(" ") : next };
    const r = { ...told, data, text: [requestLine(kept.revision), besideHours(told.text ?? "", "\n")].filter(Boolean).join("\n") };
    const root = onTheirs(personal, raw.places) ? await rootHere() : undefined;
    if (gpu_kind === typed.gpu_kind) return besideHere(r, root);
    const says = `${gpuName(typed.gpu_kind)} is ${gpu_kind} in RightNow's list.`;
    return besideHere({ ...r, data: { ...data, gpu_says: says, next_step: `${says} Tell the person which name this answer is for. ${String(data.next_step)}` }, text: `${says}\n${r.text ?? ""}` }, root);
  }
  if (singleName(model)) throw nameNeeded(model);
  // The question did leave this machine, and nobody answers it without a sign-in. The person hears both.
  throw new CliError(signedOut.code, "You are not signed in, and RightNow does not answer this without a sign-in today.", signedOut.exit, `${signedOut.hint ? `${signedOut.hint}\n` : ""}What can be ordered today: rightnow catalog`,
    { ...(signedOut.retry === false && { retry: false }), human: signedOut.human, data: { ...signedOut.data, orderable_today: ORDERABLE, sent: true, sent_says: `${QUESTION_WENT} Tell the person. ${YES_COVERS_SIGN_IN}` } });
}

/**
 * RightNow counts the checks without a sign-in, so many a minute and so many a day from one network, and one with a sign-in apart. So after the
 * day's last one the sign-in goes on at once and stands first. After the minute's the short wait does, and the sign-in is the other way.
 * RightNow can also be busy with such checks, all networks together: its wait is said, and a check with a sign-in is counted apart there too.
 */
export function limitSignedOut(e: unknown, signedOut: CliError, went = QUESTION_WENT): unknown {
  const s = e instanceof CliError ? e.data?.retry_after_s : undefined, busy = e instanceof CliError && e.code === "server" && typeof s === "number";
  if (!(e instanceof CliError) || e.code !== "rate_limited" && !busy) return e;
  const day = !busy && typeof s === "number" && s > 60, at = busy ? "Signed in, the same check may go on sooner: rightnow login" : "Signed in, the same check goes on at once: rightnow login";
  return new CliError(e.code, day ? "The checks without a sign-in are used up on this network for now." : e.message, e.exit,
    day ? `Nothing was done. ${at}\nWithout a sign-in, wait ${waitWords(s)}, then run the same command again.` : `${e.hint}\n${at}`,
    { ...(day && { human: signedOut.human }), data: { ...e.data, sent: true, sent_says: `${went} Tell the person. ${day ? "" : busy ? "The wait comes first, and the sign-in is for a person who would rather not wait. " : "The short wait comes first, and the sign-in is for a person who would rather not wait. "}${YES_COVERS_SIGN_IN}` } });
}
/** What a question without a sign-in left behind where RightNow gave it no answer. */
const QUESTION_WENT = "The model's name and the GPUs went to RightNow with this question. It answered nothing, started nothing and charged nothing.";

/**
 * Nobody signs in for an engine that no run takes: the answer that asks for the sign-in says so first, with the day, as the
 * preview does. It is no refusal, since only RightNow knows what Start takes by now.
 */
function engineFirst(p: Parsed, e: unknown): unknown {
  if (!(e instanceof CliError) || e.code !== "signed_out") return e;
  const no = startTakesNot({ engine: str(p, "engine"), engine_version: str(p, "engine-version") }, undefined), person = (e as { person?: unknown }).person;
  return !no ? e : Object.assign(new CliError(e.code, e.message, e.exit, e.hint ? `${no}\n${e.hint}` : no, { ...(e.retry === false && { retry: false }), next: e.next, human: e.human, data: { ...e.data, start_took_not: `${no} Tell the person before any sign-in.` } }),
    typeof person === "string" ? { person: `${no}\n${person}` } : {});
}

/** A sign-in that is missing is found before any detail of the check leaves: said, so nobody has to guess. `asked`: the person said yes to this very check, and with it to its sign-in. */
const unsent = (e: unknown, asked = false): unknown => (e instanceof CliError && e.code === "signed_out" && e.data?.sent === undefined
  ? Object.assign(new CliError(e.code, e.message, e.exit, e.hint, { ...(e.retry === false && { retry: false }), next: e.next, human: e.human, data: { ...e.data, sent: false, ...(asked && e.human?.action === "sign_in" && { sent_says: `Nothing was sent yet. ${YES_COVERS_SIGN_IN}` }) } }), "person" in e ? { person: (e as { person?: unknown }).person } : {}) : e);

/** Keep the reviewed request intact. An explicit one_job_closed already has the complete answer. */
function closedFor(e: unknown, revision?: string): unknown {
  // A browser link without the selected commit would silently change the request.
  if (revision && e instanceof CliError && (e.code === "request_closed" || e.code === "start_open")) {
    return checkedError(new CliError(e.code, REVISION_REVIEW, "refused", "Do not submit again or remove the revision.",
      { data: { requested_revision: revision, review_required: true } }), checkedOf(e.data));
  }
  return e;
}

/** Reasons on our side, or a read that failed: no other model, GPU or target answers them. */
const NOT_THEIRS: ReadonlySet<string> = new Set(["runs_paused", "quote_unavailable", "listing_unread", "unreadable"]);

/**
 * The one line a person reads after a reason RightNow named for a run it does not start: what stops it, and that no order
 * was placed. The reason is RightNow's own closed word, said in the CLI's words (one-job.ts notYetWords).
 */
export function notYetSay(word: string | null, detail?: CheckData["why"]): string {
  if (fileReason(word, detail)) {
    const fact = CANNOT_RUN_WORDS[detail];
    return `${fact[0]!.toUpperCase()}${fact.slice(1)}. No order was placed.`;
  }
  if (word === null || word === "unknown") return "This run did not start, and RightNow gave no reason. Check again, or try another model or setup. No order was placed.";
  const fact = notYetWords(word);
  // Nothing the person changes would help here: the fact stands alone.
  if (NOT_THEIRS.has(word)) return `${fact[0]!.toUpperCase()}${fact.slice(1)}. No order was placed.`;
  return `This run needs a change: ${fact}. No order was placed.`;
}

/** The same as a sentence: "Next:" is for a line to run. */
const asSentence = (step: string | null): string | null => step?.replace(/^Next: (.)/gm, (_, c: string) => c.toUpperCase()) ?? null;
/**
 * The one next step of a check after a reason RightNow named for a run it does not start, as a person reads it, by that
 * reason (one-job.ts notYetNext): a catalog read for output limits, a check with another GPU type, or with a smaller
 * size of the model (over_size). Any other reason has no next step: the same ask gets the same answer. `flags` is the
 * ask's own settings. A line for a person only, in words: a command with a gap in it leads nobody on.
 */
export function notYetStep(word: string, model: string, flags: Record<string, string | number | true | undefined> = {}): string | null {
  const advice = outputAdvice(word);
  if (advice) return advice;
  const kind = notYetNext(word);
  if (kind === "size" && flags.revision) {
    return "Choose a smaller model and confirm its own revision and measurements before checking it.";
  }
  if (kind === "size" && flags["yours-today"]) {
    return "Choose a smaller model. Review a comparison for the new model before checking it.";
  }
  if (kind === "count") return "Next: check another number of GPUs. rightnow catalog lists them for this type.";
  if (kind === "gpu") return "Next: check another GPU type. rightnow catalog lists them.";
  if (kind === "size") return "Next: check more GPUs or a GPU with more memory if rightnow catalog lists one, or a smaller size of the model.";
  // A new repository cannot inherit the original commit or its local benchmark.
  if (kind === "repository") {
    return [`Next: check ${NOT_YET_REPOSITORY[word]}.`,
      ...(flags.revision ? ["Name that model's own full commit with --revision."] : []),
      ...(flags["yours-today"] ? ["Review the replacement model's benchmark, GPU and engine details before sharing them."] : [])].join("\n");
  }
  return null;
}

// ---- what an ask would get, asked without asking (POST /check, 2.2.0): the same decision the order ask makes, with
// nothing stored. Every member is checked as closed words, ids and whole numbers. The figure is an estimate: the run's
// page shows the one the owner pays.
const REACH = ["quote_at_once", "quote_by_hand", "cannot_run", "not_yet"] as const;
const REACH_WORDS: Readonly<Record<(typeof REACH)[number], string>> = {
  quote_at_once: "can be ordered today",
  quote_by_hand: "its price is set on its run page",
  cannot_run: "needs a change",
  not_yet: "does not start (reason below)",
};
export const ESTIMATE_TEXT = "That is the most the run can cost. It can change with your settings until Start.";

/** A single agent reply covers two checks. Do not register a page if its terms or fit changed in between. */
function pageTerms(body: Record<string, unknown>, most: number | null, candidates: ReturnType<typeof readCandidates>): string {
  return bodySha([most, kitPayment(body), fixedPart(body.fixed_share, body.no_fixed_part), backWord(body.no_gain_returns_fixed),
    readPaysAtStart(body.pays_at_start, most), candidates?.map(fitWords)]);
}

export interface CheckData {
  converted_copy?: ConvertedCopy;
  /** The commit to inspect on the lent computer. This never chooses the order's revision. */
  model_revision?: string;
  checked?: CheckedRow[];
  /** Whether this very setup can be ordered now. Every answer of a check says it. */
  startable?: boolean;
  /** The one reason where it cannot (can-start.ts CHECK_REASONS). */
  not_startable?: CheckReason;
  /** Local guidance only, never supplied by the service or included in a request. */
  before_start?: string;
  /** The finished kit has its last start on the person's own GPU, and the run is paid also where it doesn't pass (core/last-start.ts). */
  last_start?: KitLastStart;
  /** The one thing to do next, in words, where no command can be run as it is. Local guidance too. */
  next_step?: string;
  model: string | null;
  gpu: string | null;
  count: number | null;
  /** The setup that RightNow names in place of one that no run takes. */
  instead?: Instead;
  /** What this kind of model answers with, where RightNow says it, and what a run makes faster in plain words. */
  answers_with?: AnswersWith;
  goal_says?: string;
  reach: (typeof REACH)[number] | "unknown";
  why: (typeof CANNOT_RUN_WHY)[number] | FileReason | "unknown" | null;
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  /** Whose word `gain_state` is, where it could be read as "you have none". */
  gain_says?: string;
  step: Step;
  /** The reason RightNow names for a run it does not start (reach not_yet), as one of its closed words: present when sent. */
  not_yet?: (typeof NOT_YET)[number] | "unknown" | null;
  /** Present only when RightNow says that it takes a converted copy of a model whose weights are in older files alone. */
  takes_converted_copy?: true;
  /** The exact reason beside it, as one closed word. A word this CLI does not know is left out. */
  why_exact?: WhyExact;
  /** At most: the most the run can cost, in cents, as RightNow sent it (one-job.ts atMostCents). Absent when it named none. */
  at_most_cents?: number;
  pays_at_start?: PaysAtStart;
  /** Why no figure is set, as RightNow's closed word, and the time the run ends by: each present when RightNow says it. */
  unpriced?: string;
  ends_by?: string;
  /** Present only when RightNow says this run's price includes the compiled kit. Beside it kit_payment says what holds. */
  compiled_kit_included?: true;
  /** Present only when RightNow says that this build of its engine makes no kit. */
  no_kit?: true;
  /** How a kit of this run is paid for, said before Start: in the run's price, a second payment after the result, or none comes. Absent when RightNow does not say. */
  kit_payment?: KitPayment;
  /** RightNow's sentence of which GPUs the included kit covers, letter for letter as it came and as the order page says it. The CLI never writes one of its own. */
  kit_covers?: string;
  /** What this run does and what its kit needs, one signed sentence each, for the person to read before Start. */
  about_run?: string[];
  /** The short terms beside the question before the Start page (ask-first.ts beforeYes). */
  before_yes?: string;
  /** With a question and a kit there already: the step of the answer "kit", while the yes to the question stands in if_yes. */
  if_kit?: Next;
  /** The open order this workspace already holds for the model, a checked run id: present when RightNow sends it. */
  open_order_id?: string | null;
  /**
   * Whether RightNow starts runs on the console's one screen for this workspace (2.6.17), its Start address there (a
   * Start address only, no query), and its yes that the model is public with no credential: each present when sent.
   */
  start_open?: boolean;
  /** Which rules for the answers this setup takes, and the recommended one, where RightNow says it. */
  answers?: AnswersOffer;
  /** The goals this check was asked with, as it took them, and their words for the person. */
  focus?: { goals: Goal[]; says: string };
  /** The sizes this check was asked with, what RightNow says the run measures of them, and the words for the person. */
  sizes?: SizesSaid;
  /** Whether other programs share the card, as this order has it. Absent where RightNow does not say. */
  shared_card?: CardWord;
  /** Whether their own program loads the model in half precision, as RightNow took it. */
  half_precision?: HalfWord;
  /** What the run is measured with where the check named no size, in words. Absent where RightNow does not say. */
  measured_says?: string;
  /** This run on their own GPUs is measured at sizes that they name, so many at the most, by RightNow's own word. */
  own_sizes_most?: number;
  /** Why nothing starts, where no closed word above says it. */
  because?: Because;
  says?: Says;
  also?: Says[];
  also_left_out?: number;
  reopens_utc?: string;
  start_stop?: StartStop["start_stop"];
  retry_at?: string;
  /** Why the next run on their own GPUs waits, where RightNow says it. */
  start_stop_why?: StartStop["start_stop_why"];
  /** Why no run starts right now, to pass on with the link of whoever pays. Our own sentence. */
  payer_waits?: string;
  start_stop_runs?: number;
  /** What a payment opens at once, in place of a time: the ways and the whole amount, both or neither. */
  pass_by?: PayWay[];
  pay_cents?: number;
  /** What the balance misses for this run, where RightNow says that it comes before the Start: both or neither. */
  missing_cents?: number;
  add_funds_first?: true;
  /** An open Start page of this sign-in for the same model and GPUs, with other settings than this check. */
  open_page?: { link: string; expires_utc: string; differs: string; says: string };
  start_url?: string | null;
  model_public?: boolean;
  /** Everybody may read the model without a signature, so the record of a call of it may go. Only a yes is handed on. */
  record_may_go?: true;
  /** What this workspace did with this model on these GPUs already, for the same target and goals, and its sentence. */
  earlier?: Earlier;
  /** The model writes no text, so no run of it takes a target. */
  no_token_target?: true;
  /** For how many hours a run on their own GPUs needs them whole. Absent where RightNow does not say. */
  card_hours?: CardHours;
  lent_press_by?: string;
  /** Their computer is lent already, and for less time than this run can take. It closes nothing. */
  lent_too_short?: LentShort;
  reads?: Reads[];
  /** GPUs of the person's own on which this very ask would start now, beside one that is shut. */
  own_cards_open?: string[];
  /** With how many GPUs in one computer a run of the person's own starts, beside a number that stops it. */
  own_several?: OwnSeveral;
  /** What starts today at all. It says nothing of this model. */
  starts_today_gpus?: StartsNow["starts_today_gpus"];
}

/** The newest similar run, in RightNow's closed words and its time. Never an amount. */
interface Earlier { state: "payment_open" | "working" | "ended"; at: string; end_name?: EndName; /** A run of this workspace for this model and these GPUs has a kit to get. */ kit?: "ready"; says: string }
/** RightNow's own list of measured models. It knows nothing of what a workspace ran. */
const GAIN_NONE_YET = "RightNow itself has published no measured gain for this model on these GPUs. That says nothing about your own runs.";
/** A kit is of the run that made it. Whether that is what the person asks for now is theirs to say. */
const KIT_KEEPS = "It keeps the settings of that run: the target, the rule for the answers and the sizes can differ from this check. If it fits, getting it needs no new run.";
/**
 * A state, a time or an end that this CLI does not know says nothing. RightNow compares the model, the GPUs, the target and the goals,
 * never the rule for the answers or the sizes, and it names neither of that run. So it is a similar run, not "this setup".
 */
function readEarlier(v: unknown): Earlier | null {
  const o = obj(v), at = typeof o.at === "string" ? utcTime(o.at.replace(/\.\d{1,6}Z$/, "Z")) : null;
  if (at === null || o.same_setup === false) return null;
  const when = whenHere(at), on = onWhen(at), end = o.end_name;
  if (o.state === "payment_open") return { state: o.state, at, says: `Start was pressed for this model on these GPUs ${on}. Its payment is still open.` };
  if (o.state === "working") return { state: o.state, at, says: `A similar run of this model on these GPUs is under way since ${when}.` };
  if (o.state !== "ended" || typeof end !== "string" || !Object.hasOwn(END_NAMES, end)) return null;
  return { state: o.state, at, end_name: end as EndName, says: `A similar run of this model on these GPUs ended on ${at.slice(0, 10)}. How it ended: ${END_NAMES[end as EndName].toLowerCase()}.` };
}

const cents = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
/** What an answer says of the kit, as the member that says it. Never both: a kit that does not come is in no price. */
/** The one sentence of a check that an agent gets as it came. It says what the kit covers and nothing else: that beginning, then letters, numbers and the signs of a sentence. Any other is dropped whole. */
const coversSaid = (v: unknown): boolean => typeof v === "string" && /^The kit covers [A-Za-z0-9 ,;()'-]{4,280}\.$/.test(v);
const kitWord = (b: Record<string, unknown> | null | undefined): { no_kit?: true; compiled_kit_included?: true } =>
  ({ none: { no_kit: true as const }, included: { compiled_kit_included: true as const }, second_payment: {}, unsaid: {} })[kitPayment(b) ?? "unsaid"];
const orNull = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === null || v === undefined ? null : word(v, list));

/** The run's own price in the check's quote, for a check that names no hold: never handed on but as At most. */
const runPrice = (b: Record<string, unknown>): number | null => cents(obj(b.quote).run_cents);

export function readCheck(b: Record<string, unknown>, lendOne = false, recorded = false): CheckData {
  const face = b.start_open === false && readNo(b);
  if (b.open_order_id != null && (typeof b.open_order_id !== "string" || !ID.test(b.open_order_id))) {
    throw new CliError("request_open_exists", "The check returned an invalid open run ID.", "refused",
      "Confirm the run ID in the original workspace. Do not submit again.");
  }
  return {
    model: typeof b.model === "string" && b.model.length <= 193 && hubName(b.model) ? b.model : null,
    gpu: kindOf(b.gpu),
    count: gpuCount(b.count) ? b.count : null,
    ...(answersWith(b.answers_with) && { answers_with: answersWith(b.answers_with)! }),
    reach: word(b.reach, REACH),
    why: orNull(b.why ?? (b.cannot_start === "weights_pickle_only" && copyLeads(b) ? b.cannot_start : null), CANNOT_RUN_WHY),
    declined_reason: orNull(b.declined_reason, DECLINED_REASONS),
    unquoted: orNull(b.unquoted, UNQUOTED),
    gain_state: orNull(b.gain_state, GAIN_STATES),
    step: readStep(b.step),
    // Added members, kept only when RightNow sends them, so an answer without them reads as before.
    ...((checked => checked && { checked })(readChecks(b.checks))),
    ...(b.not_yet !== undefined ? { not_yet: orNull(b.not_yet, NOT_YET) } : {}),
    ...takesCopy(b),
    ...(whyExact(b.why_exact) ? { why_exact: whyExact(b.why_exact)! } : {}),
    ...(readInstead(b.instead) ? { instead: readInstead(b.instead)! } : {}),
    ...kitWord(b),
    ...(b.open_order_id !== undefined ? { open_order_id: b.open_order_id } : {}),
    ...(typeof b.start_open === "boolean" ? { start_open: b.start_open } : {}),
    ...((answers => answers && { answers })(readAnswers(b))),
    ...(b.start_open === false && startStop(b.start_stop, b)),
    ...(b.start_open === false && b.start_stop == null && ((because) => because && { because })(readBecause(b.because, lendOne, recorded, takesCopy(b).takes_converted_copy))),
    ...(face && noData(face)),
    ...(b.start_open !== false && b.start_stop == null && readFundsFirst(b)),
    ...(b.start_url !== undefined ? { start_url: startUrlOf(b.start_url) } : {}),
    ...(typeof b.model_public === "boolean" ? { model_public: b.model_public } : {}),
    ...(b.model_public === true && b.record_may_go === true && { record_may_go: true as const }),
    ...((earlier => earlier && { earlier })(readEarlier(b.earlier))),
    ...(readNoTarget(b.no_token_target) && { no_token_target: true as const }),
    ...((card_hours => card_hours && { card_hours })(readCardHours(b.card_hours))),
    ...((lent_press_by => lent_press_by && { lent_press_by })(lentPressBy(b.lent_press_by))),
    ...((lent_too_short => lent_too_short && { lent_too_short })(readLentShort(b.lent_too_short))),
    ...((reads => reads && b.answers_with !== "text" && { reads })(readReads(b.reads))),
    ...((own_cards_open => own_cards_open && { own_cards_open })(ownCardsOpen(b.own_cards_open))),
    ...((own_several => own_several && { own_several })(readOwnSeveral(b.own_several))),
    ...readStartsNow(b),
  };
}

/** A deadline for the computer already lent. A date that rolls into the next month is no deadline. */
function lentPressBy(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const by = utcTime(v.replace(/(T\d\d:\d\d:\d\d)\.\d{1,6}Z$/, "$1Z"));
  if (!by || Date.parse(v) <= Date.now()) return null;
  // An offer that goes on by itself is taken back sooner where nobody presses Start.
  const unused = unusedEndsHere(process.env);
  return unused !== null && unused < Date.parse(v) ? new Date(Math.floor(unused / 1000) * 1000).toISOString().replace(".000Z", "Z") : v;
}

/** The preview digest was checked against the typed name. Every later question and its digest use the checked name. */
function checkedName(typed: string, answer: unknown, body: Record<string, unknown>, ...flags: object[]): string {
  if (typed === answer || !sameModel(typed, answer)) return typed;
  body.hf_repo = answer;
  if (RECORD.folder(body)) for (const step of flags) Object.assign(step, { "made-from": answer });
  return answer;
}

const CHECK_MISMATCH = "The check does not match the requested model or GPU settings.";
const checkMismatch = () => new CliError("order_invalid", CHECK_MISMATCH, "refused",
  "Confirm the original model, GPU types and counts. Do not submit again.");

/** A check need not echo a commit. It cannot substitute another for a chosen commit. */
function revisionAgrees(raw: Record<string, unknown>, chosen?: string): boolean {
  return !chosen || [raw.hf_revision, raw.model_revision].every(value => value === undefined || value === chosen);
}

/** An unpinned order stays unpinned. Only the local lend uses the commit named by this check. */
function lendRevision(raw: Record<string, unknown>, list: Catalog | undefined): string | undefined {
  if (!list?.takesModelHere) return;
  const revision = resolvedRevision(raw.hf_revision ?? raw.model_revision);
  return revisionAgrees(raw, revision) ? revision : undefined;
}

/** The sign-in that a check was made with, so that the list which was read for it is found again. */
const CHECKED_BY = new WeakMap<Parsed, Session>();
/** After these the way on is another kind of model or another GPU, so the list is read for them alone, and only where this answer names no check that would start. Any other no asks for nothing more. */
const OTHERS_START: ReadonlySet<unknown> = new Set<CheckReason>(["kind", "gpu", "count", "own_gpus"]);
/** Where the words of an answer end and its commands begin. */
const LEADS = /^(?:Next: |To start a run, sign in)/;
/**
 * The one place that every answer of a check passes. After a no it says what does start today, to the person and to the agent,
 * and it gives the exit of a no its reason. The answer's own two members come first. Without them the list of
 * what RightNow offers says it. Where none was read for this check, it is read then, with nothing of the check in it: the first question of nearly everybody is asked without a sign-in.
 */
function saysWhatStarts(run: Command["run"]): Command["run"] {
  return async (p, io) => {
    const r = withLend(await run(p, io), p), data = r.data as (Partial<CheckData> & { startable?: boolean; not_startable?: CheckReason; next_step?: unknown; signature?: unknown; signed_in?: unknown }) | null, why = data?.not_startable;
    if (data && takesCopy(data as Record<string, unknown>).takes_converted_copy && isModelId(p.words[1] ?? "")) noteCopyTaken(p.words[1]!);
    if (data && takesCopy(data as Record<string, unknown>).takes_converted_copy && !data.converted_copy && !r.ifYes && !data.signature && !copyIsGone(r)) {
      // "One" is a copy with .safetensors files. Where the step before does not name it, it is named here.
      const step = data.next_step, names = step?.includes("safetensors") ? null : exactStep("weights_pickle_only");
      if (!step?.includes(MAKE_COPY)) data.next_step = [step, names, MAKE_COPY].filter(Boolean).join(" ");
      if (!r.text?.replace(/\s+/g, " ").includes(MAKE_COPY)) r.text = [r.text, MAKE_COPY].filter(Boolean).join("\n");
    }
    if (data?.checked && !data.next_step?.includes(CHECKED_STEP)) data.next_step = [CHECKED_STEP, data.next_step].filter(Boolean).join(" ");
    if (data?.startable !== false || !why) return r;
    const means = r.exit === "refused" && !r.exitMeans ? { exitMeans: noMeans(why) } : {}, session = CHECKED_BY.get(p), own = data.starts_today_gpus;
    // A model that waits for a signature starts once it is there, so nothing else is held out beside it.
    const held = SAYS_WHAT_STARTS.has(why) && !data.signature;
    const now = own ? data : why === "shop" || !held ? {} : (session ? PLACE_LIST.get(session) ?? (OTHERS_START.has(why) && !r.next?.some(n => n.tool === "rightnow_check") ? justRead(session) ?? await readCatalogOf(session, io.signal, { retry: false, timeoutMs: 5_000 }).catch(() => null) : null) : data.signed_in === false ? await listBeside(apiBase(process.env), { sizes: "" }, io.signal).soon() : seenList()?.list)?.startsNow ?? {};
    const say = held ? startsNowSay(now, ownRoadHere() && !data.own_cards_open) : null;
    if (!say) return { ...r, ...means };
    const lines = (r.text ?? "").split("\n"), at = lines.findIndex(line => LEADS.test(line));
    lines.splice(at < 0 ? lines.length : at, 0, fitHint(say, Math.min(80, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined))));
    return { ...r, ...means, data: { ...data, next_step: [data.next_step, `Tell the person this too: ${say}`].filter(Boolean).join(/[.!?]$/.test(String(data.next_step ?? "")) ? " " : "\n") }, text: lines.join("\n") };
  };
}

/** An update offers no page, submission or automatic wait. */
function updateAtStart({ says, next_step, person, words, ...time }: OwnUpdate, press?: { ended_why: string; waited_s: number }): Result {
  return { command: "optimize", exit: "refused",
    data: { asked: false, start_open: false, start_stop: "shop_closed", ...time, ...words, ...(press && { ...press, start_state: "ended", last_press: "refused" }),
      next_step: press ? `${next_step} ${PAYMENT_PAGE}` : next_step },
    text: [says, ...(words ? [] : [person]), ...(press ? [PAYMENT_PAGE] : [])].join("\n") };
}

const requestedCommit = (revision?: string) => revision ? { requested_revision: revision } : {};
const requestLine = (revision?: string) => revision ? "Requested revision " + revision + "\nThe check does not confirm the run's revision." : null;

/** RightNow took no request for a personal run, or for a GPU of the person's own. It is never asked again as another kind of run. */
const NOT_ON_THEIRS = "RightNow did not take this as a run on your own GPUs.";
/** Beside a line that has --own: a company's total is not a person's. */
export const OWN_OR_PERSONAL = "This is for a company's GPUs. For your own use on your own computer, type --personal in place of --own.";
/** Beside a total for their own GPUs where nobody said whose use it is: whoever rents one card at home hears a company's total and leaves. */
export const PERSONAL_TOO = "The total on your own GPUs is a company's. Your own use, on a GPU that you own or rent, has another price: add --personal.";
/** Several GPU types in one question got no answer about each. That says nothing of one alone, so each is asked about by itself, in the same place. */
const oneTypeAtATime = (each: Next[], io?: Io): CliError => Object.assign(new CliError("refused", "RightNow did not say of each of these GPU types whether a run starts on your own GPUs.", "refused",
  "No order was placed. Ask about one GPU type at a time. Ask the person which one first, then run its line in next.", { retry: false, next: each }),
  { person: ["No order was placed. Ask about one GPU type at a time:", ...each.map(step => "  " + shellLine(step, io))].join("\n") });
/** What RightNow says of its own GPUs is no reason for a run on theirs. */
const OF_OURS: readonly string[] = ["ours_closed", "our_gpus", "personal_own", "not_rented"];
const notOnTheirsYet = (because: Because | null = null): CliError => Object.assign(new CliError("refused", because && !onlyPage(because) && !OF_OURS.includes(because.line) ? `${NOT_ON_THEIRS} ${because.says}` : NOT_ON_THEIRS, "refused",
  "Nothing was asked or charged. Tell the person. Offer GPUs that RightNow rents only where rightnow catalog has open_counts for this GPU type. That is another check with its own total: show its preview without --personal and with the GPU type by name before you send it. Promise nothing else and name no date.", { retry: false }),
  { person: "Nothing was asked or charged.\nWhat starts today on GPUs that RightNow rents, if anything, is in the list\n  rightnow catalog" });

function differentRunLocation(): CliError {
  return new CliError("order_invalid", "This Start page is for production runs on our GPUs only.", "refused",
    "Keep your chosen run type and location. Do not switch GPUs or submit again.", { retry: false });
}

/** A quote or Start may omit echoes. Every identity it does give must describe the original ask. */
function checkDecision(raw: Record<string, unknown>, model: string, ask: ReturnType<typeof oneJobAsk>, start = false, revision?: string, lendOne = false, recorded = false) {
  const wanted = ask.candidates;
  const offer = olderFiles(raw) ? readCopy(raw.converted_copy, true) : undefined;
  // A moved pair is a new question. Its revision never authorizes a start.
  const revisionMatches = !!offer || (revisionAgrees(raw, revision) && (!recorded || !revision || raw.revision == null || raw.revision === revision));
  // Older replies omit the target. A returned timing must use the requested metric and load.
  const echo = obj(raw.target);
  const targetMatches = raw.target == null || (ask.target !== null &&
    echo.metric === ask.target.metric && echo.value === ask.target.value && echo.at_load === ask.target.at_load);
  // A check names catalog kinds, never device display names. Match ASCII case only, never prefixes.
  const kind = (k: unknown) => typeof k === "string" && k.length <= 32 ? k.replace(/[A-Z]/g, ch => ch.toLowerCase()) : k;
  const read = readCheck({ ...raw, gpu: kind(raw.gpu) }, lendOne, recorded);
  rememberNoTarget(model, revision, read.no_token_target === true, undefined, read.answers_with === "text");
  // Check before reducing the answer to the fields shown to the user.
  // An open order is still useful for manual review, never a new Start.
  const locationMatches = hostedStart(raw);
  if (!locationMatches && !read.open_order_id) throw differentRunLocation();
  const rows = raw.candidates;
  const candidates = readCandidates(Array.isArray(rows) && rows.length <= wanted.length
    ? rows.map(row => ({ ...obj(row), gpu_kind: kind(obj(row).gpu_kind) })) : rows);
  // A candidate reason belongs to that candidate. Name a shared cause only when all rows agree.
  const reasons = new Set<string | null>();
  for (const c of candidates ?? []) {
    c.not_yet = orNull(c.not_yet, NOT_YET);
    if (c.level === "not_yet") reasons.add(c.not_yet);
  }
  // The first pair gets the answer when an older check omits its selection.
  const selected = wanted.find(c => (raw.gpu == null || read.gpu === c.gpu_kind) && (raw.count == null || read.count === c.gpu_count));
  const selectedRow = candidates?.find(c => c.gpu_kind === selected?.gpu_kind && c.gpu_count === selected?.gpu_count);
  // A subset may be returned in any order. Never combine counts across rows or ignore a truncated tail.
  const seen = new Set<string>();
  const listed = rows == null || (Array.isArray(rows) && rows.length <= wanted.length && candidates !== null && candidates.every(row => {
    if (!row.gpu_kind || seen.has(row.gpu_kind)) return false;
    seen.add(row.gpu_kind);
    return wanted.some(c => c.gpu_kind === row.gpu_kind && c.gpu_count === row.gpu_count);
  }));
  const matches = locationMatches && revisionMatches && targetMatches && (raw.model == null || sameModel(model, read.model)) && !!selected && listed;
  const first = !!read.model && read.gpu === wanted[0]?.gpu_kind && read.count === wanted[0]?.gpu_count;
  // An unavailable alternative can sit beside a genuine quote for the first pair.
  const priced = atMostCents(readQuote(raw.quote_v2 ?? raw.quote), runPrice(raw)) !== null;
  const firstQuoted = first && read.reach === "quote_at_once" && priced;
  const allUnavailable = candidates !== null && candidates.length > 0 &&
    (!firstQuoted || !!selectedRow) && candidates.every(c => c.level === "not_yet");
  const notYet = read.reach === "not_yet" || allUnavailable;
  const notYetWord = read.not_yet ?? (allUnavailable && reasons.size === 1 ? orNull(candidates?.[0]?.not_yet, NOT_YET) : null);
  const noRun = notYet || copyLeads(raw) || read.reach === "cannot_run" || read.step?.code === "cannot_run" || read.unquoted === "engine_cannot_run";
  const refusal = read.why != null || read.declined_reason != null || read.not_yet != null;
  // An unpriced v2 answer with no lines or amount is not itself a quote.
  const quoted = [raw.quote, raw.quote_v2].some(q => q != null &&
    (!readQuote(q)?.unpriced || obj(q).hold_cents != null || obj(q).run_cents != null || obj(q).lines != null));
  const selectedUnavailable = selectedRow?.level === "not_yet" || selectedRow?.not_yet != null;
  // A missing answer stays unknown. A complete set with no possible fit
  // cannot also offer an order. Keep any existing run for review only.
  const noFit = listed && candidates?.length === wanted.length &&
    candidates.some(c => c.fit.verdict === "does_not_fit") &&
    candidates.every(c => c.fit.verdict === "does_not_fit" || c.level === "not_yet" || c.not_yet != null);
  const conflict = (!noRun && (refusal || selectedUnavailable || noFit)) || (noRun && quoted) ||
    (selectedRow?.not_yet != null && selectedRow.level !== "not_yet") ||
    (read.not_yet != null && selectedRow?.not_yet != null && selectedRow.not_yet !== read.not_yet) ||
    (noRun && (selectedRow?.level === "instant" || selectedRow?.level === "assisted"));
  // A valid open ID is still useful for review. Keep unrelated settings and amounts out of the answer.
  const reviewOnly = !!read.open_order_id && (!matches || noRun || refusal || conflict);
  if (!read.open_order_id && !revisionMatches) {
    throw new CliError("order_invalid", "The check did not match the requested model revision.", "refused",
      "Keep the original repository and commit. Do not submit again.", { data: { ...requestedCommit(revision), review_required: true } });
  }
  if (!read.open_order_id && !targetMatches) {
    throw new CliError("order_invalid", "The check did not match the requested target and load.", "refused",
      "Check the original timing and simultaneous requests. Do not submit again.");
  }
  if (!read.open_order_id && (start || noRun || priced || rows != null || read.reach === "quote_at_once" || read.reach === "quote_by_hand")) {
    if (!matches) throw checkMismatch();
    if (conflict) {
      if (noFit && !noRun) {
        throw new CliError("order_invalid", "The offer conflicts with the GPU fit results.", "refused",
          "None of the requested GPU choices can run this model according to the check. Review the GPU types and counts.");
      }
      throw new CliError("order_invalid", "The check returned conflicting results.", "refused",
        "Confirm the original settings before checking a change. Do not submit again.");
    }
    // A partial answer cannot distinguish a path from a weight format. No check confirms a revision.
    if (first && (!ask.target || raw.target != null) && read.reach === "not_yet" && read.step?.code === "cannot_run" && raw.quote === null &&
        read.unquoted === "engine_cannot_run" && fileReason(read.not_yet, raw.why) &&
        candidates?.length === wanted.length && candidates[0]?.level === "not_yet" && candidates[0].not_yet === read.not_yet &&
        candidates.every((c, i) => c.gpu_kind === wanted[i]?.gpu_kind && c.gpu_count === wanted[i]?.gpu_count)) {
      read.why = raw.why;
    }
  }
  // An explicit stop or conflicting Start flags cannot authorize either submission path.
  // Older replies can omit the browser fields altogether.
  const startBlocked = (raw.start_open !== undefined && raw.start_open !== true) || raw.start_stop != null;
  return { read, candidates, noRun, notYet, notYetWord, matches, reviewOnly, startBlocked, offer, older: olderFiles(raw), packedOf: readPackedOf(raw.packed_of, model) };
}

/** The only asks for which RightNow's list is read for the rules: several at once, where a load can move the rule or is why identical answers are out. */
const rulesByLoad = (rules: AnswersOffer | null | undefined, { load, heard }: AskedLoad, wish: AnswerRule | undefined): boolean =>
  !!rules && (load ?? 1) > 1 && (!wish || wish === "identical" ? heard || rules.offered.includes("identical") : heard && rules.offered.length > 1);
/** The rule that the person named starts no run here. It is theirs, so it is not changed for them: they read why, with the line that works. */
const rulesClash = ({ fact, stands }: { fact: string; stands: AnswerRule }, step: Next, io: Io): CliError => {
  const says = (gap: string) => `Nothing was ordered. Check again with --answers ${stands}:${gap}the run then holds them to ${answersName(stands)}.`;
  return Object.assign(new CliError("usage", fact, "usage", `${says(" ")} Run error.data.if_yes only after a yes.`, { ifYes: step }), { person: `${says("\n")}\nNext: ${shellLine(step, io)}` });
};

/** How long a check looks again for a signature, as long as a wait on a run for one move. */
const SIGNATURE_WAIT_DEFAULT_S = 600, SIGNATURE_WAIT_MAX_S = 3_600;
/** Signed sentences of the words window, the same on the Start page. Never "only" or "always" about how a run ends: rarer ends exist. */
const KIT_IS_FOR = "A kit from this run is for this version of the model on", AT_MOST = "At most:", WE_MEASURE = "We measure how fast this GPU can go";
/** Said where a check that names no rule goes to a Start page that shows one, and they run several at once: what they are measured at follows from that rule. */
const RULE_THERE = "The Start page shows the rule for the answers. Identical ones are measured one request at a time.";
/** The same for a model that writes no text, with their number, and what every kit of such a model is fast for. */
const ruleThereCalls = (n: number): string => `The Start page shows the rule for the answers. Identical ones are measured ${callLoad(1)}, any other with ${callLoad(n)}.`;
/** Many models bring every input to one size of their own before they compute. There another size is no reason against the run (#22, #127), so no sentence says so. */
const FAST_FOR = "The kit is fast for what is measured. Any other size runs as before, unless your model brings it to that size first.";
/** A run is measured at the load of its target or of its goals, any other at one request at a time. `calls`: the model writes no text, so the load is how many go in one call. */
const aboutRun = (candidates: readonly Candidate[], load: number | null, target: boolean, several: readonly string[], kit: KitPayment | undefined, /** Their usual load is above one, and their rule takes it. */ atUsual = false, calls = false, /** On their own GPUs, or with a recorded call: what is said there of how many go in one call. Null: nothing of its own. */ there: readonly string[] | null = null): string[] => {
  const kinds = [...new Set(candidates.map(c => c.gpu_kind))];
  return [...(kit === "none" ? [NO_KIT_BUILD] : kinds.length === 1 ? [`${KIT_IS_FOR} ${gpuName(kinds[0]!)}. Another one is a new order.`] : []),
    `${WE_MEASURE}${atUsual || there?.[0] === CALL_MEASURED ? "" : `, ${(load ?? 1) === 1 ? loadWords(1, calls) : calls ? `with ${callLoad(load!)}` : atLoad(load!)}`}.`, ...(there ?? (calls && kit !== "none" ? [FAST_FOR] : [])), ...besideOriginal(),
    ...(target ? [] : [...several, "The run ends when our engine has nothing more to try."])];
};

/** A run that is open already. It is the person's to follow: a model match never says who started it, so no command stands beside its ID. */
const openRunLines = (id: string) => ["This workspace has a run of this setup already.", `Open run ${id}.`, "Follow it in the console. Confirm the run ID there first.", "Once it has ended, check again."];
const openRunAsk = (id: string) => `This workspace has a run of this setup already: ${id}. It keeps the settings that it started with. Ask the person if you should follow it. With a yes, read it in this same workspace. It is in the console too. Once it has ended, check again.`;
/** The same where RightNow's answer is about another setup, or a commit that no check confirms. */
const openRunUnsure = (id: string) => `Run ${id} is open already in this workspace. RightNow did not confirm that it is the run for this very setup. Ask the person to confirm the run ID in the console before anything continues.`;
/** Start is open, and not for the GPUs of this check. */
const NOT_THIS_SETUP = "No run of this model starts on these GPUs today.";
const UNREAD_MODEL = "the model could not be read. Check the model ID and revision";
/** What stops a run on these GPUs alone. Anything else is about the model, and no other GPU answers it. */
export const BY_GPU_WHY: readonly string[] = ["engine_card", "weights_do_not_fit", "gpus_do_not_split", "gpu_count_off_road"];

/** The page that RightNow names for a payment that opens this run, with what its link leaves out. */
interface PayPage { link: string; review: ReturnType<typeof linkReview> }
/** That payment for the person at the terminal, a sentence a line: how much, by which way and where. */
const payLines = (stop: StartStop, w: NonNullable<ReturnType<typeof waysOf>>, pay?: PayPage | null): string[] =>
  [...startStopMeaning(stop).split(/(?<=\.) /).filter(Boolean), ...payStop(stop, w), ...(pay ? [linkNotice(pay.review, true), PAY_HERE, pay.link].filter(Boolean) : [PAY_PLACE])];

/** The one step of an agent beside such a payment. Where a day opens it too, why and from when stand before it. */
const payAgent = (stop: StartStop, page: boolean): string => (stop.start_stop === "limit_reached" ? `${startStopMeaning(stop)} ${withoutPaying(stop)} ` : "") + payStep("data", page);

/** The stops that say nothing of the setup: every place for a run is taken, by others or by a run of their own. */
const PLACE_STOPS: ReadonlySet<string> = new Set(["shop_full", "engine_full_today", "runs_going"]);
/** The stops that are about this very model or its GPUs. Every other one is a limit, the payer or the whole shop. */
const SETUP_STOPS: ReadonlySet<string> = new Set(["setup_stopped", "model_stopped", "gated_in_development"]);
/** Every place is taken, and one comes free without anybody: the Start page looks for it by itself while it is in front, and holds what was asked about here. */
const KEEPS_SAY = "This page has your setup and asks again by itself while it is in front. You can open it now:";
const KEEPS_STEP = "Give them data.start_url too: that page has this setup, and it asks again by itself while it is in front. So they can open it now, and press Start there once a place is free.";
/** A link that whoever pays opens later. What it says of the last start goes along with it. */
const LAST_BESIDE = "Tell them data.before_start beside that link.";
const CHECK_PLACE = "With their permission, repeat the check in next at or after the time shown.";
/** A check of a GPU on which no run starts now: what it would cost in each place, why it does not start, and the setups that would. */
export const COUNTED_STEP = countedStep("data.places[].fact.counted_with");
const RENTED_TOO = "The same GPUs are open today as ones that RightNow rents, with a total of their own.", RENTED_LAST = "The last check in next is for the GPUs that RightNow rents: run it only if they want those.";
/** Where next holds more than that one check. */
export const THAT_CHECK_STEP = "Ask whether the person wants that, and only then run its own check in next.";
const THEIR_CHECK = "the check for their company's GPUs. For their own use on their own computer, run it with --personal in place of --own. Each has its own total.";
function placesAnswer(c: CheckData, places: readonly Place[], o: { model: string; folder?: string; candidates: readonly Candidate[]; /** A card of no list by its own name, as this machine reads it. */ card?: string; again: Record<string, string | number | true | undefined>; io: Io; head: (string | null)[];
  personal: boolean; /** The answer is about the person's own GPUs alone, in a release that can use them. */ theirs?: { oursOpen: boolean } | null; /** What RightNow's own reason is about, and that reason with its step where it is not the GPUs. */ word: CheckReason | null; said?: Stop | null; /** An engine was asked for, so none is named as the way on. */ noEngine: boolean; fits?: ReturnType<typeof readCandidates>;
  counts?: readonly number[]; here?: number; lendOne?: boolean;
  instead?: Instead | null; /** What stops new runs now, where RightNow says it. */ stop?: StartStop | null; /** New runs are stopped as well, and that is not the reason: nothing is named as open today by a list that does not know of it. */ stopped?: boolean; /** That stop is a full shop, which passes: the number of GPUs that starts is said beside it. */ full?: boolean; /** The page that a payment is made on, and what it leaves out. */ pay?: PayPage | null; /** The Start page with this very setup, while every place is taken. */ keeps?: string | null; /** The model starts by a record of one real call alone, and the way to one. */ record?: Awaited<ReturnType<typeof RECORD.missing>>;
  /** RightNow's reason in the shared words, with the step that belongs to it. It takes the place of the reason here, never of what leads on. */ face?: { no: No; act: ReturnType<typeof noAction> } }): Result {
  const asked = o.candidates[0]!;
  // Whoever named their own GPUs hears of ours only where a run starts on them today.
  const ranked = places.flatMap(p => p.fact?.ways ?? []).filter(w => !o.theirs || w.runs_on === "theirs" || !o.folder && w.open).filter((w, i, all) => all.findIndex(x => x.gpu === w.gpu && x.count === w.count && x.runs_on === w.runs_on) === i)
    .sort(byBest);
  const starts = ranked.find(w => o.instead && w.gpu === o.instead.gpu_kind && w.count === o.instead.count && w.runs_on === "ours") ?? ranked.find(w => w.open);
  // Three are shown: the GPU type that was asked about first, one of RightNow's own, and the one that starts today, whatever it costs.
  const ways = [...ranked.filter(w => w.gpu === asked.gpu_kind), ...ranked.filter(w => w.gpu !== asked.gpu_kind)].slice(0, 3);
  for (const must of [ranked.find(w => w.runs_on === "ours"), starts]) if (must && !ways.includes(must)) ways[Math.min(ways.length, 2)] = must;
  const today = o.instead ? insteadWords(o.instead, gpuName, { noEngine: o.noEngine, theirs: !!o.theirs }) : starts?.open ? openWords(starts.gpu, starts.count, starts.runs_on === "theirs", gpuName) : "";
  // Nobody said whose GPUs are meant, and this way on is open on the person's own alone: the next check says so, or it would ask about ours and hear no once more.
  const theirsOnly = !o.instead && !o.theirs && ownRoadHere() && starts?.open === true && starts.runs_on === "theirs" && !ranked.some(w => w.open && w.runs_on === "ours" && w.gpu === starts.gpu && w.count === starts.count);
  const whose = theirsOnly && !o.personal ? OWN_OR_PERSONAL : "";
  const noGoal = today && o.word === "goal" ? "Today's run measures the time per token, so the next check leaves --preference out." : "";
  // Where nothing else is named, no other GPU is promised beside a stop: only when to look again.
  const stop = o.stop ? startStopMeaning(o.stop) + (today ? "" : ` ${startStopHint(o.stop.start_stop === "setup_stopped" ? { ...o.stop, start_stop: "model_stopped" } : o.stop)}`) : "";
  const why = o.stop ? "shop" : placesReason(places, { gpu: asked.gpu_kind, count: asked.gpu_count, word: o.word, own: !!o.card, theirs: !!o.theirs, instead: o.instead ?? null });
  // What starts today, and a stop of everything, come before a record that somebody would have to make.
  const lacks = today || o.stop || o.stopped ? undefined : o.record;
  const own = !today && !lacks && o.said && why === o.word ? o.said : null;
  // The next check is for a setup that starts today, or for this one without what no run takes. Never for one that this answer refuses.
  const again = o.instead ? insteadAgain(o.instead) : starts?.open ? { gpu: starts.gpu, count: starts.count, ...(whose && { own: true as const }), ...(o.theirs && starts.runs_on === "ours" && { own: undefined, personal: undefined, between: undefined }), ...(o.noEngine && { engine: undefined, "engine-version": undefined }) } : own?.again ?? null;
  // The other place is a way on only where this very answer says that it is open, and it is a check of its own.
  const several = why === "own_gpus" && asked.gpu_count !== null && c.own_several && c.own_several.takes < asked.gpu_count ? c.own_several : null, withOne = o.stopped && several?.computer_with_one === "starts" ? undefined : several?.computer_with_one;
  // A number on which this very model does not fit is no way on.
  const quiet = stop !== "" || o.stopped === true, fewer = !again && (!quiet || o.full && stop === "") && why === "own_gpus" && withOne !== "too_small" && places.every(p => !p.fact && !p.disk && p.why === "in_development") ? fewerOf(o.candidates, o.counts) : undefined;
  const rented = !o.folder && !again && !quiet && !o.card && o.theirs?.oursOpen ? { own: undefined, personal: undefined, between: undefined } : null, onward = again ?? (fewer ? { count: fewer } : rented);
  const next = onward ? [nextStep(["check"], { name: "model", value: o.folder ?? o.model }, { ...o.again, ...onward } as Record<string, string | number | true | undefined>)] : [];
  // The very ask would start on these GPUs of the person's own. They are named only where the GPU is what stops it, and no other setup leads on. They stand before the same GPUs as rented ones.
  const record = again || fewer ? undefined : lacks;
  const cards = !again && !quiet && !own && !fewer && !record && ownRoadHere() && ["gpu", "count", "own_gpus"].includes(why) ? (c.own_cards_open ?? []).filter(kind => kind !== asked.gpu_kind) : [];
  const cardsWhose = cards.length && !o.personal && !o.theirs ? OWN_OR_PERSONAL : "";
  next.unshift(...cards.slice(0, OWN_CARDS_CHECKED).map(kind => nextStep(["check"], { name: "model", value: o.folder ?? o.model }, { ...o.again, ...(cardsWhose && { own: true as const }), gpu: kind, count: asked.gpu_count ?? 1 } as Record<string, string | number | true | undefined>)));
  // Their own GPUs come first, so the record stands before the check of rented ones.
  if (record) next.unshift(record.next);
  // Which run is going is a read, no way on to a run: what leads on is counted before it.
  const leadsOn = next.length > 0, going = goingAt(o.stop, !!o.theirs);
  if (going) next.push(nextStep(["runs"], null, { workspace: o.again.workspace, "workspace-id": o.again["workspace-id"] }));
  const checkLater = o.keeps && o.stop?.retry_at && !next.length;
  if (checkLater) next.push(nextStep(["check"], { name: "model", value: o.folder ?? o.model }, o.again));
  const counted = places.some(p => p.fact?.counted_with), holds = places.find(p => p.fact?.word === "needs_gpus" && p.fact.alone)?.fact, large = places.some(p => p.fact) && !holds && !counted;
  // The names alone: how many of them stands beside it.
  const on = o.card?.replace(/^\d+x /, "") ?? [...new Set(o.candidates.map(x => gpuName(x.gpu_kind)))].join(" or ");
  const counts = several ? o.counts ?? [several.takes] : fewer ? o.counts : undefined;
  const setup = { personal: o.personal, tooLarge: large, bench: benchFits(c, why === "kind"), count: asked.gpu_count, on, counts, here: o.here, withOne, places };
  const reason = own ? `${own.fact} ${own.step}`.trim() : "", nothing = today || stop || reason ? "" : fewer
    ? ownCountWords(counts, { here: o.here, count: fewer, lendOne: o.lendOne && lendsOne() }) + oneForAll(o.personal) + (o.stopped ? ` ${FULL_BESIDE}` : "")
    : [record ? record.say : cards.length ? ownCardsSay(cards) : o.theirs ? nothingOnTheirs(why, { ...setup, disk: places.some(p => p.disk), rented: !!rented }) : nothingToday(why, setup), rented && RENTED_TOO].filter(Boolean).join(" ");
  // Its closed name for why, where neither a stop nor a word of the model says it.
  const because = !o.stop && !own && !record && c.because && !(onlyPage(c.because) && places.some(p => p.fact || p.disk)) ? (leadsOn || several && c.because.line === "several_gpus" ? withCheck(c.because, withOne === "too_small") : c.because) : undefined;
  const fallback = because && !leadsOn && !several && !places.some(p => p.fact || p.disk) ? "" : nothing;
  const none = !today && ways.every(w => w.open === false) ? ", and say that none of them can be ordered today" : "";
  // A total is named only where one stands: a closed place has none.
  const total = ways.some(w => w.at_most_cents !== null || w.open !== false) ? " with its total" : "", priced = places.some(p => typeof p.at_most_cents === "number");
  const step = ways.length && counted ? COUNTED_STEP + " Else show each setup in data.places[].fact.ways" + total + none + "."
    : holds ? "Each of these is a computer of its own, so several are never one setup. One of it " + holdsWords(holds) + ". Show each setup in data.places[].fact.ways" + total + none + "."
    : ways.length ? "This model needs more memory than the GPUs asked about have. Show each setup in data.places[].fact.ways" + total + none + "."
    : counted ? COUNTED_STEP
    : large ? "This model is too large for these GPUs at any count."
    // Where the kind of model is what is shut, the GPU is open, and no word says anything else of it. And where every place is taken or a
    // limit is reached, nothing is wrong with this setup: whoever hears that it does not start today goes away.
    : `${record && !record.ends ? "Nothing starts without that recording." : why === "kind" ? "It is this model that does not start today, not the GPU." : o.stop && takesSetup(places) && !SETUP_STOPS.has(o.stop.start_stop) ? PLACE_STOPS.has(o.stop.start_stop) ? ONLY_FULL[fullIs(o.stop)] : "Neither the model nor the GPU is what stops this run now." : because ? "" : `No run of this model starts on ${o.card ?? candidateWords(o.candidates)} today.`} Show ${places.length > 1 ? "both rows" : "the row"} of data.places as ${places.length > 1 ? "they are" : "it is"}${priced ? ": the total is the most that a run there would cost" : ""}. Nothing was ordered. Never propose a GPU that this answer does not name.`.trimStart();
  const unseen = places.some(p => p.open && p.at_most_cents === null) || ways.some(w => w.open !== false && w.at_most_cents === null) ? " A total of null is shown only to someone who may pay in this workspace. Say that, and never guess it." : "";
  // A page is named only with this very setup in it, or for the payment.
  const { reach: _reach, why: _why, step: _step, unquoted: _unquoted, start_url: _url, ...rest } = c;
  // Its own reason is the record too, and the line beside it speaks of a run without one.
  if (record) delete rest.because;
  if (because) rest.because = because;
  // Whether the model fits is known where no run starts too. Where it does not, the rows below say what holds it.
  const fits = places.some(p => p.fact) || (hasMemory(c.checked) && o.candidates.length === 1 && !specificFit(o.fits?.[0])) ? [] : (o.fits ?? []).filter(row => row.fit.verdict !== "unknown").map((row): [string, string] => [o.card ?? `${row.gpu_count ?? "?"}x ${gpuName(row.gpu_kind)}`, fitWords(row)]);
  const width = terminalWidth(o.io.tty?.out ? o.io.tty.outColumns : undefined);
  const paid = waysOf(o.stop), kitRows = [...kitLine(places, kitPayment(c)), ...rows(lastStartWords(c.last_start).rows, "  ", lastStartRow)], beside = c.last_start ? LAST_BESIDE : "";
  // One payment opens this very run, so no other setup is offered beside it.
  if (paid) return { command: "check", data: { ...rest, ...refused("shop"), ...(o.pay && { start_url: o.pay.link, start_review: o.pay.review }), review_required: true, next_step: [payAgent(o.stop!, !!o.pay), beside].filter(Boolean).join(" ") + unseen },
    text: [...o.head, `${marks().going} Checked ${o.model} on ${o.card ?? candidateWords(o.candidates)}. No order placed.`, ...rows(fits), ...rows(placeRows(places, o.card ? null : asked.gpu_kind, undefined, asked.gpu_count)), ...kitRows, ...checkedRefusal(c.checked, payLines(o.stop!, paid, o.pay), width)].filter(Boolean).join("\n") };
  const placed = placeRows(places, o.card ? null : asked.gpu_kind, undefined, asked.gpu_count, going ?? (o.stop && PLACE_STOPS.has(o.stop.start_stop) ? fullIs(o.stop) : undefined));
  const holdRows = ways.length ? [none ? "GPUs that hold it (none can be ordered today):" : "GPUs that hold it:", ...ways.map(w => `  ${wayWords(w)}`)] : [];
  if (o.face) {
    const { no, act } = o.face, first = act.next ?? [], steps = [...first, ...next.filter(n => !first.some(x => x.argv.join("\n") === n.argv.join("\n")))];
    // Its own words belong to each way on. The reason is said once, above them.
    const lead = own?.again ? own.step : fewer ? nothing : [cards.length ? ownCardsSay(cards) : "", rented && RENTED_TOO].filter(Boolean).join(" ");
    return { command: "check", data: { ...rest, ...(c.because && { because: c.because }), ...refused(fewer || several ? "count" : why), ...noData(no), ...(o.keeps && { start_url: o.keeps }),
      next_step: [act.next_step, (ways.length || counted || holds || large) && step, going && goingStep(leadsOn || first.length > 0), o.keeps && KEEPS_STEP, beside, checkLater && CHECK_PLACE, today && [today, whose, steps.length > 1 ? THAT_CHECK_STEP : INSTEAD_STEP].filter(Boolean).join(" "), noGoal, lead,
        cards.length > 0 && [OWN_CARDS_STEP, cardsWhose].filter(Boolean).join(" "), (rented || fewer || own?.again) && (steps.length > 1 ? rented ? RENTED_LAST : THAT_CHECK_STEP : "Ask whether they want that, and only then run next.")].filter(Boolean).join(" ") + unseen },
      ...(steps.length && { next: steps }), ...(act.ifYes && { ifYes: act.ifYes }), ...exitOf(why, leadsOn || first.length > 0 || !!act.ifYes),
      text: [...o.head, `${marks().going} Checked ${o.model} on ${o.card ?? candidateWords(o.candidates)}. No order placed.`, ...checkedLines(c.checked), ...rows(placed), fitHint(noSays(no), 80), ...kitRows, o.keeps && `${KEEPS_SAY}\n${o.keeps}`,
        ...holdRows, today || (lead && fitHint(lead, width)), (whose || cardsWhose) && fitHint(whose || cardsWhose, width), noGoal && fitHint(noGoal, width), act.ifYes && shellLine(act.ifYes, o.io), ...steps.map(n => `Next: ${shellLine(n, o.io)}`)].filter(Boolean).join("\n") };
  }
  const stopLine = going ? ERRORS.runs_going.meaning : o.stop?.start_stop === "waits_for_our_look" || o.stop?.start_stop === "limit_reached" ? fitHint(stop, 80) : stop;
  const advice = today || (reason || fallback ? fitHint(reason || fallback, width) : null);
  const under = hasNo(c.checked) ? because?.says || stopLine || advice : null;
  return { command: "check", data: { ...rest, ...refused(fewer || several ? "count" : why), ...(o.keeps && { start_url: o.keeps }), next_step: [because && becauseStep(because), step, going ? goingStep(leadsOn) : stop, o.keeps && KEEPS_STEP, beside, checkLater && CHECK_PLACE, today && [today, whose, INSTEAD_STEP].filter(Boolean).join(" "), noGoal, reason, fallback, record?.step, cards.length > 0 && [OWN_CARDS_STEP, cardsWhose].filter(Boolean).join(" "), (rented || fewer) && (cards.length || record ? RENTED_LAST : "Ask whether they want that, and only then run next.")].filter(Boolean).join(" ") + unseen }, ...(next.length ? { next } : {}), ...exitOf(why, leadsOn, nothing !== "" && why !== "shop"),
    text: [...o.head, `${marks().going} Checked ${o.model} on ${o.card ?? candidateWords(o.candidates)}. No order placed.`, ...checkedLines(c.checked, under ?? undefined, marks(), width), ...rows(fits), ...rows(placed), ...kitRows, because && !under && fitHint(because.says, width), stopLine !== under && stopLine, o.keeps && `${KEEPS_SAY}\n${o.keeps}`,
      ...holdRows, advice !== under && advice, (whose || cardsWhose) && fitHint(whose || cardsWhose, width), noGoal && fitHint(noGoal, width), ...next.map(n => `Next: ${shellLine(n, o.io)}`)].filter(Boolean).join("\n") };
}

/** A run on their own GPUs waits until the model is on that computer: the line that gets it there. Null on the GPUs that RightNow rents. */
export const getThere = (spot: Spot, model: string, revision?: string): string | null => spot.runs_on === "theirs" ? hfThere(model, revision) : null;
const FOLDER_HERE = "Use the folder of your own model in place of DIR.";
const folderLine = (spot: Spot, parent: string, gpus?: string): string | null => {
  const line = lendLine(spot, gpus);
  return line && `${line} --model DIR --made-from ${parent}`;
};
/** What a run does with the sizes that were named. On their own GPUs, by RightNow's word for that place, with the calls that the kit answers itself. */
const sizesHeard = (sent: unknown, b: Parameters<typeof kitPayment>[0] & Parameters<typeof writesNoText>[0] & { sizes_measured?: unknown; measured_for?: unknown } | null | undefined, spot: Spot): SizesSaid | undefined => {
  const said = sizesSaid(sent, b?.sizes_measured, b?.measured_for);
  const kit = said && b && spot.runs_on === "theirs" && ownSizesMost(b) !== undefined && writesNoText(b) && kitPayment(b) !== "none" ? kitAnswers(said, b.measured_for, takesText(b)) : undefined;
  return kit === undefined ? said : { ...said!, kit_says: kit };
};
/** What this order has of the card and of their own program, in words. */
const factsSaid = (c: Pick<CheckData, "shared_card" | "half_precision">): string[] =>
  [c.shared_card && cardSays(c.shared_card), c.half_precision !== undefined && halfSays(c.half_precision)].filter((s): s is string => !!s);
/**
 * A run starts today on the person's own GPU, and RightNow does not list its type. No page carries such a GPU in its address:
 * it learns of it from the computer that is lent, by its code. So the total, that step and the plain page, and no registered press.
 */
function ownCardAnswer(c: CheckData, places: readonly Place[], o: { model: string; card: string; count: number; spot: Spot; target: Target | null; usual?: number; sizes?: Size[]; /** So many sizes are taken, with no word of the place. */ most?: number; /** By RightNow's own word for this place. */ own?: number; /** Whether it takes texts, by RightNow's own word. */ texts?: boolean; /** How their program loads the model is still to be asked. */ half?: boolean; /** RightNow has the record of a call. */ recorded?: boolean; again: Record<string, string | number | true | undefined>; io: Io; head: (string | null)[]; connect: string; already: boolean; body: Record<string, unknown>; some?: SomeHere; /** What ends an offer of before on this computer. */ stop: string | null }, memoryDiffers: boolean): Result {
  const { reach: _reach, why: _why, step: _step, unquoted: _unquoted, start_url: _url, ...rest } = c;
  const copy = c.model_public && c.converted_copy ? c.converted_copy : undefined;
  const selected = copy ? { model: o.model, model_public: true, gpu: null, count: null } : null;
  const noText = writesNoText(c), link = RECORD.link(withSizes(startLink(NEW_RUN_PAGE, selected, o.target, copy?.copy_commit, noText ? undefined : o.usual, o.spot, copy?.model_commit), o.sizes ?? null), o.body);
  const folder = RECORD.folder(o.body), gets = folder ? FOLDER_HERE : FETCHES_MODEL;
  const payment = paysAtStart(c);
  const one = noText && !o.target && !o.sizes, first = o.recorded ? `${recordedStep} ${o.half ? `${HALF_STEP} ` : ""}` : `${one ? `${o.own ? ownCallQuestion(o.usual, false, o.texts) : o.most ? callQuestion(o.most) : oneOnOwnStep(o.usual)} ` : ""}${noText ? `${PYTHON_ASK} ${o.half ? `${HALF_STEP} ` : ""}` : ""}`, about = [...ownTakes(c.card_hours, c.lent_press_by), ...(o.some ? [someLook()] : []), ...(c.lent_too_short ? [lentShortSay(c.lent_too_short, o.count), ...lendLonger()] : []), ...kitLengths(c.reads, !c.no_kit), ...lentNeeds(), ...(c.sizes ? [c.sizes.says, ...(c.sizes.kit_says ? [c.sizes.kit_says] : [])] : []), ...factsSaid(c), ...(o.recorded ? [CALL_MEASURED] : !one || o.most ? [] : [o.own ? oneNamed() : oneOnOwn()]), ...besideOriginal()];
  const fact = memoryDiffers ? CARD_DIFFERENCE.memory : CARD_DIFFERENCE.type;
  const choose = copy ? "On the Start page, choose the lent computer." : "On the Start page, name the model and choose the lent computer.";
  const steps = o.already ? [TEST_DATA, choose, link, "Press Start only if At most there is no more than the total above."]
    : o.some?.busy ? [NONE_FREE, "Check again when a GPU is free."] : [o.stop ? `This computer is offered already. Run ${o.stop} on it, then ${o.connect}, and leave that one open. It shows a code.` : `Run ${o.connect} on this computer and leave it open. It shows a code.`, gets, TEST_DATA, copy ? "The owner of the workspace opens the Start page and chooses the computer with that code." : "The owner of the workspace opens the Start page, names the model and chooses the computer with that code:", link,
    "Press Start only if At most there is no more than the total above."];
  if (o.some?.choose) steps.unshift(chooseGpus(o.some.choose));
  if (o.some?.available) steps.unshift(o.some.available);
  const width = terminalWidth(o.io.tty?.out ? o.io.tty.outColumns : undefined), find = nextStep(["runs"], null, { workspace: o.again.workspace, "workspace-id": o.again["workspace-id"] });
  const quoted = rows(placeRows(places, null, undefined, o.count));
  // This answer is for their own computer, always the first place shown.
  if (payment) quoted.splice(1, 0, fitHint(`  ${payment}`, width));
  return { command: "check", data: { ...rest, before_start: addLastStart(beforeStart(true), c.last_start), about_run: payment ? [payment, ...about] : about, ...refused("choice"), start_url: link, review_required: true, next_step: `${first}${o.already ? choose : folder ? steps.join(" ") : unlistedGuide().replace(CARD_DIFFERENCE.type, fact)} ${FIND_PRESS} Tell them before they press Start: ${TEST_DATA}${o.already ? "" : ` ${gets}`}${c.shared_card === "alone" ? ` ${CARD_STEP}` : ""}` },
    text: [...o.head, `${marks().done} Checked ${o.model} on ${o.card}. No order placed.`, ...checkedLines(c.checked, undefined, marks(), width), ...quoted, ...kitLine(places, "included"), ...rows(lastStartWords(c.last_start).rows, "  ", lastStartRow), fitHint(beforeStart(true), width),
      ...about.map(line => fitHint(line, width)), `${fact}, so the page learns of it from this computer:`, ...steps.map(line => line === link ? `  ${line}` : fitHint(line, width)), fitHint(FIND_PRESS, width), `  ${shellLine(find, o.io)}`].filter(Boolean).join("\n"), next: [find], ...exitOf("choice", true) };
}

/** Said before the money of a model that answers with text. The result names each of them as not tested. */
const TEXT_NOT_TESTED = "A run does not test tool calls, structured output or adapters.";
/** Somebody else pays for this workspace: the page with these settings is for that person. */
const PAYER_LINK_SAY = "Send this to the person who pays. It opens with these settings:";
const PAYER_LINK_STEP = "Only the person who pays for this workspace can press Start. Give data.payer_link to the person you work with, to send to whoever pays: it opens the Start page with these settings. Nothing waits here for that press. Once it was made, ask: \"May I list this workspace's runs to find it?\" With their yes find it with rightnow runs and confirm its ID. Do not submit again.";
const PAYER_ASK = "Only the person who pays for this workspace can press Start.";
const PAYER_ASK_STEP = `${PAYER_ASK} Ask the person you work with: "May I prepare the Start page for whoever pays for this workspace? That creates no order." After a yes run data.if_yes once. It gives the link to send.`;
const PAYER_READY_STEP = "Do show_first: give that link to the person you work with, to send to whoever pays. Nothing waits here for that press. Once it was made, ask: \"May I list this workspace's runs to find it?\" With their yes find it with next and confirm its ID. Do not submit again.";
/** A company's short address is often no name that anybody knows, so it is not said here. */
const payerReadySay = (link: string, waits?: string, last?: KitLastStart): string => `This is ready. Send this link to the person who pays for your company's workspace. Only they can press Start.\n${last ? `${lastStartWords(last).says}\n` : ""}${link}${waits ? `\n${waits}` : ""}`;
/** Every place is shut for now while somebody else pays: what the person passes on beside the link. RightNow may name the stop itself (`start_stop_why`); any other word of it says only that new runs are paused. */
const PAYER_WAITS: Readonly<Record<string, string>> = { limit_reached: "This workspace has reached its limit for new runs.", faults_today: "New runs of this workspace are paused right now.",
  shop_full: "Every place for a run is taken right now.", engine_full_today: "Today's number of runs is used up.", runs_going: "One of this workspace's runs has to end before the next one can start." };
const payerWaitsSay = (body: Record<string, unknown> | null | undefined): string | undefined => {
  const places = body?.start_stop === "payer_only" ? readPlaces(body.places) : null, why = body?.start_stop_why;
  if (!places || places.some(p => p.open) || !places.some(p => p.why === "paused")) return undefined;
  return `${typeof why === "string" && Object.hasOwn(PAYER_WAITS, why) ? PAYER_WAITS[why] : "New runs are paused right now."} So Start may not open at once. Whoever pays reads why on that page.`;
};
/** At the end of a wait a Start reads the same while its owner still reads, signs in or pays by card. */
const PAYING_START_STEP = "Start was pressed, and its card payment is still open. The run starts by itself once it is paid. If their card was refused, they can pay with another card on that same page. Ask the person whether they want to finish the payment, then run next. It only reads, so run it again whenever they are back, until data.start_until. Never submit again.";
const PENDING_START_STEP = "No run is confirmed yet. The person may still be reading the page, signing in or paying by card. Never say that Start was not pressed. Ask where they are. If they pressed it already, ask: \"May I list this workspace's runs to find it?\" With their yes find it with rightnow runs, confirm its ID with them and follow it: a page that was loaded again no longer knows this wait. No such run: ask what the page says. It names what is missing where it did not take the press, nothing was ordered then, and they press Start there again once that is done. Else run next. It only reads, so run it again whenever they are back, until data.start_until. Never submit again.";
/** The page was opened, so its link arrived. Who opened it stays unsaid. */
const OPENED_START_STEP = "The Start page is open, and no run is confirmed yet. Never ask whether the link arrived, and never send it again. Never say that Start was not pressed: ask where they are. If they pressed it already, ask: \"May I list this workspace's runs to find it?\" With their yes find it with rightnow runs, confirm its ID with them and follow it. No such run: ask what the page says. It names what is missing where it did not take the press, nothing was ordered then, and they press Start there again once that is done. Else run next. It only reads, so run it again whenever they are back, until data.start_until. Never submit again.";
/** A press that the page refused ordered nothing. The page and its reference stay, and the next press on it can start the run. */
const REFUSED_START_STEP = "The page refused the last press, and that press ordered nothing. The page says why. The same page still holds: once that is put right, the person may press Start there again. Tell them so, then run next. It only reads. Never prepare another Start while this page is open.";
/**
 * What an agent does when the watch of a Start page ends without a run (--until done). It slept until now, so each of these
 * says what to tell its person, and what is true of a press that this wait never saw.
 */
const WATCH_PAYING_STEP = "Start was pressed, and its card payment has been open for ten minutes. The run starts by itself once it is paid. If their card was refused, they can pay with another card on that same page. Run next in the background again, then tell the person that the payment is still open on that page. Never submit again.";
const WATCH_REFUSED_STEP = "The page refused the last press ten minutes ago, and that press ordered nothing. The page says why, and the person may press Start there again. Run next in the background again, then tell them so. It only reads. Never prepare another Start while this page is open.";
/** A press whose payment never came. It ordered nothing, and only that is said: what the card's bank did is not known here. */
const UNPAID_SAY = endedPressSay("not_paid");
const UNPAID_START_STEP = `Tell the person: "${UNPAID_SAY}" The same page still holds. Then run next. It only reads. Never prepare another Start while this page is open.`;
const WATCH_UNPAID_STEP = `Run next in the background again, then tell the person: "${UNPAID_SAY}" The same page still holds. It only reads. Never prepare another Start while this page is open.`;
const worksStep = (run: string, watch: boolean): string => `${watch ? "Run next in the background again, then tell" : "Tell"} the person: "${WORKS_SAY}" Show them that run's page: ${runPage(run)} That press ordered nothing. The same page still holds, and they may press Start there again once that run is over. ${watch ? "" : "Then run next. "}It only reads. Never prepare another Start while this page is open.`;
const WATCH_STOPPED_STEP = "Only this wait was stopped, not the Start page and no run. Run next in the background again: it only reads, and it finds the run if they pressed. Never submit again.";
const WATCH_FIND = "If they did, ask: \"May I list this workspace's runs to find it?\" With their yes use rightnow runs, confirm its ID with them and follow it. Never submit again by yourself.";
/** The watch lasts as long as its page. What the last look saw decides the words, and nothing says that no run started. */
function watchOverSay(seen: { until: string; paying: boolean; refused: boolean; unpaid?: boolean } | undefined, over: boolean): string {
  if (!seen || !over) return "This wait knows nothing of that Start any more. It answers for 24 hours, and only the sign-in that prepared the page. The person may have pressed Start all the same.";
  const last = seen.paying ? "Start was pressed, and its card payment was still open at the last look."
    : seen.unpaid ? "At the last look that Start was not paid, so there was no order."
    : seen.refused ? "At the last look the page had refused the press, and that press ordered nothing." : "No press was seen up to the last look.";
  return `The Start page reported a press until ${untilUtc(seen.until)}, and that time is over. ${last}`;
}
const watchOverStep = (seen: { until: string } | undefined, over: boolean): string =>
  `Tell the person that you no longer watch that page, and ask whether they pressed Start. ${WATCH_FIND}${seen && over ? " If they did not and still want the run, run the same rightnow check again: it prepares a new page." : ""}`;
/** The check of a setup whose Start page is open, where this computer does not know that page. Its link is in the chat then and nowhere else. Nobody signs in again for its loss: the dashboard has a Start page of its own. */
const OPEN_START_STEP = "A Start page for this model and these GPUs is open already, so no second one was prepared. It holds nothing and costs nothing unless somebody presses Start there. Ask the person whether they pressed Start there. If they did, ask: \"May I list this workspace's runs to find it?\" With their yes find it with rightnow runs and confirm its ID with them. If not, its link is the one shown earlier in this chat: give them that one again. The rule for the answers, the sizes, the goals and the usual load can be changed on that page before Start. If that link is gone, the Start page in the console takes the same order, or run this same check again after data.start_pending.expires_utc. Never sign in again for it. Never submit again.";
/** The same where this computer kept the page: it opens with the very settings of this check, and its link and its wait stand in the answer. */
const KNOWN_START_STEP = "A Start page for these very settings is open already: it is the link in human. It holds nothing and costs nothing unless somebody presses Start there. Show the original link and run next to read its status. Follow only the run it confirms. Never prepare another one for these settings. Never submit again.";
/** An open page with other settings beside the one that comes now. Only one of the two is to be pressed. */
const otherPage = (old: OpenPage, link: string) => ({ link: old.link, expires_utc: new Date(old.until_ms).toISOString().replace(/\.\d+Z$/, "Z"), differs: differs(old.link, link),
  says: `An earlier Start page for this model and these GPUs is open too. What differs there: ${differs(old.link, link)}. It holds nothing and costs nothing unless somebody presses Start there. Press Start on one of them only.` });
const openingStep = (until: string, resume: boolean) =>
  `Tell the person "${openingSay(until)}" ${resume ? "Keep waiting with next. It only reads this Start." : "Run next: it only reads the runs of this workspace. Once the run for this model stands there, confirm its ID with them. Never submit again."}`;
const openStartStep = (pending: NonNullable<ReturnType<typeof pendingStart>>) => pending.waiting_for === "opening" ? openingStep(pending.tries_until_utc, false) : pending.waiting_for !== "payment" ? OPEN_START_STEP
  : "Start was pressed for these settings already, and its card payment is still open, so no second page was prepared. Ask the person to finish it on that page. If their card was refused, they can pay with another card on that same page. Then ask: \"May I list this workspace's runs to find it?\" With their yes find it with rightnow runs and confirm its ID with them. Never submit again.";
/** Its step for an agent, which reads data and never the row. */
const UNREAD_MODEL_STEP = "Hugging Face did not give RightNow this model. Check its name and revision there, then run the same check again.";

// Check says the same session already has a review for this public ask.
// A plain workspace URL has no start_ref. Never turn it into a fresh invitation.
function pendingReview(r: Answer<Record<string, unknown>>, read: CheckData, selection: Parameters<typeof startAskDigest>[0], spot: Spot = OURS) {
  if (r.body?.start_pending === undefined) return null;
  const pending = pendingStart(r.body.start_pending);
  if (!pending || r.status !== 200 || r.body.start_return !== true || read.start_open !== true ||
      (read.reach !== "quote_at_once" && read.reach !== "quote_by_hand") || !startAskDigest(selection, read, spot)) {
    throw new CliError("order_invalid", "The check could not confirm the pending Start.",
      "refused", "Keep the original Start page and wait. Confirm the workspace and exact run ID before continuing. Do not submit again.",
      { data: { start_unconfirmed: true, review_required: true } });
  }
  return pending;
}

function pendingReviewText(pending: NonNullable<ReturnType<typeof pendingStart>>, known = ""): string {
  if (pending.waiting_for === "opening") return `${openingSay(pending.tries_until_utc)} Keep waiting or check the Start page for the result.`;
  return [
    `A Start page for this model and these GPUs was prepared earlier. ${known || `It is open until ${pending.expires_utc}.`}`,
    pending.waiting_for === "payment" ? "Start was pressed there, and its card payment is still open. Finish the payment on that page." : known ? "It opens with these very settings, and nothing is held or charged unless somebody presses Start there. Its link stands below." : "Go back to that page and press Start there. If you cannot find it, use the Start page in the console.",
    ...(pending.waiting_for === "payment" || known ? [] : ["The rule for the answers, the sizes, the goals and the usual load can be changed on that page before Start.", "For other settings, use the Start page in the console."]),
    "If you already pressed Start, confirm the workspace and exact run ID. Do not submit again.",
  ].join("\n");
}

/**
 * A check's reach as a person reads it: a run RightNow does not start says so, with its reason on its own line below
 * (`notYet`: every GPU type asked has a reason), else the road's word and why no run takes it.
 */
function reachWords(c: CheckData, notYet: boolean, said?: Stop | null): string {
  if (notYet || c.reach === "not_yet") return REACH_WORDS.not_yet;
  const why = said ? ` (${clauseOf(said.fact)})` : c.why !== null && c.why !== "unknown" ? ` (${CANNOT_RUN_WORDS[c.why]})` : "";
  // An unnamed cause cannot identify the GPU, a file or a weight format.
  if (c.reach === "cannot_run" && why === "") return c.declined_reason === "model_unreadable"
    ? UNREAD_MODEL
    : "the run cannot start. The check did not confirm why";
  return `${c.reach === "unknown" ? "unknown" : REACH_WORDS[c.reach]}${why}`;
}

// A quote does not establish fit. Match each requested pair to its own returned verdict.
// The local benchmark records concurrency only here. An equal load says nothing about the metric or result.
function checkCoverage(ask: ReturnType<typeof oneJobAsk>, reported: ReturnType<typeof readCandidates>) {
  const unconfirmed = ask.candidates.filter(pair => !reported?.some(row =>
    row.gpu_kind === pair.gpu_kind && row.gpu_count === pair.gpu_count && row.fit.verdict !== "unknown"));
  const loads = ask.yoursToday?.loads;
  const concurrency = Array.isArray(loads) ? loads.flatMap(row => {
    const n = obj(row).concurrency;
    return typeof n === "number" ? [n] : [];
  }) : [];
  return {
    ...(unconfirmed.length ? { unconfirmed_fits: unconfirmed } : {}),
    ...(concurrency.length ? { yours_today_loads: {
      concurrency,
      ...(ask.target ? { target_concurrency: ask.target.at_load, includes_target_concurrency: concurrency.includes(ask.target.at_load) } : {}),
    } } : {}),
  };
}

/**
 * A check as a person reads it: the marked line, the rows, then `extra` (each GPU type, and At most), and last the open run
 * this model already has, when RightNow names one. A run RightNow does not start (`notYet`) reads under the neutral mark:
 * its reason is RightNow's answer, never a failure of the check.
 */
function checkText(c: CheckData & ReturnType<typeof checkCoverage> & { places?: Place[] }, asked: { model: string; candidates: readonly Candidate[]; /** This machine's own card, by its own name. */ card?: string | undefined; target: Target | null; said?: Stop | null; /** Why these GPUs do not start, where another setup does. */ shut?: string; /** What Start still needs, in place of its own word. */ start?: string | undefined }, notYet: boolean, extra: readonly string[], unresolved: boolean, review: "revision" | "browser" | "closed" | "pending" | "funds" | null, width = 80, underNo?: string): string {
  // The step an order would take next: no order exists yet, so it reads as what follows once ordered, and a check no
  // run can take (or that does not start) names none.
  const noRun = notYet || c.reach === "cannot_run" || c.reach === "not_yet" || c.step?.code === "cannot_run";
  // Start says by itself how a run is paid, so no second sentence says it beside one.
  const step = c.step && !noRun && !review && c.start_open !== true ? stepLine(c.step) : null;
  const canQuote = !noRun && c.reach === "quote_at_once";
  const reach = c.open_order_id ? "a run for this model on these GPUs is open already"
    // Their own GPUs take it, so the word names the place that waits.
    : review === "closed" && c.start_stop === "runs_going" && c.places?.some(place => place.where === "theirs" && place.open) ? "On our GPUs one of your runs has to end before the next one starts."
    : review === "closed" ? c.start_stop ? c.pass_by || c.start_stop === "waits_for_our_look" || c.start_stop === "limit_reached" || c.start_stop === "runs_going" ? startStopMeaning(stopOf(c)!).split(/(?<=\.) /)[0]! : startStopMeaning(stopOf(c)!)
    : c.because ? c.because.says : asked.shut ? asked.shut : c.start_open === false ? START_CLOSED : "Start could not be confirmed."
    : review === "pending" ? "an existing Start review is pending"
    : review === "funds" ? "add funds first"
    : review === "revision" ? "confirm the revision before Start"
    : review === "browser" ? asked.start ?? "the owner orders it in the browser"
    : canQuote && c.model_public === false ? "owner review required"
    : canQuote && unresolved ? "confirm the workspace first"
    : canQuote && c.at_most_cents === undefined ? "price unavailable. Review At most before Start"
    : canQuote && c.unconfirmed_fits ? "can be ordered today. Review GPU fit before Start"
    : reachWords(c, notYet, asked.said);
  const stopped = hasNo(c.checked) && (noRun || review === "closed");
  const fact = stopped && !notYet ? noRun ? asked.said?.fact ?? c.because?.says ?? reach : reach : null;
  const repeated = reach === REACH_WORDS.quote_at_once && c.checked?.some(row => row.id === "setup_open" && row.said === "yes");
  const mark = stopped ? marks().going : c.reach === "cannot_run" ? marks().failed : notYet || c.reach === "not_yet" || c.unconfirmed_fits || asked.start || c.open_order_id ? marks().going : marks().done;
  const heading = c.unconfirmed_fits ? `Check for ${asked.model} with` : `Checked ${asked.model} on`;
  const loads = c.yours_today_loads;
  const note = loads?.includes_target_concurrency === false ? `. No measurement at the target load of ${loads.target_concurrency}.`
    : loads?.includes_target_concurrency === true ? ". This check does not evaluate the target." : "";
  // The kit row below says where the kit runs, and the payment stands under its figure.
  const payment = paysAtStart(c);
  const about = (c.about_run ?? []).flatMap(line => line.startsWith(KIT_IS_FOR) ? [kitMadeFor(asked.candidates.length === 1 ? gpuName(asked.candidates[0]!.gpu_kind) : null), ...(c.kit_covers && !c.no_kit ? [c.kit_covers] : [])] : [line]).filter(line => line !== payment && !line.startsWith(`${AT_MOST} `) && !(line === NO_KIT_BUILD && extra.some(row => row.endsWith(NO_KIT_LINES[0])))).map(line => fitHint(line, width));
  // Whether it fits and what it can cost at the most are the answer, so they stand first, and what a run means stands under them.
  // Only the rows that stand first take a line away here. The rows after them give way to what is said of the run, below, so nothing is left out of both.
  const ends = extra.findIndex(row => !row.startsWith("  ")), first = c.before_start || about.length ? extra.slice(0, ends < 0 ? extra.length : ends) : [], details = about.filter(line => !first.includes(line));
  const told = c.before_start ? [fitHint(c.before_start, width), ...details] : details, fits = first.filter(row => /^ {2}\d+x /.test(row));
  // What was asked about, in the run's own words: the target is an input and a stop rule.
  const of = rows([
    ["target", asked.target ? targetWords(asked.target) : null],
    ["Yours today", loads ? `${loads.concurrency.join(", ")} at once${note}` : null],
    ["start", stopped || repeated ? null : reach],
    ["gain", c.gain_state === "measured" ? "measured on this model" : null],
    ["once ordered", step === null ? null : step.replace(/^\s*next step: /, "")],
  ]), ordered = first.length && step !== null ? of.splice(-1) : [];
  return [
    `${mark} ${heading} ${asked.card ?? candidateWords(asked.candidates)}. ${review === "pending" ? "This check placed no order." : "No order placed."}`,
    ...checkedLines(c.checked, [fact, underNo].filter(Boolean).join("\n"), marks(), width),
    ...(first.length ? [] : told),
    // A run no GPU here can take needs no word about its fit: the reason is on its own row.
    ...(c.reach === "cannot_run" || (hasMemory(c.checked) && asked.candidates.length === 1) ? [] : rows([["Fit unconfirmed", c.unconfirmed_fits?.map(pair => candidateWords([pair])).join(", ")]])),
    ...of,
    // What a payment means stands before the step that asks for one.
    ...fits, ...first.filter(row => !fits.includes(row)), ...(first.length ? [...told, ...ordered] : []),
    // What stands above about the run is not said a second time beside the total.
    ...extra.slice(first.length).filter(row => !about.includes(row)),
    ...(c.open_order_id ? openRunLines(c.open_order_id) : []),
  ].join("\n");
}

export interface OrderData {
  id: string;
  state: (typeof ORDER_STATES)[number] | "unknown";
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  waiting_on: WaitingOn;
  /** The run's page in the console, where the owner pays or presses Start: RightNow's own site only. */
  link: string;
  /** The order's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  /** The run's page as the API named it (run_url), always read back through orderPage: RightNow's own site only. */
  run_url: string;
  /** Why no run can take it, on an order declined at its ask: the road's closed word, or null. */
  why: (typeof CANNOT_RUN_WHY)[number] | "unknown" | null;
  /** Why RightNow declined it at its ask, or null. */
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
}

/** An asked run's state as a person reads it. The JSON keeps RightNow's word. */
const ORDER_STATE_WORDS: Readonly<Record<OrderData["state"], string>> = { requested: "asked", quoted: "ready to start", declined: "declined", unknown: "unknown" };

/** A stored order as the CLI hands it on. An answer without an order id the CLI can use is no answer. */
export function readOrder(b: Record<string, unknown>): OrderData {
  if (typeof b.id !== "string" || !ID.test(b.id)) throw new CliError("server", "The response did not confirm a run ID.", "network",
    "Confirm the original workspace and run ID. Do not submit again.", { data: { start_unconfirmed: true } });
  const opt = <T extends string>(v: unknown, list: readonly T[]) => (v === undefined || v === null ? null : word(v, list));
  const page = suppliedOrderPage(b.pay_url, b.id, b.run_url);
  const view = orderPage(b.run_url ?? page?.replace(/\?tab=kit#run-kit$/, ""), b.id);
  return {
    id: b.id,
    state: word(b.state, ORDER_STATES),
    unquoted: opt(b.unquoted, UNQUOTED),
    gain_state: opt(b.gain_state, GAIN_STATES),
    waiting_on: waitsOn(b.waiting_on, readStep(b.step)),
    link: page ?? view,
    step: readStep(b.step),
    run_url: view,
    why: opt(b.why, CANNOT_RUN_WHY),
    declined_reason: opt(b.declined_reason, DECLINED_REASONS),
  };
}

/** The folder a run's kit goes in when nobody names one: its own, under ~/rightnow. */
export const runFolder = (id: string) => `~/rightnow/${id}`;

/**
 * The order ask's idempotency key: "o" plus 40 hex of the sha256 of the exact body. RightNow keeps a key per sign-in
 * session, and a session asks for one order at most, so the same body asked again from the same sign-in after a lost
 * answer carries the same key whenever it is sent, and RightNow gives the first answer back instead of a second order.
 * No clock goes into it: a retry a second past the hour is the same ask. A different body reads as a different key.
 */
export function idempotencyKey(body: Record<string, unknown>): string {
  return "o" + createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 40);
}

// Keep the action with the read through detail merges, outside its JSON.
const END_FACE = Symbol("end face");
/** The same for a run whose versions fell for their answers. Only its sentence is taken: title and next step are this command's own (run-agent.ts CHECK_NOT_PASSED). */
const END_FACT = Symbol("end fact");
interface OrderWords { [END_FACE]?: Face; [END_FACT]?: Face; says?: Says; kit_waits?: KitWaits }
export interface RunRow extends OrderWords {
  id: string;
  /** Resolved model commit only. A list row cannot establish a requested pin. */
  hf_revision?: string;
  model: string | null;
  gpu_name: string | null;
  gpu_count: number | null;
  engine: string | null;
  engine_version: string | null;
  state: string;
  kit_state: string;
  /** Who the run waits on before it measures, or null from an API that does not say. */
  waiting_on: WaitingOn;
  /** The run's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  created_utc: string | null;
  /** As on a run read (RunData), when the list row says it. */
  held_at?: string;
  buyer_stopped?: true;
  run_cancelled?: true;
  kit_not_taken?: true;
  /** The one name of the end, the same word for the page, the mail and this CLI. */
  end_name?: EndName;
  agent_end?: AgentEnd;
  /** Beside our_fault alone: our test files did not reach the person's own computer in time (run-agent.ts). */
  slow_line?: true;
  /** Beside cannot_start alone. */
  agent_end_why?: CannotStart;
  /** Only where RightNow says that the run is on the customer's own machine, and where that machine stands (run-own.ts). */
  runs_on?: "theirs";
  own_run?: OwnRun;
  /** While RightNow looks why the run ended: by when its money is back. Never beside a name of the end (run-look.ts). */
  our_look?: OurLook;
  /** Why a run on the customer's own GPUs found out nothing, beside its end_name. */
  own_end_why?: OwnNoResult;
  /** RightNow ended it before it began, and nobody cancelled it. */
  end_why?: OurEnd;
  /** How many tries a run without a gain had, as its page counts them. Absent where RightNow names no count. */
  tries?: number;
  /** While the run goes on: it asks its owner something. What it asks and by when, where the row says it. */
  asks?: true;
  question?: Asked;
}

/**
 * How a run ended, as RightNow's own closed facts, each present only when it holds:
 * A row of the run list carries no end of its own: there the order's one name of its end (end_name) says the first two.
 * - buyer_stopped: the buyer's Stop ended it. The run host says so in its own last event (events: source host, step
 *   host_ended, action buyer_stopped) if the order has no stronger reason, or the order's hold settled as a stop
 *   (stop_settle.reason stopped), or the order read's own end says `stopped`, where the read carries it.
 * - run_cancelled: the buyer cancelled it before it started (the order's own run_cancelled, or its end
 *   `run_cancelled`), where the read carries it.
 * - kit_not_taken: the order read's end `kit_not_taken`: its result was read and no kit is sold for it, so no payment
 *   is asked and no kit comes, whatever its state and kit_state still read.
 * A result's end `cancelled` alone is no proof of either: RightNow stores it for its own cancel too.
 */
function endFacts(b: Record<string, unknown>): { buyer_stopped?: true; run_cancelled?: true; kit_not_taken?: true } {
  // A stop requested after a gain was confirmed can leave that result intact. Only a failed run
  // takes its reason from the host event. An explicit end or settled stop still rules out a kit action.
  // An earlier host can have stopped before the current attempt. Only the
  // last host event can explain the end, and never over the order's own reason.
  const host = b.state === "failed" ? objects(b.events).findLast(e => e.source === "host") : undefined;
  const hostStop = host?.step === "host_ended" && host.action === "buyer_stopped" &&
    b.end == null && b.run_cancelled !== true && obj(b.stop_settle).reason == null &&
    obj(obj(b.result).end).result !== "failed_ours" &&
    (b.attempt == null || host.attempt == null || host.attempt === b.attempt);
  return hostStop ? { buyer_stopped: true } : orderEnd(b);
}

const endNameOf = (b: Record<string, unknown>): { end_name?: EndName } => {
  const end_name = readEndName(b.end_name);
  return end_name === undefined ? {} : { end_name };
};
/** How many versions a run tried, or undefined where RightNow names no count that holds together. */
function triedOf(d: RunRow | RunData): number | undefined {
  if (!("live" in d) || !d.live) return "tries" in d ? d.tries : undefined;
  const n = d.live.agent_work?.tries;
  return nothingTried(d.live) ? 0 : n || undefined;
}
/**
 * The one title of a run that ended without a kit, over its block and its row, in a list, a watch and a wait, and alike
 * whether RightNow sent its own sentences or not. Our agent's end says it where there is one, and the order's name only
 * where there is none. "No faster version found" stands only where every version was compared: never where nothing was
 * tried, and never beside a sentence that names another reason. `said`: that sentence, where no agent's end is behind it.
 */
function endTitle(d: RunRow | RunData, said?: Pick<EndWords, "line"> | null): string | null {
  const face = d[END_FACE], none = END_NAMES.no_gain, name = d.end_name && d.end_name !== "gain" && d.end_name !== "no_gain" ? END_NAMES[d.end_name] : null;
  if (face?.fact.startsWith(UNPACKED_LINE)) return UNPACKED.head;
  const agent = d.own_end_why || (face && !ofAgent(face)) ? null : agentEndWords(d);
  // Where the agent's end says only that the run ended before a try, the order's name can say the same more plainly.
  if (agent && !(agent.head === UNTRIED.head && d.end_name === "nothing_tested")) return agent.head;
  if (name !== null) return name;
  if (d.state !== "no_gain") return d.state === "failed" && said ? END_NAMES.ours : null;
  return d.own_end_why || triedOf(d) === 0 || (face?.end ? face.end !== "no_gain" : said) ? UNTRIED.head : none;
}
/** The title over an end whose sentences RightNow sent itself. */
const facedTitle = (d: RunRow | RunData): string => endTitle(d) ?? (d.state === "failed" || !d.end_name ? UNTRIED.head : END_NAMES[d.end_name]);

function runRow(x: Record<string, unknown>): RunRow | null {
  if (typeof x.id !== "string" || !ID.test(x.id)) return null;
  const revision = resolvedRevision(x.hf_revision);
  const malformed = x.hf_revision != null && !revision;
  const step = malformed ? null : readStep(x.step);
  const held = utcTime(x.held_at), state = stateNow(word(x.state, STATES), step), agent = readAgentEnd(x), whyNot = readCannotStart(x.agent_end_why, agent);
  const row: RunRow = {
    id: x.id,
    // A valid owner/name can be 193 characters. Keep it whole for JSON, MCP and terminal disambiguation.
    model: typeof x.model === "string" && x.model.length <= 193 && isModelId(x.model) ? x.model : s(x.model, 120),
    ...(revision && { hf_revision: revision }),
    gpu_name: s(x.gpu_name, 64),
    gpu_count: n(x.gpu_count),
    engine: runtimeField(x.engine, 24),
    engine_version: runtimeField(x.engine_version, 40),
    state,
    kit_state: malformed ? "unknown" : word(x.kit_state, KIT_STATES),
    waiting_on: waitsOn(x.waiting_on, step),
    step,
    created_utc: s(x.created_utc, 24),
    ...(held ? { held_at: held } : {}),
    ...endFacts(x),
    ...endNameOf(x),
    ...(agent ? { agent_end: agent } : {}), ...(readSlowLine(x, agent) && { slow_line: true as const }),
    ...(whyNot ? { agent_end_why: whyNot } : {}),
  };
  const tries = readTries(x.tries, agent);
  if (tries !== undefined) row.tries = tries;
  if (stopPressed(x)) stopAsked.add(row);
  const own = readOwnRun(x, state, kitOnHold(row));
  if (x.runs_on === "theirs") row.runs_on = "theirs";
  if (own) row.own_run = own;
  sayOwnEnd(row, x);
  if (kitOnHold(row)) { dropEnd(row); delete row.tries; }
  // Nobody is asked anything on a run that is over, held or being stopped.
  if ((state === "waiting" || state === "measuring" || state === "provisional") && !kitOnHold(row) && !stopAsked.has(row) && endedKind(row) === null) Object.assign(row, readAsked(x));
  return currentKit<RunRow>(row, x);
}

/** While RightNow holds a result back, nothing an agent reads names how the run ended. A terminal says none of it either. */
const END_SAID = [END_FACE, END_FACT, "says", "end_name", "again_from", "agent_end", "agent_end_why", "agent_gain", "answers_held", "focus_reached", "last_question", "our_look", "own_end_why", "end_why"] as const;
function dropEnd(d: Pick<RunData, (typeof END_SAID)[number]>): void {
  for (const key of END_SAID) delete d[key];
}
function sayOwnEnd(d: RunRow | RunData, b: Record<string, unknown>): void {
  const look = endedKind(d) === null ? readOurLook(b, d.state) : null, why = readOwnNoResult(b, d.state);
  if (look && !kitOnHold(d)) d.our_look = look;
  // Nobody is named for an end that RightNow still looks at.
  if (d.our_look && "result" in d && d.result?.end === "failed_ours") d.result.end = null;
  if (why && !kitOnHold(d)) d.own_end_why = why;
  const ours = readOurEnd(b.end_why);
  if (ours) {
    d.end_why = ours;
    if (!ourEnd(d)) delete d.end_why;
  }
}
/**
 * Why RightNow ended the run before it began, or null: beside a cancel, or beside the order's own name for it, with no Stop
 * of a person, and nothing of it while the run is held or a person looks at it.
 */
export function ourEnd(d: RunRow | RunData): OurEnd | null {
  const why = readOurEnd(d.end_why), kind = endedKind(d);
  if (why === null || !(kind === "cancelled" || (kind === null && d.state === "failed" && d.end_name === OUR_END_NAME[why]))) return null;
  return !d.kit_not_taken && !kitOnHold(d) && !stopAsked.has(d) && !("result" in d && underReview(d)) ? why : null;
}
/** The short read and the run's page say one word, or none is said. Either one alone is enough. */
function agreeOurEnd(read: RunData, view: RunLive | null): void {
  const short = readOurEnd(read.end_why), live = readOurEnd(view?.end_why);
  const other = (view !== null && (view.stop.requested_at !== null || (view.result !== null && view.result !== "cancelled"))) || (short !== null && live !== null && short !== live);
  if (!short && live) read.end_why = live;
  if (!short && !live || (ourEnd(read) && !other)) return;
  delete read.end_why;
  if (read.live) read.live = { ...read.live, end_why: undefined };
}

/**
 * A run's state as its newest verify says it: a run that once verified whose newest verify measured below RightNow's
 * numbers, or failed (its step check_below), reads confirmed, never verified. Every other state as RightNow sent it.
 */
function stateNow(state: (typeof STATES)[number] | "unknown", step: Step): (typeof STATES)[number] | "unknown" {
  return state === "verified" && step?.code === "check_below" ? "confirmed" : state;
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// The closed words of rightnow-run-event.v1 (uk-run-event.v1 before 2.0.0) that `rightnow run` hands on.
const GRADES = ["exact", "tiny"] as const;
const METRICS = ["tokens_per_second_per_user", "first_token_ms"] as const;
const ROW_STATES = ["provisional", "confirmed"] as const;
const RUN_ENDS = ["gain_confirmed", "no_kernel_gain", "failed_ours", "cancelled"] as const;

/** A closed word, null when the member is absent or null, `unknown` when it is a word this CLI does not list. */
const maybe = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === undefined || v === null ? null : word(v, list));
/** A whole number from 0 to `max`, else null. */
const whole = (v: unknown, max: number) => {
  const x = n(v);
  return x !== null && Number.isInteger(x) && x >= 0 && x <= max ? x : null;
};

export interface ResultRow {
  metric: (typeof METRICS)[number];
  percentile: number | null;
  /** Requests open at once while it was measured. */
  concurrency: number | null;
  stock: number | null;
  ours: number | null;
  state: (typeof ROW_STATES)[number] | "unknown" | null;
}

export interface RunResult {
  converted_copy?: MeasuredCopy;
  grade: (typeof GRADES)[number] | "unknown" | null;
  headline: ResultRow | null;
  rows: ResultRow[];
  end: (typeof RUN_ENDS)[number] | "unknown" | null;
  /**
   * RightNow's own yes that the tested outputs were identical to stock's (same tokens, same stopping point), present only
   * when it sends one. The one ground for saying identical: never the grade's word alone, a try or the live view.
   */
  identical_on_tested?: boolean;
  /** Stock and the best at the judged load with both rates on the gain's own basis, present only when RightNow sends it. */
  best?: LiveBest;
  /** The GPU driver the run measured on, as RightNow read it on the run's machine, present only when it sends one. */
  driver_version?: string;
}

/** A GPU driver's version as a driver names it (580.95.05): digits in up to four dot-separated parts, and nothing else. */
const DRIVER_VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;

/** One row of a run event: a metric this CLI names, and numbers. A row of any other metric is dropped. */
function resultRow(v: unknown): ResultRow | null {
  const r = obj(v);
  if (!METRICS.includes(r.metric as (typeof METRICS)[number])) return null;
  return {
    metric: r.metric as (typeof METRICS)[number],
    percentile: whole(r.percentile, 100),
    concurrency: whole(r.concurrency, 1_000_000),
    stock: n(r.stock),
    ours: n(r.ours),
    state: maybe(r.state, ROW_STATES),
  };
}

/**
 * A run's result as the CLI hands it on, read member by member from the run's newest run event (rightnow-run-event.v1, or uk-run-event.v1) (the one
 * GET /optimizations/{id} answers as `result`): the grade's word, the headline and rows as closed words and numbers,
 * how the run ended, and when RightNow sends them, its yes on identical outputs and its best on the gain's basis.
 * Nothing else of the server's object passes (no sentence, no other member), so no text the
 * server wrote reaches an agent.
 */
export function runResult(v: unknown): RunResult | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const rows = (Array.isArray(r.rows) ? r.rows.slice(0, 64) : []).map(resultRow).filter((x): x is ResultRow => x !== null);
  const best = readBest(r.best), converted_copy = measuredCopy(r.converted_copy);
  return {
    ...(converted_copy && { converted_copy }),
    grade: maybe(obj(r.grade).word, GRADES),
    headline: r.headline === undefined || r.headline === null ? null : resultRow(r.headline),
    rows,
    // The event's reason can differ from the settled order. Only read its outcome here.
    end: maybe(obj(r.end).result, RUN_ENDS),
    ...(typeof r.identical_on_tested === "boolean" ? { identical_on_tested: r.identical_on_tested } : {}),
    ...(best !== null ? { best } : {}),
    ...(typeof r.driver_version === "string" && DRIVER_VERSION.test(r.driver_version) ? { driver_version: r.driver_version } : {}),
  };
}

/** A person's sign-in lines on stderr, painted on a real terminal only (core/style.ts). */
const toPerson = (io: Io, lines: readonly string[]): void => io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));

/**
 * For a person the wait for Authorize is a line that moves, as the wait for Start is (person-order.ts). `io.order` is set by
 * a command that orders, and there the sign-in stands on its way. Null: nothing moves here, and the wait is one line of text.
 * `seconds`: how long this wait lasts. A narrow window keeps that number and shortens the words before it.
 */
export function authorizeWait(io: Io, seconds: number, o: { term?: LiveTerminal; ticker?: Ticker; env?: Env } = {}): LiveLine | null {
  if (!personsScreen() || !motionOn(io, o.env, o.term)) return null;
  const line = liveLine(io, o), from = Date.now(), end = () => io.order === undefined ? CTRL_C.signs : CTRL_C.ready;
  const most = seconds % 60 !== 0 ? `${seconds} seconds` : seconds === 60 ? "1 minute" : `${seconds / 60} minutes`;
  line.set(frame => {
    const s = Math.floor((Date.now() - from) / 1000), time = `   ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, whole = `${frame} Waiting for you to press Authorize, up to ${most}${time}`;
    return Bun.stringWidth(`${whole}   ${end()}`) < ((o.term ? o.term.columns() : process.stderr.columns) ?? Infinity) ? whole : `${frame} Press Authorize, up to ${most}${time}`;
  }, end);
  return line;
}
/** The page or code is for the live terminal or the calling host. It never goes to an MCP log. */
async function showAuthorize(io: Io, seconds: number, human: Human, lines: (waits: boolean) => readonly string[]): Promise<() => void> {
  if (io.json) {
    const progress = { event: "sign_in_waits", method: human.code ? "device" : "browser", link: human.link, ...(human.code && { code: human.code }) };
    if (io.approval) await io.approval(JSON.stringify(progress));
    else event(io, progress);
    return () => {};
  }
  const block = lines(!(personsScreen() && motionOn(io)));
  if (io.approval) await io.approval(paintLines(block.join("\n"), colourOn(io.tty?.err === true)));
  else toPerson(io, block);
  const line = authorizeWait(io, seconds), keys = line ? quietKeys() : undefined;
  return () => { line?.stop(); keys?.(); };
}

/** Only once the browser flow starts. Never repeat a name on the terminal. */
export function browserLabelNotice(io: Pick<Io, "json" | "err">, explicitLabel: boolean): void {
  if (explicitLabel && !io.json) io.err("--label is sent on new sign-ins. Use --device to show it on the code page.");
}

/** Until when a code works: by this computer's clock at a person's own terminal, else as HH:MM UTC; null when its expiry does not read. */
export function untilUtc(expiresUtc: string): string | null {
  const t = Date.parse(expiresUtc);
  return Number.isNaN(t) ? null : personsScreen() ? shortTime(t, Date.now()) : `${new Date(t).toISOString().slice(11, 16)} UTC`;
}

/**
 * A code sign-in as a person reads it: the page, the code, who approves it, to confirm it's them if the page asks
 * (approveLines), and until when. The page is the one the sign-in named (verification_uri, never the link that
 * carries the code: a forwarded one-click page is not an approval), and the person sees what they approve.
 */
const codeLines = (pd: { verification_uri: string; user_code: string; expires_utc: string }, retry: string | null = null): string[] =>
  approveLines(pd.verification_uri, pd.user_code, [["Until", untilUtc(pd.expires_utc)], ...(retry !== null ? ([["Browser", `could not start. Try it later: ${retry}`]] as const) : [])]);

/**
 * After a sign-in, in a terminal: setup agent for Claude Code, when no skill is in Claude Code's folder or ours there is
 * from an older rightnow. At the same version, flag differing generated instructions without suggesting a replacement.
 * Return null when ours is up to date, or the file there is not ours.
 */
export function agentSkillLine(here: InstalledSkill | null = skillInPlace()): string | null {
  if (here?.differentSetup) return SKILL_DIFF;
  const line = nextLine(nextStep(["setup", "agent"], null));
  if (here === null) return line;
  return here.from !== null && skillOlder(here.from) ? `its skill is from ${here.from}: ${line}` : null;
}

/** The answer names the workspace itself. Only one that could not be read leaves a step: whoami. */
function loginDone(workspace: { name: string | null; id: string | null }, expires: string, already: boolean, again: Next, io: Io): Result {
  const next = !already && !(workspace.id && workspace.name) ? nextStep(["whoami"], null) : null;
  const signed = `Signed in to ${workspaceSaid(workspace.name)}`;
  return {
    command: "login",
    data: { state: "signed_in", already, workspace, expires_utc: expires, ...renews(again) },
    text: next ? `${signed}\nNext: ${shellLine(next, io)}` : signed,
    ...(next && { next: [next] }),
  };
}

/**
 * A sign-in that waited and is still not approved, in a terminal: its block is already on stderr above. It names the
 * step that has not happened yet (the Allow, the code's approval), never a refusal.
 */
const notYet = (same: "code" | "page", line: string): string =>
  `${marks().going} Still waiting for Authorize on the same ${same}.\nThen run: ${line}`;

/** Over MCP, the seconds a login's poll leaves before the call's end, so its last token call ends in time. */
const POLL_MARGIN_S = 5;

/**
 * The call that finishes a pending sign-in: the same page or code. `renew` is for a call that has neither yet: once one
 * is shown, --new would leave it, or ask for a second sign-in after the first was saved (browserPendingResult, deviceOnce).
 * Always keep an issued code on the device flow. A wait copied from SSH to a desktop must
 * never open a new page. A browser link requested for manual opening also stays manual.
 */
function loginAgain(renew: boolean, request: boolean, method: "device" | "no-browser" | undefined, workspace: string | null): Next {
  const n = nextStep(["login"], null, {
    ...(method && { [method]: true as const }), wait: JSON_BROWSER_WAIT_S, new: renew || undefined,
    request: request || undefined, workspace: workspace ?? undefined,
  });
  return { ...n, arguments: { ...n.arguments, wait: MCP_CALL_WAIT_S } };
}

/**
 * The sign-in to start again after one ended (turned down or expired): the same --new,
 * --request and --workspace as the call that started it, so the owner is asked for the same permission once and the
 * sign-in lands in the same workspace (rules 5 and 6).
 */
interface Retry {
  next: Next;
  device: string;
}

const loginMethod = (p: Parsed): LoginChoice["method"] =>
  bool(p, "device") ? "device" : bool(p, "no-browser") ? "no-browser" : undefined;

const retryOf = (renew: boolean, request: boolean, workspace: string | null, manual: boolean): Retry => ({
  next: loginRetry({ renew, method: manual ? "no-browser" : undefined }, request, workspace),
  device: humanLoginLine(loginRetry({ method: "device", renew }, request, workspace)),
});

/** The line that tries the browser sign-in again, as a person types it: what a code shown as a fallback names. */
const browserAgain = (choice: LoginChoice, request: boolean, workspace: string | null, io: Io): string =>
  shellLine(loginRetry({ renew: choice.renew, method: choice.method === "no-browser" ? "no-browser" : undefined }, request, workspace), io);

/**
 * login --workspace's check of a pair RightNow just issued, before it is saved (session.ts Admit): the workspace RightNow
 * names for that pair's own access token must be the one the pin names. Anything else (another slug, none, no answer)
 * refuses it. None without a pin.
 *
 * `letIn` is the token this process let in last, and for which pin: the look right after the sign-in need not ask
 * RightNow the same question about the same token again.
 */
let letIn: { token: string; pin: string } | null = null;
function pinAdmit(base: string, pin: string | null): Admit | undefined {
  if (pin === null) return undefined;
  return async (creds) => {
    try {
      const r = await call<Record<string, unknown>>(base, { method: "GET", path: "/me", token: creds.access_token, timeoutMs: 15_000, signInStep: true });
      checkProfileIdentity(r.body, creds.workspace.id);
      const slug = slugOf(r.body);
      if (slug === null) return "workspace_unverified";
      if (slug !== pin) return "other_workspace";
      letIn = { token: creds.access_token, pin };
      return null;
    } catch (error) {
      if (error instanceof CliError && error.code === "other_workspace") return "other_workspace";
      return "workspace_unverified";
    }
  };
}

/**
 * The browser sign-in could not start here: the push was refused or never landed, the loopback listener could not bind
 * (or WSL could not reach it), the system opened no page, or the keeper did not start. Only this falls back to the device flow. Once a page is
 * open, a denial, an expiry, a refused exchange or a keeper gone is that answer, never a code.
 */
class BrowserNotStarted extends Error {
  constructor(readonly reason: unknown = null) {
    super("the browser sign-in could not start");
    this.name = "BrowserNotStarted";
  }
}

/**
 * In a person's terminal, before a sign-in's first call to RightNow: one line on stderr at once, and one more if
 * RightNow has not answered after STILL_ASKING_MS, so a slow or silent RightNow never leaves a blank terminal. Nothing
 * under --json or over MCP. `first` null: only that second line, for a call that most often ends at once. Returns what ends the second line's timer, called once the call ends.
 */
function askingRightNow(io: Io, first: string | null = "Asking RightNow for a sign-in..."): () => void {
  if (io.json || io.tty?.err !== true) return () => {};
  if (first !== null) toPerson(io, [`${marks().going} ${first}`]);
  const timer = setTimeout(() => toPerson(io, [`${marks().wait} Still waiting for RightNow to answer...`]), STILL_ASKING_MS);
  timer.unref?.();
  return () => clearTimeout(timer);
}

/** The keeper's own end when its browser could not start: never shown (its output goes nowhere), read by its exit code. */
const keeperNotStarted = (): CliError => new CliError("server", "The browser sign-in could not start here.", "network", "The call that started this one shows a code instead.");

/**
 * The browser record that still waits for this address, scope and workspace pin (login --workspace; null: none): this
 * same CLI's keeper wrote it, its pid is alive and its expiry has not passed. An elapsed page is ignored. A page with
 * another pin, or none, is never this call's: it starts a keeper of its own, whose page the record then names.
 * `outcome` on a live record means a keeper already ended: the watcher reads it, this function does not.
 */
function liveBrowser(base: string, env: Env, scope: SignInScope, pin: string | null): BrowserPending | null {
  const r = store.readPending(env);
  if (r === null || !("method" in r) || r.api !== base || r.scope !== scope || !samePin(r, pin)) return null;
  return stillWaits(r) ? r : null;
}

/** Whether a waiting sign-in's record names this same --workspace pin (none and none are the same). */
const samePin = (r: { workspace?: unknown }, pin: string | null): boolean => (typeof r.workspace === "string" ? r.workspace : null) === pin;

/** Never clear a record outside the settle lock. A newer page may already have taken its place. */
function stillWaits(r: BrowserPending): boolean {
  return !!r.outcome || r.pid === process.pid || Date.parse(r.expires_utc) > Date.now();
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether a browser record's keeper is gone: its pid no longer runs, or it now names a process that started after the
 * record was written (Windows gives a pid to a new process soon), which cannot be the keeper that wrote it. The keeper
 * writes its record after it starts, so its own start is never past the record's time by more than that time's
 * rounding to the second. Where a start cannot be read, a process that runs is enough.
 */
function keeperGone(r: BrowserPending): boolean {
  if (r.pid === process.pid) return false;
  if (!pidAlive(r.pid)) return true;
  const began = processStartedMs(r.pid);
  const written = Date.parse(r.started_utc);
  return began !== null && Number.isFinite(written) && began > written + 2_000;
}

/**
 * A later `login --json` (or an MCP call) while a browser sign-in waits: watch the record every 100 ms (one look reads
 * one small file, 0.06 ms) until it turns into credentials, an outcome, or the time is up. The keeper does the waiting
 * on the callback; this only reads.
 * `before` is the refresh token saved when the login command began (null: none), so the answer can tell a new sign-in
 * from the one that was already here. `link` is the page this call came to watch, as its record named it: only the
 * sign-in redeemed with that page's request id answers it. A record that names another page (a `login --new` since,
 * from any terminal on this config folder) is this page's record gone: its outcome, link and scope are never read,
 * cleared or handed back here.
 */
async function watchBrowser(base: string, env: Env, scope: SignInScope, waitS: number, again: Next, io: Io, explicitLabel: boolean, before: string | null, link: string, retry: Retry, end: number | null, fresh = false, opened: Opened = { failed: false, known: true }): Promise<Result> {
  const deadline = Math.min(Date.now() + waitS * 1000, end ?? Infinity);
  const page = requestIdOf(link);
  /** The record of the page this call watches, or null when the record is gone or names anything else. */
  const own = (): BrowserPending | null => {
    const r = store.readPending(env);
    return r !== null && "method" in r && r.link === link ? r : null;
  };
  const gone = () => pageGone(base, env, scope, again, retry.next, io, end, before, page);
  const record = own();
  // The page this call came to watch is already gone: its answer is the sign-in saved, or none. Never a code instead.
  if (record === null) return gone();
  if (!record.outcome) browserLabelNotice(io, explicitLabel);
  const finish = !record.outcome && waitS > 0
    ? await showAuthorize(io, waitS, approveInBrowser(record.link, base, again, record.expires_utc),
        waits => browserLines(record.link, waits ? waitS : 0, again.arguments["no-browser"] !== true, retry.device))
    : undefined;
  try {
    for (;;) {
      const r = own();
      if (r === null) return gone();
      if (r.outcome || keeperGone(r)) {
        // The save or outcome may have landed during the process check.
        const now = own();
        if (now === null) return gone();
        await store.dropPending(() => {
          const current = own();
          return current !== null && current.pid === now.pid && current.outcome === now.outcome;
        }, env);
        if (now.outcome) throw browserError(now.outcome, again, retry);
        throw signInEnded(again);
      }
      // No page came up on the screen, so an agent's person has nothing to press yet: the link goes to them now.
      if (Date.now() >= deadline || io.signal?.aborted || (io.json && opened.failed)) {
        return browserPendingResult(base, env, r, again, io, fresh, waitS > 0, opened.failed);
      }
      await Bun.sleep(Math.min(100, Math.max(1, deadline - Date.now())));
    }
  } finally { finish?.(); }
}

/**
 * The request id a browser page's link carries in its fragment, or null when the link names none. The keeper saves its
 * sign-in with this id (its hash, on disk only), so a watcher finds that page's sign-in and no other.
 */
function requestIdOf(link: string): string | null {
  const at = link.indexOf("#");
  const id = at < 0 ? "" : link.slice(at + 1);
  return REQUEST_ID.test(id) ? id : null;
}

/**
 * A browser sign-in's record is gone: signed in only when the sign-in saved here was redeemed with this page's request
 * id (`page`: the keeper exchanged, saved and cleared it). Any other end reads as the sign-in failed: a dead keeper
 * with no credentials, an Allow on another page of this machine, another terminal's code, or `login --new` in another
 * window. Their sign-in stays saved, but it is never this page's answer. A page that asked for the order scope is
 * answered only by its own sign-in when RightNow says that sign-in holds it (GET /me with its own access token, never
 * whatever is saved here now), and `already` is true when the saved sign-in is the one that was here when the login
 * command began (`before`), never one this call made.
 */
async function pageGone(base: string, env: Env, scope: SignInScope, again: Next, retry: Next, io: Io, end: number | null, before: string | null, page: string | null): Promise<Result> {
  const creds = page === null ? null : await store.readRedeemed(page, env);
  if (creds && creds.api === base) {
    if (scope === REQUEST_SCOPE) await byEnd(end, (signal) => holdsOrderScope(base, creds, retry, signal), again, io.signal);
    const already = before !== null && creds.refresh_token === before;
    return loginDone(creds.workspace, creds.expires_utc, already, again, io);
  }
  throw signInEnded(again);
}

/**
 * The `--json` answer (and the human block) of a browser sign-in that still waits: method browser, no code to type. A
 * person reads the block once: on stdout, or on stderr above when this call `waited` on it.
 */
function browserPendingResult(base: string, env: Env, r: BrowserPending, again: Next, io: Io, fresh: boolean, waited = false, failed = false): Result {
  // Nothing opened this page here. Its line keeps saying so, so a later answer never counts on a page that nobody sees.
  const unseen = failed || again.arguments["no-browser"] === true;
  // The page already exists. Repeating --new would abandon it, even if the
  // owner pressed Authorize between this response and the next invocation.
  const next = again.arguments.new === true || failed ? loginAgain(false, r.scope === REQUEST_SCOPE,
    unseen ? "no-browser" : undefined, r.workspace ?? null) : again;
  const data = {
    state: "pending",
    method: "browser",
    link: r.link,
    expires_utc: r.expires_utc,
    new_code: fresh,
    approve_by: "workspace_owner",
    scope: r.scope,
    user_code: null,
    verification_uri: null,
    verification_uri_complete: null,
  };
  const human = approveInBrowser(r.link, base, next, r.expires_utc);
  if (io.json && unseen) return { command: "login", data: { ...data, next_step: unseenStep(human), resume: next }, human };
  if (io.json) return { command: "login", data: { ...data, next_step: pendingStep(human) }, human, next: [next] };
  const line = humanWaitLine(human.wait_command, io);
  const text = waited ? notYet("page", line) : [...approveLines(r.link, null), `Then run: ${line}`].join("\n");
  return { command: "login", data, text, next: [next] };
}

/**
 * The browser listener runs in a detached keeper for a CLI or MCP call. Embedded callers can own it directly. Only a
 * start that fails (BrowserNotStarted: the push, the bind, the keeper) is the caller's to map to the device flow; once
 * the listener holds, a denial, an expiry or a failed exchange is an answer, not a fallback. With `pin` (login
 * --workspace) the keeper is handed the same pin, and the pair is checked against it before it is saved (pinAdmit). The
 * request lives as long as this listener waits (60 to 600 s), so the console's page ends with it (S10).
 */
async function runBrowser(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, renew: boolean, request: boolean, explicitLabel: boolean, noBrowser: boolean, before: string | null, pin: string | null = null, stood?: Stands | null, windowS = REQUEST_WINDOW_S): Promise<Result> {
  const who = label ?? defaultLabel(process.platform, process.arch, env);
  const retry = retryOf(renew, request, pin, noBrowser);
  // Only the caller whose keeper published the page opens it. It knows the exact
  // request before an immediate approval can consume the record.
  if ((io.json || io.approval) && env.RIGHTNOW_LOGIN_KEEPER !== "1") {
    const started = await startKeeper(base, env, scope, who, io, noBrowser, renew, pin, windowS);
    const d = started.data as { link: string; new_code: boolean };
    const opened = d.new_code && !noBrowser ? openBrowser(d.link, base, env) : undefined;
    // Nothing came up on this screen. An address and a code work in any browser, so this page ends and they are shown.
    if (opened && await openerFailed(opened)) {
      await store.dropPending(() => {
        const now = store.readPending(env);
        return now !== null && "method" in now && now.link === d.link && !now.outcome;
      }, env).catch(() => false);
      throw new BrowserNotStarted();
    }
    // With --no-browser nobody has seen the new page. An agent gets it at once, and its line in next waits.
    if (waitS === 0 || (io.json && noBrowser && d.new_code)) return started;
    return watchBrowser(base, env, scope, waitS, again, io, explicitLabel, before, d.link, retry, end, d.new_code, opened);
  }
  const waitClamped = requestWindow(waitS > 0 ? waitS : REQUEST_WINDOW_S);
  let bw: BrowserWait;
  const quiet = askingRightNow(io);
  try {
    // Serialize the push and publication, never the wait for Authorize. A second keeper
    // can then stand down before making a second request or opening a second tab.
    const unlock = await store.lockSettle(env, { strict: true });
    try {
      const live = liveBrowser(base, env, scope, pin);
      if (live && !live.outcome && !keeperGone(live)) return browserPendingResult(base, env, live, again, io, false);
      bw = await startBrowser(base, env, scope, who, Date.now(), undefined, shellLine(retry.next, io),
        { windowS: waitClamped, admit: pinAdmit(base, pin), workspace: pin, stood, locked: true });
    } finally { unlock(); }
  } catch (e) {
    throw new BrowserNotStarted(e);
  } finally {
    quiet();
  }
  if (!io.json) browserLabelNotice(io, explicitLabel);
  const finish = io.json ? undefined : await showAuthorize(io, waitS, approveInBrowser(bw.link, base, again, bw.expires_utc),
    waits => browserLines(bw.link, waits ? waitS : 0, !noBrowser, retry.device));
  if (!noBrowser && env.RIGHTNOW_LOGIN_KEEPER !== "1" && await openerFailed(openBrowser(bw.link, base, env))) {
    finish?.();
    bw.close();
    throw new BrowserNotStarted();
  }
  const bounded = Math.min(waitClamped, end === null ? waitClamped : Math.max(0, (end - Date.now()) / 1000 - POLL_MARGIN_S));
  const timer = setTimeout(() => {
    bw.close();
  }, bounded * 1000);
  try {
    const creds = await bw.wait();
    clearTimeout(timer);
    return loginDone(creds.workspace, creds.expires_utc, false, again, io);
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof BrowserEnded) throw browserError(e.outcome, again, retry);
    throw e;
  } finally { finish?.(); }
}

/**
 * The CliError of a browser wait that ended without a sign-in. A turn-down and an expiry name the sign-in to start
 * again (`retry`) with the same --request and --workspace. A workspace refusal stops the handoff.
 */
function browserError(outcome: BrowserOutcome, again: Next, retry: Retry): CliError {
  if (outcome === "access_denied") return endedSignIn("access_denied", "The sign-in was turned down in the browser.", retry.next);
  if (outcome === "expired") return endedSignIn("code_expired", "The sign-in expired before it was authorized.", retry.next);
  if (outcome === "other_workspace" || outcome === "workspace_unverified") return refusedPair(outcome);
  if (outcome === "run_stands_here" || outcome === "offer_stands_here" || outcome === "offer_unread") return standsRefused(outcome, retry.next.arguments.request === true);
  return signInEnded(again);
}

/**
 * A detached copy of this CLI runs the browser listener with RIGHTNOW_LOGIN_KEEPER=1,
 * waiting the page window (normally 600 s). The record it writes tells the watcher where the
 * sign-in stands. On the npm path the real binary is spawned, never the launcher that checked the signature.
 *
 * A keeper never runs the device flow. One whose browser could not start ends at once, and this call then throws
 * BrowserNotStarted: the login command shows a code as a stated fallback, the only one made.
 */
async function startKeeper(base: string, env: Env, scope: SignInScope, label: string, io: Io, noBrowser: boolean, renew: boolean, pin: string | null, windowS: number): Promise<Result> {
  // RIGHTNOW_LOGIN_ENTRY is a test seam: an in-process caller (the MCP tests) runs under a host whose Bun.main is not
  // this CLI's entry, so the test names the entry file the keeper spawns. Nothing else sets it.
  const self = typeof env.RIGHTNOW_LOGIN_ENTRY === "string" && env.RIGHTNOW_LOGIN_ENTRY !== "" ? [process.execPath, env.RIGHTNOW_LOGIN_ENTRY] : selfArgv();
  // --new travels to the keeper: a keeper that read the saved sign-in would answer "already signed in" and never open
  // the browser the person asked for. So does --workspace: the keeper checks the pair against it before it saves it, so
  // an Allow from another workspace never replaces (or revokes) the sign-in saved here (S1).
  const argv = [...self, "login", "--json", "--wait", String(windowS), ...(renew ? ["--new"] : []), ...(noBrowser ? ["--no-browser"] : []), ...(scope === REQUEST_SCOPE ? ["--request"] : []), ...(pin !== null ? ["--workspace", pin] : []), "--label", label];
  const keeperEnv: Env = { ...env, RIGHTNOW_LOGIN_KEEPER: "1" };
  // How the keeper ended, once it has: its exit code (null when a signal or a failed spawn ended it).
  const keeper: { ended: boolean; code: number | null } = { ended: false, code: null };
  let child: ReturnType<typeof spawn>;
  try {
    // The keeper outlives this call, so nothing that this call was handed goes to it.
    keepHandles();
    child = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, ...keeperEnv } });
    child.on("error", () => {
      keeper.ended = true;
    });
    child.on("exit", (code) => {
      keeper.ended = true;
      keeper.code = code;
    });
    child.unref();
  } catch (e) {
    throw new BrowserNotStarted(e);
  }
  // Up to 5 s for the keeper's record (it names the keeper's pid). A keeper that ends first could not start its
  // browser (a refused push, a failed bind): the wait ends at once. The wait is async on purpose: an in-process caller
  // (the MCP server) keeps answering while this waits, and the keeper's own push to RightNow is one of the calls it
  // must be free to answer.
  const started = Date.now();
  for (;;) {
    const r = store.readPending(env);
    // A live keeper for this very API, scope and pin: this call's own, or one a second window started at the same
    // moment (two agents sharing one config folder), so neither call turns the other's open page into a code. A keeper
    // for another scope never answers: its Allow would sign in without the scope this call asked for. Nor does one for
    // another --workspace pin, or none: its pair is checked against that pin, never this call's.
    if (r !== null && "method" in r && r.api === base && r.scope === scope && samePin(r, pin) && r.pid !== process.pid) {
      // A final answer can land before this first read, even if the keeper already exited.
      // Only consume our child's answer, and leave a newer page alone under the lock.
      const outcome = r.outcome;
      if (outcome) {
        if (r.pid === child.pid) {
          await store.dropPending(() => {
            const now = store.readPending(env);
            return now !== null && "method" in now && now.pid === r.pid && now.link === r.link && now.outcome === outcome
              && now.api === base && now.scope === scope && samePin(now, pin);
          }, env).catch(() => false);
          const request = scope === REQUEST_SCOPE;
          throw browserError(outcome, loginAgain(renew, request, noBrowser ? "no-browser" : undefined, pin),
            retryOf(renew, request, pin, noBrowser));
        }
      } else if ((r.pid === child.pid || stillWaits(r)) && !keeperGone(r)) {
        return browserPendingResult(base, env, r, loginAgain(false, scope === REQUEST_SCOPE, noBrowser ? "no-browser" : undefined, pin), io, r.pid === child.pid);
      }
    }
    if (keeper.ended || Date.now() - started > 5_000) break;
    await Bun.sleep(20);
  }
  if (!keeper.ended) {
    try {
      if (child.pid !== undefined && child.pid > 0) process.kill(child.pid);
    } catch {
      // already gone
    }
  }
  // The keeper's own refusal of a closed order gate (400 invalid_scope with --request) is this call's refusal too.
  if (keeper.code === EXIT.refused && scope === REQUEST_SCOPE) throw requestClosed();
  throw new BrowserNotStarted();
}

/**
 * The device flow, with the record naming why it ran. A person reads the page the sign-in named and the code apart
 * (codeLines), never the link that carries the code. A code shown because the browser could not start says so, with
 * the line that tries the browser again: never a silent switch.
 */
async function runDevice(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", choice: LoginChoice, request: boolean, pin: string | null = null, stood?: Stands | null): Promise<Result> {
  try {
    return await deviceOnce(base, env, scope, label, waitS, again, io, end, why, choice, request, pin, stood);
  } catch (e) {
    // The code was spent by a sign-in on this machine whose CLI stopped hard before its save: its record is gone, so a
    // new code starts at once, said in one plain line. Once only.
    if (!spentHere(e)) throw e;
    if (!io.json) toPerson(io, [`${marks().going} The last code was used by a sign-in that did not finish here, so here is a new code.`]);
    return deviceOnce(base, env, scope, label, waitS, again, io, end, why, choice, request, pin, stood);
  }
}

async function deviceOnce(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", choice: LoginChoice, request: boolean, pin: string | null, stood?: Stands | null): Promise<Result> {
  // A code this machine already holds is picked up with no call; a new one is asked of RightNow, said first.
  const quiet = pendingHere(base, env, Date.now(), scope, pin) === null
    ? askingRightNow(io, why === "fallback" ? "Getting a device code..." : undefined)
    : () => {};
  let started: Awaited<ReturnType<typeof start>>;
  try {
    started = await byEnd(end, () => start(base, env, label, undefined, scope, why, pin, stood), again, io.signal);
  } finally {
    quiet();
  }
  const pd = started.pending;
  // The code exists, so what goes on with it is no new sign-in. --request stays: it names the code's own access.
  if (again.arguments.new === true) again = loginAgain(false, request, "device", pin);
  const retry = pd.why === "fallback" ? browserAgain(choice, request, pin, io) : null;
  // Nobody has seen a new code yet. An agent gets it at once to hand it on, and its line in next waits.
  const waitFor = io.json && started.fresh ? 0 : waitS;
  // A resumed code may already have been spent. Only repeat it after the server confirms it is pending.
  let shown = false;
  const wait = { over: (): void => undefined };
  const showCode = async () => {
    if (shown || waitFor <= 0 || io.signal?.aborted) return;
    shown = true;
    wait.over = await showAuthorize(io, waitFor, approveTerminal(pd, again, retry), waits => [...codeLines(pd, retry),
      ...(waits ? [`${marks().going} Waiting up to ${waitFor} s for the owner to press Authorize...`] : [])]);
  };
  if (started.fresh) await showCode();
  const pinned = { ...choice, admit: pinAdmit(base, pin), workspace: pin, onPending: showCode };
  let r: Polled;
  try {
    if (end === null) r = await poll(base, env, started, waitFor, undefined, io.signal, pinned);
    else {
      // The poll stops early enough for its last call to end in time. One that does not still saves the sign-in in
      // the background, and the call says the code is pending: the next login then reads signed in.
      const pollS = Math.max(0, Math.min(waitFor, (end - Date.now()) / 1000 - POLL_MARGIN_S));
      const polled = await within(() => poll(base, env, started, pollS, undefined, io.signal, pinned), Math.max(0, end - Date.now()), io.signal);
      r = polled === LATE ? { state: "pending", pending: pd } : polled;
    }
  } finally { wait.over(); }
  if (r.state === "pending") {
    const next = [again];
    const data = {
      state: "pending",
      method: "device",
      user_code: pd.user_code,
      verification_uri: pd.verification_uri,
      // Never the link that carries the code (as the browser answer): the person reads the page and the code apart.
      verification_uri_complete: null,
      expires_utc: pd.expires_utc,
      new_code: started.fresh,
      approve_by: "workspace_owner",
      scope,
      ...(pd.why !== undefined ? { why: pd.why } : {}),
    };
    const human = approveTerminal(pd, next[0]!, retry);
    if (io.json) return { command: "login", data: { ...data, next_step: unseenStep(human), resume: again }, human };
    // A person reads the block once, with until when the code works: on stdout, or on stderr above after a wait.
    const line = humanWaitLine(human.wait_command, io);
    const text = waitFor > 0 ? notYet("code", line) : [...codeLines(pd, retry), `Then run: ${line}`].join("\n");
    return { command: "login", data, text, next };
  }
  return loginDone(r.creds.workspace, r.creds.expires_utc, false, again, io);
}

/** The hour beside it is the short pass's alone. An agent that read only that told its person to sign in again. */
export { RENEWS };
const renews = (again: Next): { expires_note?: string } => (again.arguments.request ? {} : { expires_note: RENEWS });

/** A scope word as the CLI hands it on: lower-case letters, digits and . _ : - only, so no server sentence passes. */
const SCOPE_WORD = /^[a-z][a-z0-9_.:-]{0,63}$/;

/** The scopes of a sign-in, each once, from the space-separated list /me answers. Anything else is dropped. */
export function scopesOf(v: unknown): string[] {
  if (typeof v !== "string") return [];
  return [...new Set(v.slice(0, 1024).split(/\s+/).filter((w) => SCOPE_WORD.test(w)))].slice(0, 16);
}

/** The workspace this machine is signed in to, when its saved sign-in still works here; null when it does not. */
async function signedIn(base: string, signal?: AbortSignal): Promise<{ session: Session; workspace: { id: string | null; name: string | null }; slug: string | null; scopes: string[] } | null> {
  const creds = await store.read();
  if (!creds || creds.api !== base) return null;
  try {
    const session = await current();
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", ...(signal ? { signal } : {}) });
    checkProfileIdentity(r.body, session.creds.workspace.id);
    const ws = obj(r.body?.workspace);
    return { session, workspace: { id: checkedWorkspaceId(ws.id) ?? null, name: s(ws.name, 120) }, slug: slugOf(r.body), scopes: scopesOf(r.body?.scope) };
  } catch (e) {
    // Only a confirmed sign-out warrants opening a new authorization. A
    // workspace change during this read must reach the caller unchanged.
    if (e instanceof CliError && e.exit === "auth" && e.code === "signed_out" && e.human?.action === "sign_in") return null;
    throw e;
  }
}

// Keep the validated owner address and detail state private to this one read.
// Neither the MCP handler's structured result nor terminal JSON should carry them.
type RunAccess = {
  ownStartsClosed?: boolean;
  /** A sign beside the run's events is shown only after its live view confirms that the agent is working. */
  lastSign?: string;
  reads?: Reads[] | null;
  page?: string;
  suppliedView?: string;
  omittedEnd?: true;
  failedOrder?: boolean;
  cancelExcluded?: true;
  detailed?: true;
  pending?: true;
  deliveryLocked?: true;
  invalidRows?: true;
  invalidSelection?: true;
  incompleteKitIdentity?: true;
  omittedResult?: true;
  measurementReview?: MeasurementReview;
  /** The gain stands, and its figure is missing in the answers: missing, never contradicting (gain-figure.ts). */
  figureUnread?: true;
  /** That figure is held back by RightNow itself, so its page does not show it either. */
  figureHeld?: true;
  /** Its kit would be a payment of its own: nothing is offered for money here, so no wait is of use. */
  saleUnread?: true;
  /** The parts of the summary's own pair, null where one of them is impossible. */
  runBest?: BestParts | null;
  hideComparison?: true;
  costConflict?: true;
  returnConflict?: true;
  orderTarget?: Target;
  orderChoices?: Candidate[];
  /** RightNow said in this read that the run has no target (null). A read that leaves the target out says nothing. */
  noTarget?: true;
  offerSuppressed?: true;
  separateSaleExcluded?: true;
  /** Every read so far says that the included kit is being made (includedMaking). "step": its step named something else and was set right. */
  kitMaking?: "said" | "step";
  /** Every read so far says that nobody may pull the included kit (includedShut). */
  kitShut?: "called_back" | "locked";
  includedCandidate?: { id: string; step: NonNullable<Step>; gpu?: string; /** What the first read said of that kit and the page's read does not say again. */ facts?: { inputs?: KitInput[]; last_look?: LastLook["last_look"]; last_look_at?: string } };
  costWithheld?: true;
  /** The order itself says that the run is paid and that its kit is to come. */
  kitPaid?: true;
  /** That read had it settled already, with its included kit still on its way (kitOnItsWay). */
  onItsWay?: true;
  orderState?: "kit_paid" | "kit_delivered" | "result_confirmed" | "run_failed" | null;
  noGainOrder?: boolean;
  excludeNoGainReason?: true;
  /** The step that the run's own events have under way, and since when (run-usual.ts). */
  began?: StepSeen;
  /** The usual times that a live page of this run named, for a reading that comes without its page. */
  usual?: UsualMinutes;
  /** The kit's last start as that page said it, for such a reading too (withLastStart). */
  lastStart?: LastStart;
  /** Most of the charge is the fixed amount for each GPU, by RightNow's word to whoever pays. */
  mostFixed?: true;
  /** What of the fixed part returns with this end, by RightNow's own word to whoever pays (money-back.ts). */
  fixedBack?: unknown;
  /** A company's run on its own GPUs: no other one has an amount for each GPU there. Absent, nobody said whose run it was. */
  companys?: true;
  files?: RunFiles;
};
const runAccess = new WeakMap<RunData, RunAccess>();
/** The reads of a run whose Stop was pressed. It has its own word for a person, and the JSON keeps the state. */
const stopAsked = new WeakSet<RunRow | RunData>();
/** The last read of a wait whose events, read in that same wait, still have the order in line and no word of a machine. */
const noMachineYet = new WeakSet<RunData>();
/** Keep the kit's input limits out of the wire data. Either read can rule them out. */
function runReads(b: Record<string, unknown>, before?: Reads[] | null): Reads[] | null | undefined {
  if (before === null || b.no_kit === true || b.answers_with === "text" || b.runs_on === "ours") return null;
  if (b.reads === undefined) return before;
  const reads = readReads(b.reads);
  return before && before.includes("text") !== reads?.includes("text") ? null : reads;
}
function markAccess(d: RunData, values: RunAccess): RunData {
  runAccess.set(d, { ...runAccess.get(d), ...values });
  return d;
}

/** One run as `rightnow run` hands it on: the members named here, as closed words and numbers. */
export interface RunData extends OrderWords {
  converted_copy?: MeasuredCopy;
  id: string;
  /** Whether Cancel order on the run's page would still take it and return the whole amount, as this read says it. Absent from an older answer. */
  may_cancel?: boolean;
  /** Resolved model commit from this status. Never a default for another request. */
  hf_revision?: string;
  /** Valid repository from this run itself. No inference from a previous check or list. */
  model?: string;
  order: { gpu_vendor: string | null; gpu_name: string | null; gpu_count: number | null; engine: string | null; engine_version: string | null };
  state: (typeof STATES)[number] | "unknown";
  kit_state: (typeof KIT_STATES)[number] | "unknown";
  /** Who the run waits on before it measures (quote, review, payment, start, none), or null from an API that does not say. */
  waiting_on: WaitingOn;
  /** Since when a paid run waits on RightNow's side (UTC), or null. */
  held_at: string | null;
  trace: { accepted: boolean; rows: number | null } | null;
  result: RunResult | null;
  /** The run's newest kit (GET /optimizations/{id} `kit`): its id and state, or null when there is none. */
  kit: { kit_id: string; state: (typeof KIT_STATES)[number] | "unknown"; /** What the kit was measured with, all of it or none. Never of a run that RightNow holds. */ inputs?: KitInput[]; /** Where it was started last before it was given out, and when (run-own.ts). Never of a run that RightNow holds. */ last_look?: LastLook["last_look"]; last_look_at?: string } | null;
  /** Only present after matching both reads of the same included kit. */
  compiled_kit_included?: true;
  kit_delivery?: { state: "ready" | "pending"; reason: null };
  /** The run's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  /** The run's page as the API named it (run_url), read back to RightNow's own site only (2.2.0). */
  run_url: string;
  /** Why the order was withdrawn by the workspace, or null (2.2.0). */
  withdrawn_reason: (typeof WITHDRAWN_REASONS)[number] | "unknown" | null;
  /** The purchase terms the order was placed under (2026-12-05.5), or null when RightNow does not say. */
  terms_version: string | null;
  /** Supplied by the order, never inferred from a single attempt or the payment. */
  end_reason?: (typeof LIVE_NO_GAIN_WHY)[number] | (typeof FAILED_END_REASONS)[number];
  /** Our own side ended it, and that is on record. Absent wherever nobody knows. Beside a cancel: we ended it before it began (run-look.ts). */
  end_why?: "our_fault" | OurEnd;
  /** How a run in which RightNow's agent writes the new versions ended, and what the kept one gained (run-agent.ts). */
  /** The one name of the end, the same word for the page, the mail and this CLI. */
  end_name?: EndName;
  /** Only beside ours. Null means now, a UTC time means from then, absent means unknown. */
  again_from?: string | null;
  agent_end?: AgentEnd;
  /** Beside our_fault alone: our test files did not reach the person's own computer in time (run-agent.ts). */
  slow_line?: true;
  /** Beside cannot_start alone. */
  agent_end_why?: CannotStart;
  agent_gain?: AgentGain;
  /** What the check of the answers came to, in counts alone (answers.ts). */
  answers_held?: AnswersHeld;
  /** What the run is measured with, as its last read says it (sizes.ts). */
  measured_for?: string;
  /** What became of the buyer's own goals, in their order. */
  focus_reached?: Reached[];
  /** What a run that is over was charged and for what, and what came back: each only where RightNow's answer says it (money-back.ts). */
  money_note?: string;
  /** What RightNow's engine asks the person now, and the last question that closed (run-question.ts). */
  question?: RunQuestion;
  last_question?: LastQuestion;
  /** What happened last in the run, the oldest first, each with the sentence for it (run-said.ts). Only while the run goes on. */
  agent_events?: RunSaid[];
  /** Only where RightNow says that the run is on the customer's own machine, and where that machine stands (run-own.ts). */
  runs_on?: "theirs";
  own_run?: OwnRun;
  /** While RightNow looks why the run ended: by when its money is back. Never beside a name of the end (run-look.ts). */
  our_look?: OurLook;
  /** Why a run on the customer's own GPUs found out nothing, beside its end_name. */
  own_end_why?: OwnNoResult;
  /** The one job's members (target, best fit, fit table, cost, kits per GPU type), once RightNow sends them. */
  one_job?: RunOneJob;
  /** Why RightNow declined the order, or null (2.2.0). */
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
  /** The buyer's Stop ended it, present only when RightNow says so (endFacts). */
  buyer_stopped?: true;
  /** Cancelled before it started, by the buyer or by RightNow (end_why), present only when RightNow says so (endFacts, or its live view). */
  run_cancelled?: true;
  /** Its result was read and no kit is sold for it, present only when RightNow says so (endFacts): no payment, no kit. */
  kit_not_taken?: true;
  /**
   * Whether RightNow holds the run's result back for review (underReview: the one rule), handed on as a closed boolean by
   * every run read so an agent reads one member: true means no gain, kit or outputs are said of the run.
   */
  under_review?: boolean;
  /** The run as its page shows it (the detail's optimization-run-live.v1), once a detail read brought it. */
  live?: RunLive;
}

/** What a Stop would charge, and how long the run has been quiet, are true of the moment they were read, so they leave a read that is said later or after a Stop. */
function forgetStopCharge(d: RunData): void {
  if (d.live) { delete d.live.stop.charge_about_cents; delete d.live.stop.charges; delete d.live.sign; }
}

/** An optional read can be unavailable. A reply for a different run must stop the caller. */
function optionalRunFailure(e: unknown): null {
  if (isRunMismatch(e)) throw e;
  return null;
}

/** Keep an ID the order response confirmed, even when its follow-up read cannot be trusted. */
async function orderReadback(session: Session, recorded: Extract<Io["order"], object>, ask: ReturnType<typeof oneJobAsk>, io: Io, signal?: AbortSignal): Promise<RunData | null> {
  const { id } = recorded;
  const startTarget = ask.target;
  try {
    const run = await readRun(session, id, { signal });
    // A status already received can outlive the wait for its detail. Keep only
    // the checked state, never a stale action from an interrupted read.
    recorded.state = run.state;
    if (!ask.oneJob && !needsKitDetail(run)) return finalReading(run);
    // Start's target and load are in /detail, not the status reply. Read once after finding the ID.
    // If both replies give a target, neither may erase evidence of a different request.
    const detail = await withDetail(session, run, signal, { requireTarget: startTarget !== null });
    const first = run.one_job?.target;
    if (startTarget && first && (first.value !== startTarget.value || first.at_load !== startTarget.at_load)) {
      return markAccess({ ...detail, one_job: { ...(detail.one_job ?? run.one_job!), target: first } }, runAccess.get(detail) ?? {});
    }
    return detail;
  } catch (e) {
    if (!(e instanceof CliError)) return null;
    const pause = e.data?.retry_after_s;
    if (e.exit === "network" && typeof pause === "number" && Number.isSafeInteger(pause) && pause >= 0) {
      const next = nextStep(["run"], { name: "id", value: id }, { "status-only": true, ...recorded.scope });
      const advice = `Do not submit again. Wait ${pause} seconds, then check this run.\n`;
      const delayed = new CliError(e.code, "RightNow recorded the order (" + id + "). Its status is unavailable.", e.exit,
        advice + nextLine(next, true), { data: { order_id: id, retry_after_s: pause }, next: [next] });
      throw Object.assign(delayed, { person: advice + shellLine(next, io) });
    }
    if (e.code !== "run_identity_mismatch") return null;
    throw new CliError(e.code, "RightNow recorded the order (" + id + "). The status reply could not confirm the original run.", "failed",
      `Do not submit again. Check run ${id} in the console before continuing.`, { data: { order_id: id } });
  }
}

function suppliedRunView(b: Record<string, unknown>, id: string): string | undefined {
  const view = suppliedOrderPage(b.run_url, id) ?? suppliedOrderPage(b.pay_url, id, b.run_url);
  return view?.replace(/\?tab=kit#run-kit$/, "");
}

function runViewHash(view: string | undefined, id: string, checkedStart?: string): string | undefined {
  if (!view) return undefined;
  if (checkedStart) {
    // The Start digest identifies the original console address, never the run ID.
    const start = startUrlOf(view.slice(0, -id.length) + "new");
    if (!start || startAddressHash(start) !== checkedStart) return undefined;
  }
  return createHash("sha256").update(view).digest("hex");
}

function revisionMismatch(id: string) {
  return new CliError("run_identity_mismatch", "The model and revision could not be confirmed for this run.", "failed",
    "Check the original run and model revision in the console before continuing.", { data: { id } });
}

/** GET /optimizations/{id}, read member by member. `signal` cancels the read (a wait that gave up on it). */
export async function readRun(session: Session, id: string, o: { timeoutMs?: number; signal?: AbortSignal; sameSignIn?: () => void; once?: boolean; requireRunId?: true; beside?: () => void } = {}): Promise<RunData> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}`, ...(o.beside && { beforeSend: o.beside }), ...(o.once && { retry: false }), ...(o.requireRunId && { requireRunId: true as const }), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) }, o.sameSignIn);
  const b = r.body ?? {};
  // Check before opening the page, producing an owner event, or using this poll.
  // Only a validated, explicitly supplied address can establish a console scope.
  const suppliedView = suppliedRunView(b, id);
  const expected = expectedRunRevision(id);
  if ((expected && b.hf_revision !== expected) || (b.hf_revision != null && !resolvedRevision(b.hf_revision))) throw revisionMismatch(id);
  if (b.model != null && !matchesRunModel(id, b.model)) throw revisionMismatch(id);
  checkRunPage(id, runViewHash(suppliedView, id));
  const data = runFrom(id, b);
  const files = reportedFiles(b);
  if (files !== undefined) markAccess(data, { files });
  return suppliedView ? markAccess(data, { suppliedView }) : data;
}

function runSettings(d: RunData, previous?: string, requireDetail = false): string | undefined {
  const access = runAccess.get(d);
  return compareRunSettings(d, previous, requireDetail, access?.orderTarget, access?.orderChoices);
}

// A payment or download step may be vetoed by the current GPU's sale row.
// Check it before the first terminal line, progress event or tool result.
// Ordinary polls, log filtering and withdrawal checks need no extra read.
const needsKitDetail = (d: RunData) => d.step?.code === "buy_kit" || d.step?.code === "pull_kit" || d.step?.code === "verify_kit";
interface ForAction { timeoutMs?: number; signal?: AbortSignal; settings?: string; detail?: boolean; opening?: boolean; sameSignIn?: () => void }
const readForAction = (session: Session, id: string, o: ForAction = {}): Promise<RunData> =>
  o.detail ? besideDetail(session, id, o, beside => runForAction(session, id, { ...o, ...beside })) : runForAction(session, id, o);
async function runForAction(session: Session, id: string, o: ForAction & { early?: Early; beside?: () => void }): Promise<RunData> {
  const d = await readRun(session, id, o);
  // The same commit may occur in two repositories. An ordinary read of a
  // requested commit needs the repository too. Restricted status has no actions.
  if (expectedRunRevision(id) && !d.model) throw revisionMismatch(id);
  const previous = o.settings ?? observedSettings(id);
  const current = runSettings(d, previous);
  // Check the summary before any owner step. An interrupted detail can
  // still preserve settings that were already visible on the summary.
  rememberSettings(id, current);
  const requireDetail = hasRunDetail(previous) && !!(o.detail || o.opening || unpaid(d) || atResult(d) ||
    noKitEnd(d) || needsKitDetail(d) || d.result || d.kit_state === "payment_pending");
  // A ready summary without a named kit can only be settled after checking
  // detail. Share the original read budget even when the wait is one second.
  const unnamed = coarseReady(d);
  // A retired sale can still have a valid measured result. The wait path
  // needs the same paired read as a plain run before reporting it.
  // The final amounts can be in detail even without a best row. A refused kit still awaits a refund.
  const finished = awaitingSettlement(d) && (!!d.result?.best || !noKitEnd(d));
  if (!o.detail && !requireDetail && !needsKitDetail(d) && !unnamed && !offerSuppressed(d) && !finished) return d;
  const read = await withDetail(session, d, o.signal, { timeoutMs: o.timeoutMs, requireTarget: requireDetail,
    reportDelay: o.detail && !noKitEnd(d), ...(o.early && { early: o.early }),
    ...(unnamed && { retry: false as const }) });
  // A single legacy response can contain a disputed measurement beside an
  // independently owned kit. Preserve that distinction on the original read.
  const access = runAccess.get(read);
  if (requireDetail || !access?.measurementReview) {
    rememberSettings(id, runSettings(read, current, requireDetail));
  }
  return read;
}

/** How long after a detail came it still belongs to the run's own answer. The two are about one moment. */
const ONE_MOMENT_MS = 2_000;
const detailPath = (id: string) => `/optimizations/${id}/detail`;
const detailMs = (most = 15_000): number => Math.min(15_000, most);
/** A run and its detail, for whoever reads both in any case: they leave together, once the workspace is known. A line that says which
 * run it means, by its revision or its settings, holds the run's own answer to that first and asks for no detail of another one. */
async function besideDetail<T>(session: Session, id: string, o: { timeoutMs?: number; signal?: AbortSignal; settings?: string }, reads: (early: { early?: Early; beside?: () => void }) => Promise<T>): Promise<T> {
  if (o.settings ?? observedSettings(id) ?? expectedRunRevision(id)) return reads({});
  const early = new Early(ONE_MOMENT_MS);
  try {
    return await reads({ early, beside: () => early.leave(session.base, { method: "GET", path: detailPath(id), token: session.creds.access_token, timeoutMs: detailMs(o.timeoutMs), signal: o.signal }) });
  } finally { early.drop(); }
}

/** What a wait gives the look at the run's page beside its own read. */
const LOOK_MS = 5_000;
/**
 * Whether a kit waits for its last start on the person's own machine, and until when, for a wait or a watch. The run's page
 * alone says it, which those do not read. So it is read once at their start (`before` null) and once each time the order or
 * that machine moved, and what it said is kept in between. A look that fails takes nothing but this away.
 * That start follows the word that the kit is packed, on our GPUs too, and moves nothing else: from there on each read looks.
 */
async function withLastStart(session: Session, d: RunData, before: RunData | null, signal?: AbortSignal, ms = LOOK_MS): Promise<RunData> {
  const packed = d.agent_events?.at(-1)?.word === "packed";
  if (d.live || !(d.own_run ?? packed) || d.own_run?.state === "ended" || goingWords(d) === null || ms <= 0) return d;
  const known = before && lastStart(before), at = (x: RunData): string => JSON.stringify([x.state, x.step?.code, ownMove(x.own_run)]);
  // A machine that has not taken the run yet has nothing to start. One that begins to look through its files may do so for that start.
  const looks = d.own_run?.state === "checking" && before?.own_run?.state !== "checking" || (packed && !known);
  const read = d.own_run?.state === "waiting" || (before && at(before) === at(d) && !looks) ? LATE : await within(stop => withDetail(session, d, stop, { timeoutMs: ms, retry: false }), ms, signal);
  const now = read === LATE ? d : read;
  return known && !now.live ? markAccess(now, { lastStart: known }) : now;
}

/** RightNow says that there is no step, which is not the same as leaving it out, and says nothing of a kit in the making (includedMaking). */
const noStep = (b: Record<string, unknown>): boolean => b.step === null && b.compiled_kit_included === undefined && b.kit_delivery === undefined && b.kit_lock == null && b.held_at == null;
/** A run whose money is settled while its included kit is still on its way. */
const kitOnItsWay = (b: Record<string, unknown>): boolean => b.order_state === "kit_paid" && b.state === "confirmed" && noStep(b) && b.kit_state === "locked" && b.waiting_on === "none";
/** The same run in the list, which does not say the order's own state: a proven gain, nothing to wait for and no kit yet. */
const rowOnItsWay = (b: Record<string, unknown>): boolean => b.state === "confirmed" && noStep(b) && b.kit_state === "locked" && b.waiting_on === "none" && b.end_name === "gain";
const kitComes = new WeakSet<object>();
/** An older RightNow says the same with a step and with the kit's own members. Both forms are read as that one, so one rule holds for them. */
const asMaking = (b: Record<string, unknown>): Record<string, unknown> => ({ ...b, compiled_kit_included: true, kit_delivery: { state: "pending", reason: null }, step: { code: "settling", who: "us", until_utc: null } });

/** A run read as the API answers it (GET /optimizations/{id}, and the withdraw's answer): only the members named here. */
function runFrom(id: string, sent: Record<string, unknown>): RunData {
  const onItsWay = kitOnItsWay(sent), b = onItsWay ? asMaking(sent) : sent;
  const order = obj(b.order);
  const trace = b.trace === null || b.trace === undefined ? null : obj(b.trace);
  const step = readStep(b.step);
  const page = suppliedOrderPage(b.pay_url, id, b.run_url);
  const revision = resolvedRevision(b.hf_revision), result = runResult(b.result);
  const converted_copy = measuredCopy(b.converted_copy, result?.converted_copy, obj(b.kit).converted_copy);
  const d: RunData = {
    id,
    ...(converted_copy && { converted_copy }),
    ...(revision && { hf_revision: revision }),
    ...(typeof b.model === "string" && b.model.length <= 193 && isModelId(b.model) ? { model: b.model } : {}),
    order: { gpu_vendor: s(order.gpu_vendor, 8), gpu_name: s(order.gpu_name, 64), gpu_count: n(order.gpu_count), engine: runtimeField(order.engine, 24), engine_version: runtimeField(order.engine_version, 40) },
    state: stateNow(word(b.state, STATES), step),
    kit_state: word(b.kit_state, KIT_STATES),
    waiting_on: waitsOn(b.waiting_on, step),
    held_at: utcTime(b.held_at),
    ...(typeof b.may_cancel === "boolean" && { may_cancel: b.may_cancel }),
    trace: trace ? { accepted: trace.accepted === true,
      rows: typeof trace.rows === "number" && Number.isSafeInteger(trace.rows) && trace.rows >= 0 ? trace.rows : null } : null,
    result,
    kit: typeof obj(b.kit).kit_id === "string" && ID.test(obj(b.kit).kit_id as string) ? { kit_id: obj(b.kit).kit_id as string, state: word(obj(b.kit).state, KIT_STATES) } : null,
    step,
    run_url: orderPage(b.run_url ?? page?.replace(/\?tab=kit#run-kit$/, ""), id),
    withdrawn_reason: maybe(b.withdrawn_reason, WITHDRAWN_REASONS),
    declined_reason: maybe(b.declined_reason, DECLINED_REASONS),
    terms_version: typeof b.terms_version === "string" && TERMS_VERSION.test(b.terms_version) ? b.terms_version : null,
    ...endFacts(b),
    ...endNameOf(b),
    ...withOneJob(b),
  };
  if (d.end_name === "ours") {
    // Keep fractional seconds as sent. Only an explicit null means now.
    const at = signInTime(b.again_from);
    if (b.again_from === null || (at !== null && Number.isFinite(Date.parse(at)))) d.again_from = at;
  }
  // A missing observation can be reviewed with the owner. An explicitly unreadable one cannot confirm a choice.
  const name = order.gpu_name;
  if (name != null && (typeof name !== "string" || !d.order.gpu_name?.trim() || d.order.gpu_name !== name.slice(0, 64))) {
    d.order.gpu_name = null;
  } else if (typeof name === "string" && d.order.gpu_name && /[a-z0-9]{2}/i.test(name.slice(63, 65))) {
    // The display limit cut a word. Never turn its prefix into a complete GPU type.
    d.order.gpu_name = d.order.gpu_name.replace(/[a-z0-9]+$/i, "?");
  }
  for (const field of ["engine", "engine_version"] as const) {
    if (!d.order[field]?.trim()) d.order[field] = null;
  }
  const invalidSelection = (b.model != null && !d.model) || (b.order != null && b.order !== order) ||
    (order.engine != null && order.engine !== d.order.engine) ||
    (order.engine_version != null && order.engine_version !== d.order.engine_version) ||
    (name != null && !d.order.gpu_name) || (order.gpu_count != null && !gpuCount(order.gpu_count));
  if (invalidSelection && (unpaid(d) || needsKitDetail(d))) markAccess(d, { invalidSelection: true });
  if (!Object.hasOwn(b, "result")) markAccess(d, { omittedResult: true });
  if (page) markAccess(d, { page });
  if (b.cost === null) markAccess(d, { costWithheld: true });
  if (d.state === "no_gain" && b.order_state !== undefined) {
    markAccess(d, { noGainOrder: b.order_state === "no_gain" && b.id === id });
  }
  if (d.state === "no_gain") {
    const reason = maybe(b.end_reason, LIVE_NO_GAIN_WHY);
    const eligible = (b.id === undefined || b.id === id) && runAccess.get(d)?.noGainOrder !== false &&
      !kitOnHold(d) && !d.buyer_stopped && !d.run_cancelled && !d.kit_not_taken && b.end == null &&
      !d.withdrawn_reason && !d.declined_reason && step?.code !== "cannot_run" && step?.code !== "ended";
    if (!eligible || reason === "unknown") markAccess(d, { excludeNoGainReason: true });
    else if (reason && b.id === id && (d.result?.end == null || d.result.end === "no_kernel_gain")) {
      d.end_reason = reason;
      if (reason === "kernel_work_cut" && b.end_why === "our_fault") d.end_why = "our_fault";
    }
  }
  if (d.state === "failed" && b.id === id && b.order_state === "run_failed" && b.end == null &&
      !d.buyer_stopped && !d.run_cancelled && !d.kit_not_taken && !kitOnHold(d) && !stopPressed(b) &&
      !d.withdrawn_reason && !d.declined_reason && step?.code === "no_kit" &&
      (d.result?.end == null || d.result.end === "failed_ours")) {
    const reason = word(b.end_reason, FAILED_END_REASONS);
    if (reason !== "unknown" && (reason !== "gpu_unavailable" || b.started_at == null)) d.end_reason = reason;
  }
  const agent = b.id === undefined || b.id === id ? readAgentEnd(b) : null, gained = readAgentGain(b.agent_gain, agent);
  if (agent && !kitOnHold(d) && !d.withdrawn_reason && !d.declined_reason && !d.run_cancelled && !d.kit_not_taken) d.agent_end = agent;
  const whyNot = readCannotStart(b.agent_end_why, d.agent_end ?? null);
  if (whyNot) d.agent_end_why = whyNot;
  if (readSlowLine(b, d.agent_end)) d.slow_line = true;
  if (gained && d.agent_end) d.agent_gain = gained;
  else if ((d.agent_end === "kept" || d.agent_end === "gain_no_kit") && agentGainMissing(b.agent_gain)) markAccess(d, { figureUnread: true, ...(b.agent_gain_unsaid === "figures_disagree" && { figureHeld: true as const }) });
  if (d.result) markAccess(d, { runBest: bestParts(obj(b.result).best) });
  const held = b.id === undefined || b.id === id ? readAnswersHeld(b.answers_held) : null, sized = b.id === undefined || b.id === id ? measuredForSaid(b.measured_for) : undefined;
  if (held && agent && d.agent_end) d.answers_held = held;
  if (sized) d.measured_for = sized;
  const reached = b.id === undefined || b.id === id ? readReached(b.focus_reached) : null;
  if (reached && !kitOnHold(d)) d.focus_reached = reached;
  const inputs = d.kit ? readKitInputs(obj(b.kit).inputs) : null;
  if (d.kit && inputs) d.kit.inputs = inputs; // A held run loses its whole kit below.
  if (d.kit) Object.assign(d.kit, readLastLook(obj(b.kit)));
  // Only of a run that goes on: a question of one that ended is over, whatever a late read still carries.
  const goesOn = (d.state === "waiting" || d.state === "measuring" || d.state === "provisional") && !kitOnHold(d) && !stopPressed(b);
  const question = goesOn ? readQuestion(b.question) : null, last = readLastQuestion(b.last_question), happened = goesOn ? readSaid(b.agent_events) : undefined;
  if (question) d.question = question;
  if (happened?.length) d.agent_events = happened;
  if (goesOn && d.state !== "waiting" && b.last_sign_at !== undefined) markAccess(d, { lastSign: readLastSign(b.last_sign_at) });
  if (last) d.last_question = last;
  const own = readOwnRun(b, d.state, kitOnHold(d));
  const reads = runReads(b);
  if (reads !== undefined) markAccess(d, { reads });
  if (b.runs_on === "theirs") d.runs_on = "theirs";
  // Either of a run's two reads can say the place: detailOf does the same for the other one.
  if (d.runs_on && d.agent_gain) d.agent_gain = gainOnTheirs(d.agent_gain);
  if (own) d.own_run = own;
  markAccess(d, ownAvailability(b));
  if (stopPressed(b)) stopAsked.add(d);
  sayOwnEnd(d, b);
  if (d.state === "failed") markAccess(d, {
    failedOrder: b.id === id && b.order_state === "run_failed" && b.end === null &&
      step?.code === "no_kit" && d.result?.end === "failed_ours",
    ...(!Object.hasOwn(b, "end") && { omittedEnd: true }),
    ...(b.run_cancelled === false && { cancelExcluded: true }),
  });
  // Old snapshots can omit the run ID. A paired order view identifies the
  // run on both reads, and a malformed registered kit is not an absent one.
  if (needsKitDetail(d) && ((b.order_state !== undefined && b.id !== id) || (obj(b.kit).kit_id != null && !d.kit))) {
    markAccess(d, { incompleteKitIdentity: true });
  }
  if (b.order_state !== undefined && (d.kit_not_taken || needsKitDetail(d) || includedShut(b))) {
    const state = b.order_state;
    markAccess(d, { orderState: state === "kit_paid" || state === "kit_delivered" || state === "result_confirmed" || state === "run_failed" ? state : null });
  }
  if (b.order_state === "kit_paid") markAccess(d, { kitPaid: true, ...(onItsWay && { onItsWay: true as const }) });
  checkUnsoldReturn(d, b.cost);
  const timed = runClock(), began = objects(b.events).map(readEvent).reduce((seen, e) => nextStepSeen(seen, e, timeOf(timed(e))), NO_STEP);
  if (began.step) markAccess(d, { began });
  return currentKit(Object.assign(d, { under_review: underReview(d) }), b);
}

function withOneJob(b: Record<string, unknown>): { one_job?: RunOneJob } {
  const j = readRunOneJob(b);
  return j === null ? {} : { one_job: j };
}

/**
 * The run's detail (GET /optimizations/{id}/detail): its one-job members (target, best fit, fit table, cost, kits per GPU
 * type) and the run as its page shows it (`live`, optimization-run-live.v1: run-live.ts readRunLive) when RightNow sends
 * them. A run the live view says was cancelled before it started, or stopped, reads so (run_cancelled, buyer_stopped),
 * so it ends as that end, never as failed. A failed detail can be omitted from a status summary.
 * Before a sale, delivery or explicit GPU selection it has to answer. A 404 is lost access.
 */
export async function withDetail(session: Session, d: RunData, signal?: AbortSignal, options: { timeoutMs?: number; selectedGpu?: boolean; requireTarget?: boolean; reportDelay?: boolean; retry?: false; sameSignIn?: () => void; early?: Early } = {}): Promise<RunData> {
  if (runAccess.get(d)?.detailed) return d;
  try {
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: detailPath(d.id), timeoutMs: detailMs(options.timeoutMs), signal, ...(options.retry === false ? { retry: false } : {}), ...(options.early && { early: options.early }) }, options.sameSignIn);
    const read = detailOf(d, r.body ?? {}, options.requireTarget);
    if (!options.selectedGpu && needsKitDetail(read) && !consistentKitAdvice(d, read)) {
      // An earlier purchase can coexist with a locked replacement. Retain
      // both facts without offering the new purchase or an unqualified pull.
      if (read.step?.code === "buy_kit" && read.kit_state === "ready" && read.kit?.state === "locked") {
        read.step = null;
        return markAccess(read, { pending: true });
      }
      return pendingKit(read);
    }
    return read;
  } catch (e) {
    // A single full read has no outer wait to carry a server delay. Pass it
    // to the scoped retry handler before offering another action or opening a page.
    if (options.reportDelay && e instanceof CliError && (e.code === "rate_limited" || e.code === "server") &&
        typeof e.data?.retry_after_s === "number") throw e;
    // Let the original wait own the retry budget, including Retry-After.
    if (isRunMismatch(e) || needsKitDetail(d) || coarseReady(d) || unpaid(d) || options.selectedGpu || options.requireTarget) throw e;
    return finalReading(d);
  }
}

/** The order is authoritative. Never present the end of an earlier attempt
 * as part of a new one, or override an explicit cancellation or stop. */
export function matchesLiveState(d: RunData, live: RunLive): boolean {
  const kind = endedKind(d);
  if (d.state === "no_gain") return live.phase === "ended" && live.result === "no_gain";
  if (kind === "cancelled" || kind === "stopped") return live.phase === "ended" && liveEnd(live) === kind;
  if (kind !== null) return false;
  if (d.kit_not_taken) {
    // Some owner reads carry a full return only in the matching live view.
    // Never promote an older partial return, a different end or an absent amount.
    const money = live.money;
    return d.state === "failed" && d.step?.code === "no_kit" && runAccess.get(d)?.orderState === "run_failed" &&
      live.phase === "ended" && live.result === "ended_ours" && money !== null &&
      money.return_reason === "our_fault" && money.charged_cents === 0 && money.returned_cents === money.held_cents;
  }
  if (d.state === "failed") {
    if (live.phase !== "ended" || (live.result === "cancelled" && runAccess.get(d)?.cancelExcluded)) return false;
    // On older summaries that omit the order end, the live order can establish
    // a Stop even when the attempt itself failed. An explicit end stays authoritative.
    if (d.result?.end === "failed_ours") return live.result === "ended_ours" ||
      (live.result === "stopped" && runAccess.get(d)?.omittedEnd === true);
    return live.result !== "gain_confirmed" && live.result !== "no_gain";
  }
  if (atResult(d)) return live.phase === "ended" && live.result === "gain_confirmed";
  return live.phase !== "ended";
}

/** Detail stores the original pair first, ahead of any alternatives. Never
 * filter a bad first row out and promote the next one. Only retain identity. */
function orderChoices(value: unknown): Candidate[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MAX_ORDER_CHOICES) return;
  const result: Candidate[] = [];
  for (const row of value) {
    const { gpu_kind, gpu_count } = obj(row);
    const kind = kindOf(gpu_kind);
    if (!kind || !gpuCount(gpu_count) || result.some(c => c.gpu_kind === kind)) return;
    result.push({ gpu_kind: kind, gpu_count });
  }
  return result;
}

/** A failed, unsold run can have a full return, never an old partial settlement.
 * Never infer a missing charge or repeat the same return from two snapshots. */
function checkUnsoldReturn(d: RunData, rawCost: unknown, summary?: RunData, view?: RunLive | null): void {
  if (!d.kit_not_taken || d.state !== "failed") return;
  const cost = d.one_job?.cost, first = summary?.one_job?.cost, money = view?.money;
  const held = first?.held_cents ?? cost?.held_cents ?? money?.held_cents;
  const raw = obj(rawCost);
  const conflict = runAccess.get(d)?.returnConflict ||
    (cost?.held_cents != null && cost.held_cents !== held) ||
    (money && (money.held_cents !== held || (money.returned_cents !== null && !d.live))) ||
    ((raw.charged_cents != null || raw.returned_cents != null) &&
      (raw.charged_cents !== 0 || cost?.held_cents == null || cost.returned_cents !== cost.held_cents));
  if (conflict) {
    markAccess(d, { returnConflict: true });
    if (cost && d.one_job) d.one_job = { ...d.one_job, cost: { ...cost, charged_cents: null, returned_cents: null } };
  }
  if (conflict) delete d.live;
}

/** A run read with what its detail adds: its one-job members and its live view, each only when it reads. */
export function detailOf(d: RunData, answer: Record<string, unknown>, requireTarget = false): RunData {
  const body = runAccess.get(d)?.onItsWay && answer.state === "kit_paid" && noStep(answer) ? asMaking(answer) : answer;
  // Detail need not repeat the commit. It may never substitute another for the status.
  if (body.hf_revision != null && (!resolvedRevision(body.hf_revision) ||
      (d.hf_revision && body.hf_revision !== d.hf_revision))) throw revisionMismatch(d.id);
  if (body.model != null && !matchesRunModel(d.id, body.model)) throw revisionMismatch(d.id);
  if (d.hf_revision && d.model && body.model != null &&
      (typeof body.model !== "string" || d.model.toLowerCase() !== body.model.toLowerCase())) throw revisionMismatch(d.id);
  const one = body.one_job;
  const rawChoices = obj(one).candidates;
  const choices = orderChoices(rawChoices);
  const invalid = rawChoices !== undefined && (!choices || (d.order?.gpu_count != null && choices[0]!.gpu_count !== d.order.gpu_count));
  const j = typeof one === "object" && one !== null && !Array.isArray(one) ? readRunOneJob(one as Record<string, unknown>) : null;
  const view = readRunLive(body.live, d.id, runAccess.get(d)?.lastSign);
  // Keep both sides of a disagreement for the independent kit access check.
  const live = view && ((atResult(d) && endedKind(d) === null) || matchesLiveState(d, view)) ? view : null;
  const end = brokeOff(d) ? liveEnd(live) : null, own = readOwnRun(body, d.state, kitOnHold(d));
  // The detail can repeat the same end without the optional file. An explicit value must pass its own check.
  if (own && d.own_run?.end_missing && own.end_why === d.own_run.end_why && !Object.hasOwn(obj(body.own_run), "end_missing"))
    own.end_missing = d.own_run.end_missing;
  if (own && d.own_run?.missing && own.state === d.own_run.state && own.away_why === d.own_run.away_why &&
      !own.recover_until_utc && !body.question && !Object.hasOwn(obj(body.own_run), "missing")) own.missing = d.own_run.missing;
  const converted_copy = measuredCopy(d.converted_copy, body.converted_copy, obj(body.result).converted_copy, obj(body.kit).converted_copy);
  const read = currentKit(markAccess({
    ...d,
    ...(converted_copy && { converted_copy }),
    // A requested target must come from detail even when the first summary included it.
    ...(j !== null ? { one_job: j } : requireTarget ? { one_job: undefined } : {}),
    ...(live !== null ? { live } : {}),
    ...(end === "cancelled" ? { run_cancelled: true as const } : end === "stopped" ? { buyer_stopped: true as const } : {}),
    ...(body.runs_on === "theirs" && { runs_on: "theirs" as const, ...(d.agent_gain && { agent_gain: gainOnTheirs(d.agent_gain) }) }),
    ...(own && { own_run: own }),
  }, { ...runAccess.get(d), ...ownAvailability(body), detailed: true, reads: runReads(body, runAccess.get(d)?.reads), fixedBack: body.no_fixed_part === true ? undefined : body.fixed_part_returned, ...(body.charged_most === "per_gpu" && { mostFixed: true as const }), ...(body.charged_most === "per_gpu_theirs" && { companys: true as const }), ...(choices && { orderChoices: choices }), noTarget: j !== null && obj(one).target === null ? true : undefined,
    ...(body.live != null && live?.result !== "ended_ours" && { failedOrder: false }),
    ...(invalid && { invalidSelection: true }) }), body, true);
  const files = reportedFiles(body);
  if (files !== undefined) markAccess(read, { files: togetherFiles(runAccess.get(d)?.files, files) });
  if (stopAsked.has(d) || stopPressed(body)) stopAsked.add(read);
  // Stopped on the person's own machine: the page goes on saying that it works, and can be stopped, until the bill is there.
  if (read.own_run?.settling && read.live) read.live = { ...read.live, stop: { can: false, requested_at: read.live.stop.requested_at } };
  // Nobody stops a run twice, or one that is over, whatever its page still said a moment ago.
  if (stopAsked.has(read) || !UNDER_WAY.includes(read.state)) forgetStopCharge(read);
  // The run's page has named the end by now, so the look at it is over.
  if (read.our_look && (endedKind(read) !== null || (read.live && read.live.result !== null))) delete read.our_look;
  agreeOurEnd(read, view);
  reconcileEndReason(read, body);
  checkUnsoldReturn(read, obj(one).cost, d, view);
  // Before the GPUs start, and between the result and its settlement, RightNow names what is held in the live view alone:
  // the order's own cost has no figure yet. Both stand in this one answer, so nothing is withheld and nothing disagrees.
  const only = read.live?.money, heldAlone = obj(one).cost === null && !!only && only.charged_cents === null && only.returned_cents === null && !runAccess.get(d)?.costWithheld && !d.one_job?.cost;
  // If a read explicitly withholds money, do not carry another snapshot's
  // figures into a changed view of the included order.
  if (!heldAlone && runAccess.get(read)?.separateSaleExcluded &&
      (runAccess.get(d)?.costWithheld || obj(one).cost === null || obj(body.live).money === null) &&
      (read.live?.money || read.one_job?.cost || d.one_job?.cost)) {
    if (read.live) read.live = { ...read.live, money: null };
    if (read.one_job) read.one_job = { ...read.one_job, cost: null };
    markAccess(read, { costConflict: true });
  }
  compareAmounts(read);
  // Two readings that differ on the amounts, or a run that is held, say nothing of what came back. Only the payer reads amounts.
  const paid = read.live?.phase === "ended" ? read.live.money : null, final = paid && paid.charged_cents !== null && paid.returned_cents !== null ? { charged: paid.charged_cents, returned: paid.returned_cents } : null;
  if (endedWithoutGain(read) && !kitOnHold(read) && !awaitingSettlement(read) && !runAccess.get(read)?.costConflict) {
    const said = moneyBack(body, final, read.live ? wholeBack(read.live) : null, read.state === "no_gain" ? "no_gain" : endedKind(read) === "stopped" ? "stopped" : "other");
    const note = moneyNote(said, paid?.usable_until);
    if (note) read.money_note = note;
  }
  const checked = compareMeasurement(d, read, body);
  return withoutFigure(includedAdvice(d, checked, body, j));
}

/** A run that broke off before a result. An older RightNow says failed of each one, a newer one names a stop and a cancel. */
const brokeOff = (d: { state: string }): boolean => d.state === "failed" || d.state === "stopped" || d.state === "cancelled";

/** Whatever ended it, no gain was sold and no kit came: no gain, a stop, a cancel, our own fault or a model we could not run. */
const endedWithoutGain = (d: RunData): boolean => d.state === "no_gain" ||
  (brokeOff(d) && !d.kit_not_taken && d.live?.phase === "ended" && d.live.result !== null && d.live.result !== "gain_confirmed");

// Only a matching order or its own live view can explain an end. An
// attempt can finish earlier and can have a different reason.
function reconcileEndReason(read: RunData, body: Record<string, unknown>): void {
  const end = read.end_reason;
  const live = read.live;
  const raw = obj(body.live);
  const conflict = (body.id != null && body.id !== read.id) || stopPressed(body) ||
    body.end != null || kitOnHold(read) || read.buyer_stopped || read.run_cancelled;
  if (end === "gpu_unavailable" || end === "hf_access_lost") {
    if (conflict || read.state !== "failed" || (body.state != null && body.state !== "run_failed" && body.state !== "failed") ||
        (body.end_reason != null && body.end_reason !== end) || obj(raw.stop).requested_at != null ||
        (body.live != null && live?.result !== "ended_ours" && !(end === "hf_access_lost" && live?.result === "could_not_run")) ||
        (end === "gpu_unavailable" && (raw.started_at != null || body.started_at != null))) delete read.end_reason;
    return;
  }
  const why = end ?? live?.no_gain_why;
  if (!why) return;
  if (conflict || read.state !== "no_gain" || runAccess.get(read)?.excludeNoGainReason ||
      (why === "budget_reached" && read.result?.end != null && read.result.end !== "no_kernel_gain") ||
      (body.state != null && body.state !== "no_gain") || (body.end_reason != null && body.end_reason !== why) ||
      (body.live != null && live?.result !== "no_gain") || (raw.no_gain_why != null && raw.no_gain_why !== why)) {
    delete read.end_reason;
    delete read.end_why;
    if (live) read.live = { ...live, no_gain_why: null, end_why: undefined, money: live.money?.return_reason === "not_confirmed"
      ? { ...live.money, return_reason: null } : live.money };
  } else if (why === "kernel_work_cut" && live?.money?.return_reason === "our_fault") {
    read.live = { ...live, money: { ...live.money, return_reason: null } };
  }
}

// These are two readings of one order. A charge so far is not a final
// charge. Compare the holds when present and like-for-like final amounts.
// Keep the actual readings separate even if they differ by only one cent.
function compareAmounts(d: RunData): void {
  const live = d.live?.money, cost = d.one_job?.cost;
  if (!live || !cost || moneyOpen(d) || d.kit_not_taken) return;
  const held = cost.held_cents != null && live.held_cents !== cost.held_cents;
  const final = live.returned_cents != null && cost.returned_cents != null &&
    (live.returned_cents !== cost.returned_cents ||
      (cost.charged_cents != null && live.charged_cents !== cost.charged_cents));
  if (!held && !final) return;
  markAccess(d, { costConflict: true });
  if (!unpaid(d)) return;
  // Do not revoke a separately purchased kit or turn a refused offer into
  // an instruction to download a different kit from the same order.
  d.step = null;
  if (d.waiting_on === "payment") d.waiting_on = "none";
  if (d.live?.kit === "for_sale") d.live = { ...d.live, kit: null };
  markAccess(d, { offerSuppressed: true });
}

const REVIEW_WORDS = {
  target: "The target and measured result do not agree.",
  load: "The reported loads do not match.",
  incomplete: "The comparison is incomplete.",
  outputs: "The output check does not confirm a match on the tested requests.",
  timing: "The reported times do not confirm a speedup.",
  times: "The run and live times do not agree.",
  gain: "The reported gains disagree.",
  candidate: "The run's hardware and measured load could not be confirmed.",
  sample: "The candidate times and live reading do not agree.",
  kit: "The kit does not match the measured result.",
  end: "The run status and result differ.",
} as const;
type MeasurementReason = keyof typeof REVIEW_WORDS;
const baseline = (b?: LiveBest | null) => b ? { stock_ms_per_token: b.stock_ms_per_token, at_load: b.at_load } : null;
type MeasurementReview = { reason: MeasurementReason; run: ReturnType<typeof baseline>; live: ReturnType<typeof baseline> };

// The live reading never says more than the run proved, so another record of it can read a closer match, never a weaker one.
const asClose = (grade: unknown, outputs: LiveBest["outputs"]) => grade === outputs || (grade === "identical" && outputs === "near_identical");

// A kit's deployment quantity is independent of the device count used for
// measurement. Use only the measured candidate and the original order here.
// A kit that nobody has to buy is not held for a figure that did not come, only for one that disagrees.
type Compared = Pick<LiveBest, "outputs"> & { [K in "stock_ms_per_token" | "best_ms_per_token" | "gain_pct" | "at_load"]: number | null };
function candidateIssue(d: RunData, raw: Record<string, unknown>, best: Compared, sale: boolean, unread = false): MeasurementReason | null {
  const choices = runAccess.get(d)?.orderChoices;
  const choice = choices?.[0];
  const may = unread || !sale, other = (x: unknown, y: number | null) => (may && (x == null || y === null) ? false : x !== y);
  const candidate = obj(Array.isArray(raw.candidates) && raw.candidates[0]);
  if (!choice || !Array.isArray(raw.candidates) || raw.candidates.slice(1).some(c => obj(c).stage === "confirmed") ||
      choice.gpu_count !== d.order.gpu_count ||
      !d.order.gpu_name || !matchesParts(choice.gpu_kind.split(/[_-]+/), deviceLabel(d.order.gpu_name).split(/[_-]+/)) ||
      candidate.stage !== "confirmed" || !asClose(candidate.grade, best.outputs) ||
      [candidate.stock, candidate.best].some(x => other(obj(x).at_load, best.at_load))) return "candidate";
  // Only the order's own p50 row repeats this measurement. The fit table
  // can describe other loads and a different rounding convention.
  if (other(obj(obj(candidate.stock).ms_per_token).p50, best.stock_ms_per_token) ||
      other(obj(obj(candidate.best).ms_per_token).p50, best.best_ms_per_token)) return "sample";
  const kit = obj(Array.isArray(raw.kits) && raw.kits[0]);
  if (!sale && (kit.state === "not_offered" || (kit.grade == null && kit.confirmed_gain_pct == null))) return null;
  // The run's end stores the smaller of the live gain and the sealed kit's own. Only a kit that claims more contradicts it.
  const gain = kit.confirmed_gain_pct;
  if (!Array.isArray(raw.kits) || raw.kits.length !== 1 || kit.gpu_kind !== choice.gpu_kind || !asClose(kit.grade, best.outputs) ||
      (may && gain == null ? false : typeof gain !== "number" || !(gain > 0) || (best.gain_pct === null ? !unread : gain > best.gain_pct))) return "kit";
  return null;
}

function readingIssue(best: LiveBest, load?: number): MeasurementReason | null {
  if (!best.confirmed || best.gain_pct == null || best.gain_pct <= 0) return "incomplete";
  if (load !== undefined && best.at_load !== load) return "load";
  const ms = best.best_ms_per_token;
  return ms == null || ms <= 0 || ms > best.stock_ms_per_token ? "timing" : null;
}

// An older summary can omit the entire result. Its page is read-only.
// Flag contradictory detail even when the first reading is absent.
function legacyOfferIssue(d: RunData, raw: Record<string, unknown>, one: Record<string, unknown>, load?: number): MeasurementReason | null {
  const kit = obj(Array.isArray(one.kits) && one.kits[0]);
  if (!Object.hasOwn(raw, "best") && !Object.hasOwn(one, "candidates") &&
      kit.grade == null && kit.confirmed_gain_pct == null &&
      !d.one_job?.fit_table.some(row => row.stock_ms !== null || row.ours_ms !== null) &&
      !d.live?.tries.some(t => t.gain_pct != null)) return null;
  const best = d.live?.best;
  if (!best) return "incomplete";
  if (best.outputs !== "identical") return "outputs";
  return readingIssue(best, load) ?? candidateIssue(d, one, best, true);
}

/** Each snapshot describes the same confirmed comparison. Never derive a
 * percentage from rounded times, or pair event rows to fill a missing best. */
function comparisonIssue(d: RunData, one: unknown, sale: boolean, load?: number): MeasurementReason | null {
  const r = d.result, a = r?.best, b = d.live?.best;
  if (!r || !a || !b || (sale && r.end !== "gain_confirmed")) return "incomplete";
  const issue = readingIssue(a, load) ?? readingIssue(b, a.at_load);
  if (issue) return issue;
  const exact = r.grade === "exact" && r.identical_on_tested === true && a.outputs === "identical";
  const tiny = !sale && r.grade === "tiny" && r.identical_on_tested !== true && a.outputs === "near_identical";
  if (a.outputs !== b.outputs || (!exact && !tiny)) return "outputs";
  if (a.gain_pct !== b.gain_pct) return "gain";
  if (a.stock_ms_per_token !== b.stock_ms_per_token || a.best_ms_per_token !== b.best_ms_per_token) return "times";
  return sale || one != null ? candidateIssue(d, obj(one), b, sale) : null;
}

/** The same comparison where a part of the figure is missing (gain-figure.ts): whatever came still has to agree. */
function unreadIssue(d: RunData, one: unknown, sale: boolean, load: number | undefined, a: BestParts, b: BestParts): MeasurementReason | null {
  const r = d.result, at = a.load ?? b.load, ours = [a.ours, b.ours], stock = [a.stock, b.stock];
  // Only the figure may be missing here: a result that does not say how the outputs compared says too little.
  if (!r || r.grade === null) return "incomplete";
  if (differ(a.load, b.load) || differ(load, at)) return "load";
  if (ours.some(x => x !== null && stock.some(y => y !== null && x > y))) return "timing";
  const outputs = r.grade === "exact" && r.identical_on_tested === true ? "identical" : !sale && r.grade === "tiny" && r.identical_on_tested !== true ? "near_identical" : null;
  if (!outputs || [a.outputs, b.outputs].some(x => x !== null && x !== outputs)) return "outputs";
  if (differ(a.gain, b.gain)) return "gain";
  if (differ(a.stock, b.stock) || differ(a.ours, b.ours)) return "times";
  return sale || one != null ? candidateIssue(d, obj(one), { stock_ms_per_token: a.stock ?? b.stock, best_ms_per_token: a.ours ?? b.ours, gain_pct: a.gain ?? b.gain, at_load: at ?? load ?? null, outputs }, sale, true) : null;
}

const soldApart = (summary: RunData, read: RunData, raw: Record<string, unknown>): boolean => !hideKitSteps(read) && (summary.step?.code === "buy_kit" || raw.kit === "for_sale");
/** A gain without its figure stands, and nothing is offered for money beside a gain that nobody can show the buyer here. */
function unoffered(read: RunData, sale: boolean): RunData {
  if (sale) {
    if (read.step?.code === "buy_kit") read.step = null;
    if (read.waiting_on === "payment") read.waiting_on = "none";
    if (read.live?.kit === "for_sale") read.live = { ...read.live, kit: null };
  }
  return markAccess(read, { figureUnread: true, ...(sale && { saleUnread: true }) });
}
/** The gain stands without its figure, and nothing else holds the result back. */
const gainUnread = (d: RunData): boolean => runAccess.get(d)?.figureUnread === true && !hideComparison(d) && !runAccess.get(d)?.measurementReview;
const gainUnreadSay = (d: RunData): string | null => {
  if (!gainUnread(d)) return null;
  const held = runAccess.get(d)?.figureHeld === true;
  return d.agent_end === "gain_no_kit" ? held ? NO_KIT_GAIN_HELD : NO_KIT_GAIN_UNREAD : held ? GAIN_HELD : GAIN_UNREAD;
};
/** A figure that did not come is said nowhere. No other member stands in for it. */
function withoutFigure(d: RunData): RunData {
  if (!gainUnread(d)) return d;
  const { live, one_job: job, result } = d;
  if (result) d.result = { ...result, headline: null, rows: [], best: undefined };
  if (job) d.one_job = { ...job, best_fit: null, fit_table: [], kits: job.kits.map(k => ({ ...k, gain_pct: null })) };
  if (live) d.live = { ...live, best: null, target_verdict: null, tried: undefined, tries: live.tries.map(t => ({ ...t, gain_pct: null })), ...(live.agent_work && { agent_work: withoutWhy(live.agent_work) }) };
  return d;
}

/** The target verdict belongs to the live reading. The summary and live
 * comparison repeat the same observation, including both times and load. */
function compareMeasurement(summary: RunData, read: RunData, detail: Record<string, unknown>): RunData {
  const live = read.live;
  if (!atResult(read) || endedKind(read) !== null || kitOnHold(read) || conflictingKitEnd(read)) return read;
  // A version that our own judge kept was measured in pairs, request by request: its gain stands on the order, and no read
  // has two rates to compare. Rates beside it would be another run's, so those are still held against each other.
  const raw = obj(detail.live), fromJob = obj(detail.one_job), noFigure = runAccess.get(summary)?.figureUnread && raw.best == null;
  if (read.agent_end === "kept" && (read.agent_gain || noFigure) && !read.result?.best && !live?.best) return noFigure ? unoffered(read, soldApart(summary, read, raw)) : read;
  const first = summary.one_job?.target, job = read.one_job?.target;
  const target = live?.target;
  const asked = first ?? job;
  const different = !!(first && job && (first.value !== job.value || first.at_load !== job.at_load)) ||
    !!(target && asked && (target.value_tenths_ms / 10 !== asked.value || target.at_load !== asked.at_load));
  // Legacy summaries may omit either target. A supplied target must be readable.
  const invalid = (fromJob.target != null && !job) || !!(live && raw.target != null && !target) ||
    !!(live && ((target && fromJob.target === null) || (job && raw.target === null)));
  const verdict = raw.target_verdict;
  const judged = !!live && (verdict === "met" || verdict === "missed");
  const a = runAccess.get(summary)?.runBest, b = bestParts(raw.best);
  const unread = !!live && live.result === "gain_confirmed" && read.result?.end === "gain_confirmed" && !!a && !!b && (partsMissing(a) || partsMissing(b)) &&
    !runAccess.get(summary)?.omittedResult && !awaitingSettlement(read);
  const best = unread ? { best_ms_per_token: b.ours ?? a.ours, at_load: b.load ?? a.load, outputs: true, confirmed: true } : live?.best, ms = best?.best_ms_per_token;
  // The live reader compares hundredths of a millisecond. The target uses tenths.
  const measured = ms == null ? null : Math.round(ms * 100);
  const inconsistent = judged && (!target || !best?.confirmed || !best.outputs ||
    (unread ? differ(best.at_load, target.at_load) : measured == null || best.at_load !== target.at_load) ||
    (measured != null && (measured <= 0 || (verdict === "met" ? measured > target.value_tenths_ms * 10 : measured <= target.value_tenths_ms * 10))));
  const sale = soldApart(summary, read, raw);
  // Old replies can omit result entirely. They cannot establish a current
  // payer or a measured comparison. Keep only the ordinary run page.
  const legacy = runAccess.get(summary)?.omittedResult === true;
  const pending = awaitingSettlement(read) && !read.result?.best && !live?.best;
  const check = sale || !!read.result?.best || !!live?.best || read.result?.identical_on_tested === true ||
    live?.result === "gain_confirmed";
  const load = asked?.at_load ?? target?.at_load;
  const reason = !pending && resultContradictsKit(read) && (read.result || sale) ? "end" :
    different || invalid || inconsistent ? "target" :
    legacy && sale ? legacyOfferIssue(read, raw, fromJob, load) :
    legacy || pending || !check ? null : unread ? unreadIssue(read, detail.one_job, sale, load, a, b) : comparisonIssue(read, detail.one_job, sale, load);
  if (unread && !reason) return unoffered(read, sale);
  if (!reason && !legacy && !pending) return read;

  // Keep independently checked ownership. An offer is never permission to charge.
  const offer = (!!reason && summary.step?.code === "buy_kit") || (legacy && read.step?.code === "buy_kit");
  if (offer) {
    read.step = null;
    if (read.waiting_on === "payment") read.waiting_on = "none";
    if (reason === "end" && read.kit_state !== "ready") pendingKit(read);
  }
  if (read.one_job) read.one_job = { ...read.one_job, best_fit: null, fit_table: [],
    target: different || invalid ? null : read.one_job.target,
    kits: read.one_job.kits.map(k => ({ ...k, gain_pct: null })) };
  if (live) read.live = { ...live, target: different || invalid ? null : live.target,
    target_verdict: null, best: null, tries: live.tries.map(t => ({ ...t, gain_pct: null })),
    kit: (reason || offer) && live.kit === "for_sale" ? null : live.kit };
  // The order target is independent of the live measurement. Keep the original
  // validated target for local continuity checks even when neither is displayed.
  return markAccess(read, { hideComparison: true, figureUnread: undefined,
    ...(reason && { measurementReview: { reason, run: baseline(read.result?.best), live: baseline(live?.best) } }),
    ...(job && { orderTarget: job }), ...(offer && { offerSuppressed: true }) });
}

// A short wait, interruption or optional detail failure can end with the
// summary alone. Never give it more authority than a completed two-part read.
function finalReading(d: RunData): RunData {
  const access = runAccess.get(d);
  if (access?.detailed || access?.hideComparison || !atResult(d) || (!d.result?.best && !d.result?.identical_on_tested)) return d;
  return compareMeasurement(d, markAccess({ ...d }, { ...access }), {});
}

export const hideComparison = (d: RunData) => runAccess.get(d)?.hideComparison === true || conflictingKitEnd(d);
const offerSuppressed = (d: RunData) => runAccess.get(d)?.offerSuppressed === true;
const disputedOffer = (d: RunData) => offerSuppressed(d) &&
  (runAccess.get(d)?.separateSaleExcluded === true || runAccess.get(d)?.costConflict === true || hideComparison(d));
/** Nothing here moves by waiting: the page has what is next. */
const nothingToWait = (d: RunData) => disputedOffer(d) || runAccess.get(d)?.saleUnread === true;


/**
 * --gpu on kit pull: a GPU type this run made a kit for (its detail's kits, else its own GPU), or a refusal. The type is
 * matched whole, never as a part of another: h20 is not h200, and b20 is not b200.
 */
async function kitFor(session: Session, id: string, gpu: string, noSend: boolean): Promise<void> {
  const run = await besideDetail(session, id, {}, async ({ early, beside }) => withDetail(session, await readRun(session, id, { beside }), undefined, { selectedGpu: true, early }));
  const rows = run.one_job?.kits ?? [];
  const kinds = rows.filter((k) => k.state !== "not_offered").map((k) => k.gpu_kind);
  const own = run.order.gpu_name;
  const access = runAccess.get(run);
  const original = access?.orderChoices?.[0];
  if (!noKitEnd(run) && !access?.invalidRows && !access?.invalidSelection && !access?.pending && !access?.separateSaleExcluded &&
      (rows.length ? kinds.includes(gpu) : original ? original.gpu_kind === gpu : own !== null && gpuNamed(gpuWords(own), gpu))) return;
  // A run that ended without any kit has none for another GPU either, so its own reason comes and not the GPU.
  const none = noKitEnd(run) ? noKitRefusal(run) : null;
  if (none !== null) throw none;
  // A different GPU or a newer kit needs its own selection. Do not suggest an unqualified pull.
  const keep = noSend ? " When you pull again, add --no-send again." : "";
  const read = nextLine(nextStep(["run"], { name: "id", value: id }), true);
  if (!atResult(run) && !noKitEnd(run)) {
    // The run has made no kit for any GPU yet, so a missing one for this GPU says nothing about its result.
    const its = own !== null ? gpuWords(own) : kinds.join(" or ");
    throw new CliError("kit_not_offered", "This run has made no kit yet.", "refused",
      `Nothing was downloaded.${its ? ` The run is for ${its}, so it will make no kit for ${gpu}.` : ""} See how far it is with ${read}`);
  }
  throw new CliError("kit_not_offered", `This run has no kit for ${gpu}.`, "refused",
    `Nothing was downloaded.${keep} See which kits this run has with ${read}`);
}

// Measurement can finish before settlement. The feed cannot establish the
// final amounts or tell a buyer why a kit has not been offered.
export function awaitingSettlement(d: RunData | RunRow): boolean {
  return atResult(d) && endedKind(d) === null && (d.step?.code === "settling" ||
    ("kit" in d && d.kit_not_taken === true && runAccess.get(d)?.orderState === "result_confirmed"));
}

/** What was charged and what came back, said together, make what was held. */
const wholeAmounts = (m: { held_cents?: number | null; charged_cents?: number | null; returned_cents?: number | null } | null | undefined): boolean =>
  m?.held_cents != null && m.charged_cents != null && m.returned_cents != null && m.charged_cents + m.returned_cents === m.held_cents;

/**
 * What a finished run cost is final as soon as RightNow says what came back: its kit can still be on its way then. A
 * reader who is sent no amount has the order's own word, kit_paid. An offer that was refused gives more back, so there
 * the amounts wait for the order's end.
 */
function amountsFinal(d: RunData | RunRow): boolean {
  if (d.kit_not_taken === true) return false;
  const said = "kit" in d ? [d.live?.phase === "ended" ? d.live.money : null, d.one_job?.cost].filter(m => m?.held_cents != null) : [];
  return said.length ? said.some(wholeAmounts) : runAccess.get(d as RunData)?.kitPaid === true;
}

/** The run has its result and its money is still being settled. With final amounts only the kit is on its way (awaitingSettlement). */
export const moneyOpen = (d: RunData | RunRow): boolean => awaitingSettlement(d) && !amountsFinal(d);

/** These runs cannot offer a kit, even if an earlier state still says ready or clearing. */
function noKitEnd(d: RunRow | RunData): boolean {
  return d.kit_not_taken === true || d.state === "no_gain" || d.state === "failed" || endedKind(d) !== null || d.step?.code === "no_kit";
}

/** A run that ends without a kit says so in one word everywhere, whatever an earlier read left behind. */
function oneKitWord<T extends RunRow | RunData>(d: T): T {
  return noKitEnd(d) && !kitOnHold(d) && !conflictingKitEnd(d) ? { ...d, kit_state: "none" } : d;
}

/** A paused run is distinct from the review of a result. Neither offers a kit action. */
export function kitOnHold(d: RunRow | RunData): boolean {
  return d.waiting_on === "review" || d.step?.code === "held" || d.step?.code === "in_review" || d.held_at != null;
}

/** Before a run starts, a pending review has no paused work or measured result. */
function waitingReview(d: RunRow | RunData): boolean {
  return d.state === "waiting" && d.held_at == null && d.step?.code !== "held" &&
    (d.waiting_on === "review" || d.step?.code === "in_review");
}

function hideKitSteps(d: RunRow | RunData): boolean {
  return noKitEnd(d) || kitOnHold(d) || awaitingSettlement(d) || d.step?.code === "sale_not_open";
}

function atResult(d: RunRow | RunData): boolean {
  return d.state === "confirmed" || d.state === "verified";
}

/** A measured result without a sale has its own end. A bare no_kit step
 * beside a confirmed result cannot tell us which reading is current. */
function conflictingKitEnd(d: RunRow | RunData): boolean {
  return atResult(d) && d.step?.code === "no_kit" && !d.kit_not_taken && endedKind(d) === null;
}

function pendingKit<T extends RunData>(d: T): T {
  d.step = null;
  d.kit_state = "unknown";
  if (d.kit) d.kit = { ...d.kit, state: "unknown" };
  markAccess(d, { pending: true });
  return d;
}

// Access can change after delivery or a successful check. A lock on those
// reads says nothing about its cause, or about an earlier measured gain.
const deliveryLocked = (d: RunData) => runAccess.get(d)?.deliveryLocked === true;
/** Said while an included kit is on its way: what the run cost can be final by then. */
const KIT_MAKING = "Your kit is being made. It is included in this run.";
const kitMaking = (d: RunData) => runAccess.get(d)?.kitMaking !== undefined && awaitingSettlement(d);
const previouslyVerified = (d: RunData) => d.state === "verified" && d.step?.code === "done";

// Check advice after both reads. Keep the explicit download's access checks
// independent of a stale suggestion, including for a kit already purchased.
function resultContradictsKit(d: RunData): boolean {
  // The latest attempt can report an ending even without a live view. Neither
  // reading can authorize a kit action over the other's contradictory result.
  if (d.result?.end != null && d.result.end !== "gain_confirmed") return true;
  return !!d.live && (d.live.phase !== "ended" || d.live.result !== "gain_confirmed");
}

function consistentKitAdvice(summary: RunData, detail: RunData): boolean {
  if (runAccess.get(summary)?.incompleteKitIdentity || resultContradictsKit(detail)) return false;
  const earlier = summary.one_job?.kits[0], later = detail.one_job?.kits[0];
  if (earlier?.kit_id && later?.kit_id && earlier.kit_id !== later.kit_id) return false;
  const first = runAccess.get(detail)?.orderChoices?.[0];
  if (first) return [earlier, later].every(row => !row || row.gpu_kind === first.gpu_kind);
  const words = deviceLabel(summary.order.gpu_name ?? "").split(/[_-]+/).filter(Boolean);
  return [earlier, later].every(row => !row || matchesParts(row.gpu_kind.toLowerCase().split(/[_-]+/).filter(Boolean), words));
}

// The two reads can straddle a payment, lock or return. A detail can rule
// out the earlier action, never supply a new one. Old readers omitted live.
function agreesWithKit(d: RunData, raw: unknown, action: "buy_kit" | "pull_kit" | "verify_kit", detail?: Record<string, unknown>): boolean {
  const state = runAccess.get(d)?.orderState;
  const required = action === "buy_kit" ? "result_confirmed" : action === "pull_kit" ? "kit_paid" : "kit_delivered";
  if (state !== undefined && state !== required) return false;
  if (detail?.state !== undefined && detail.state !== required) return false;
  const current = readStep(detail?.step);
  const step = current?.code;
  if (detail?.step !== undefined && (step !== action || current?.who !== STEP_WHO_OF[action])) return false;
  if (detail && state !== undefined && (detail.id !== d.id || step !== action || detail.state !== state)) return false;
  // The CLI step view checks actual locks but may omit kit facts. A paid
  // run can therefore have an explicit null and a fallback locked GPU row.
  // Only a matching pair of paid reads can disambiguate that row.
  const paid = action === "pull_kit" && step === action && detail?.id === d.id &&
    state === "kit_paid" && detail.state === state;
  if (detail?.live !== undefined) {
    const missingFacts = paid && d.live != null && obj(detail.live).kit === null;
    if (!missingFacts && d.live?.kit !== (action === "buy_kit" ? "for_sale" : "ready")) return false;
  }
  // Check raw length too: readRunOneJob drops unreadable rows on display.
  if (raw === undefined) return true;
  const rows = d.one_job?.kits ?? [];
  if (!Array.isArray(raw) || raw.length !== 1 || rows.length !== 1) return false;
  const row = rows[0]!;
  const first = runAccess.get(d)?.orderChoices?.[0];
  if (first ? first.gpu_kind !== row.gpu_kind : d.order.gpu_name && !gpuNamed(gpuWords(d.order.gpu_name), row.gpu_kind)) return false;
  if (row.kit_id && d.kit && row.kit_id !== d.kit.kit_id) return false;
  if (obj(raw[0]).kit_id != null && !row.kit_id) return false;
  if (action !== "buy_kit" && !row.kit_id) return false;
  if (paid && row.state === "locked") return true;
  return row.state === (action === "buy_kit" ? "locked" : "ready");
}

// Withheld figures are normal for readers who do not pay. A reported
// settlement must agree with the hold and must not be a whole return.
function includedCost(raw: unknown, cost: RunOneJob["cost"] | undefined): boolean {
  if (raw == null) return true;
  if (!cost || cost.held_cents == null || cost.charged_cents == null || cost.returned_cents == null) return false;
  return cost.charged_cents > 0 && cost.charged_cents + cost.returned_cents === cost.held_cents &&
    (obj(raw).charged_cents == null || obj(raw).charged_cents === cost.charged_cents);
}

/** A run that says its end in its own words has no older result beside it: a version was kept, and its gain is there. */
const keptWithGain = (d: RunData): boolean => d.agent_end === "kept" && (d.agent_gain !== undefined || runAccess.get(d)?.figureUnread === true);
// A summary on its own never offers an included kit. Keep only the exact
// validated identity and role while reading detail, out of display data.
function rememberIncluded(d: RunData, b: Record<string, unknown>) {
  const access = runAccess.get(d), step = d.step;
  if (d.kit?.state !== "ready" || !includedReady(b, d.kit.kit_id, d.hf_revision) ||
      !noIncludedConflict(obj(b.kit), d.kit.kit_id, d.hf_revision) ||
      b.id !== d.id || d.state !== "confirmed" || d.kit_state !== "ready" ||
      !(d.result ? d.result.end === "gain_confirmed" : keptWithGain(d) && b.result == null) || hideKitSteps(d) ||
      access?.incompleteKitIdentity || access?.invalidSelection || step?.who !== "customer" ||
      !includedCost(b.cost, d.one_job?.cost)) return;
  if (step.code !== "pull_kit" && step.code !== "verify_kit") return;
  if (!access?.orderState || !agreesWithKit(d, b.kits, step.code)) return;
  if (Array.isArray(b.kits) && !noIncludedConflict(obj(b.kits[0]), d.kit.kit_id, d.hf_revision)) return;
  markAccess(d, { includedCandidate: { id: d.kit.kit_id, step, gpu: d.one_job?.kits[0]?.gpu_kind, facts: { ...(d.kit.inputs && { inputs: d.kit.inputs }), ...readLastLook({ ...d.kit }) } } });
}

function includedAdvice(summary: RunData, d: RunData, body: Record<string, unknown>, job: RunOneJob | null): RunData {
  const access = runAccess.get(d), prior = access?.includedCandidate;
  const live = d.live, raw = obj(body.live), order = obj(body.one_job);
  const row = job?.kits[0];
  const cost = summary.one_job?.cost, final = job?.cost ?? live?.money;
  const reason = obj(raw.money).return_reason;
  if (!access || !prior || !includedReady(body, prior.id, d.hf_revision) || body.id !== d.id || body.state !== access.orderState ||
      ![raw, obj(body.kit), order, obj(Array.isArray(order.kits) && order.kits[0])]
        .every(part => noIncludedConflict(part, prior.id, d.hf_revision)) ||
      (cost && final && (cost.held_cents !== final.held_cents || cost.charged_cents !== final.charged_cents ||
        cost.returned_cents !== final.returned_cents)) || (reason != null && reason !== "unused") ||
      access.invalidSelection || access.invalidRows || access.costConflict || access.measurementReview ||
      hideComparison(d) || hideKitSteps(d) || resultContradictsKit(d) ||
      !live || raw.kit !== "ready" || obj(raw.stop).can === true ||
      (raw.money != null && (!live.money?.charged_cents || live.money.held_cents > live.money.at_most_cents)) ||
      (prior.gpu !== undefined && row?.gpu_kind !== prior.gpu) ||
      !includedCost(order.cost, job?.cost) || !row || row.state !== "ready" || row.kit_id !== prior.id ||
      (body.kit !== undefined && (obj(body.kit).state !== "ready" || obj(body.kit).kit_id !== prior.id))) return d;
  // Reuse the existing step, hardware and kit identity checks. A selector
  // cannot repair a stale payment, a lost permission or a missing kit.
  const { gpu_kind, kit_id, state, gain_pct } = row;
  const ready = markAccess({ ...d, one_job: { ...job, kits: [{ gpu_kind, kit_id, state, gain_pct }] },
    live: { ...live, kit: "ready" },
    kit: { kit_id: prior.id, state: "ready", ...prior.facts, ...(d.kit?.kit_id === prior.id && d.kit.inputs && { inputs: d.kit.inputs }) }, kit_state: "ready", step: prior.step,
    compiled_kit_included: true, kit_delivery: { state: "ready", reason: null } },
    { ...access, pending: undefined, offerSuppressed: undefined, separateSaleExcluded: undefined });
  return agreesWithKit(ready, order.kits, prior.step.code === "pull_kit" ? "pull_kit" : "verify_kit", body) &&
    consistentKitAdvice(summary, ready) ? ready : d;
}

/** Normalize one response before deriving terminal, progress, JSON and MCP output. */
function currentKit<T extends RunRow | RunData>(d: T, source: Record<string, unknown>, second = false): T {
  if (source.id === undefined || source.id === d.id) {
    const delivery = obj(source.kit_delivery).state;
    if (delivery !== undefined && delivery !== "pending") delete d.kit_waits;
    else if (source.kit_waits !== undefined) {
      const wait = kitWaits(source);
      if (wait && !noKitEnd(d)) d.kit_waits = wait;
      else delete d.kit_waits;
    }
    if (d.end_name && !kitOnHold(d) && !["waiting", "measuring", "provisional", "unknown"].includes(d.state)) {
      const face = endFace(source.end_says) ?? d[END_FACE] ?? d[END_FACT];
      if (face) {
        for (const key of [END_FACE, END_FACT, "says"] as const) delete d[key];
        const fell = "kit" in d && d.agent_end === "different_answers" && !d.own_end_why;
        // With a key that this version does not know, its own words for such an end say more than the way to the page.
        if (!fell || face !== PAGE_SAYS) {
          d[fell ? END_FACT : END_FACE] = face;
          d.says = { ...sentences(face), fact: endFact(d.own_run, face.fact, false) };
        }
      }
    }
  }
  const detail = second ? source : undefined;
  if (!("kit" in d) && rowOnItsWay(source)) kitComes.add(d);
  const rawKits = !second ? source.kits : source.one_job === undefined ? undefined : obj(source.one_job).kits ?? null;
  // Validate the original rows, before hiding unconfirmed kit access.
  if ("kit" in d && rawKits !== undefined && (!Array.isArray(rawKits) || rawKits.length === 0 || rawKits.length !== d.one_job?.kits.length ||
      d.one_job.kits.some(k => k.state === "unknown"))) markAccess(d, { invalidRows: true });
  // Either read can retire a separate sale. Never turn a delivery under
  // different terms into Buy, a payment reminder or an old paid-kit step.
  if (!separateKitSale(source) || ("kit" in d && runAccess.get(d)?.separateSaleExcluded)) {
    // A kit that was called back has its own word. The step of a run that is over names it "ended", as one that never had a kit.
    const barred = "kit" in d && atResult(d) && !kitOnHold(d) ? includedShut(source) : null, earlier = second && "kit" in d ? runAccess.get(d)?.kitShut : undefined;
    if (barred === "called_back" && d.step?.code === "ended") d.step = null;
    const shut = !barred || (second && !earlier) || noKitEnd(d) ? undefined : earlier === "called_back" ? earlier : barred;
    const code = d.step?.code;
    if (!second && "kit" in d) rememberIncluded(d, source);
    const setup = d.state === "waiting" && (code === "start_run" || code === "pay_run" || code === "add_funds");
    // Its step can still name the sale of an earlier time. Nothing is bought here: RightNow brings it, and a wait goes on.
    const before = second && "kit" in d ? runAccess.get(d)?.kitMaking : undefined;
    const now = second ? before : code === "settling" ? "said" : code === "buy_kit" || code === "sale_not_open" ? "step" : undefined;
    const making = "kit" in d && atResult(d) && !noKitEnd(d) && !kitOnHold(d) && includedMaking(source) ? now : undefined;
    if (making) d.step = { code: "settling", who: "us", until_utc: null };
    else if (before === "step") d.step = null;
    const unavailable = atResult(d) && !noKitEnd(d) && !kitOnHold(d) && !awaitingSettlement(d);
    if (code && (["buy_kit", "pull_kit", "verify_kit", "kit_locked", "kit_clearing", "check_below", "sale_not_open", "done"].includes(code) ||
        (!setup && OWNER_PRESSES.includes(code))) && !making) d.step = null;
    if (!setup && d.waiting_on === "payment") d.waiting_on = "none";
    // Before a result there is no kit yet, and the list says so in the same word.
    d.kit_state = making || shut || (d.kit_state === "locked" && !atResult(d)) ? "locked" : "unknown";
    if ("kit" in d) {
      d.kit = null;
      if (making) d.kit_delivery = { state: "pending", reason: null };
      else delete d.kit_delivery;
      if (d.live) d.live = { ...d.live, kit: null };
      if (d.one_job) d.one_job = { ...d.one_job, kits: [] };
      markAccess(d, { separateSaleExcluded: true, kitMaking: making, kitShut: shut, ...(unavailable && { pending: true, offerSuppressed: true }) });
    }
  }
  // A sale can close between the two reads. Only this run's confirmed
  // detail can retire an older Buy step. Never infer closure from a lock.
  const later = d.step?.code === "buy_kit" && detail?.id === d.id && detail.state === "result_confirmed"
    ? readStep(detail.step) : null;
  if (later?.code === "sale_not_open" && later.who === "us") d.step = later;
  const blocked = hideKitSteps(d);
  if (d.step?.code === "sale_not_open") {
    if (d.state !== "confirmed" || d.step.who !== "us" || kitOnHold(d) || noKitEnd(d)) d.step = null;
    else d.step = { ...d.step, until_utc: null };
    if (d.waiting_on === "payment") d.waiting_on = "none";
  }
  const code = d.step?.code;
  const setup = code === "pay_run" || code === "start_run" || code === "add_funds";
  const requiresPage = code === "pay_run" || code === "start_run" || code === "buy_kit";
  const hasPage = "kit" in d && runAccess.get(d)?.page;
  const needsActor = code && code !== "unknown" && (OWNER_PRESSES.includes(code) || code === "pull_kit" || code === "verify_kit");
  const wrongActor = needsActor && d.step?.who !== STEP_WHO_OF[code];
  // An order page is also a read link. With both amounts explicitly
  // withheld, it cannot support Buy. Older replies can omit either field.
  const withheld = code === "buy_kit" && obj(detail?.one_job).cost === null && obj(detail?.live).money === null;
  // Apply the same action rule on a later read of the run, including its detail.
  const invalidSelection = "kit" in d && runAccess.get(d)?.invalidSelection;
  if (wrongActor || withheld || invalidSelection || (setup && (d.state !== "waiting" || d.waiting_on === "start")) ||
      (requiresPage && (!hasPage || (setup && hasPage.endsWith("?tab=kit#run-kit"))))) {
    d.step = null;
    if (code === "buy_kit" && d.waiting_on === "payment") d.waiting_on = "none";
    // Retiring a stale owner step must not expose a different kit action from the summary.
    if (d.kit_state === "ready" || d.kit_state === "payment_pending") d.kit_state = "unknown";
    if ("kit" in d && d.kit) d.kit = null;
  }
  if (blocked || !atResult(d)) {
    if (awaitingSettlement(d)) {
      if (d.step?.code === "no_kit") d.step = null;
      if (d.waiting_on === "payment") d.waiting_on = "none";
      // Preserve the hold and the measurement. Amounts stand only where RightNow says what came back, whole.
      const final = amountsFinal(d);
      if ("one_job" in d && d.one_job?.cost && !(final && wholeAmounts(d.one_job.cost))) d.one_job = { ...d.one_job, cost: { ...d.one_job.cost, charged_cents: null, returned_cents: null } };
      if ("live" in d && d.live?.money && !(final && d.live.phase === "ended" && wholeAmounts(d.live.money))) d.live = { ...d.live, money: { ...d.live.money, charged_cents: null, returned_cents: null, return_reason: null } };
    }
    if (noKitEnd(d) && d.waiting_on === "payment") d.waiting_on = "none";
    if (code && ((blocked && OWNER_PRESSES.includes(code)) || ["kit_locked", "buy_kit", "pull_kit", "verify_kit", "kit_clearing", "check_below", "done"].includes(code))) d.step = null;
    if (d.kit_state === "ready" || d.kit_state === "payment_pending") d.kit_state = "unknown";
    if ("kit" in d && d.kit !== null) d.kit = null;
    return d;
  }
  if (!("kit" in d)) {
    // List entries have neither the exact kit nor the payment link. Read the run first.
    if (code === "pull_kit" || (code === "verify_kit" && d.kit_state === "locked")) d.step = null;
    if (code === "buy_kit" && d.kit_state === "ready") d.kit_state = "unknown";
    return d;
  }
  // An inventory row can still list a built kit as ready. It cannot open
  // access or overrule a lock, even if the two reads straddled a change.
  const received = (d.state === "confirmed" && code === "verify_kit" && runAccess.get(d)?.orderState === "kit_delivered") ||
    previouslyVerified(d);
  if (deliveryLocked(d) || (received && (d.kit_state === "locked" || d.kit?.state === "locked" || d.live?.kit === "locked"))) {
    if (code === "verify_kit") d.step = null;
    d.kit_state = "locked";
    if (d.kit) d.kit = { ...d.kit, state: "locked" };
    if (d.live && d.live.kit !== "locked") d.live = { ...d.live, kit: null };
    // Keep the existing restriction on a disputed verify step. A historical
    // check alone has never decided an explicit download request.
    markAccess(d, { deliveryLocked: true, ...(code === "verify_kit" && { pending: true }) });
    return d;
  }
  if (code === "buy_kit" || code === "pull_kit" || (code === "verify_kit" && runAccess.get(d)?.orderState !== undefined)) {
    if (!d.step || d.state !== "confirmed" || !agreesWithKit(d, rawKits, code, detail)) {
      pendingKit(d);
    } else if (code === "verify_kit") {
      if (d.kit_state !== "ready" || d.kit?.state !== "ready") pendingKit(d);
    } else if (code === "pull_kit") {
      // Both coarse fields still say payment_pending on an unlocked purchase.
      // A null kit, a closed status or an unreadable ID cannot imply delivery.
      if (!d.kit || !["ready", "payment_pending"].includes(d.kit.state) ||
          !["ready", "payment_pending"].includes(d.kit_state)) pendingKit(d);
      else {
        d.kit = { ...d.kit, state: "ready" };
        d.kit_state = "ready";
      }
    }
  }
  // The step may already have been withdrawn on the summary, before
  // detail supplied the listing. Do not leave an agent a second offer.
  if (d.live?.kit === "for_sale" && d.step?.code !== "buy_kit") d.live = { ...d.live, kit: null };
  return d;
}

/** A later offer or lock can coexist with a kit the buyer already owns. Keep its facts but
 * do not recommend a run-wide pull or end the wait as though the new kit were open. */
function latestKitPending(d: RunRow | RunData): boolean {
  return d.step?.code === "kit_clearing" || ("kit" in d && (d.kit?.state === "locked" || d.kit?.state === "payment_pending"));
}

function readyKit(d: RunRow | RunData): boolean {
  return atResult(d) && d.kit_state === "ready" && !hideKitSteps(d) && !unpaid(d) && !latestKitPending(d);
}

/** The agent guide requires a stop on review, even when access is independently confirmed. */
function pullNext(d: RunData, here = true): Next[] {
  return runAccess.get(d)?.measurementReview ? [] : kitSteps(d, here);
}

/**
 * A delivered copy can be missing on this machine. A completed check is historical. Where the kit cannot run, the step is
 * the same before and after a download: the kit goes to the machine with its GPUs. The download works here too (PLAN_HERE).
 */
function kitSteps(d: RunData, here: boolean): Next[] {
  if (!d.kit || d.kit.kit_id === "KIT_ID" || !readyKit(d)) return [];
  const copy = d.step?.code === "verify_kit" && runAccess.get(d)?.orderState === "kit_delivered" && runAccess.get(d)?.detailed;
  if (!copy && d.step?.code !== "pull_kit") return [];
  // Reading a run gives no permission to share measurements or download errors.
  const run = { name: "id", value: d.id };
  const selection = { "expect-kit": d.kit.kit_id, "no-send": true } as const;
  // A run offers the current kit. A sole checked local copy may be an older one.
  // Keep the refresh request on unscoped handoffs. Never downgrade a selector for an older client.
  const scope: RunScope = readFlags(d.id);
  const pull = nextStep(["kit", "pull"], run, {
    dir: runFolder(d.id), refresh: scope.workspace || scope["workspace-id"] ? undefined : true, ...selection,
  });
  if (runAccess.get(d)?.measurementReview) return [pull];
  const deploy = nextStep(["deploy"], run, selection);
  if (here) return [deploy, pull];
  // First the machine with the GPUs. Then this computer, for whoever plans the change here: the kit's files hold the lines for their
  // program. A download takes no profile, so there the one step is on that machine.
  const there = awayStep(deploy);
  return activeProfile() ? [there] : [there, pull];
}

/** A run can say whose files it used, give the digest too, or say neither. Conflicting answers count for neither kind. */
type RunFiles = string | boolean | null | undefined;
function togetherFiles(a: RunFiles, b: RunFiles): RunFiles {
  if (a === undefined || a === b) return b;
  if (b === undefined) return a;
  if (a === true && typeof b === "string") return b;
  if (b === true && typeof a === "string") return a;
  return null;
}
function reportedFiles(row: Record<string, unknown>): RunFiles {
  if (!foldersOpen()) return undefined;
  let files: RunFiles;
  for (const part of [row, obj(row.order)]) {
    const own = part.own_files;
    if (own != null) files = togetherFiles(files, own === false ? false : own === true || typeof own === "object" ? true : null);
    for (const digest of [part.files_sha256, obj(own).files_sha256]) {
      if (digest != null) files = togetherFiles(files, typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest) ? digest : null);
    }
  }
  return files;
}
const sameFiles = (files: RunFiles, wanted?: string) => wanted === undefined ? files === undefined || files === false : files === wanted;

/**
 * The newest run of this workspace with a kit for the same model and GPUs, and the step that gets it. RightNow's `earlier`
 * names one run alone, the newest of the very same ask, and a later one that was stopped would hide the kit. The list only
 * finds it: the run's own read, bound to this workspace, decides. This is a help, so any doubt is silence.
 */
async function kitAlready(session: Session, a: { models: readonly (string | null)[]; kind: string; count: number; revision?: unknown; engine?: unknown; files_sha256?: string; earlier: Record<string, unknown> },
  o: { workspaceId: string; here: boolean; signal?: AbortSignal | undefined; sameSignIn: () => void }) {
  const models = a.models.map(m => m?.toLowerCase());
  let earlier = reportedFiles(a.earlier);
  const found = await within(async signal => {
    const r = await authed<{ items?: unknown }>(session, { method: "GET", path: "/optimizations", timeoutMs: 5_000, retry: false, signal }, o.sameSignIn);
    const rows = (Array.isArray(r.body?.items) ? r.body.items : []).flatMap(item => {
      const x = obj(item), row = x.gpu_kind === a.kind && x.gpu_count === a.count && x.kit_state === "ready" ? runRow(x) : null;
      let files = reportedFiles(x);
      if (x.id && x.id === a.earlier.order_id) files = earlier = togetherFiles(earlier, files);
      return row?.model && sameFiles(files, a.files_sha256) && readyKit(row) && models.includes(row.model.toLowerCase()) && (a.revision === undefined || row.hf_revision === a.revision) &&
        (a.engine === undefined || row.engine?.toLowerCase() === String(a.engine).toLowerCase()) ? [row] : [];
    });
    const row = rows.sort(newestFirst)[0];
    return !row ? null : await orderFollowups(row.id, { "workspace-id": o.workspaceId })(async () => {
      const d = await readForAction(session, row.id, { timeoutMs: 5_000, signal, sameSignIn: o.sameSignIn });
      const access = runAccess.get(d);
      if (row.id === a.earlier.order_id) earlier = togetherFiles(earlier, access?.files);
      return access?.measurementReview || !readyKit(d) || !sameFiles(togetherFiles(a.files_sha256, access?.files), a.files_sha256) ? null
        : { row, step: pullNext(d, o.here)[0] ?? nextStep(["run"], { name: "id", value: row.id }) };
    });
  }, 8_000, o.signal).catch(() => null);
  return { kit: found === LATE ? null : found, earlier: sameFiles(earlier, a.files_sha256) };
}

/** How a person reads the step that takes a ready kit on a machine that cannot serve one. */
export const ON_GPU_MACHINE = `Run this on ${GPU_MACHINE}:`;

/** The console's page that starts a new optimization. */
export const NEW_RUN_PAGE = `${OPTIMIZATIONS_PAGE}/new`;

/** The word is of the place that was asked about. A run on the other one may still start, and its own row says so. */
const goingAt = (stop: StartStop | null | undefined, theirs: boolean): Place["where"] | undefined => (stop?.start_stop !== "runs_going" ? undefined : theirs ? "theirs" : "ours");
/** An agent's step where one of their runs has to end first. `last`: a check for the other place stands before it in next. */
const goingStep = (last = false): string => `${ERRORS.runs_going.meaning} ${last ? "The last command in next" : "Run next: it"} shows the run that is going. Tell the person which one it is, and never stop a run for this. Ask before checking again once it ended.`;
/** After a sign-in, in a terminal: the runs come next. */
const NEXT_RUNS = (io?: Io, workspace?: string, id?: string) => `Next: ${shellLine(nextStep(["runs"], null, { workspace, "workspace-id": id }), io)}`;

// A pasted hint can land in a different profile. A slug can be reused. Bind the
// list to the original API workspace even when an older response has no slug.
function workspaceRuns(io: Io | undefined, id: unknown, slug: string | null): string {
  if (personsScreen()) return ["Order a run:", startLine(), "See your runs:", ownLine("runs")].join("\n");
  const original = checkedWorkspaceId(id);
  if (!original) return `Workspace ID unavailable. Confirm it before continuing.\nNext: ${nextLine(nextStep(["whoami"], null), true)}`;
  const workspace = slug && SLUG.test(slug) ? slug : undefined;
  return `New run: ${shellLine(newCheck({ workspace, "workspace-id": original }), io)}\n${NEXT_RUNS(io, workspace, original)}`;
}

/** Preserve a person's choice in an agent shell. Machine steps keep their original arguments. */
function shellLine(step: Next, io?: Io): string {
  return humanWaitLine(nextLine(step, true), io);
}

/** The plain line that starts a run, as a person types it, with the two words that they fill in: a name of ours could be one that starts nothing today. */
export const startLine = (): string => ownLine("optimize", "ORG/NAME", "--gpu", "KIND");
/** What stands under a person's own list: the one line that is of use next. A run somebody follows comes before a kit to get. */
function personsNext(items: readonly RunRow[], o: { filtered: boolean; scope?: ListScope | undefined; here: boolean; older?: Next | undefined; io: Io }): string[] {
  const line = (words: string[], run: RunRow, flags: Record<string, true> = {}) => shellLine(nextStep(words, { name: "id", value: run.id }, { ...flags, ...o.scope }), o.io);
  const older = o.older ? ["Older runs:", shellLine(o.older, o.io)] : [];
  if (!items.length) {
    return o.filtered ? ["See all your runs:", ownLine("runs")]
      : ["Start one:", startLine(), "If you pressed Start just now, look at its page first.", "Do not press Start again."];
  }
  const newest = [...items].sort(newestFirst);
  const going = newest.find((x) => ["waiting", "measuring", "provisional"].includes(x.state) && endedKind(x) === null && !x.buyer_stopped && !kitOnHold(x) && !unpaid(x));
  if (going) return ["Follow the newest open run:", line(["run"], going, { watch: true }), ...older];
  const kit = o.here ? newest.find(readyKit) : undefined;
  if (kit) return ["Get the newest kit:", line(["kit", "pull"], kit), ...older];
  return ["Look at the newest run:", line(["run"], newest[0]!), ...older];
}

/** A list cannot tell a person which run an interrupted Start created. */
const CONFIRM_RUN = "Confirm the workspace and exact run ID.";
type ListScope = { workspace?: string | undefined; "workspace-id": string };
function selectRunExample(scope?: ListScope, io?: Io) {
  const line = shellLine(nextStep(["run"], { name: "id", value: RUN_PLACEHOLDER }, scope), io);
  return `${CONFIRM_RUN}\nReplace ${RUN_PLACEHOLDER} with that ID.\n${line}`;
}

/** Offer an inspection example, never a kit action or a guess at the original run. */
export function runsNext(items: readonly RunRow[], _here = true, scope?: ListScope, showLocalHelp = false, io?: Io): string {
  if (items.length === 0) {
    if (scope) return ["If you just pressed Start, use its run page. Do not press it again.", `For a new run: ${shellLine(newCheck({ ...scope }), io)}`].join("\n");
    // An empty list never proves nothing started. Offer only local help in the terminal.
    const help = showLocalHelp ? ["Local help for a model check", shellLine(nextStep(["check"], null, { help: true }), io), "Or use the console"] : [];
    const unsure = "Unsure if a run started?" + (showLocalHelp ? "\n" : " ") + "Do not retry.";
    return [unsure, "Check the original workspace.", "For a new run only", ...help, NEW_RUN_PAGE].join("\n");
  }
  const newest = [...items].sort(newestFirst);
  const ready = newest.find(readyKit);
  const kit = ready ?? newest.find((x) => x.kit_state === "payment_pending" && !hideKitSteps(x));
  if (!kit && items.length > 1) return selectRunExample(scope, io);
  const read = kit ?? newest[0]!;
  const next = `Next: ${shellLine(nextStep(["run"], { name: "id", value: read.id }, scope), io)}`;
  const example = items.length === 1 ? "" : ready ? "Example for a ready kit\n" : "Example for a pending payment\n";
  return `${CONFIRM_RUN}\n${example}${next}`;
}

/** Newest first by created_utc when the server gives it; rows without one keep the server's order, after the rest. */
function createdAt(row: RunRow): number {
  const time = row.created_utc;
  // Compare instants across UTC timestamps with minute, second or millisecond precision.
  if (!time || !utcTime(time.replace(/(:\d{2}:\d{2})\.\d{1,3}Z$/, "$1Z"))) return Number.MIN_SAFE_INTEGER;
  return Date.parse(time);
}
const newestFirst = (a: RunRow, b: RunRow): number => createdAt(b) - createdAt(a);
const listedRun = (x: RunRow) => ({ ...oneKitWord(x), ...endedAs(x),
  ...(x[END_FACE]?.step === "run_page" && { run_url: runPage(x.id) }) });
/** Nothing of a run that is over waits for anybody. A step of somebody's, an hour that ends and a word that this release does not know keep it unfinished. */
function runOver(x: RunRow): boolean {
  const idle = (s: Step): boolean => s === null || (s.until_utc === null && !s.ending && ["cannot_run", "quote_ended", "pull_kit", "verify_kit", "check_below", "done", "no_kit", "ended"].includes(s.code));
  return idle(x.step) && !x.asks && !x.our_look && !moneyOpen(x) && !kitOnHold(x) && !["unknown", "payment_pending"].includes(x.kit_state) &&
    (endedKind(x) !== null || ["no_gain", "failed"].includes(x.state) || (["confirmed", "verified"].includes(x.state) && x.kit_state !== "locked"));
}

/** Where a list goes on: on the page that RightNow's own cursor names (`page`, none for the first one), from the run that an answer before this one left out. */
interface ListFrom { page?: string; id?: string; at?: number }
// RightNow has no cursor for a run in the middle of its page. The run's time finds the place again once that run is no longer listed.
const cutCursor = (page: string | undefined, id: string, at: number | undefined): string =>
  `${page ?? "first"}~${at === undefined || at === Number.MIN_SAFE_INTEGER ? "" : new Date(at).toISOString()}~${id}`;
function listFrom(value: string): ListFrom | null {
  if (runListCursor(value)) return { page: value };
  const [, page, time, id] = /^(first|[^~]+~[^~]+)~([^~]*)~([^~]+)$/.exec(value) ?? [];
  if (!page || !id || !ID.test(id) || (page !== "first" && !runListCursor(page))) return null;
  const at = time ? createdAt({ created_utc: time } as RunRow) : undefined;
  return at === Number.MIN_SAFE_INTEGER ? null : { ...(page !== "first" && { page }), id, ...(at !== undefined && { at }) };
}
/** The runs of a page from that place on. None: the place is on an older page, because newer runs moved it there. */
function runsFrom(rows: readonly RunRow[], from: ListFrom | null): RunRow[] {
  if (!from?.id) return [...rows];
  const there = rows.findIndex(x => x.id === from.id);
  if (there >= 0) return rows.slice(there);
  if (from.at === undefined) throw usage("The run at which this list goes on is no longer listed.", "Read the list again without --after.");
  const older = rows.findIndex(x => createdAt(x) <= from.at!);
  return older < 0 ? [] : rows.slice(older);
}

// Keep all six fractional digits. A millisecond Date would lose the order of runs created close together.
function runListCursor(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z~[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) &&
    utcTime(value.slice(0, 19) + "Z") !== null;
}

function unreadableRunPage(): never {
  throw new CliError("server", "RightNow could not confirm this page of runs.", "network",
    "Stop paging. Check the original workspace and exact run ID in the console.", { retry: false });
}

/** Omission only means a legacy list on the first read. A proxy dropping ?after must not restart the list. */
function runPageCursor(value: unknown, after: string | undefined, all: RunRow[], count: number): string | null | undefined {
  if (value === undefined && after === undefined) return;
  if (all.length !== count || count > RUNS_MAX || new Set(all.map(row => row.id)).size !== count) unreadableRunPage();
  if (after && (!count || all.some(row => row.id === after.slice(-36)))) unreadableRunPage();
  if (value === null) return null;
  // The cursor belongs to the last raw row, even if the local filter hides it.
  if (!runListCursor(value) || value.slice(-36) !== all.at(-1)?.id) unreadableRunPage();
  // Never rebuild the cursor from created_utc. The service orders by requested_at, then ID.
  if (after && (value.slice(-36) === after.slice(-36) || value.slice(0, 27) > after.slice(0, 27))) unreadableRunPage();
  return value;
}

async function readRunPage(session: Session, after: string | undefined, signal?: AbortSignal) {
  const path = after ? "/optimizations?" + new URLSearchParams({ after }) : "/optimizations";
  const r = await authed<{ items?: unknown; next_cursor?: unknown }>(session, { method: "GET", path, signal, ...(after && { pass: [400] }) });
  if (r.status === 400) throw usage("RightNow declined this run list cursor.", "Confirm the workspace and ask before reading a fresh list.");
  if (scopedRead() && !readWorkspaceId()) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth");
  const rows = r.body?.items;
  if (!Array.isArray(rows)) unreadableRunPage();
  const all = rows.map(x => runRow(obj(x))).filter((x): x is RunRow => x !== null);
  const cursor = runPageCursor(r.body?.next_cursor, after, all, rows.length);
  if (rows.length > 0 && all.length === 0) {
    throw new CliError("server", "RightNow returned an unreadable run list.", "network", "Retry the same list in a minute.");
  }
  return { all, cursor };
}

// Who a waiting run in the list waits on, in a word that fits its State cell.
const ROW_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none" | "payment">, string>> = { quote: "price", review: "review", start: "GPU" };

/** The State cell of the list: an end without a gain says how much was tried, behind its own word and no other. "Nothing tested" says a zero itself. */
function rowSaid(x: RunRow): string {
  const state = rowState(x);
  if (state === ASKS && x.question?.until_utc) return `${state} until ${utcWords(x.question.until_utc)}`;
  return x.tries === undefined || x.our_look || state !== endHeading(x) || (x.tries === 0 && x.end_name === "nothing_tested") ? state : `${state}, ${triesSaid(x.tries)}`;
}
/** A run that asks its owner something: its page's own word. */
const ASKS = "needs you";
/** The State cell of a run's row. */
function rowState(x: RunRow): string {
  const kind = endedKind(x);
  if (kind !== null) return endedWord(x, kind);
  if (waitingReview(x)) return "waiting: review";
  if (kitOnHold(x)) return atResult(x) || x.state === "provisional" ? "under review" : ON_HOLD;
  if (conflictingKitEnd(x)) return "unconfirmed";
  if (moneyOpen(x)) return "settling";
  // The run's own heading, so a list never says another thing than the run.
  const named = endHeading(x);
  if (named !== null) return named;
  if (x.state === "failed" && x.kit_not_taken) return "ended";
  if (x.asks) return ASKS;
  const going = goingWords(x);
  if (going !== null) return going;
  return x.state === "waiting" && x.waiting_on !== null && x.waiting_on !== "none" && x.waiting_on !== "payment" && x.waiting_on !== "unknown" ? `waiting: ${ROW_WAITING[x.waiting_on]}` : x.state.replace(/_/g, " ");
}

// What --state takes: a run's state, and the words that the list itself prints for a run that goes on or that its owner ended.
const LIST_STATES = [...STATES, "queued", "running", ASKS, "stopping", "on hold", "paused", "withdrawn", "declined"] as const;
/** The words that an earlier version printed. Whoever asks for one still finds the same runs. */
const FORMER_STATES: Readonly<Record<string, string>> = { paused: "on hold", "ended, being checked": LOOK_HEAD, "could not start": "could not run", "gain confirmed, no kit yet": "no kit this time", "gain confirmed, no kit this time": "no kit this time" };
const OURS_FORMER = "ended by us";
/** One word of these, as stateTyped reads it. A run that its owner ended is no failed one, whatever its state still reads. A run
 * that asks something is found by the word that it would have without the question, and an end by the order's own name for it. */
const inState = (x: RunRow, state: string): boolean =>
  (stateTyped(x.state) === state && !(state === "failed" && (endedKind(x) !== null || ourEnd(x) !== null))) || (ourEnd(x) !== null && (state === ENDED_WORDS.cancelled || state === OURS_FORMER)) ||
  [rowState(x), ...(x.asks ? [rowState({ ...x, asks: undefined })] : []), ...(x.end_name && !x.our_look ? [END_NAMES[x.end_name]] : [])].some(word => stateTyped(word) === (FORMER_STATES[state] ?? state));
/** A state as somebody types it who read it in the table: any case, and a space or an underscore. */
const stateTyped = (word: string): string => word.trim().toLowerCase().replace(/[_\s]+/g, " ");
/** Every word that a State cell can show, beside the states that a run itself reads. */
const rowStates = (): Set<string> => new Set(["running", "queued", ASKS, "stopping", ON_HOLD, "settling", "under review", "unconfirmed",
  ...STATES, LOOK_HEAD, OURS_FORMER, ...Object.keys(FORMER_STATES), ...Object.values(ENDED_WORDS), ...Object.values(END_NAMES), ...AGENT_HEADS, ...OWN_STATE_WORDS,
  ...Object.values(ROW_WAITING).map(on => `waiting: ${on}`)].map(stateTyped));

/**
 * `rightnow runs` as a person reads it: newest first, each row led by its mark (done, the person's step, failed, or
 * the plain mark for one still going or one that ended with no gain, so paintLines colours the row by it), the GPU as
 * its kind, the state with what a waiting run waits on, the kit only where it says something, and when the run was
 * asked. data.items keeps the server's own order and words.
 *
 * `width` is the terminal's, given only when stdout is one: a pipe, a file, --json and MCP give none and get every row
 * whole. On a terminal narrower than the rows, it tries in turn: the whole table, then without Created, then the model
 * cut in the middle (its org/ part and its tail kept, never under RUNS_MODEL_FLOOR characters). If a row still does not
 * fit or two model names would look the same, use as many lines as needed. Keep the run ID whole for copying.
 */
export function runsTable(items: readonly RunRow[], width?: number): string {
  const m = marks();
  const newest = [...items].sort(newestFirst);
  const mark = (x: RunRow): string => {
    // No gain, and a run that ended before a result, are ends with an outcome, not failures: they stay plain, and only
    // a failed run is red.
    if (x.state === "no_gain" || x.kit_not_taken || endedKind(x) !== null || kitOnHold(x)) return m.going;
    if (x.state === "failed") return x.our_look ? m.going : m.failed;
    if (hideKitSteps(x)) return m.going;
    if (unpaid(x) || x.asks) return m.wait;
    return readyKit(x) ? m.done : m.going;
  };
  const kit = (x: RunRow): string | null => x.kit_waits ? null : KIT_CELL[kitNow(x)] ?? null;
  const created = (c: string | null): string | null => (c !== null && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(c) ? `${c.slice(5, 10)} ${c.slice(11, 16)}` : null);
  const gpu = (x: RunRow): string | null => (x.gpu_name ? `${x.gpu_count ?? 1}x ${gpuWords(x.gpu_name)}` : null);
  const drawn = (cut: number | null, withCreated: boolean): string => {
    const model = (x: RunRow): string | null => (x.model === null || cut === null ? x.model : modelCut(x.model, cut, ell));
    const lines = table(
      ["Run", "Model", "GPU", "State", "Kit", ...(withCreated ? ["Created (UTC)"] : [])],
      newest.map((x) => [x.id, model(x), gpu(x), rowSaid(x), kit(x), ...(withCreated ? [created(x.created_utc)] : [])]),
    ).split("\n");
    return [`  ${lines[0]}`, ...lines.slice(1).map((l, i) => `${mark(newest[i]!)} ${l}`)].join("\n");
  };
  // The old Windows console draws no ellipsis: it gets the plain characters, as it gets the plain marks.
  const ell = m.done === "+" ? "..." : "…";
  // Different model IDs can have the same prefix and suffix. Keep one compact label for repeated runs of
  // the same model, but never ask someone to pick between two different models with identical labels.
  const distinct = (name: string, limit: number): string | null => {
    const short = modelCut(name, limit, ell);
    if (short === name) return name;
    return newest.some(x => x.model !== null && x.model !== name && modelCut(x.model, limit, ell) === short) ? null : short;
  };
  const whole = drawn(null, true);
  if (width === undefined || fitsWidth(whole, width)) return whole;
  const lean = drawn(null, false);
  if (fitsWidth(lean, width)) return lean;
  const longest = Math.max(0, ...newest.map((x) => x.model?.length ?? 0));
  for (let cut = longest - 1; cut >= RUNS_MODEL_FLOOR; cut--) {
    const t = drawn(cut, false);
    if (!fitsWidth(t, width)) continue;
    if (newest.some(x => x.model !== null && distinct(x.model, cut) === null)) break;
    return t;
  }
  // Cards: the mark and the whole run id, then its state and the kit while they fit beside it. Four spaces in, the model,
  // the GPUs, what did not fit above and when the run was asked, on one line while the model keeps RUNS_MODEL_FLOOR
  // characters. A narrower terminal gives the model a line of its own (cut in the middle only when it is wider than that
  // line), and the rest as many lines as it takes, so no line is wider than the terminal while a run id fits on one.
  const room = width - 4;
  return newest
    .flatMap((x) => {
      const k = kit(x);
      let head = `${mark(x)} ${x.id}`;
      const below: string[] = [];
      for (const piece of [rowSaid(x), k === null ? null : `kit ${k}`]) {
        if (piece === null) continue;
        if (below.length === 0 && fitsWidth(`${head}  ${piece}`, width)) head += `  ${piece}`;
        else below.push(piece);
      }
      const when = created(x.created_utc);
      const rest = [gpu(x), ...below, when === null ? null : `${when} UTC`].filter((v): v is string => v !== null);
      const restWidth = rest.reduce((a, v) => a + v.length + 2, 0);
      if (x.model !== null && room - restWidth >= Math.min(x.model.length, RUNS_MODEL_FLOOR)) {
        const compact = distinct(x.model, room - restWidth);
        if (compact !== null) return [head, "    " + [compact, ...rest].join("  ")];
      }
      const lines: string[] = [];
      if (x.model !== null) {
        const cap = Math.max(RUNS_CARD_MODEL_FLOOR, room);
        let model = distinct(x.model, cap) ?? x.model;
        // Only a collision can need extra lines. Prefer a break at a separator and keep every character.
        while (model.length > cap) {
          const end = Math.max(model.lastIndexOf("-", cap - 1), model.lastIndexOf("_", cap - 1), model.lastIndexOf("/", cap - 1)) + 1;
          const take = end > cap / 2 ? end : cap;
          lines.push(model.slice(0, take));
          model = model.slice(take);
        }
        lines.push(model);
      }
      for (const piece of rest) {
        const last = lines.at(-1);
        if (last !== undefined && last.length + 2 + piece.length <= room) lines[lines.length - 1] = `${last}  ${piece}`;
        else lines.push(piece);
      }
      return [head, ...lines.map((l) => `    ${l}`)];
    })
    .join("\n");
}

/** A missing file explains the end only when the machine's reason is the one the run shows. */
function missingAtEnd(d: RunRow | RunData) {
  const missing = d.own_run?.end_missing;
  if (!missing || d.kit_not_taken || kitOnHold(d)) return;
  if (ourEnd(d) === "machine_gone") return missing;
  if (d.state === "no_gain" && endedKind(d) === null && !d.own_end_why && !d.agent_end) return missing;
}

/** The table, and under it what a run asks its owner, in the words of that run's own page, and where to read on when a run in it
 * waits for the customer's own machine: a list says no more of that than one word. */
const runsShown = (items: readonly RunRow[], width?: number, list?: ListShown): string => (list?.text ?? runsTable(items, width)) +
  items.flatMap(x => {
    const face = x[END_FACE];
    if (face || x.kit_waits) {
      const reason = face && [endFact(x.own_run, face.fact, true), endNext(face, x.id, false)].join(" ");
      return ["\n" + fitHint([list?.idOf(x.id) ?? x.id, reason, x.kit_waits?.line].filter(Boolean).join("  "), width ?? 80)];
    }
    const missing = missingAtEnd(x);
    return missing ? ["\n" + fitHint(`${list?.idOf(x.id) ?? x.id}  ${missingLine(missing)}`, width ?? 80)] : [];
  }).join("") +
  items.flatMap(x => (x.question && x.question.code !== "unknown" && rowState(x) === ASKS ? ["\n" + fitHint(`${list?.idOf(x.id) ?? x.id} asks: ${questionWords({ code: x.question.code })}`, width ?? 80)] : [])).join("") +
  (items.some(waitsForMachine) ? "\n" + fitHint("A run here waits for your machine. Read that run to see how it goes on.", width ?? 80) : "");

/** How a run of the list stands, for its sign. It goes by what its State cell says, so one word never has two signs, but for a
 * result whose kit waits for its owner's payment: that one waits for the person. */
export function rowSign(x: RunRow): RunSign {
  const kind = endedKind(x);
  if (kind !== null) return kind === "stopped" || kind === "cancelled" || kind === "withdrawn" ? "stopped" : "without";
  // We look at it, hold it, or still settle its money: nobody else has to do anything, and nothing has failed.
  if (x.our_look || waitingReview(x) || kitOnHold(x) || conflictingKitEnd(x) || moneyOpen(x)) return "waits";
  if (x.state === "no_gain" || x.state === "failed") {
    const end = endHeading(x);
    if (end === END_NAMES.settings.toLowerCase()) return "gain";
    if (end === END_NAMES.stopped.toLowerCase() || end === END_NAMES.cancelled.toLowerCase()) return "stopped";
    if (end !== null && CUT_ENDS.has(end)) return "failed";
    return end !== null || x.kit_not_taken ? "without" : "failed";
  }
  if (atResult(x)) return x.kit_not_taken ? "without" : unpaid(x) ? "yours" : "gain";
  if (unpaid(x) || x.asks) return "yours";
  const word = goingWords(x);
  return word === "stopping" ? "stopped" : waitsForMachine(x) && x.own_run?.state !== "resting" ? "yours" : word === workedWords("measuring") ? "works" : "waits";
}

/** The list on a person's own screen. `among`: every run of the newest page, or nothing on an older one (wholeRunId). */
function personsRuns(items: readonly RunRow[], width: number | undefined, among: readonly RunRow[] | undefined): ListShown {
  const now = Date.now();
  return runsList([...items].sort(newestFirst).map(x => {
    const state = rowState(x), said = rowSaid(x), until = state === ASKS && x.question?.until_utc ? Date.parse(x.question.until_utc) : NaN, at = createdAt(x);
    return { id: x.id, sign: rowSign(x), model: x.model, gpu: x.gpu_name ? `${x.gpu_count ?? 1}x ${gpuWords(x.gpu_name)}` : null,
      state: Number.isNaN(until) ? state : `${state} until ${untilTime(until, now)}`, more: said.startsWith(`${state}, `) ? said.slice(state.length + 2) : undefined,
      kit: x.kit_waits ? null : KIT_CELL[kitNow(x)] ?? null, at: at === Number.MIN_SAFE_INTEGER ? null : at };
  }), { width, now, among: among?.map(x => x.id) });
}

/** The fewest characters a model keeps in the runs table before rows become cards, and in a card's own model line. */
const RUNS_MODEL_FLOOR = 20;
const RUNS_CARD_MODEL_FLOOR = 12;

/** Whether every line of a text is at most `width` characters. */
const fitsWidth = (text: string, width: number): boolean => text.split("\n").every((l) => l.length <= width);

/**
 * A model id cut in the middle to `w` characters: the head keeps its org/ part when that leaves the tail a third of the
 * room, and the tail keeps where the size and the version live (mistralai/Mis...-Instruct-2506).
 */
function modelCut(s: string, w: number, ell: string): string {
  if (s.length <= w) return s;
  const keep = Math.max(2, w - ell.length);
  const org = s.indexOf("/") + 1;
  let head = keep - Math.ceil(keep / 2);
  if (org > head && org <= keep - Math.ceil(keep / 3)) head = org;
  return `${s.slice(0, head)}${ell}${s.slice(s.length - (keep - head))}`;
}

/**
 * The one hint of a refused end, a stop's and a withdraw's alike (codes.ts end_needs_person). A run is stopped on its run
 * page only; before it is paid, the person may also withdraw it, there or by answering y in a terminal of theirs. The
 * hint names the page alone, the one place where both ways end, and no command line: a line that ends a run is never
 * handed to anyone to run.
 */
/** Before any figure of a Stop: whoever presses it because nothing moves would pay for a fault of ours. */
export const OURS_COMES_BACK = "If our records show that our side failed, your payment comes back to your balance by itself. You don't need to press Stop for that.";
export const END_NEEDS_PERSON_HINT = "Nothing was sent. Only the person ends a run, on its run page. Before it is paid, they can also withdraw it there.";

/**
 * What a person reads in a terminal an editor or a coding agent's host names (VS Code, Cursor, Codex, Claude Code), in
 * place of the code's own sentence: why this terminal was refused. It points nowhere but the run page, which the human
 * block names next.
 */
const END_IN_HOST_TERMINAL = "Nothing was sent. This terminal is inside an editor or a coding agent, so it does not end a run.";

/**
 * What a person reads on Windows when rightnow got no terminal and no coding agent is named: Git Bash's own window gives
 * a native program a pipe, never a terminal, so the question cannot be asked there (as setup agent says). Where the
 * question can be asked, or the run page. No command line.
 */
const END_IN_GIT_BASH = "Nothing was sent. Git Bash's own window gives rightnow no terminal to ask you in: use Windows Terminal, or end the run on its page.";

/**
 * Withdrawing a run cannot be undone, so only the person withdraws one: on its run page, or by answering y to the
 * question in their own terminal (stdin and stderr both one, run from their own shell, without --json). Everything else
 * gets the run page to hand to the person, and no withdrawal is ever sent: a coding agent (over MCP, in its own shell, or
 * in a terminal its host names: Claude Code, Codex, Cursor, VS Code), a pipe or a script with no terminal to ask, and
 * --json: a program reads that answer, so a question there would read as a hang, and a program in a pseudo-terminal
 * could answer it. Null is the person's own terminal, which gets the question.
 */
function endByPerson(io: Io, id: string, workspace: string | null, expectedId?: string, link = runPage(id)): CliError | null {
  const host = hostLabel(process.env) !== null;
  // Any AI_AGENT counts, whatever its length: agentShell reads only a sane one, and a person never sets it.
  const agent = io.json || io.entry === "mcp" || agentShell() || host || (process.env.AI_AGENT ?? "") !== "";
  const terminal = io.entry === "shell" && process.stdin.isTTY === true && io.tty?.err === true;
  if (!agent && terminal) return null;
  const e = withdrawOnPage("Only the person withdraws a run, so nothing was sent.", id, link, endWait(id, workspace, expectedId));
  // The person's own line (output.ts personHint): never in --json or over MCP, where the hint stays as it is.
  const person = host ? END_IN_HOST_TERMINAL : !agent && process.platform === "win32" ? END_IN_GIT_BASH : null;
  return person !== null ? Object.assign(e, { person }) : e;
}

/** The page of a run that nobody paid for yet, where its button is Withdraw. */
const withdrawOnPage = (message: string, id: string, link: string, wait: EndWait): CliError & { press: "withdraw" } =>
  Object.assign(new CliError("end_needs_person", message, "refused", END_NEEDS_PERSON_HINT,
    { human: { action: "end_run", run: id, link, say: `Confirm the workspace and run ID. Press Withdraw on the run's page, ${link}, if you want it never to start. This cannot be undone.`, ...wait } }), { press: "withdraw" as const });

/** This handoff reads no account. Keep both selectors on the read, never in the browser URL. */
type EndWait = Pick<Human, "wait_command" | "then">;
function endWait(id: string, workspace: string | null, expectedId?: string): EndWait {
  return orderFollowups(id, { workspace: workspace ?? undefined, "workspace-id": expectedId })(() => waitFor(runUntilDone(id)));
}

/**
 * The run that somebody wants to end, read with the sign-in that is there: null when it could not be read, "none" when
 * RightNow knows no such run here. The page is never held up by it: no sign-in, a slow line or a workspace that does not
 * match all end in null.
 */
async function runToEnd(p: Parsed, id: string, action: "withdraw" | "stop", stopped?: AbortSignal): Promise<{ run: RunData | "none"; scope: RunScope; page?: () => Promise<RunData | null> } | null> {
  const limit = AbortSignal.timeout(4_000), signal = stopped ? AbortSignal.any([stopped, limit]) : limit;
  let scope: RunScope = {};
  try {
    const session = await current(), slug = str(p, "workspace") ?? null, expected = expectedWorkspace(p);
    if (slug !== null || expected !== undefined) await modelWorkspace(session, slug, expected, signal);
    scope = { workspace: slug ?? undefined, "workspace-id": expected ?? (session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id)) };
    const run = await inLineDetail(session, await readRun(session, id, { signal }), signal, action);
    // The page can already show a Stop, the kit's last start or what a Stop would charge now.
    const page = async () => {
      const read = await withDetail(session, run, signal, { retry: false }).catch(() => null);
      stopped?.throwIfAborted();
      return read;
    };
    return { run, scope, page };
  } catch (e) {
    if (stopped?.aborted) throw e;
    return e instanceof CliError && e.code === "not_found" ? { run: "none", scope } : null;
  }
}

/** Only the page says whether a run in line lost an attempt, or the work is done and the kit waits for its last start. */
async function inLineDetail(session: Session, d: RunData, signal: AbortSignal, action: "withdraw" | "stop"): Promise<RunData> {
  const waiting = paidInLine(d) || paidForMachine(d);
  if (!waiting && (action === "stop" || !["waiting", "measuring", "provisional"].includes(d.state) || beforePayment(d))) return d;
  const page = await withDetail(session, d, signal, { retry: false }).catch(optionalRunFailure);
  return page && (waiting || kitMade(page) || goingWords(page) === "stopping") ? page : d;
}
/** The work is done and the kit waits for its last start: RightNow's page has no Stop any more, and says so itself. */
const kitMade = (d: RunData): boolean => lastStart(d) !== null && d.live?.stop.can === false;
/** Paid and in RightNow's own line, or held there by us. A run on the customer's machine waits for that machine, not here. */
const paidInLine = (d: RunData): boolean => d.state === "waiting" && d.step?.who === "us" && (goingWords(d) === "queued" || d.step.code === "held");
/**
 * Paid and waiting for the customer's own machine, while RightNow says itself that the order can still be cancelled: then
 * no GPU work began. A page read after that word which has the run at work stands against it. Without the word it is not known.
 */
const paidForMachine = (d: RunData): boolean => d.state === "waiting" && d.may_cancel === true && waitsForMachine(d) && (!d.live || d.live.phase === "waiting");
/**
 * A run in the line has no Stop yet, so its read says what a person can still do. The run's own state lags behind, so
 * the sentence needs a live word that it still waits: its live page, or the events of a wait. Only the page knows
 * whether it shows the button.
 * Where RightNow says itself whether the order can be cancelled now (may_cancel), that word stands, and only a live page
 * read after it that has the run at work stands against it. The rest is for an answer that does not say it.
 */
const cancelNote = (d: RunData): string | null =>
  (d.may_cancel !== undefined ? !d.may_cancel || (d.live && d.live.phase !== "waiting") : !paidInLine(d) || !(d.live ? d.live.phase === "waiting" : noMachineYet.has(d)) || stopAsked.has(d) || d.live?.stop.requested_at != null || d.step?.ending === true || runAccess.get(d)?.costConflict) ? null
  : d.step?.code === "held" ? CANCEL_HELD : liveInLine(d)?.wait?.why === "shop_closed" ? CANCEL_IN_LINE : `This run can start at any moment. ${CANCEL_IN_LINE}`;
const CANCEL_BACK = "It then never starts, and what you paid for it goes back to your balance in full.";
const CANCEL_HELD = `While its page shows Cancel order, you can still cancel this run there. ${CANCEL_BACK}`;
const CANCEL_IN_LINE = `While its page still shows Cancel order, you can cancel it there. ${CANCEL_BACK}`;

/** How long a run at work can last, in its own figures alone. A run that waits for somebody's machine, is paused or is over has none. */
const timeNote = (d: RunData): string | null => {
  const live = d.live, work = live?.agent_work, most = work?.minutes_most, by = live?.ends_by;
  if (!live || live.phase === "ended" || live.stop.requested_at !== null || stopAsked.has(d) || isOver(d) || underReview(d) || kitOnHold(d) || waitsForMachine(d) || lastStart(d)) return null;
  const count = (n: number): string => `${n} ${n === 1 ? "minute" : "minutes"}`;
  return [most ? `Our agent works at most ${count(most)} on this run${work?.minutes ? `, ${work.minutes} so far` : ""}. Getting ready, measuring and checking come on top.` : null,
    by ? `The run ends by ${utcWords(by)} at the latest.` : null].filter(Boolean).join(" ") || null;
};

/** The step that runs now and since when, by the run's page or else by its events. Null where nothing is under way that has a usual time. */
function stepNow(d: RunData): { step: UsualStep; at: number | null } | null {
  const live = d.live, began = runAccess.get(d)?.began;
  if (stopAsked.has(d) || live?.stop.requested_at != null || d.step?.ending === true || isOver(d) || underReview(d) || kitOnHold(d) || waitsForMachine(d) || lastStart(d)) return null;
  const on = live ? live.phase === "running" ? stepOfPage(live.now, began) : null
    : began?.step && (d.state === "measuring" || d.state === "provisional") ? { step: began.step, at: began.at } : null;
  // A run on the person's own machine waits for no GPU of ours.
  return on?.step === "gpu" && (d.runs_on || d.own_run) ? null : on;
}
/** How long that step usually takes and has run so far. */
export const stepTime = (d: RunData, now = Date.now()): StepTime | null => stepTimeOf(stepNow(d), d.live?.usual_minutes ?? runAccess.get(d)?.usual, now);

/** A run that is over and brings no kit names the page where a person writes to RightNow about it. Nothing is said while its end is open: a review, a pause, amounts that disagree or are still due, our own look at it, or a price that lapsed and can still be started. */
const reportNote = (d: RunData): string | null => {
  const access = runAccess.get(d);
  return !noKitEnd(d) || underReview(d) || kitOnHold(d) || reviewResultOnly(d) || awaitingSettlement(d) || access?.measurementReview || access?.costConflict || d.our_look || endedKind(d) === "quote_ended" ? null : reportTo(d.id);
};

/** No run with this ID here. Never a word that all is well, and no page or button: whoever is signed in to another company reads this about a run that can still cost money. */
const noRunHere = (scope: RunScope): CliError =>
  new CliError("not_found", "No run with this ID is in this workspace. A run of another workspace may still be going.", "not_found",
    "Nothing was sent. Check the workspace and the ID with rightnow runs --json (data.items[].id).", { next: [nextStep(["runs"], null, scope)] });

const standsPaid = (d: RunData): string => d.step?.code === "held" ? "This run is paid and on hold on our side"
  : d.live?.started_again ? "This run is in line again after a fault on our side"
  : waitsForMachine(d) || notTaken(d) ? "This run is paid and waits for your machine" : "This run is paid and waits for its GPUs";

/**
 * A paid run that still waits for its GPUs: nothing works yet, so Stop run is not there, and a withdrawal is only for a
 * run that nobody paid for. While its page shows Cancel order, that is the way, and only the page knows whether it does.
 * What it does with the money is said in that page's own words.
 * A run whose attempts all stopped on our side stands in the same line and can be cancelled there too.
 */
function endInLine(d: RunData, id: string, wait: EndWait, act: keyof typeof END_WORDS): CliError {
  const link = d.run_url, stands = standsPaid(d);
  return Object.assign(new CliError("end_needs_person", `${stands}, so ${act === "stop" ? "there is nothing to stop yet" : "it can no longer be withdrawn"}.`, "refused",
    "Nothing was sent. Only the person ends a run, on its run page. While that page shows Cancel order, the run never starts once it is pressed, and what was paid for it goes back to the balance in full.",
    { human: { action: "end_run", run: id, link, say: `Confirm the workspace and run ID. ${stands}. While its page, ${link}, shows Cancel order, press it there if you want the run never to start. What you paid for it then goes back to your balance in full. This cannot be undone.`, ...wait } }),
    { press: "cancel" as const });
}

/** Whether nobody paid for this run yet, as its step or what it waits on says. */
const beforePayment = (d: RunData): boolean => d.state === "waiting" &&
  (["quote", "review", "payment"].includes(d.waiting_on ?? "") || ["pay_run", "start_run", "add_funds"].includes(d.step?.code ?? ""));
/** The run's own states before its result. */
const UNDER_WAY = ["waiting", "measuring", "provisional", "unknown"];
/**
 * Over for whoever wants to stop it: it has its result or its end, nobody holds it and its amounts are settled. The run's
 * own state comes first: one that still waits or works is never over, whatever reason or step stands beside it.
 */
const runIsOver = (d: RunData): boolean => !UNDER_WAY.includes(d.state) && (noKitEnd(d) || atResult(d)) && !kitOnHold(d) && !moneyOpen(d) &&
  d.live?.phase !== "running" && d.live?.phase !== "waiting";

/**
 * A stop, for every caller: RightNow takes no stop from a terminal (it refuses each one), so a run is stopped on its run
 * page only, by the person. The answer is that page as the person's step, with the one wait line that follows the run.
 */
function stopOnPage(id: string, workspace: string | null, expectedId?: string, link = runPage(id), charge: string | null = null): CliError {
  return Object.assign(new CliError("end_needs_person", "A run is stopped on its run page only, so nothing was sent.", "refused", END_NEEDS_PERSON_HINT, {
    human: { action: "end_run", run: id, link, say: `${OURS_COMES_BACK} Confirm the workspace and run ID. ${charge ?? "Review any charge before deciding."} Press Stop run on the run's page, ${link}, if you want it to end now. This cannot be undone.`, ...endWait(id, workspace, expectedId) },
  }), charge !== null && { charge });
}

/**
 * The run id stop and withdraw end. A missing, extra or malformed id is a usage error whose hint names the runs list,
 * never the command's own example (commands.ts withUsage): no refusal of stop or withdraw names a line that ends a run.
 */
function endId(p: Parsed): string {
  try {
    return runId(p, 1, true);
  } catch (e) {
    throw e instanceof CliError && e.code === "usage" && !e.hint ? usage(e.message, "Run `rightnow runs --json` for your runs (data.items[].id).") : e;
  }
}

/** Why a run that was read cannot be withdrawn: it is paid, it works or it ended. Null while it can, or while nobody can tell. */
function notToWithdraw(d: RunData, id: string, scope: RunScope, wait: EndWait): CliError | null {
  // This sign-in has just read the run, so the same read is always the way back to it.
  const read = nextStep(["run"], { name: "id", value: id }, scope), see = `See where it stands: ${nextLine(read)}`;
  if (goingWords(d) === "stopping") return new CliError("request_not_open", `Stop was already pressed, so the run ${id} is ending. Nothing was sent.`, "refused", see, { next: [read] });
  if (kitMade(d)) return new CliError("request_not_open", "The work of this run is done, so it can no longer be withdrawn. Nothing was sent.", "refused", see, { next: [read] });
  // Once RightNow says that the order cannot be cancelled any more, no button is named.
  if (paidInLine(d) && d.may_cancel === false) return new CliError("request_not_open", `${standsPaid(d)}, so it can no longer be withdrawn. Nothing was sent.`, "refused", see, { next: [read] });
  if (paidInLine(d)) return endInLine(d, id, wait, "withdraw");
  if (d.state === "waiting" || d.state === "unknown") return null;
  // Stop run is there while the run works. Past that it has its result or its end, whatever still settles.
  const ended = (d.state !== "measuring" && d.state !== "provisional") || endedKind(d) !== null;
  const stand = ended ? `The run ${id} already ended: ${stateWords(d)}.` : `The run ${id} has started: ${stateWords(d)}.`;
  const works = !ended;
  const e = new CliError("request_not_open", `${stand} Nothing was sent.`, "refused", works ? `Only the person ends a run that works, with Stop run on its page: ${d.run_url}\n${see}` : see, { next: [read] });
  return works ? Object.assign(e, { person: `To end it now, press Stop run on its page: ${d.run_url}\n${see}` }) : e;
}

/** What a waiting order waits on, as withdraw's question names it. */
const ASK_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = { quote: "its price on its run page", review: "a review", payment: "payment", start: "a GPU" };

/**
 * withdraw's question in a terminal, after the workspace pin and before anything is sent. It reads the order first, the
 * way rightnow run does, and its model from the runs list (printed only when it is a model id). An order that is not
 * here, is paid, already ended or already started is said so, and nothing is sent: no further sign-in is asked for it. A
 * read that fails or is slow never holds the withdraw back: the question then names the id alone. The answer defaults to
 * no: an empty line, n, Ctrl-C or the end of input sends nothing. Null when the person said yes.
 *
 * The two reads go one after the other, never at once: a sign-in at its end is refreshed by the first call, and the
 * refresh token rotates on every use, so a second refresh sent beside it would carry the token just used up.
 */
async function withdrawAsked(session: Session, id: string, io: Io, workspace: Awaited<ReturnType<typeof endScope>>, sameSignIn: () => void): Promise<Result | null> {
  const signal = AbortSignal.timeout(6_000);
  const d = await readRun(session, id, { signal, sameSignIn }).then(x => inLineDetail(session, x, signal, "withdraw")).catch((e: unknown) => {
    if (e instanceof CliError && e.code === "not_found") throw noRunHere(workspace.read);
    return optionalRunFailure(e);
  });
  // Optional details can be absent, but a different sign-in needs its own workspace check and decision.
  sameSignIn();
  const closed = d === null ? null : notToWithdraw(d, id, workspace.read, endWait(id, workspace.read.workspace ?? null, workspace.read["workspace-id"]));
  if (closed !== null) throw closed;
  // Only a run that can be withdrawn is worth another sign-in.
  if (workspace.refused !== null) throw workspace.refused;
  const list = await authed<{ items?: unknown }>(session, { method: "GET", path: "/optimizations", signal }, sameSignIn).catch(() => null);
  sameSignIn();
  const items: unknown[] = list !== null && Array.isArray(list.body?.items) ? list.body.items : [];
  const row = items.map((x) => runRow((x ?? {}) as Record<string, unknown>)).find((x) => x?.id === id) ?? null;
  const model = row?.model && isModelId(row.model) ? row.model : null;
  const gpus = d?.order.gpu_name ? `${d.order.gpu_count ?? 1}x ${gpuWords(d.order.gpu_name)}` : null;
  const waits = d?.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" ? `waiting on ${ASK_WAITING[d.waiting_on]}` : null;
  const m = marks();
  io.err(paintLines([`${m.wait} Withdraw run ${id}?`, ...rows([["model", model], ["GPUs", gpus], ["stage", waits]])].join("\n"), colourOn(true)));
  if (await answeredYes("No run starts on it, it leaves rightnow runs, and it cannot be undone. [y/N] ")) return null;
  return { command: "withdraw", data: { id, withdrawn: false }, text: `${m.going} Not withdrawn. Nothing was sent.`, exit: "refused" };
}

/** Keep the validated owner link, including the original workspace and Kit tab. */
const ownerPage = (d: RunData) => ["start_run", "pay_run", "buy_kit"].includes(d.step?.code ?? "") ? runAccess.get(d)?.page ?? d.run_url : d.run_url;
const payFor = (d: RunData, wait?: Next) => pay(d.id, ownerPage(d), d.state === "waiting", pressOf(d.step), wait, d.runs_on === "theirs");

/** The person's own answer to a question of the engine, on the run's page and nowhere else. */
const askPerson = (d: RunData, q: RunQuestion, wait: Next): Human => ({ action: "answer", run: d.id, link: d.run_url, say: questionSay(q, d.run_url), ...waitFor(wait) });

/** A locked kit asks the owner to check access, never to pay again. */
const pressOf = (st: Step | null | undefined): OwnerPress =>
  st?.code === "start_run" ? "start" : st?.code === "add_funds" ? "funds" : st?.code === "kit_locked" ? "sort" : "pay";

// A legacy waiting_on or kit_state alone cannot establish an owner step.
const OWNER_PRESSES: readonly string[] = ["pay_run", "start_run", "add_funds", "kit_locked", "buy_kit"];
export const unpaid = (d: RunData | RunRow) => !hideKitSteps(d) && OWNER_PRESSES.includes(d.step?.code ?? "");

/** A run that ended with no gain, under the terms of 2026-12-05: there is no kit, and the payment stays as credit. */
export const NO_GAIN_TEXT = "No faster version found, so there is no kit. Your payment stays as credit.";
/** The same end under terms the CLI does not know the words of: the run page says what happens to the payment. */
export const NO_GAIN_TEXT_PAGE = "No faster version found, so there is no kit. The run page says what happens to your payment.";

/** The purchase terms an order was placed under, as RightNow names them (2026-12-05.5), or null when it does not say. */
const TERMS_VERSION = /^\d{4}-\d{2}-\d{2}\.\d{1,3}$/;

/** Whether a run's order was placed under the terms of 2026-12-05 (any of its versions), the terms that keep credit. */
const creditTerms = (d: { terms_version?: string | null } | null | undefined): boolean => (d?.terms_version ?? null)?.startsWith("2026-12-05.") === true;

/**
 * What a run with no gain says: the order's own explanation, when not said already,
 * then the payment in the words of the terms its order was placed under. Every version of 2026-12-05 keeps the payment as
 * credit. Any other version, and a run that names none, reads the run page's own words, so the CLI never states a rule
 * the order's terms may not hold. A missing reason never tells us which checks ran.
 */
export function noGainText(d: { terms_version?: string | null; live?: RunLive | null; end_reason?: RunData["end_reason"]; end_why?: RunData["end_why"]; agent_end?: AgentEnd; agent_end_why?: CannotStart }, why = true): string {
  const agent = why ? endWords(d) : endWordsOf(d), work = workCharged(d);
  if (agent) return (why ? agent.line + " " : "") + (agent.line.includes("no kit") && why ? "" : "There is no kit. ") + (work ?? "The run page says what happens to your payment.");
  const reason = d.live?.no_gain_why ?? d.end_reason;
  if (reason === "kernel_work_cut") {
    return (why ? noGainWords(reason, false, oursOnRecord(d)) + " " : "") + "There is no kit. " +
      (creditTerms(d) ? "Your payment stays as credit." : "The run page says what happens to your payment.");
  }
  if (reason === "budget_reached") return (why ? noGainWords(reason) + " " : "") + "No faster version found, so there is no kit.";
  if (!why || !reason) return creditTerms(d) ? NO_GAIN_TEXT : NO_GAIN_TEXT_PAGE;
  return `No faster version found. ${noGainWords(reason)} There is no kit. ${creditTerms(d) ? "Your payment stays as credit." : "The run page says what happens to your payment."}`;
}
/** The ends that are charged for their work, once a version was tried. Every other one gives all of it back, or nobody knows yet. */
const CHARGED_ENDS: ReadonlySet<AgentEnd> = new Set(["no_gain", "different_answers", "out_of_money", "out_of_time", "stock_not_repeatable"]);
/**
 * What an end without a gain does with the money while its amounts are not final yet: beside what is held, and only for an
 * end that is charged for its work. Null leaves it to the run's page.
 */
function workCharged(d: Parameters<typeof noGainText>[0] & { one_job?: RunData["one_job"]; own_end_why?: OwnNoResult }): string | null {
  const access = runAccess.get(d as RunData), held = d.one_job?.cost?.held_cents ?? d.live?.money?.held_cents ?? 0;
  if (d.agent_end === undefined || !CHARGED_ENDS.has(d.agent_end) || d.own_end_why || held <= 0 || nothingTried(d.live) || access?.costConflict || creditTerms(d)) return null;
  const back = access?.fixedBack === "per_gpu" ? " The amount for each GPU returns too." : access?.fixedBack === true ? " The fixed part returns too." : "";
  return `The work is charged. The rest returns to your balance.${back}`;
}
/** A paid run RightNow could not complete (result.end failed_ours): after our own retries the payment returns to the balance once. */
export const FAILED_TEXT = "The run did not finish, so there is no kit. Your payment went back to your balance.";
/** The same end under any other terms, or none named: the run page says what happens to the payment. */
export const FAILED_TEXT_PAGE = "The run did not finish, so there is no kit. The run page says what happens to your payment.";

/** What a paid run RightNow could not complete says about the payment, by the same rule as noGainText. */
export function failedText(d: { terms_version?: string | null } | null): string {
  return creditTerms(d) ? FAILED_TEXT : FAILED_TEXT_PAGE;
}

// A failure explains this order only. It never supplies a new command,
// a payment instruction or permission to check a model again.
const FAILURE_REVIEW = "Review its page in the original workspace. A new check or run needs separate approval.";
function explainFailure(d: RunData): boolean {
  const access = runAccess.get(d);
  return access?.failedOrder === true && access.detailed === true && !access.costConflict &&
    !access.invalidSelection && !reviewResultOnly(d) && !kitOnHold(d) && endedKind(d) === null &&
    !d.kit_not_taken && d.waiting_on === "none" && d.step?.code === "no_kit";
}

/** A matched settlement answers the payment question here. A hold by itself never does. */
function endTotals(d: RunData): boolean {
  if (kitOnHold(d) || awaitingSettlement(d) || runAccess.get(d)?.costConflict) return false;
  const costs = [d.live?.phase === "ended" && d.live.result ? d.live.money : null, d.one_job?.cost];
  return costs.some(c => c?.held_cents != null && c.charged_cents != null && c.returned_cents != null &&
    c.held_cents === c.charged_cents + c.returned_cents);
}

const FRESH_CHECK = "To try again, start with rightnow check. It orders nothing.";
/** The same where RightNow names the model and the GPUs of this run: the command stands under it. */
const THIS_CHECK = "To try again, start with this check. It orders nothing.";
/**
 * The check that can follow an end without a gain: the same model on the same GPUs, which a person changes as they like.
 * An agent gets its preview, which sends nothing and holds the question to ask first. On the person's own GPUs only the
 * other rule of the answers makes it another run, so there it is that very run with that rule, or none.
 */
function checkAgain(d: RunData, preview = false): Next | null {
  const count = d.order.gpu_count, choices = runAccess.get(d)?.orderChoices, name = d.order.gpu_name;
  const face = d[END_FACE], same = face?.step === "check_again" || face?.step === "run_again";
  const other = !face && noGainNext(d).next === OTHER_RULE;
  if (ownPaused(d) || !d.model || !isModelId(d.model) || !gpuCount(count) || (!other && !same && (d.own_run || d.runs_on === "theirs")) || runAccess.get(d)?.invalidSelection) return null;
  // The type as RightNow's catalogue writes it. A name of several words is not turned into one here.
  const kind = choices ? (choices.length === 1 && choices[0]!.gpu_count === count ? choices[0]!.gpu_kind : null)
    : face && name && GPU_KIND.test(name) ? name
    : name && /^[a-z]+\d+[a-z]*$/.test(deviceKind(name) ?? "") ? deviceKind(name) : null;
  return kind ? nextStep(["check"], { name: "model", value: d.model }, { ...((other || same) && { revision: d.hf_revision }), gpu: kind, count, ...((other || (same && d.runs_on === "theirs")) && (forWhom(d) === "personal" ? { personal: true } : { own: true })), ...(other && { answers: "as_accurate" }), "workspace-id": readWorkspaceId(), ...(preview && { "dry-run": true }) }) : null;
}
/** The same for a person at their own terminal, whose next step is an order: a check alone needs more words than that. */
const freshStep = (): string => personsScreen() ? "To try again, order a new run. Nothing starts before you press Start." : FRESH_CHECK;
/** That step with its line, where the run's model and GPUs are known. */
const freshLines = (again: Next, whose: string | null): string[] => {
  const { model, gpu, count, revision, own, personal, answers } = again.arguments, set = (name: string, value: unknown) => (value === undefined ? [] : [`--${name}`, String(value)]);
  return [...(personsScreen() ? [freshStep(), "  " + ownLine("optimize", String(model), ...set("revision", revision), "--gpu", String(gpu), ...(Number(count) === 1 ? [] : ["--count", String(count)]), ...(personal ? ["--personal"] : own ? ["--own"] : []), ...set("answers", answers))]
    : [THIS_CHECK, "  " + personLine(again)]), ...(own && whose ? [whose] : [])];
};
/** For whom a run on their own GPUs was ordered, by the settings of the line that ordered it, while this process follows it. */
export const ORDERED_FOR = new Map<string, "personal" | "own">();
/** A charge with a company's part says it by itself. Else only those settings do, and without them nobody has said it. */
const forWhom = (d: RunData): "personal" | "own" | undefined => (runAccess.get(d)?.companys ? "own" : ORDERED_FOR.get(d.id));
/** Beside a line with --own, where nobody has said whose run it was. */
const whoseRun = (d: RunData): string | null => (forWhom(d) ? null : OWN_OR_PERSONAL);
/** Said only where both readings of the run allow it: the order's own word, or its live view's. */
const oursOnRecord = (d: { live?: RunLive | null; end_why?: RunData["end_why"] }): boolean => d.end_why === "our_fault" || d.live?.end_why === "our_fault";
const BUDGET_NEXT = "To go further, start a new run with a higher At most.";

/** An explicit answer about all own GPUs takes precedence over an earlier list. */
function ownAvailability(body: Record<string, unknown>): RunAccess {
  if (body.start_open === true) return { ownStartsClosed: false };
  const list = readStartsNow(body).starts_today_gpus;
  if (list) return { ownStartsClosed: list.theirs.length === 0 };
  return body.start_stop === "waits_for_our_look" || obj(body.because).line === "own_closed" ? { ownStartsClosed: true } : {};
}

function ownFault(d: RunData): boolean {
  if (d.runs_on !== "theirs" || d.our_look || d.kit_not_taken || endedKind(d) !== null || ourEnd(d) ||
      (d.state !== "failed" && d.state !== "no_gain") || kitOnHold(d) || underReview(d) || reviewResultOnly(d)) return false;
  return d.agent_end === "our_fault" || oursOnRecord(d) || d.end_name === "ours" ||
    d.live?.result === "ended_ours" || d.result?.end === "failed_ours";
}

const ownPaused = (d: RunData): boolean => ownFault(d) && runAccess.get(d)?.ownStartsClosed === true;

/** A fresh run command may have no list yet. Only an end on our side needs this optional read. */
async function checkOwnStarts(session: Session, d: RunData, signal?: AbortSignal, left = 1000): Promise<void> {
  if (!ownFault(d) || runAccess.get(d)?.ownStartsClosed !== undefined || signal?.aborted || left <= 0) return;
  const ms = Math.min(1000, left);
  const list = justRead(session) ?? await within(stop => readCatalogOf(session, stop, { retry: false, timeoutMs: ms }), ms, signal).catch(() => null);
  if (list && list !== LATE && list.startsNow?.starts_today_gpus) markAccess(d, { ownStartsClosed: list.startsNow.starts_today_gpus.theirs.length === 0 });
}

function pausedLines(d: RunData): string[] {
  const charged = d.live?.money?.charged_cents ?? d.one_job?.cost?.charged_cents;
  const named = !!d.model && isModelId(d.model), whose = forWhom(d);
  const check = named ? `rightnow check ${d.model} --gpu here${whose === "personal" ? " --personal" : ""}` : "rightnow catalog";
  // Why nothing starts there now is the check's to say: an empty list alone names no reason.
  return [...(endTotals(d) && charged === 0 && !d.money_note?.includes("Nothing was charged.") ? ["Nothing was charged."] : []),
    "Check again on that computer. It says whether a new run there can start, and it costs nothing.",
    // Alone the line is a company's check, and whose run it was came with no answer.
    ...(named && !whose ? ["If the run was for your own use, add --personal."] : []), check];
}

function failureAdvice(d: RunData): string[] | null {
  if (d.state !== "failed" || endedKind(d) !== null || ourEnd(d) || kitOnHold(d) || d.kit_not_taken || reviewResultOnly(d) ||
      runAccess.get(d)?.costConflict || runAccess.get(d)?.invalidSelection) return null;
  if (d.our_look) return lookLines(d.our_look);
  const reason = d.end_reason, agent = endWords(d);
  if (ownPaused(d)) return [agent?.line ?? "RightNow could not complete this run.", ...pausedLines(d)];
  if (agent) return [agent.line, agent.next, freshStep()].filter(x => x !== null);
  if (reason === "gpu_unavailable") return ["No GPU became available for this run.", "Review the requested hardware before starting again.", freshStep()];
  if (reason === "hf_access_lost") return ["Hugging Face stopped letting us read this model, so the run ended.", GATED.lost, freshStep()];
  return null;
}

/**
 * What can be done after a run without a gain, once its amounts are final. `first`: a comparison was finished, so it stands
 * before the reason, as on the run page. Settings that are the result are what comes next themselves.
 */
function noGainNext(d: RunData): { next: string | null; first: boolean } {
  if (d.state !== "no_gain" || !endTotals(d) || d.kit_not_taken || endedKind(d) !== null) return { next: null, first: false };
  if (ownPaused(d)) return { next: null, first: false };
  const agent = endWords(d), why = d.end_reason ?? d.live?.no_gain_why;
  if (agent) return { next: d.agent_end === "settings_only" && d.live?.agent_work?.settings ? null : agent.next, first: agent.nextFirst === true };
  const compared = d.live?.no_faster_version === true || why === "answers_changed";
  return { next: compared ? goesFurther(d) : why === "budget_reached" ? BUDGET_NEXT : null, first: compared };
}

/**
 * What comes next after a finished comparison. On RightNow's GPUs no answer names the ways that are open, so all three stand.
 * On the person's own the same run again would cost again and find the same: there the other rule of the answers is the way
 * where the run was held to Identical, and another model or other GPUs everywhere else.
 */
function goesFurther(d: object): string {
  const { runs_on, answers_held } = d as { runs_on?: unknown; answers_held?: AnswersHeld };
  return runs_on !== "theirs" ? TRY_ANOTHER : answers_held?.rule === "identical" ? OTHER_RULE : OTHER;
}

const SAME_NOW = "You can start the same run again now.";
const SAME_FROM = "You can start the same run again from";

/** Only the run itself can say when the same setup can start again after a fault of ours. Null where it does not. */
function sameAgain(d: RunRow | RunData | Parameters<typeof noGainText>[0]): string | null {
  if (d.agent_end !== "our_fault" || !("again_from" in d) || ownPaused(d) || endWordsOf(d)?.next !== SAME) return null;
  if (d.again_from === null) return SAME_NOW;
  return d.again_from && Date.parse(d.again_from) > Date.now() ? `${SAME_FROM} ${whenHere(d.again_from)}.` : null;
}
/** What only this run says: the hour of the next start, or the least that it needs. No shared sentence has either. */
const onlyHere = (d: RunRow | RunData): string | null => sameAgain(d) ?? ("live" in d ? leastSays(d) : null);
/** What comes next, in RightNow's own sentence, behind what only this run says. */
const facedNext = (d: RunRow | RunData, face: Face): string | null => [onlyHere(d), endNext(face, d.id, true)].filter(Boolean).join(" ") || null;
function endWords(d: RunRow | RunData | Parameters<typeof noGainText>[0]): EndWords | null {
  const words = endWordsOf(d);
  if ("state" in d && d[END_FACE] && d.end_name) {
    const face = d[END_FACE];
    return { head: facedTitle(d), line: endFact(d.own_run, face.fact, true), next: facedNext(d, face), face: true };
  }
  if (words?.next === SAME && d.agent_end === "our_fault") {
    const when = sameAgain(d);
    if (when !== null || ("runs_on" in d && d.runs_on === "theirs")) return { ...words, next: when };
  }
  return words?.next === TRY_ANOTHER ? { ...words, next: goesFurther(d) } : words;
}
function endWordsOf(d: RunRow | RunData | Parameters<typeof noGainText>[0]): EndWords | null {
  const titled = <T extends Pick<EndWords, "line" | "next">>(said: T): T & { head: string } => ({ ...said, head: ("state" in d && endTitle(d, said)) || UNTRIED.head });
  if ("own_end_why" in d && d.own_end_why) return titled(OWN_NO_RESULT_SAID[d.own_end_why]);
  const words = agentEndWords(d), fact = "state" in d && d[END_FACT]?.fact;
  const agent = words && fact ? { ...words, line: fact } : words, own = agent === null && "state" in d ? ownEnd(d.own_run, d.state, d.id) : null;
  // A person's own act, where the order names it and nothing else of the end is known.
  if (agent === null && own === null && "state" in d && "live" in d && d.state === "no_gain" && (d.end_name === "stopped" || d.end_name === "cancelled") && ["unknown", undefined].includes(d.end_reason ?? d.live?.no_gain_why ?? undefined))
    return titled({ line: d.end_name === "stopped" ? "This run was stopped." : "Cancelled before it started.", next: null });
  if (agent === null && own === null && "live" in d && untriedEnd(d.live, d.end_reason ?? d.live?.no_gain_why)) return titled(UNTRIED);
  const said = agent === null && "state" in d ? own ?? unsaidEnd(d) : null;
  return said !== null ? titled(said) : agent && "state" in d ? titled(agent) : agent;
}
/**
 * The same for a run on the customer's own machine whose end names no reason, or null. Only the run's detail can tell, once
 * its amounts are final: before that a reason can still come, and a live view that is not over yet was dropped where it was
 * read. A name that says whose side it was on, or that a gain was
 * there, needs none.
 */
function unsaidEnd(d: RunRow | RunData): Pick<EndWords, "line" | "next"> | null {
  if (d.runs_on !== "theirs" || d.state !== "no_gain" || !("live" in d) || !d.live || d.live.no_faster_version ||
      d.our_look || d.agent_gain || d.kit_not_taken || oursOnRecord(d) || kitOnHold(d) || ["ours", "gain", "settings", "no_kit"].includes(d.end_name ?? "")) return null;
  return (d.end_reason ?? d.live.no_gain_why) === null ? ownEndUnsaid(d.own_run, d.id, stopAsked.has(d)) : null;
}

/** When RightNow last said something of this run, or null. The short read carries no time, so its detail is asked once. */
async function lastWordOf(session: Session, d: RunData, signal?: AbortSignal): Promise<number | null> {
  const live = d.live ?? await withDetail(session, d, signal, { timeoutMs: 5_000, retry: false }).then(read => read.live, () => undefined);
  return timeOf(live?.updated_at ?? live?.started_at ?? null);
}

/** What the run's own block and its text for an agent say of the end of a run without a gain. */
/** Said once a charge is final and there is one, and never of an order without a fixed part. */
const chargeNote = (d: RunData): string | null => { const a = runAccess.get(d); return (a?.mostFixed || a?.companys) && !a.costConflict && !underReview(d) && (d.live?.money?.charged_cents ?? 0) > 0 ? (a.mostFixed ? MOST_FIXED : MOST_FIXED_THEIRS) : null; };
const packsNow = (d: RunData): boolean => (!d.kit_waits || d.kit_waits.for === "packing") && d.live !== null && d.live !== undefined && d.live.phase !== "ended" && d.live.stop.requested_at !== null && d.live.agent_work?.stopping !== undefined;
function packingStop(d: RunData, before = false): string | undefined {
  if (d.kit_waits?.for !== "packing" || (!before && !packsNow(d))) return;
  const ours = d.runs_on !== "theirs";
  const condition = ours ? (before ? "" : " of your Stop") : " and a GPU of ours can start it";
  return `${d.kit_waits.line} ${before ? "After a Stop it" : "It"} is yours if it is packed within 20 minutes${condition}.${before ? "" : " Nothing more is charged."}`;
}
function endSay(d: RunData): Pick<LiveSay, "ownPaused" | "title" | "chargeNote" | "agentEnd" | "tries" | "agentGain" | "answersHeld" | "figureUnread" | "nextFirst" | "settings" | "theirClock"> & { last: string | null } {
  const { next, first } = d[END_FACE] ? { next: null, first: false } : noGainNext(d);
  return { ownPaused: ownPaused(d), title: titleOf(d) ?? undefined, agentEnd: endWords(d), tries: readTries(d.live?.agent_work?.tries, d.agent_end), agentGain: d.agent_gain, answersHeld: d.answers_held, figureUnread: gainUnreadSay(d) ?? undefined, chargeNote: chargeNote(d), nextFirst: first ? next : null, last: first ? null : next,
    settings: d.agent_end === "settings_only" ? "result" : d.agent_end === "kept" || d.live?.result === "gain_confirmed" ? "kit" : "other", theirClock: d.runs_on !== undefined };
}

/** The same end over a run's log, in the words of its own block. */
export const logEnd = (d: RunData): Pick<LiveSay, "title" | "agentEnd" | "agentGain" | "answersHeld" | "figureUnread" | "nextFirst" | "endName"> => {
  const { title, agentEnd, agentGain, answersHeld, figureUnread, nextFirst } = endSay(d);
  return { title, agentEnd, agentGain, answersHeld, figureUnread, nextFirst, endName: d.end_name };
};

/** All of it comes back, unless two readings of the amounts differ: then the run's page alone says it. */
const ourEndMoney = (d: RunData): string[] => (runAccess.get(d)?.costConflict ? OUR_END_PAGE : OUR_END_BACK);

/** Do not turn a status read into an order, a suggested retry or an instruction to increase a live hold. */
function settledEndLines(d: RunData, kind: EndedKind | null): string[] | undefined {
  const ours = ourEnd(d);
  if (ours) return [...(endTotals(d) ? [] : ourEndMoney(d)), ...(ourEndNext(ours, ownNeverBegan(d.own_run)) ?? [freshStep()])];
  if (d.state === "no_gain" && ownPaused(d) && !endTotals(d)) return [noGainText(d, d.live?.result !== "no_gain"), ...pausedLines(d)];
  if (!endTotals(d) || d.kit_not_taken) return;
  const live = d.live?.result;
  if (kind === "stopped" || kind === "cancelled") {
    return [...(live === kind ? [] : [kind === "stopped" ? "This run was stopped." : "Cancelled before it started."]), freshStep()];
  }
  if (kind !== null) return;
  if (d.state === "no_gain") {
    const why = d.end_reason ?? d.live?.no_gain_why, agent = endWords(d), { next, first } = noGainNext(d);
    // The live view has said the reason, and what comes next where that stands before it.
    const reason = live === "no_gain" ? null : agent ? agent.line : why ? noGainWords(why, false, oursOnRecord(d)) : null;
    // The same run again would end at the same time limit, or find the same on the person's own GPUs, so no line that starts it stands here.
    if (ownPaused(d)) return [...(reason ? [reason] : []), ...pausedLines(d)];
    const same = d.agent_end === "out_of_time" || (first && d.runs_on === "theirs" && next !== OTHER_RULE);
    return [...(first ? [live === "no_gain" ? null : next, reason] : [reason, next]), same ? null : freshStep()].filter(x => x !== null);
  }
  if (d.state === "failed" && (live === "ended_ours" || live === "could_not_run" || explainFailure(d))) {
    return [...(!live ? ["RightNow could not complete this run."] : []), freshStep()];
  }
}

/** Keep the payment sentence even when the reason before it has changed. */
function faceMoney(d: RunData): string[] {
  if (endTotals(d)) return [];
  if (ourEnd(d)) return ourEndMoney(d);
  const kind = endedKind(d);
  if (kind === "stopped" || kind === "cancelled" || kind === "declined") return [END_MONEY[kind]];
  if (kind === "quote_ended") return [UNPAID_END];
  if (kind === "withdrawn") return [ENDED_SAY.withdrawn];
  if (d.state === "no_gain") return [noGainText(d, false)];
  return d.result?.end === "failed_ours" ? [failedText(d)] : [];
}

/** What stands under a finished run in place of its general end, or undefined. The check that it names is an agent's next step too. */
function endLines(d: RunData): string[] | undefined {
  const access = runAccess.get(d);
  if (underReview(d) || access?.measurementReview || (access?.pending && resultContradictsKit(d))) return;
  if (d[END_FACE]) {
    const next = facedNext(d, d[END_FACE]);
    return [...faceMoney(d), ...(next ? [next] : []), ...checkNext(d).flatMap(n => [personLine(n), ...(asksWhose(d, n) ? [OWN_OR_PERSONAL] : [])])];
  }
  return failureAdvice(d) ?? (access?.costConflict ? undefined : settledEndLines(d, endedKind(d)));
}
function checkNext(d: RunData): Next[] {
  if (d[END_FACE]) {
    const step = d[END_FACE].step;
    const again = step === "check_again" || step === "run_again" || step === "change_setup" ? checkAgain(d, true) : null;
    return again ? [again] : [];
  }
  // What a declined run takes is what a check shows. A run that this very model or GPU ended gets no command: the same one would end there again.
  const again = endedKind(d) === "declined" || (endLines(d)?.includes(freshStep()) && !needsAnother(d)) ? checkAgain(d, true) : null;
  return again ? [again] : [];
}
/** The total of a company is not a person's, so a line that has to take one of the two waits for the answer. */
const asksWhose = (d: RunData, step: Next | undefined): boolean => step?.arguments.own === true && whoseRun(d) !== null;
function endSteps(d: RunData): { next: Next[]; ifYes?: Next } {
  const steps = checkNext(d);
  return asksWhose(d, steps[0]) ? { next: [], ifYes: steps[0]! } : { next: steps };
}

/**
 * Any other run that ended without a kit (cancelled, or an end this CLI does not know): the terms promise credit only for
 * no gain and for a paid run RightNow could not complete, so the CLI states no credit it cannot see.
 */
export const ENDED_TEXT = "The run ended without a kit. Its run page says why.";
/** A confirmed run whose kit closed later. The read does not say why, so this says nothing of a payment coming back. */
export const KIT_CLOSED_TEXT = "This run's kit is closed. There is no kit to download. Its run page says why.";

/** A run whose result was read and for which no kit is sold (kit_not_taken): nothing to pay, nothing to pull. */
export const KIT_NOT_TAKEN_TEXT = "No kit is sold for this result. Its run page says why.";

/**
 * How a run ended before a result, with no kit to come and nothing failed: its quote ended, the workspace withdrew it,
 * RightNow declined it, the buyer stopped it, it was cancelled before it started, or another end. Never "failed".
 */
export const ENDED_KINDS = ["quote_ended", "withdrawn", "declined", "stopped", "cancelled", "ended"] as const;
export type EndedKind = (typeof ENDED_KINDS)[number];

/** Each end's word, as the run's state reads in a terminal. */
const ENDED_WORDS: Readonly<Record<EndedKind, string>> = {
  quote_ended: "ended unpaid",
  withdrawn: "withdrawn",
  declined: "declined",
  stopped: "stopped",
  cancelled: "cancelled",
  ended: "ended",
};

/** An end that was RightNow's own act never reads as the buyer's. */
function endedWord(d: RunRow | RunData, kind: EndedKind): string {
  const ours = ourEnd(d);
  return ours ? OUR_END_HEAD[ours] : ENDED_WORDS[kind];
}

const UNPAID_END = "It ended before it was paid, so nothing was charged.";
const END_MONEY = {
  declined: "RightNow declined it and charged nothing.",
  stopped: "Its run page says what was charged and what went back to your balance.",
  cancelled: "Its run page says what went back to your balance.",
};
/** What each end says under the run's block: no kit, and where the money stands, by the run page where the CLI cannot see it. */
const ENDED_SAY: Readonly<Record<EndedKind, string>> = {
  quote_ended: UNPAID_END + " For a new run, confirm the workspace with rightnow whoami. With the owner's approval, use rightnow login --new --request for that workspace. Confirm it again and review a fresh rightnow check. Never replay the old submission.",
  withdrawn: "Withdrawn before it started, so it never runs and nothing is charged for it.",
  declined: END_MONEY.declined + " rightnow check shows what it takes.",
  stopped: "Stopped before its end, so there is no kit. " + END_MONEY.stopped,
  cancelled: "Cancelled before it started, so there is no kit. " + END_MONEY.cancelled,
  ended: ENDED_TEXT,
};

/**
 * A machine sign-in must not be replaced as a side effect of looking at an expired quote.
 */
const endedSay = (kind: EndedKind, fixed: boolean): string =>
  kind === "quote_ended" && scopedRead() ? UNPAID_END
  : kind === "quote_ended" && fixed
    ? UNPAID_END + " This shell uses RIGHTNOW_TOKEN. For a new run, use a separate terminal without that setting. Have the owner authorize rightnow login --new --request for the original workspace. Confirm it with rightnow whoami and review a fresh rightnow check. Never replay the old submission."
    : ENDED_SAY[kind];

/**
 * How a run ended before a result, or null for any other run: its own word once RightNow sends one (stopped,
 * cancelled, ended), else read from what it sends today: a withdrawn or declined reason, the buyer's own stop or cancel
 * on a run that reads failed (endFacts), or a step that ends it (quote ended, no run takes it, ended). A failed run with
 * none of them failed: a result's end `cancelled` is RightNow's own word for its own cancel too.
 */
export function endedKind(d: { state: string; step?: Step | null; withdrawn_reason?: string | null; declined_reason?: string | null; buyer_stopped?: boolean; run_cancelled?: boolean }): EndedKind | null {
  if (d.state === "stopped" || d.state === "cancelled" || d.state === "ended") return d.state;
  if (d.state === "no_gain") return null;
  const reason = (v: string | null | undefined): boolean => v !== null && v !== undefined && v !== "unknown";
  if (reason(d.withdrawn_reason)) return "withdrawn";
  if (reason(d.declined_reason)) return "declined";
  if (d.state === "failed" && d.run_cancelled === true) return "cancelled";
  if (d.state === "failed" && d.buyer_stopped === true) return "stopped";
  // Conflicting state and end: no specific cause or money claim. The run page is the way back.
  if (d.run_cancelled === true || d.buyer_stopped === true) return "ended";
  const code = d.step?.code ?? null;
  if (code === "quote_ended") return "quote_ended";
  if (code === "cannot_run") return "declined";
  if (code === "ended") return "ended";
  return null;
}

/** An end in RightNow's most general words, where nothing more exact is known of it. */
const plainEnd = (d: RunData, kind: EndedKind | null, fixed: boolean): string =>
  kind !== null ? (kind === "ended" && atResult(d) ? KIT_CLOSED_TEXT : endedSay(kind, fixed))
  : d.kit_not_taken === true ? (unsoldMeasurement(d) ? "An earlier measurement showed a gain. " + KIT_NOT_TAKEN_TEXT : KIT_NOT_TAKEN_TEXT)
  : d.result?.end === "failed_ours" ? failedText(d) : ENDED_TEXT;

/** A GPU as a person reads it: its kind as the catalogue writes it, with no vendor word (NVIDIA B200 and b200 are both B200). */
export function gpuWords(name: string | null): string {
  if (name === null) return "?";
  const bare = name.replace(/^(?:nvidia|amd)\s+/i, "");
  // A kind in capitals (RTX_4090) is the same word. A name with small letters beside capitals is its maker's own.
  const kind = bare === bare.toUpperCase() ? bare.toLowerCase() : bare;
  return GPU_KIND.test(kind) ? gpuName(kind) : bare;
}

/** A next step as a person types it: a folder under ~ stays bare, so their own shell reads it as their home. */
const personLine = (n: Next): string => nextLine(n).replace(/ '(~\/[A-Za-z0-9_./=:,+-]*)'/g, " $1");

const WAITING_WORDS: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = {
  quote: "its price on the run's page",
  review: "RightNow, which reviews this run before it starts. Nothing is charged until it starts",
  payment: "the payment on the run's page",
  start: "a GPU to start on",
};

/** A step's code as a short plain sentence for a terminal (the JSON data.step carries the closed words themselves). */
const STEP_WORDS: Readonly<Record<StepCode, string>> = {
  approve_terminal: "the owner authorizes this terminal's sign-in",
  quote_by_hand: "the price is set on the run's page",
  add_funds: "the owner adds to the balance in the console first",
  cannot_run: "This order ended before its run. Start a new check: rightnow catalog lists the GPU types to choose from",
  pay_run: "the owner pays on the run's page",
  start_run: "press Start on the run's page; your balance pays it",
  quote_ended: "expired before payment. A new request needs a fresh check and owner approval",
  in_review: "RightNow reviews this run before it starts; nothing is charged until it starts",
  queued: "the run waits for its GPUs",
  held: "on hold on our side",
  measuring: "the run measures",
  settling: "RightNow settles the result",
  kit_clearing: "the kit opens once its payment clears",
  kit_locked: "this kit is locked. Check access on the run page",
  sale_not_open: "the kit is not for sale",
  buy_kit: "buy the kit on the run's page",
  pull_kit: "pull the kit",
  verify_kit: "check, warm and verify the kit on your GPUs",
  check_below: "your last check came out below our measure. Read its numbers on the run page",
  done: "none: the kit is verified",
  no_kit: "none: no kit (the run page says what happens to the payment)",
  ended: "none: the run ended",
};

const WHO_WORDS: Readonly<Record<StepWho, string>> = {
  owner: "the workspace owner",
  us: "RightNow",
  timer: "a clock",
  customer: "you",
  nobody: "nobody",
};

/** Who a step waits on, after its words: a step on RightNow's side leaves nothing for anyone to do. */
const whoSuffix = (who: StepWho | "unknown"): string =>
  who === "us" ? " (nothing for you to do)" : who !== "nobody" && who !== "timer" && who !== "unknown" ? ` (waits on ${WHO_WORDS[who]})` : "";

/** The step line a terminal prints under the "waiting on" one: closed words only, no server text. */
function stepLine(st: NonNullable<Step>): string | null {
  if (st.code === "unknown") return null;
  const who = whoSuffix(st.who);
  const at = st.until_utc ? whenHere(st.until_utc) : null;
  // A clearing date is when the kit opens, never when access ends.
  if (st.code === "kit_clearing" && at) return `  next step: the kit opens ${onWhen(st.until_utc!)}, once its payment clears`;
  // A hold's time is no promise to resume. Only RightNow's own word says what happens then.
  if (st.code === "held") return `  next step: ${STEP_WORDS.held}${who}` + (st.ending && at ? `. RightNow ends this run and returns its payment by ${at}` : "");
  const until = at ? ` until ${at}` : "";
  return `  next step: ${STEP_WORDS[st.code]}${who}${until}`;
}

type MarkSet = ReturnType<typeof marks>;

/** A run the workspace withdrew, or one RightNow declined: it ended, and no run took it. */
const withdrawn = (d: RunData): boolean => endedKind(d) === "withdrawn";
const declined = (d: RunData): boolean => endedKind(d) === "declined";

/** Why a run was withdrawn, as a person reads it. The JSON keeps the closed word. */
const WITHDRAWN_WORDS: Readonly<Record<(typeof WITHDRAWN_REASONS)[number], string>> = {
  person: "by your workspace",
  replaced: "replaced by a newer ask",
  quote_lapsed: "not paid in time",
  unquoted_lapsed: "no price in time: run it again",
};

/** Why RightNow declined a run, as a person reads it. The JSON keeps the closed word. */
const DECLINED_WORDS: Readonly<Record<(typeof DECLINED_REASONS)[number], string>> = {
  not_supported: "not supported",
  gpu_unavailable: "GPU unavailable",
  model_unreadable: "model unreadable",
  operator: "RightNow did not take this run",
};

/**
 * The run's state as a person reads it: no_gain is "no faster version found", and a run that ended before a result says how
 * (endedKind), a withdrawn or declined one with its closed reason. Never "failed" for such an end. The JSON keeps the
 * closed words.
 */
const stateWords = (d: RunData): string => {
  if (underReview(d)) return UNDER_REVIEW;
  if (conflictingKitEnd(d)) return "result unconfirmed";
  if (moneyOpen(d)) return "settling";
  if (runAccess.get(d)?.measurementReview || (runAccess.get(d)?.pending && resultContradictsKit(d))) return "result unconfirmed";
  const kind = endedKind(d);
  if (kind === "withdrawn" && d.withdrawn_reason !== null && d.withdrawn_reason !== "unknown") return `withdrawn (${WITHDRAWN_WORDS[d.withdrawn_reason]})`;
  if (kind === "declined" && d.declined_reason !== null && d.declined_reason !== "unknown") return `declined (${DECLINED_WORDS[d.declined_reason]})`;
  if (kind !== null) return endedWord(d, kind);
  const named = endHeading(d);
  if (named !== null) return named;
  if (d.state === "failed" && d.kit_not_taken) return "ended";
  return goingWords(d) ?? d.state.replace(/_/g, " ");
};

/** The run waits for the customer's own machine, and nothing else stands before that. */
const waitsForMachine = (d: RunRow | RunData): boolean => d.own_run !== undefined && ownStateWord(d.own_run) !== null && goingWords(d) === ownStateWord(d.own_run);

/** A run for the customer's own machine of which that machine said nothing yet: it stands in no line for a GPU of ours. */
const notTaken = (d: RunRow | RunData): boolean => d.runs_on === "theirs" && (d.own_run === undefined || d.own_run.state === "unknown") && !lastStart(d);

/** The kit is made and waits for its last start. `until`: on the person's own machine, which has to be there until then. */
type LastStart = { until?: string };
/** As the run's page says it, or as the last look at that page said it (withLastStart). An hour that is over is not named. */
function lastStart(d: RunRow | RunData): LastStart | null {
  const live = "live" in d ? d.live : undefined;
  const said = live ? live.agent_work?.kit ? { until: live.agent_work.look_until } : null : runAccess.get(d as RunData)?.lastStart ?? null;
  return said?.until !== undefined && Date.parse(said.until) <= Date.now() ? {} : said;
}

/** What stands in place of the live view's own "now", which speaks of the last thing that was done. */
export function stillWord(d: RunRow | RunData): string | null {
  const word = goingWords(d);
  return word !== null && (word === ON_HOLD || waitsForMachine(d) || (d.own_run !== undefined && word === "stopping")) ? word[0]!.toUpperCase() + word.slice(1) : null;
}

/** RightNow holds the run for a while. */
const ON_HOLD = "on hold";
/**
 * A run that goes on, in the words of its page and of every list: on hold on our side, being stopped, waiting for the
 * customer's own machine, in line, or running, whatever the engine does just then. Null where the state's own word
 * stands: a run that is over, and one that waits before it is paid.
 */
function goingWords(d: RunRow | RunData): string | null {
  const live = "live" in d ? d.live : undefined;
  if ((d.state !== "waiting" && d.state !== "measuring" && d.state !== "provisional") || waitingReview(d)) return null;
  if (kitOnHold(d)) return ON_HOLD;
  if (stopAsked.has(d) || (live && live.phase !== "ended" && live.stop.requested_at !== null)) return "stopping";
  const own = ownStateWord(d.own_run);
  if (own !== null) return own;
  // It stands in no line, whatever the order's own state says.
  if (lastStart(d)) return workedWords("measuring");
  if (d.state === "waiting") return d.step?.code === "queued" ? "queued" : null;
  return live?.phase === "waiting" && live.started_again ? "waiting" : workedWords(d.state);
}
/** A state alone, as an earlier read had it. */
const workedWords = (state: string): string => (state === "measuring" || state === "provisional" ? "running" : state.replace(/_/g, " "));

/** The title of a run that ended without a kit, or null: any other run, and a failed one of which only its state is known. */
const titleOf = (d: RunRow | RunData): string | null => ((d.state !== "no_gain" && d.state !== "failed") || d.our_look ? null : endWords(d)?.head ?? endTitle(d));
/** The same inside a sentence or a row. */
const endHeading = (d: RunRow | RunData): string | null => ((d.state === "no_gain" || d.state === "failed") && d.our_look ? LOOK_HEAD : titleOf(d)?.toLowerCase() ?? null);

/** The names of an end that came before a run could look to the end. A limit that the buyer set is none of them. */
const CUT_ENDS: ReadonlySet<string> = new Set((["stopped", "cancelled", "ours", "before_end", "could_not_run"] as const).map(name => END_NAMES[name].toLowerCase()));
/** Whether a run at no_gain was broken off: it found nothing out about the model, so nobody hears that it found no gain. */
const cutShort = (d: RunRow | RunData): boolean => d.state === "no_gain" && CUT_ENDS.has(endHeading(d) ?? "");

/**
 * The mark a run's line starts with, so one colour means one thing: failed on a run that failed, done on a settled one,
 * the person's step on one only they can move, else the plain mark. A withdrawal is the person's own act and no gain is
 * an end with an outcome: neither is a failure, so both stay plain.
 */
function runMark(d: RunData, m: MarkSet): string {
  if (endedKind(d) !== null || d.state === "no_gain" || d.kit_not_taken === true || kitOnHold(d) || reviewResultOnly(d) || deliveryLocked(d) || d.our_look) return m.going;
  if (d.state === "failed") return m.failed;
  // The person's step comes before done: a ready kit whose newer kit waits on their payment is still theirs to move. An
  // order that ended with no kit is settled, never done.
  return unpaid(d) ? m.wait : settled(d) && !endedStep(d) ? m.done : m.going;
}

/** What a run that has not begun waits for, in the words that `run ID` has for it: for a log without a line yet. Empty where nothing is known. */
export function waitsFor(d: RunData): string[] {
  if (d.state !== "waiting" || endedKind(d) !== null) return [];
  const own = ownLines(d, 80), step = d.step && visibleStep(d, d.step)?.replace(/^\s*next step: /, "");
  return own.length > 0 ? own.map(line => line.trim()) : step ? [fitHint(`${step[0]!.toUpperCase()}${step.slice(1)}.`, 80)] : [];
}

/** Keep the end reason and suppress an out-of-date kit or payment step in both run and watch. */
function visibleStep(d: RunData, st: Step): string | null {
  if ((d.kit_not_taken || awaitingSettlement(d)) && st?.code === "settling") return null;
  // It waits for the customer's own machine: nothing is measured, no GPU of ours is awaited, and there may be something to do.
  if ((waitsForMachine(d) || lastStart(d)) && (st?.code === "queued" || st?.code === "measuring")) return null;
  // What that machine lacks may be theirs to do, so nobody is told that there is nothing to do.
  if (d.runs_on === "theirs" && st?.code === "queued") return notTaken(d) ? "  next step: the run waits for your machine" : null;
  if (runAccess.get(d)?.measurementReview && (st?.code === "verify_kit" || st?.code === "pull_kit")) return null;
  if (!st || (hideKitSteps(d) && (OWNER_PRESSES.includes(st.code) || ["pull_kit", "verify_kit", "kit_clearing", "check_below"].includes(st.code)))) return null;
  return stepLine(st);
}

/**
 * THE KIT'S STATE, for `runs` and for `run`: one function reads it, so the two never say different things of one run. A row of
 * the list carries less than the run, so what only a run says (its delivery, its two reads) is asked of a run alone.
 */
type KitNow = "none" | "not_yet" | "held" | "not_for_sale" | "making" | "taken_back" | "shut" | "unconfirmed" | "ready" | "locked" | "clearing" | "unpaid" | "unknown";
function kitNow(d: RunRow | RunData): KitNow {
  const run = "kit" in d ? d : null, access = run ? runAccess.get(run) : undefined;
  if (noKitEnd(d)) return "none";
  if (run && waitingReview(run) && !underReview(run)) return "not_yet";
  if (kitOnHold(d)) return "held";
  if (d.step?.code === "sale_not_open") return "not_for_sale";
  if (run && kitMaking(run)) return "making";
  if (access?.kitShut === "called_back") return "taken_back";
  if (access?.kitShut || (run && deliveryLocked(run))) return "shut";
  if (access?.pending || (run && reviewResultOnly(run) && coarseReady(run))) return "unconfirmed";
  if (readyKit(d)) return "ready";
  if (kitComes.has(d)) return "not_yet";
  if (atResult(d) && d.kit_state === "locked" && (!d.step || d.step.code === "done")) return "locked";
  if (d.step?.code === "kit_clearing") return "clearing";
  if (d.kit_state === "payment_pending") return "unpaid";
  if (run && (latestKitPending(run) || unpaid(run))) return "not_yet";
  // An included kit comes with the result by itself: on its way there it is no news.
  return d.kit_state === "unknown" || (run && (d.kit_state !== "locked" || (!atResult(run) && access?.separateSaleExcluded))) ? "unknown" : "not_yet";
}
/** A cell stays short, and says nothing of a kit that is only on its way. */
const KIT_CELL: Partial<Record<KitNow, string>> = { none: "none", not_for_sale: "not for sale", ready: "ready", locked: "locked", clearing: "clearing", unpaid: "pending", unknown: "unknown" };
const KIT_WORDS: Record<Exclude<KitNow, "held">, string> = { none: "none", not_yet: "not ready", not_for_sale: "not for sale", making: "being made", taken_back: "taken back",
  shut: "access locked. Check it on the run page. Do not pay again.", unconfirmed: "access unconfirmed", ready: "ready", locked: "not ready", clearing: "clearing", unpaid: "access unconfirmed", unknown: "unknown" };

/** The kit as a word or two: ready, clearing (paid), none on a run that ended, not ready, or unknown. */
function kitWords(d: RunData): string {
  if (d.kit_waits) return d.kit_waits.line;
  const now = kitNow(d);
  return now === "held" ? (underReview(d) ? "under review" : ON_HOLD) : KIT_WORDS[now];
}
const calledBack = (d: RunData): boolean => kitNow(d) === "taken_back";
/** What is said of it. Nobody has a copy of a kit that was never pulled. */
const takenBackSay = (d: RunData): string[] => (calledBack(d) ? [TAKEN_BACK, ...(runAccess.get(d)?.orderState === "kit_paid" ? [] : [NO_OLD_COPY])] : []);

/** Where the finished kit was started last, of a kit that stands. Nothing of a run that is looked at, and nothing where nobody said it. */
const lastLookOf = (d: RunData): string[] => { const l = d.kit && !calledBack(d) && !underReview(d) && !kitOnHold(d) ? readLastLook({ ...d.kit }) : null; return l ? [lastLookSay(l)] : []; };

/** The kit beside a run's state, and nothing where nothing is known of it yet: that is no news for whoever watches. */
const withKit = (d: RunData, kit = kitWords(d)): string => d.kit_waits ? `. ${d.kit_waits.line}` : kit === "unknown" ? "" : `, kit ${kit}`;

/**
 * The Next line after a run whose kit is ready to pull, or null. On a machine that cannot serve a kit it is a stated
 * step for the Linux machine with the GPUs: "Run this on the Linux machine with the GPUs: rightnow deploy RUN --expect-kit KIT_ID --no-send".
 */
function pullLine(d: RunData, here = true, width?: number): string | null {
  const next = kitSteps(d, here);
  if (d.kit_state !== "ready" || unpaid(d) || underReview(d) || !next.length) return null;
  const prose = (text: string) => width ? fitHint(text, width) : text;
  const handoff = activeProfile() ? [
    prose("Keep the profile in this terminal."),
    prose("On the Linux GPU machine, check the workspace in a separate terminal without a profile."),
    "rightnow whoami --json",
    prose("Stop unless the original workspace slug and API ID both match."),
  ] : [];
  // On the kit's own GPUs a person gets the one line that does it. An agent has both in next.
  const plan = here ? undefined : next.find(n => n.tool === "rightnow_kit_pull"), planHere = plan ? [prose("To plan the change on this computer:"), personLine(plan), prose(PLAN_HERE)] : [];
  if (runAccess.get(d)?.measurementReview) {
    return [
      prose("Review this run before using the kit."),
      ...handoff,
      prose("Your kit is still available. After review, use this command for a copy."),
      personLine(next[0]!),
    ].join("\n");
  }
  if (d.step?.code === "verify_kit" && d.kit) {
    return [
      ...handoff,
      prose(`Use the folder for kit ${d.kit.kit_id} on the Linux machine with the GPUs.`),
      prose(here ? "If you need a copy, download and check it with" : "If you need a copy there, download and check it with") + (width ? "\n" : " ") + personLine(next[0]!),
      prose("Use that exact kit folder for KIT and the approved model folder for MODEL_DIR."),
      prose("After checking the kit and warming it if needed, verify once on idle GPUs."),
      "  rightnow kit verify KIT --model MODEL_DIR --json",
      ...planHere,
    ].join("\n");
  }
  if (handoff.length) return [...handoff, personLine(next[0]!)].join("\n");
  return here ? `Next: ${personLine(next[0]!)}` : [`${ON_GPU_MACHINE} ${awayLine(next[0]!)}`, ...planHere].join("\n");
}

/** What a run whose result RightNow holds back for review reads: its words, beside no gain, kit or outputs. */
export const UNDER_REVIEW = "Result under review";

/**
 * A run with a result that RightNow holds back for review: its step says held, or it waits on review, or it is held
 * since a time, once the run has a result (its state reads one, or its result names a figure, a grade or an end). Such a
 * run reads "Result under review", and no gain, kit or outputs are said of it. A paid run held before it has any result
 * is on hold on our side, as before.
 */
export function underReview(d: RunData): boolean {
  const held = kitOnHold(d);
  const r = d.result;
  const result = d.state === "provisional" || d.state === "confirmed" || d.state === "verified"
    || (r !== null && (r.headline !== null || r.rows.length > 0 || r.grade !== null || r.end !== null || r.best !== undefined));
  return held && result;
}

// A settlement without a sale can close the order as failed while the
// latest attempt still explicitly confirms the measured result.
function unsoldMeasurement(d: RunData): boolean {
  return d.kit_not_taken === true && d.state === "failed" && endedKind(d) === null && d.result?.end === "gain_confirmed";
}

/** Outputs are identical on the tested requests only with an explicit
 * identical_on_tested and an exact grade on the current measurement.
 * A try, a provisional row and the live view cannot confirm that. */
export function outputsWords(d: RunData): string | null {
  const r = d.result;
  if (r === null || underReview(d) || conflictingKitEnd(d) || hideComparison(d) || !atResult(d)) return null;
  // The check of the answers stands on a row of its own, and says it with its count.
  if (d.answers_held) return null;
  if (r.grade === "tiny") return OUTPUTS_TINY;
  return r.grade === "exact" && r.identical_on_tested === true ? OUTPUTS_IDENTICAL : null;
}

/** Project only the current attempt into the human and agent reports. Keep
 * the original readings for the independent state, access and polling checks. */
function reportedResult(d: RunData): RunResult | null {
  const r = d.result;
  if (!r || underReview(d) || conflictingKitEnd(d)) return null;
  if (hideComparison(d)) return r.end && r.end !== "gain_confirmed"
    ? { end: r.end, grade: null, rows: [], headline: null } : null;
  const kind = endedKind(d);
  if (d.state === "failed" || d.state === "no_gain" || kind !== null) {
    // A closed sale can still carry the measured end and a stock reading.
    // Do not restore an old speedup, fit table or output claim from it.
    const unsold = unsoldMeasurement(d);
    const end = unsold || r.end !== "gain_confirmed" ? r.end : null;
    // The last attempt can fail its output check yet still have a measured
    // baseline. That time proves neither identical outputs nor a speedup.
    const same = unsold || (kind === "stopped" ? r.end === null || r.end === "cancelled"
      : kind === null && (r.end === "failed_ours" || (d.state === "no_gain" && (r.end === null || r.end === "no_kernel_gain"))));
    // An attempt kept before the order ended without a gain can leave its
    // output label beside stock. It says nothing about the final result.
    const stock = same && runAccess.get(d)?.noGainOrder !== false && !d.live?.best && r.best && !r.best.confirmed &&
      r.best.best_ms_per_token === null && r.best.gain_pct === null && (r.best.outputs === null || d.state === "no_gain")
      ? { ...r.best, outputs: null } : null;
    return end || stock ? { end, grade: unsold ? r.grade : null, headline: null, rows: [],
      ...(stock && { best: stock }) } : null;
  }
  if (d.live?.started_again && d.live.phase !== "ended") return null;
  if (!atResult(d) && (r.end !== null || r.best?.confirmed)) return null;
  return r;
}

/** The detail can still carry a table from an earlier attempt. Keep the
 * requested target, settlement and any independent, current measurement. */
function reportedJob(d: RunData): RunOneJob | undefined {
  // One end for one run: the live view has the host's own latest end, which counts the wait for a GPU. The plan's does not.
  const planned = d.one_job, job = planned?.ends_by && d.live?.ends_by && d.live.phase !== "ended" ? { ...planned, ends_by: null } : planned;
  if (!job || !hideKitSteps(d)) return job;
  if (kitOnHold(d) || d.state === "failed" || d.state === "no_gain" || endedKind(d) !== null) {
    return { ...job, best_fit: null, fit_table: [], kits: [] };
  }
  // A measured result can stand even when there is no kit for sale.
  return { ...job, kits: job.kits.filter(k => k.state === "not_offered" && k.kit_id === null && k.gain_pct === null) };
}

/** The load that this order's own target names. An older answer about the original says no load of its own, and was measured at this one. */
const orderLoad = (d: RunData): number | null => d.live?.target?.at_load ?? d.one_job?.target?.at_load ?? null;

/** The original's own time never stands without its load, where that is known. The line and the tries carry the words of the terminal. */
function withSays(d: RunData, live: RunLive | undefined) {
  if (!live) return;
  const work = live.agent_work, original = originalSays(work?.original_ms ?? null, orderLoad(d), work?.original_load);
  const line = lineSays(live.wait, live.started_again).join(" "), tried = triedSaid(live);
  return { ...live, ...(work && original && { agent_work: { ...work, original_says: original } }), ...(live.wait && { wait: { ...live.wait, says: line || undefined } }),
    ...(live.tried && { tried: { ...live.tried, says: tried && triedSays(tried) } }) };
}

/** The place in our line is said only while nothing else stands: no pause, no stop, no end and no machine of the person's own. */
const inOurLine = (d: RunData): boolean => !(stopAsked.has(d) || d.live?.stop.requested_at != null || d.step?.ending === true || d.step?.code === "held" || isOver(d) || underReview(d) || kitOnHold(d) || d.runs_on || d.own_run);
export const liveInLine = (d: RunData): RunLive | undefined => (d.live?.wait && !inOurLine(d) ? { ...d.live, wait: undefined } : d.live);

function reportedLive(d: RunData): RunLive | undefined {
  // Tries are measured beside the original. Where its figures or the result are in dispute, none is said.
  let live = d.live?.tried && hideComparison(d) ? { ...d.live, tried: undefined } : liveInLine(d);
  if (live?.money?.usable_until && (underReview(d) || !endTotals(d))) {
    const { usable_until: _until, ...money } = live.money;
    live = { ...live, money };
  }
  if (!live || !hideKitSteps(d)) return live;
  if (!kitOnHold(d)) return live.kit === "not_for_sale" ? live : { ...live, kit: null };
  return { ...live, result: null, no_gain_why: null, end_why: undefined, no_faster_version: undefined, best: null, target_verdict: null, kit: null, tried: undefined,
    tries: live.tries.map(t => ({ ...t, gain_pct: null })),
    // Which version was kept, or that a check asked every request, would say the result. A run paused before it has one goes on as it stood.
    ...(live.agent_work && { agent_work: underReview(d) || live.phase === "ended" ? undefined : withoutWhy(live.agent_work) }) };
}

/** One line of a run on the customer's own machine: none of our rented ones is named. The sentence of its end is wrapped with its link whole, and so is what a Stop costs. */
export const ownLogLine = (line: string, end: string | undefined): string => (said => (end !== undefined && line === `  ${end}`) || said === `  ${STOP_COSTS}` ? fitHint(said, 80) : said)(onOwnMachine(line));

function runLengths(d: RunData): string[] {
  const access = runAccess.get(d);
  if (!access?.reads || underReview(d) || hideComparison(d) || access.measurementReview || (access.pending && resultContradictsKit(d))) return [];
  return kitLengths(access.reads, atResult(d) && !hideKitSteps(d) && !access.kitShut);
}

/**
 * A run as a person reads it: the run's page first (unless a wait already said it), one marked line
 * (the state, padded to the rows' value column, then the GPUs and the engine), then aligned rows that each say
 * something. The payment is asked once, by the Your step block emit adds after it. A pair of rates comes only from the
 * result's best, on the gain's own basis (bestRows), and the outputs only as the result says them (outputsWords). A
 * result under review says so, and no gain, kit or outputs. The terms' sentence for a run that ended without a kit
 * comes last, in the words for the sign-in that reads it (`fixed`: a RIGHTNOW_TOKEN).
 */
function runBlock(d: RunData, view = true, here = true, fixed = false, watch?: { offer: true } | { shown: string }): string {
  const kind = endedKind(d);
  // The run as its page shows it, once a detail read brought it: what it does now or how it ended, the tries, the best
  // beside stock and the target, and the money. Never a step code: those stay in --json.
  // Do not merge a stale gain or parity claim into a conflicting live result.
  // Keep the two readings separate in structured output for a subsequent read.
  const measurement = runAccess.get(d)?.measurementReview;
  const costConflict = runAccess.get(d)?.costConflict;
  const conflict = !!measurement || (runAccess.get(d)?.pending && resultContradictsKit(d));
  const visibleLive = reportedLive(d);
  const live = conflict && visibleLive ? { ...visibleLive, best: null, target_verdict: null } : visibleLive ?? null;
  const review = underReview(d);
  const result = reportedResult(d);
  const outputs = conflict || !result ? null : outputsWords(d);
  // A pair of rates only from the result's best, on the gain's own basis; the live view's best says its gain alone.
  const rated = conflict ? null : result?.best ?? null;
  const stockReason = maybe(d.end_reason, LIVE_NO_GAIN_WHY);
  const shown = live?.result === "no_gain" && !live.no_gain_why && stockReason && stockReason !== "unknown"
    ? { ...live, no_gain_why: stockReason } : live;
  const face = !review && !conflict ? d[END_FACE] : undefined;
  const failure = !review && !conflict && !face ? failureAdvice(d) : null, ours = face ? null : ourEnd(d);
  const still = stillWord(d), held = review || conflict || hideComparison(d) ? null : d.answers_held;
  // No answer outside the rule, right under a version that our accuracy check did not pass: a reader cannot join the two.
  const answers = d.agent_end === "different_answers" && held?.outside === 0 ? null : held;
  const time = stepTime(d), timeSays = time ? stepSays(time) : [];
  // A reading without the run's page still names the step's usual time, where an earlier page of this wait had it.
  const said = shown === null ? timeSays.map(line => `  ${line}`) : runLiveLines(shown, { stepTime: timeSays, best: rated, outputs, costConflict, still, settling: moneyOpen(d),
    specificFailure: failure !== null || ours !== null, ...endSay(d), ...(ours ? { title: undefined, agentEnd: ourEndWords(ours, ownNeverBegan(d.own_run)) } : { endName: d.end_name }), agentGain: review ? null : d.agent_gain, answersHeld: answers, kitInputs: review ? undefined : d.kit?.inputs, reached: d.focus_reached, moneyNote: backOnly(d.money_note),
    headingShown: !!face, kitWaits: d.kit_waits, packedStop: packingStop(d), heldOnOrder: d.one_job?.cost?.held_cents != null && !d.kit_not_taken, load: orderLoad(d), events: d.agent_events,
    review: review || ((conflict === true || hideComparison(d)) && shown.result === "gain_confirmed") });
  const end = endWords(d)?.line;
  const liveLines = d.runs_on || d.own_end_why ? said.map(line => ownLogLine(line, end)) : said;
  const ended = d.state === "no_gain" || d.state === "failed" || kind !== null;
  const person = unpaid(d);
  const pull = pullLine(d, here) !== null;
  const m = marks();
  // The GPUs and the engine, each only once RightNow has set it: never a lone "?" for a part not picked yet.
  const machine = [
    gpuCount(d.order.gpu_count) && d.order.gpu_name !== null ? `${d.order.gpu_count}x ${gpuWords(d.order.gpu_name)}` : null,
    d.order.engine !== null ? `${d.order.engine} ${d.order.engine_version ?? ""}`.trim() : null,
    // The driver the run measured on, once RightNow read it on the run's machine: a kit is judged against it.
    result?.driver_version ? `driver ${result.driver_version}` : null,
  ].filter((x): x is string => x !== null).join(", ");
  const st = d.step && d.step.code !== "unknown" ? d.step : null;
  const step = visibleStep(d, st);
  // The short detail's locked placeholder is not a second lock on a
  // confirmed pull. Keep the server's row intact in structured output.
  const visibleJob = reportedJob(d);
  const displayJob = conflict && visibleJob ? { ...visibleJob, best_fit: null, fit_table: [],
    kits: visibleJob.kits.map(k => ({ ...k, gain_pct: null })) } : visibleJob;
  // The same settlement arrives in two views. Keep the hold on its own
  // row and the return reason with the live amounts. The JSON keeps both.
  const money = live?.money, cost = displayJob?.cost;
  const repeated = money && cost && money.charged_cents !== null && money.returned_cents !== null &&
    money.held_cents === cost.held_cents && money.charged_cents === cost.charged_cents &&
    money.returned_cents === cost.returned_cents;
  const job = displayJob ? runOneJobLines({ ...displayJob, ...(live?.target && { target: null }),
    ...(repeated && { cost: { ...cost, charged_cents: null, returned_cents: null } }),
    ...(cost && !repeated && freeSettings(live, cost.charged_cents) && { cost: { ...cost, charged_cents: null } }),
    ...(d.kit_not_taken && live?.money?.returned_cents != null && { cost: null }) }, pull, rated?.confirmed ? rated : undefined,
    ended || atResult(d) || live?.phase === "ended") : null;
  // Identify a single conflicting GPU row as a listing, not an instruction.
  if (job && deliveryLocked(d)) {
    for (const listing of job.rows) {
      if (listing[0].startsWith("kit ") && listing[1]) listing[1] = listing[1].replace(/^ready\b/, "listed");
    }
  } else if (job && d.one_job?.kits.length === 1 && runAccess.get(d)?.pending) {
    const listing = job.rows.find(([name]) => name.startsWith("kit "));
    if (listing?.[1]) listing[1] = "listed as " + listing[1];
  }
  // A result under review names no kit, no gain and no fit that meets a target: its money and its target stay.
  const invalidSelection = runAccess.get(d)?.invalidSelection === true;
  const oneJob = job !== null && (hideKitSteps(d) || invalidSelection || (reviewResultOnly(d) && coarseReady(d)))
    ? { rows: job.rows.filter(([k]) => !k.startsWith("kit ") && (!review || k !== "best fit")), table: review ? null : job.table }
    : job;
  // A watch can spend hours at the kit offer. Show the same checked result as a
  // one-time read before the decision, without repeating the link, model or kit.
  // Some orders report settlement only on the order, not in the live view.
  let repeat = false;
  if (watch) {
    const confirmed = runAccess.get(d)?.detailed && !review && !conflict && !costConflict &&
      !hideComparison(d) && live?.phase === "ended" && live.result === "gain_confirmed" &&
      result?.end === "gain_confirmed" && rated?.confirmed && outputs !== null;
    const settlement = oneJob?.rows.filter(([label]) => label === "charged" || label === "returned") ?? [];
    const report = confirmed ? [...liveLines, ...rows(settlement)].join("\n") : "";
    if ("offer" in watch) return d.step?.code === "buy_kit" && person ? report : "";
    // Keep a corrected result, new amounts or a redirected final report intact.
    repeat = report !== "" && report === watch.shown;
    if (repeat && oneJob) oneJob.rows = oneJob.rows.filter(row => !settlement.includes(row));
  }
  // A step the state or the end's own sentence already says (the order ended, its quote ended, no kit, the kit is
  // verified, or a result under review, which its marked line says: its held step or its review).
  const quietStep = st !== null && ((ended && (st.code === "ended" || st.code === "quote_ended" || st.code === "no_kit")) || st.code === "done" || st.code === "sale_not_open"
    || (d.state === "measuring" && st.code === "measuring" && !st.until_utc && !whoSuffix(st.who))
    || (review && (st.code === "held" || st.code === "in_review")));
  // The person's step comes in its own block, and a ready kit's pull on the Next line: neither is said again here.
  const until = person && st?.until_utc ? whenHere(st.until_utc) : null;
  const clearing = d.step?.code === "kit_clearing" && atResult(d) && !hideKitSteps(d) && !person;
  const kit = clearing ? `paid, the payment is clearing: ${personLine(runUntilDone(d.id))} ends once it clears`
    : withdrawn(d) || declined(d) || review || (d.kit_state === "locked" && !deliveryLocked(d) && !runAccess.get(d)?.kitShut && !ended && d.kit_not_taken !== true && st?.code !== "sale_not_open") ? null : kitWords(d);
  const pairs: [string, string | null][] = [
    ["run stock", measurement?.run ? `${cutWords(measurement.run.stock_ms_per_token)} ms per token ${atLoad(measurement.run.at_load)}` : null],
    ["live stock", measurement?.live ? `${cutWords(measurement.live.stock_ms_per_token)} ms per token ${atLoad(measurement.live.at_load)}` : null],
    // With no live view, the result's best: stock beside ours on the gain's own basis. The headline's two rates are
    // never a pair here: they are not on that basis, and can disagree with the gain. The live view says its own.
    ...(live === null && !review ? bestRows(rated, true, ended, d.agent_end !== undefined) : []),
    // The outputs, as the result says them, said in the live view's rows when there is one.
    ["outputs", live === null ? outputs : null],
    ...(live === null && answers ? answersHeldRows(answers) : []),
    ["kit", d.kit_waits || (kit === "unknown" && !ended) ? null : kit],
    ...(d.question ? fitHint(questionWords(d.question), ROW_ROOM).split("\n") : []).map((line, i): [string, string] => [i === 0 ? "question" : "", line]),
    ...(d.measured_for ? fitHint(d.measured_for, ROW_ROOM).split("\n") : []).map((line, i): [string, string] => [i === 0 ? "measured for" : "", line]),
    ["model", d.model ?? null],
    ["model commit", d.hf_revision ?? null],
    ["settings", invalidSelection ? "Check the recorded settings on the original run." : null],
    ["waiting on", !person && !review && st === null && d.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" && d.waiting_on !== "payment" ? WAITING_WORDS[d.waiting_on] : null],
    // The Your step block names the action. Keep its deadline here.
    // A newest verify below RightNow's numbers (check_below) is said beside the pull: the kit is there, and its numbers
    // here are the person's to read.
    ["next step", person || (pull && st?.code !== "check_below") || quietStep || step === null ? null : step.replace(/^\s*next step: /, "")],
    [review ? "under review since" : "on hold since", d.held_at ? whenHere(d.held_at) : null],
    [byWord(st?.code), until],
    ["trace", d.trace ? [
      d.trace.accepted ? "accepted" : "not accepted",
      d.trace.rows == null ? "row count unknown" : `${fmt(d.trace.rows)} ${d.trace.rows === 1 ? "row" : "rows"}`,
    ].join(", ") : null],
    ...(oneJob ? oneJob.rows.map(([label, value]): [string, string | null] =>
      [costConflict && ["held", "charged", "returned"].includes(label) ? "order " + label : label === "held" && d.one_job?.cost?.charged_cents != null && d.one_job.cost.returned_cents !== null ? "was held" : label, value]) : []),
  ];
  // One value column for the marked line and the rows: the keys are padded so the rows' values start where the
  // machine does (two spaces in, the key, three spaces), and never left of it.
  const head = `${runMark(d, m)} ${face && d.end_name ? facedTitle(d) : stateWords(d)}`;
  const width = Math.max(head.length - 3, ...pairs.filter(([, v]) => v !== null && v !== "").map(([k]) => k.length));
  const kept = withIdenticalMeans(rows(pairs.map(([k, v]) => [k.padEnd(width), v] as const)), rated);
  // An end the live view says already (stopped, or cancelled before it started), with what was charged and what came
  // back, is not said twice; nor is why a run found no gain.
  const endSaid = live !== null && kind !== null && liveEnd(live) === kind;
  const again = checkAgain(d);
  const settledEnd = endLines(d)?.flatMap(line => line === freshStep() && again ? freshLines(again, whoseRun(d)) : [line]);
  const lines = [
    ...(view ? [`View the run at ${d.run_url}`] : []),
    machine === "" ? head : `${kept.length ? head.padEnd(2 + width + 3) : `${head}  `}${machine}`,
    ...(face ? [fitHint(endFact(d.own_run, face.fact, true), 80)] : []),
    ...(d.converted_copy ? [d.converted_copy.says] : []),
    // Whose act the end was, and why, stand before anything else of the run.
    ...(ours ? ourEndLines(ours, ownNeverBegan(d.own_run)).map(line => fitHint(`  ${line}`, 80)) : []),
    ...(costConflict ? ["The amounts disagree. Read this run again before acting."] : []),
    ...(d.kit_waits ? !shown || repeat || shown.phase === "ended" ? [d.kit_waits.line] : [] : d.compiled_kit_included ? [includedSay(d)] : kitMaking(d) ? [KIT_MAKING] : []),
    ...ownLines(d, 80),
    ...runLengths(d).map(line => fitHint(`  ${line}`, 80)),
    ...(shown === null && gainUnread(d) ? [`  ${gainUnreadSay(d)}`] : []),
    ...takenBackSay(d).map(line => `  ${line}`),
    ...lastLookOf(d).map(line => fitHint(`  ${line}`, 80)),
    ...(runAccess.get(d)?.kitShut ? [] : offerSuppressed(d) && runAccess.get(d)?.separateSaleExcluded
      ? ["Kit status is unavailable. Check the original run."] :
      runAccess.get(d)?.saleUnread || (offerSuppressed(d) && !measurement && !costConflict && runAccess.get(d)?.omittedResult)
      ? ["Check the run page for kit availability."] : []),
    ...(repeat ? [] : liveLines),
    ...(measurement ? [REVIEW_WORDS[measurement.reason] + " Check this run again."]
      : conflict ? ["The run status and result differ. Check this run again."] : []),
    ...kept,
    // The one job's fit table, one GPU type a line: the numbers under their heads.
    ...(oneJob?.table && (oneJob.table.rows.length > 0 || !personsScreen()) ? ["", ...table(oneJob.table.head, oneJob.table.rows).split("\n").map((l) => `  ${l}`)] : []),
    ...(oneJob?.table?.note ? ["  " + oneJob.table.note] : []),
    ...(review ? [] : (d.own_run || d.own_end_why ? settledEnd?.map(line => line.startsWith("rightnow check ") ? line : fitHint(line, 80)) : settledEnd) ?? (d.state === "no_gain" ? [d.own_run || d.own_end_why ? fitHint(noGainText(d, live?.result !== "no_gain"), 80) : noGainText(d, live?.result !== "no_gain")] : kind !== null ? (endSaid ? [] : ours ? ourEndMoney(d) : [plainEnd(d, kind, fixed)])
      : d.kit_not_taken === true || d.state === "failed" ? [plainEnd(d, null, fixed)] : [])),
    ...(!settledEnd && explainFailure(d) ? [FAILURE_REVIEW] : []),
  ];
  // An end whose own sentence names that page needs no second line with it.
  const notes = [lines.some(line => line.includes(supportPage(d.id))) ? null : reportNote(d), cancelNote(d)];
  return [...lines, ...notes.filter(x => x !== null).map(note => fitHint(`  ${note}`, 80))].join("\n");
}

/** The room for a value beside the longest name of a row, within 80 columns. */
const ROW_ROOM = 56;
/** An hour as the reader's own clock shows it, with the name of its zone. */
const hereWords = (t: string): string => new Date(t).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
/** How a run on the customer's own machine goes on, wherever its state's word says that it waits for that machine or its kit waits for its last start there. */
const ownSay = (d: RunData, hour = hereWords, here = false): string[] => {
  const word = goingWords(d), stopping = word === "stopping", until = lastStart(d)?.until;
  if (until !== undefined && word !== null && !stopping && word !== ON_HOLD && d.own_run?.state !== "ended") return ownLastSay(d.own_run, hour(until), here);
  if (!here && !stopping && !lastStart(d) && (looksThere(d) || waitsForMachine(d))) {
    const file = d.own_run?.missing;
    if (file) return [missingLine(file), ...ownRunSay(d.own_run, false, here, hour)];
    if (looksThere(d)) return [checksFiles()];
  }
  return stopping || waitsForMachine(d) ? ownRunSay(d.own_run, stopping, here, hour) : [];
};
/**
 * Their own run's kit waits for that start and no hour is named for their machine. RightNow does not say where the start
 * is then, so this names no place and lets nobody switch a computer off. The window that lends the machine asks for no more.
 */
const KIT_ONCE_MORE = NEWS_WORDS.last_start;
const onceMore = (d: RunData): boolean => {
  const word = goingWords(d), named = d.live ? d.live.agent_work?.look_until : runAccess.get(d)?.lastStart?.until;
  return d.runs_on === "theirs" && lastStart(d) !== null && named === undefined && word !== null && word !== "stopping" && word !== ON_HOLD;
};
/** Where that machine let go of the run because the model was not there: the line that gets it there, for whoever sits elsewhere. Null in every other case. */
const modelBack = (d: RunData): string | null => (d.own_run?.away_why !== undefined && d.model && waitsForMachine(d) && !lastStart(d) ? hfThere(d.model, d.hf_revision ?? undefined) : null);
/** A busy GPU or a long file check alone is no evidence that a file is missing. */
const modelMissing = (d: RunData): string | null => d.model && !lastStart(d) && !d.question &&
  (missingAtEnd(d) || (d.own_run?.missing && (looksThere(d) || waitsForMachine(d)))) ? hfThere(d.model, d.hf_revision) : null;
/** The same for a person's terminal. A command is never broken into two lines, so it can be copied. The window that lends the machine names the missing file itself. */
const ownLines = (d: RunData, width: number, here = false): string[] => {
  const get = modelBack(d) ?? (here ? null : modelMissing(d));
  return [...ownSay(d, hereWords, here).map(line => fitHint(`  ${line}`, width)), ...(get === null ? [] : ["  This line gets the model there:", `  ${get}`])];
};

/** The row that says by when the owner's press is due, in that press's word. */
const byWord = (code: string | undefined): string => (code === "start_run" ? "start by" : code === "add_funds" ? "add funds by" : "pay by");

/** A normal read can offer to follow the same run. It never begins a wait. */
function canFollowRun(d: RunData): boolean {
  const measuring = d.state === "measuring" && (!d.step || d.step.code === "measuring") &&
    (d.waiting_on === "none" || d.waiting_on === null);
  const queued = d.state === "waiting" && d.step?.code === "queued" && (d.waiting_on === "none" || d.waiting_on === null);
  return (measuring || queued) && !hideKitSteps(d) && !offerSuppressed(d) &&
    !d.result?.end && !runAccess.get(d)?.invalidSelection;
}

/** A fresh wait by ID can only see the summary until the next decision.
 * Hand off the target and hardware already checked on this detailed read.
 * The wait names the workspace: the one that was given and confirmed, else the sign-in's own. */
function checkedFollow(d: RunData, p: Parsed): boolean {
  if (!d.step || !canFollowRun(d)) return false;
  const scope: RunScope = readFlags(d.id, true), confirmed = readWorkspaceId();
  if (!scope["workspace-id"] || (confirmed !== scope["workspace-id"] && (confirmed !== undefined || expectedWorkspace(p) !== undefined))) return false;
  if (!scope["run-page-sha256"] || !hasRunDetail(scope["run-settings"])) return false;
  const access = runAccess.get(d), first = access?.orderChoices?.[0];
  if (!first || access?.costConflict || !d.model || !d.order.gpu_name || d.order.gpu_count !== first.gpu_count ||
      !matchesParts(first.gpu_kind.split(/[_-]+/), deviceLabel(d.order.gpu_name).split(/[_-]+/))) return false;
  const goal = d.one_job?.target, live = d.live?.target;
  // Start takes a run with no target. RightNow must have said so, and neither reading may name one.
  if (!goal) return access?.noTarget === true && !live;
  return !live || (live.at_load === goal.at_load && live.value_tenths_ms / 10 === goal.value);
}

/** `rightnow run`: the run's block, then the step that takes a ready kit as the one Next line. */
function runText(d: RunData, here = true, fixed = false, width?: number): string {
  const pull = pullLine(d, here, width);
  const block = runBlock(d, true, here, fixed);
  if (pull) return `${block}\n${pull}`;
  if (awaitingSettlement(d)) return block + "\nNext: " + nextLine(runUntilDone(d.id));
  if (width !== undefined && canFollowRun(d)) {
    if (personsScreen()) return [block, "", "Follow this run:", nextLine(runWatch(d.id)), "Ctrl-C stops following. The run goes on."].join("\n");
    return [block, "", "Follow this run", "Ctrl C pauses updates here.", nextLine(runWatch(d.id))].join("\n");
  }
  return block;
}

/** A person has authorized status reads for one run. Recheck every supplied
 * identity on every invocation, including settings only available in detail.
 * This entry cannot wait, open a browser, save a run or dispatch a next step. */
export const selectedRunStatus = readCommand(async (p, io) => {
  const id = runId(p, 1);
  if (!bool(p, "status-only") || !pinOf(p) || !expectedWorkspace(p)) {
    throw usage("Keep the original run and workspace for this read.");
  }
  const session = await current();
  const summary = await readRun(session, id, { signal: io.signal });
  if (p.flags.has("run-model-sha256") && !summary.model) throw revisionMismatch(id);
  const settings = observedSettings(id);
  if (settings) runSettings(summary, settings);
  const detailed = hasRunDetail(settings);
  const d = detailed || brokeOff(summary)
    ? await withDetail(session, summary, io.signal, { requireTarget: detailed })
    : summary;
  if (detailed) runSettings(d, settings, true);
  return { command: "run", exit: "refused", data: {
    state: word(d.state, STATES), review_required: true, under_review: underReview(d),
    ...(d.buyer_stopped === true && { buyer_stopped: true }),
    ...(d.run_cancelled === true && { run_cancelled: true }),
    ...(d.kit_not_taken === true && { kit_not_taken: true }), ...endedAs(d),
  } };
});

/** The end that a run's own word leaves open: its state can still read failed. Nothing while a person looks at it. */
function endedAs(d: RunData | RunRow): { ended_as?: Exclude<EndedKind, "ended">; end_why?: OurEnd } {
  const kind = ("result" in d && underReview(d)) || kitOnHold(d) ? null : endedKind(d);
  const ours = ourEnd(d);
  return kind === null || kind === "ended" ? { ...(ours && { end_why: ours }) } : { ended_as: kind, ...(ours && { end_why: ours }) };
}

/** Over for good, and nobody looks at it any more. An order whose price lapsed can still be started by the same request. */
const isOver = (d: RunData): boolean => {
  const end = endedAs(d).ended_as;
  if (d.state !== "no_gain") return end !== undefined && end !== "quote_ended";
  return !underReview(d) && !kitOnHold(d) && !conflictingKitEnd(d) && !runAccess.get(d)?.measurementReview;
};

// A review refresh cannot confirm the original settings in a new process.
function reviewStatus(d: RunData, width?: number): Result {
  const { id, state, held_at, buyer_stopped, run_cancelled, kit_not_taken, withdrawn_reason, declined_reason } = d;
  return {
    command: "run", exit: "refused",
    data: { id, state, review_required: true, under_review: underReview(d), held_at, withdrawn_reason, declined_reason,
      ...(d.hf_revision && { hf_revision: d.hf_revision }),
      ...(d.converted_copy && { converted_copy: d.converted_copy }),
      ...(buyer_stopped ? { buyer_stopped } : {}), ...(run_cancelled ? { run_cancelled } : {}),
      ...(kit_not_taken ? { kit_not_taken } : {}), ...endedAs(d) },
    text: "Run " + id + "  " + stateWords(d) + "\n" +
      (d.hf_revision ? "Model commit " + d.hf_revision + "\n" : "") +
      (d.converted_copy ? d.converted_copy.says + "\n" : "") +
      fitHint((isOver(d) ? "This run is over." : "Check the original request in the same workspace.") + " Do not submit again.", width ?? 80),
  };
}

/** What an agent says of a run that ended by somebody's choice. Its state can still read failed, and it is no failure. */
const OWN_END: Partial<Record<EndedKind, string>> = {
  stopped: "This run was stopped on its page. It did not fail.", cancelled: "This run was cancelled before it started. It did not fail.",
  withdrawn: "This run was withdrawn before it started. It did not fail.", declined: "RightNow declined this run. It did not fail.",
};

/** Beside own_note, where the run stands still until the person does something on their own machine. */
const OWN_NEEDS_STEP = "Tell the person data.own_note now: the run waits for that. Then run next.";
const ownNeedsStep = (d: RunData): string => {
  const get = modelBack(d) ?? modelMissing(d);
  return get === null ? OWN_NEEDS_STEP : OWN_NEEDS_STEP.replace(" Then run next.", () => ` This line gets the model on that computer: ${get} Then run next.`);
};
/** Beside a gain of our agent, whose figures stand in agent_gain alone, an empty headline or an empty list of rows reads as no result. So neither is sent there. */
const filled = <T extends { headline?: unknown; rows?: readonly unknown[] }>({ headline, rows, ...rest }: T) => ({ ...rest, ...(headline != null && { headline }), ...(rows?.length && { rows }) });
/** The same without the missing file's name: its publisher chose it, and an agent takes our sentences as ours. The name stands in own_run, among what is marked as not ours. */
const unnamed = (text: string, d: RunData): string => { const missing = d.own_run?.end_missing ?? d.own_run?.missing; return missing ? withoutFile(text.replaceAll(missingLine(missing), missingLine(missing, undefined, false)), missing) : text; };
/** Keep the server's order state and ownership, but do not give a disputed result to an agent. */
function reportedRun(d: RunData) {
  d = finalReading(d);
  const own = { ...oneKitWord(d) };
  if (underReview(d)) dropEnd(own);
  const data = { ...own, result: reportedResult(d), ...(awaitingSettlement(d) && { settled: false }),
    ...(d.one_job && { one_job: reportedJob(d) }), ...(d.live && { live: withSays(d, reportedLive(d)) }) };
  // Two reads that do not agree tell a person no gain, so an agent, which says this one word for word, gets none either.
  const measurement = runAccess.get(d)?.measurementReview, unconfirmed = !!measurement || hideComparison(d);
  if (unconfirmed) { delete data.agent_gain; delete data.answers_held; }
  const answers = data.answers_held && { ...data.answers_held, says: answersHeldSay(data.answers_held) };
  // The count says what became of the answers, so no grade stands beside it. And an empty one of a run in which our agent
  // worked is no statement about its accuracy, so it is left out and never sent as null.
  // Nor is its identical_on_tested ever a no: another rule, or nothing known, comes the same way. So only a yes stands, and only where the count bears it.
  const { grade, identical_on_tested: same, ...figures } = data.result ?? { grade: null }, bare = data.result !== null && (answers !== undefined || data.agent_gain !== undefined || d.agent_end !== undefined || !!d.live?.agent_work);
  const rest = data.agent_gain ? filled(figures) : figures, ungraded = { ...rest, ...(!answers && grade !== null && { grade }), ...(same === true && (!answers || (answers.rule === "identical" && answers.outside === 0)) && { identical_on_tested: true }) };
  // On the person's own GPUs it was checked there, and so its words say.
  const gain = data.agent_gain && { ...data.agent_gain, says: d.runs_on ? onOwnMachine(agentGainSays(data.agent_gain)) : agentGainSays(data.agent_gain) };
  const face = own[END_FACE], failure = face ? null : failureAdvice(d);
  const none = d.state === "no_gain" && !underReview(d) && !kitOnHold(d) && data.live?.result === "no_gain";
  // The gain stands in agent_gain. A null beside it in the kit's own row reads as none, so that member is left out there.
  if (gain && data.one_job) data.one_job = { ...data.one_job, kits: data.one_job.kits.map(({ gain_pct, ...kit }) => (gain_pct === null ? kit : { ...kit, gain_pct }) as (typeof data.one_job.kits)[number]) };
  const why = unconfirmed ? null : whyNote(data.live, !!d.agent_gain || gainUnread(d), face ? { ...endSay(d), last: null } : none || d.agent_end === "kept" ? endSay(d) : undefined);
  const goesOn = unnamed(ownSay(d, utcWords).map(line => line.trim()).join(" "), d);
  const ended = endedAs(d), ownEnd = face ? (none ? null : own.says?.fact) : ended.end_why ? [...ourEndLines(ended.end_why, ownNeverBegan(d.own_run)), ...settledEndLines(d, endedKind(d)) ?? []].join(" ") : (ended.ended_as && OWN_END[ended.ended_as]) ?? wonBeforeStop(d);
  const again = d.live?.started_again === true && d.live.phase === "waiting" && !lastStart(d) && backInLine({ state: "measuring" }, d);
  // A question of ours is what the person hears first, so no step is named beside it.
  const quiet = stillWord(d) === null && !underReview(d) ? quietNote(data.live, d.agent_events, realClock.now()) : null;
  const wait = reportedLive(d)?.wait, line = lineSays(wait, d.live?.started_again === true).join(" ");
  const time = stepTime(d), may = modelMissing(d), step = d.question ? null : ownNeeds(d) !== null ? ownNeedsStep(d) : may !== null ? `Tell the person data.own_note. This line gets the model on that computer: ${may}` : time ? stepAdvice(time) : line ? lineAdvice(line, wait?.why) : null;
  // Text and JSON lead on in the same words.
  const from = face ? onlyHere(d) : null;
  const says = d[END_FACT] ? { fact: d[END_FACT].fact, next: endWords(d)?.next ?? d[END_FACT].next } : from && own.says && { ...own.says, next: `${from} ${own.says.next}` };
  return { ...data, ...(says && { says }), ...(bare && { result: ungraded }), ...(gain && { agent_gain: gain }), ...(answers && { answers_held: answers }), ...(d.may_cancel && d.live && d.live.phase !== "waiting" && { may_cancel: false }), ...ended, ...(why || ownEnd ? { why_note: unnamed([ownEnd, why && d.runs_on ? onOwnMachine(why) : why].filter(Boolean).join(" "), d) } : again ? { why_note: backNote(d) } : {}), ...(goesOn && { own_note: goesOn }), ...(quiet && { quiet_note: quiet }), ...(timeNote(d) && { time_note: timeNote(d) }), ...(time && { step_time: time }), ...(step && { next_step: step }), ...(cancelNote(d) && { cancel_note: cancelNote(d) }), ...(stopNote(d.live) && { stop_note: d.runs_on ? onOwnMachine(stopNote(d.live)!) : stopNote(d.live)! }), ...(reportNote(d) && { report_note: reportNote(d) }), ...((measurement || disputedOffer(d)) && { review_required: true }),
    ...(failure ? { failure_note: failure.join(ownPaused(d) ? "\n" : " ") } : !face && explainFailure(d) &&
      { failure_note: "RightNow could not complete this run. " + (endTotals(d) ? FRESH_CHECK : FAILURE_REVIEW) }),
    ...(measurement && { measurement_review: measurement }),
    ...(face && d.state === "failed" && (failureAdvice(d) || explainFailure(d)) && { failure_note: own.says?.fact }),
    ...(gainUnread(d) && { gain_note: gainUnreadSay(d) }), ...(chargeNote(d) && { charge_note: chargeNote(d) }), ...(packsNow(d) && { stop_note: packingStop(d) ?? PACKS_NOW }), ...(calledBack(d) ? { kit_note: takenBackSay(d).join(" ") } : kitMaking(d) && { kit_note: d.kit_waits?.line ?? KIT_MAKING }), ...(lastLookOf(d).length > 0 && { last_look_note: lastLookOf(d)[0]! }),
    ...(hideComparison(d) && data.live?.result === "gain_confirmed" && { live: { ...data.live, result: null, ...(data.live.agent_work && { agent_work: undefined }) } }) };
}

// A final detail can contradict a measurement after a summary already reported readiness.
// Keep a named ready kit, a completed verification and an existing payment independent.
const coarseReady = (d: RunData) => d.state === "confirmed" && readyKit(d) && d.kit?.state !== "ready";
const pendingKitDetail = (d: RunData) => readyKit(d) && !runAccess.get(d)?.detailed;
// A past check can still have a current lock. Wait for the final read
// before emitting its progress event as well as the terminal line.
const deferFinalLine = (d: RunData) => brokeOff(d) || coarseReady(d) || (previouslyVerified(d) && pendingKitDetail(d));
const clearingKit = (d: RunData) => atResult(d) && !hideKitSteps(d) && (d.kit_state === "payment_pending" || d.step?.code === "kit_clearing");
function reviewResultOnly(d: RunData): boolean {
  return conflictingKitEnd(d) || offerSuppressed(d) || (!!runAccess.get(d)?.measurementReview &&
    !awaitingSettlement(d) && !unpaid(d) && !clearingKit(d) && (!readyKit(d) || coarseReady(d)));
}

function runResultOf(d: RunData, text: string, here = true, follow = false, fixed = false, untilDone = false): Result {
  if (conflictingKitEnd(d)) return reviewStatus(d);
  if (untilDone && calledBack(d)) {
    const told = reportedRun(d);
    const next = [nextStep(["run"], { name: "id", value: d.id }, { "status-only": true })];
    return { command: "run", data: { ...told, ...endTold(d, told, next, fixed), outcome: "ended", settled: true },
      text, exit: OUTCOME_EXIT.ended, next };
  }
  if (reviewResultOnly(d)) { const told = reportedRun(d); return { command: "run", data: { ...told, ...(!follow && endTold(d, told, [], fixed)) }, text, exit: "refused" }; }
  // An unpaid kit: the person pays on the run's page, and the agent waits on the run until it is done, the one wait
  // that both human.wait_command and next name. Reading an old run never starts a new sign-in.
  const last = finalReading(d), data = reportedRun(d);
  const waits = unpaid(d) || clearingKit(d) || awaitingSettlement(d) || follow, after = waits ? { next: [] } : endSteps(last), ifYes = after.ifYes;
  const next = waits ? [runUntilDone(d.id)] : [...pullNext(d, here), ...after.next];
  const human = unpaid(d) ? payFor(d) : d.question ? askPerson(d, d.question, waitAgain(d.id, true, undefined, d.question.id)) : undefined;
  const shownOrderPage = (d.step?.code === "pay_run" || d.step?.code === "start_run") && human?.link === d.run_url
    ? d.run_url : undefined;
  return { command: "run", data: { ...data, ...(!human && !follow && endTold(last, data, next, fixed, !!ifYes)) }, text, cardNote: runLengths(d)[0], ...(human ? { human } : {}),
    ...(shownOrderPage ? { shownOrderPage } : {}), ...(next.length ? { next } : {}), ...(ifYes && { ifYes }) };
}

/** What `run` answers an agent with, a read or the end of a wait. */
function inShort(run: Command["run"]): Command["run"] {
  return async (p, io) => {
    const answer = await run(p, io);
    // rightnow prepare follows a run too, and its own line with every setting then stands in next.
    return io.json && !bool(p, "all") ? runInShort(answer, { workspace: str(p, "workspace"), "workspace-id": str(p, "workspace-id") }, io.agentOrder ? 1_500 : 0) : answer;
  };
}
/** A run's answer that is too long for an agent's output leaves out the rows of the measurement, then its oldest tries that kept nothing. The result itself, money, reasons and steps stay. */
function runInShort(answer: Result, scope: Record<string, string | undefined>, room: number): Result {
  if (answer.command !== "run" || fitsAnswer(answer, room)) return answer;
  const { result, live, ...rest } = answer.data as RunData, rows = result?.rows?.length ?? 0, tries = live?.tries ?? [];
  const more = ownLine(...nextStep(["run"], { name: "id", value: rest.id }, { ...scope, all: true }).argv.slice(1));
  const { rows: _rows, ...measured } = result ?? {};
  const work = live?.agent_work, versions = work?.versions ?? [];
  const words = rest.says || rest.kit_waits || versions.some(v => v.no_kit);
  if (!rows && !tries.length && !words) return answer;
  let shownVersions = versions.length;
  const cut = (most: number): Result => {
    const shown = tries.filter((t, i) => t.kept || i >= tries.length - most), left = tries.length - shown.length;
    const omitted = versions.length - shownVersions;
    const shortened = left ? { ...live, tries: shown, tries_left_out: left } : live;
    return { ...answer, data: { ...rest, result: rows ? { ...measured, rows_left_out: rows } : result,
      live: omitted ? { ...shortened, agent_work: { ...work, versions: versions.slice(omitted), versions_left_out: omitted } } : shortened,
      ...((rows || left || omitted) && { more }) } };
  };
  let most = tries.length;
  while (most > 1 && !fitsAnswer(cut(most), room)) most--;
  while (words && shownVersions > 1 && !fitsAnswer(cut(most), room)) shownVersions--;
  return cut(most);
}

/**
 * A saved login can still have the request scope after its order ended. Plain
 * login --request would reuse it. Never suggest replacing it automatically.
 */
function expiredNext(d: RunData, fixed: boolean): Next[] {
  if (d[END_FACE]) return [];
  return endedKind(d) === "quote_ended" && !fixed && !scopedRead() ? [nextStep(["whoami"], null)] : [];
}

/** Compare only console addresses. An API workspace ID is in a different namespace. */
function sameConsoleRun(receipt: Record<string, unknown>, d: RunData, checked?: string): boolean {
  // Ignore an absent legacy field. Never repair an explicitly contradictory receipt into an invitation.
  if ((checked || unpaid(d) || needsKitDetail(d)) &&
      [receipt.run_url, receipt.pay_url].some(v => v != null && !suppliedOrderPage(v, d.id))) return false;
  const addresses = [receipt.run_url, receipt.pay_url, d.run_url]
    .map(v => suppliedOrderPage(v, d.id)?.replace(/\?tab=kit#run-kit$/, ""))
    .filter((v): v is string => v !== undefined);
  const named = addresses.filter(v => v !== runPage(d.id));
  if (new Set(named).size > 1) return false;
  // An unscoped link cannot replace a named workspace, even on the Kit tab.
  if ((unpaid(d) || needsKitDetail(d)) && named.length && addresses.length !== named.length) return false;
  if (!checked) return true;
  const page = named[0];
  if (!page) return !unpaid(d) && !needsKitDetail(d);
  const start = startUrlOf(page.slice(0, -d.id.length) + "new");
  return start !== null && startAddressHash(start) === checked;
}

/** A replay carries the current run's action and address, never an old payment link. */
function orderNow(o: OrderData, d: RunData): OrderData {
  return { ...o, waiting_on: d.waiting_on, step: d.step, link: ownerPage(d), run_url: d.run_url };
}

/**
 * An order over with no kit to come: it ended (withdrawn, declined, stopped or cancelled: state failed), it found no
 * gain, or its step ends it (its quote lapsed, no run takes it, it ended). Nothing on RightNow's side moves it any more.
 */
const overNoKit = (d: RunData): boolean => (d.state === "no_gain" || d.state === "failed" || endedStep(d) || endedKind(d) !== null) && d.kit_state !== "ready";

/**
 * A repeated submission can return an old order even after it ended. Keep its ID
 * and page visible. A new request needs a separate decision and a fresh check.
 * A fixed token cannot sign in again here. Never offer a login as an automatic next step.
 */
export function orderEnded(d: RunData, fixed: boolean): CliError {
  const way = fixed
    ? "Keep RIGHTNOW_TOKEN unchanged. For a new run, use a separate terminal without that setting."
    : "Confirm the original workspace with `rightnow whoami --json`.";
  return new CliError("insufficient_scope", `This sign-in's one run, ${d.id}, has ended with no kit to come, so this sign-in may not ask again.`, "auth",
    `No new run was requested. View the ended run at ${d.run_url} ${way} Only for a new run, have the owner authorize ` +
    "`rightnow login --new --request --json` for that workspace. Confirm the workspace again and review a fresh `rightnow check`. Never replay the old submission.",
    { data: { order_id: d.id, run_state: d.state }, ...(fixed ? {} : { next: [nextStep(["whoami"], null)] }) });
}

/**
 * An order this ask made before, handed on as it stands now (`d`, its run read): RightNow gave back the first answer
 * and the run has moved on since. The current status determines any payment or kit action.
 * with already_asked and the run's own state word (run_state).
 */
function askedBefore(d: RunData, model: string, here: boolean, stored: OrderData): Result {
  const over = settled(d) || endedStep(d);
  const person = unpaid(d);
  const next = person || !over ? [runUntilDone(d.id)] : pullNext(d, here);
  const pull = pullLine(d, here);
  // A step only the person takes comes alone, after the block (emit adds it): no second "next" line beside it.
  const tail = pull !== null ? [pull] : person || over ? [] : [`Next: ${nextLine(runWatch(d.id))}`];
  const order = orderNow(stored, d);
  return {
    command: "optimize",
    data: { ...order, already_asked: true, run_state: d.state, ...(pull !== null && next.length > 1 && { next_step: kitStep(next) }) },
    text: [`View the run at ${d.run_url}`, `${marks().done} A run for ${model} was already asked: ${d.id}. No second run was made.`, runBlock(d, false, here), ...tail].join("\n"),
    ...(person ? { human: payFor(d) } : {}),
    ...(next.length ? { next } : {}),
  };
}

/** How long a wait for the person's Start waits by default, and at most (rightnow optimize --wait, 2.6.17). */
export const START_WAIT_DEFAULT_S = 600;
export const START_WAIT_MAX_S = 3600;
/** The watch of a Start page (--until done): as long as RightNow keeps the page's press apart, so it never outlives it. */
export const START_WATCH_S = 86_400;
/** How long a payment or a refused press stays the person's own before the watch ends to have them told. */
const START_PATIENCE_MS = 600_000;
/** The longest pause between two reads of a wait for Start that RightNow could not answer: it doubles up to this, before its spread. */
const START_PAUSE_MAX_MS = 60_000;

/** Without a reference a receipt can only point back to the original page. */
type PendingStart = NonNullable<ReturnType<typeof pendingStart>>;
export type StartWaitEnd = { id: string } | { update: OwnUpdate } | { opening: PendingStart } | { stopped: true } | { timed_out: true };

/** The pause after a read that RightNow could not answer: the one it asked for, else twice the last. The next one doubles this. `way`: a page on the way answered, in a wait that RightNow answered before. */
export function startRetryDelay(e: unknown, pause: number, way = false): number {
  if (!(e instanceof CliError) || (!way && blocksRetry(e)) || !retrySafe(e.code)) throw e;
  const asked = askedS(e);
  return asked !== null ? asked * 1000 : Math.min(pause * 2, START_PAUSE_MAX_MS);
}
/** What is slept of it: every computer something else, and never less than what RightNow asked for. */
export const startRetrySleep = (e: unknown, delay: number): number => spreadMs(delay / 1000, askedS(e) !== null);

/**
 * Reads the check until it names a run, `capS` seconds at most, on `clock` (a test's stand-in, else the real one). The
 * first read is the caller's, at 0; this reads on after it, in the pauses of unnamedPause. A read RightNow did not answer (retrySafe)
 * waits the time RightNow asked (Retry-After, an hour at most: two minutes asked are two minutes, never a read at one),
 * else twice the last pause up to START_PAUSE_MAX_MS; any other refusal ends the wait as itself. The time left is read
 * again on every wake, so no read goes out at or past the limit: a 1 s wait reads only the caller's read at 0.
 */
export async function startWait(o: { capS: number; firstPauseMs?: number; clock?: WaitClock; signal?: AbortSignal; read: (signal?: AbortSignal) => Promise<CheckData & { pending?: PendingStart | null; update?: OwnUpdate }> }): Promise<StartWaitEnd> {
  return pollStart(o, c => c.pending?.waiting_for === "opening" ? { opening: c.pending } : c.open_order_id ? { id: c.open_order_id } : c.update ? { update: c.update } : null);
}

// A legacy check can only discover a possible order. A registered read can identify the exact press.
// Share timing and cancellation, never the interpretation of either response.
async function pollStart<T, R>(o: { capS: number; firstPauseMs?: number; /** How long the rounds before this one waited. */ beforeMs?: number; rest?: boolean; /** The seconds until the next read that this answer named. */ named?: (value: T) => number | undefined; clock?: WaitClock; signal?: AbortSignal; read: (signal?: AbortSignal) => Promise<T> },
  finish: (value: T) => R | null): Promise<R | { stopped: true } | { timed_out: true }> {
  const clock = o.clock ?? realClock;
  const tick = monoOf(clock);
  const began = tick(), deadline = began + o.capS * 1000;
  let pause = o.firstPauseMs ?? RUN_POLL_MS;
  let retryBase = pause || RUN_POLL_MS, heardAt = null as number | null, unnamedFrom = began - (o.beforeMs ?? 0);
  while (tick() < deadline) {
    // Timers can wake slightly early. Keep the full delay, including a server's Retry-After.
    const due = Math.min(deadline, tick() + pause);
    for (let ms = due - tick(); ms > 0 && !o.signal?.aborted; ms = due - tick()) {
      await clock.sleep(Math.ceil(ms), o.signal);
    }
    if (o.signal?.aborted) return { stopped: true };
    const left = deadline - tick();
    if (left <= 0) break;
    try {
      // /check is a read. A stalled status reply must not keep a cancelled or expired wait alive.
      const c = await within((signal) => o.read(signal), left, o.signal);
      if (c === LATE) return o.signal?.aborted ? { stopped: true } : { timed_out: true };
      const result = finish(c);
      if (result !== null) return result;
      // Successful lookups have a cadence of their own (unnamedPause), apart
      // from failure backoff. A success resets the next retry to
      // twice the usual interval. A server-supplied Retry-After still wins.
      retryBase = RUN_POLL_MS;
      const now = tick(), named = o.named?.(c);
      heardAt = now;
      if (named !== undefined) unnamedFrom = now;
      // RightNow's own rhythm comes first, for every wait there is. Without one, the watch of a page that nobody presses rests
      // longer: one look a minute, once the first ten are over.
      pause = named !== undefined ? named * 1000 : o.rest && now - began >= START_PATIENCE_MS ? START_PAUSE_MAX_MS
        : unnamedPause(now - unnamedFrom, deadline - now);
    } catch (e) {
      if (o.signal?.aborted) return { stopped: true };
      // A refusal that will not change ends the wait as itself; only a read RightNow could not answer waits on.
      retryBase = startRetryDelay(e, retryBase, heardAt !== null && inTheWay(e) && tick() - heardAt < IN_THE_WAY_MS);
      pause = startRetrySleep(e, retryBase);
    }
  }
  return { timed_out: true };
}

/** The page tells whoever pressed Start to go back to an agent that has tools alone and cannot look by itself. Its word stands last behind the reference, and the kept link of that page never has it. */
export const backToAgent = (link: string, tools: boolean): string => tools && /#(?:files=[0-9a-f]{64}&)?start_ref=[0-9a-f]{32}$/.test(link) ? link + "&back=agent" : link;
/**
 * The Start page with what the ask and the check confirmed, as its five query fields: the
 * model only on RightNow's yes that it is public with no credential (model_public), the target as the ask gave it (one
 * decimal at most, as Start takes it), and the GPU type and count only as the check named them. Never a gated or private
 * model, an amount, a code or a credential: a field the check did not confirm is left for the person to fill in.
 * `usual`: without a target, the requests at once their server usually has, as the person gave it.
 * `spot`: a run on the person's own GPUs is named by both of its words, so the page opens with their card and its total. A
 * page without them opens with a GPU that RightNow rents.
 */
export function startLink(base: string, c: Pick<CheckData, "model" | "gpu" | "count" | "model_public"> | null, target: Target | null, revision?: string, usual?: number, spot: Spot = OURS, copyOf?: string): string {
  const q = new URLSearchParams();
  if (c !== null && c.model_public === true && c.model !== null) {
    q.set("model", revision ? `https://huggingface.co/${c.model}/tree/${revision}` : c.model);
    if (resolvedRevision(revision) && copyOf && resolvedRevision(copyOf)) q.set("copy_of", copyOf);
  }
  const setup = c !== null && c.gpu !== null && c.count !== null;
  if (target !== null) {
    q.set("ms", String(target.value));
    q.set("at", String(target.at_load));
  } else if (setup || spot.runs_on === "theirs") {
    // No target, in words. The page takes a missing one as not chosen yet: it asks, and it lets the waiting agent go.
    q.set("ms", "none");
    q.set("at", usual === undefined ? "" : String(usual));
  }
  if (setup) {
    q.set("gpu", c.gpu!);
    q.set("n", String(c.count));
  }
  if (spot.runs_on === "theirs") {
    q.set("kind", spot.kind);
    q.set("runs_on", spot.runs_on);
    if (spot.between !== undefined) q.set("hours", linkHours(spot.between));
  }
  const s = q.toString();
  return s === "" ? base : `${base}?${s}`;
}

/** How often one reference is sent while no answer comes, and the longest pause between two tries. */
const REGISTER_TRIES = 3, REGISTER_PAUSE_MS = 10_000;

// A wait counts all elapsed time, including preparation and a submission.
// Only reads use the timer. An in-flight order must keep its original answer.
function startWindow(io: Io, wait: boolean, timeoutS?: number) {
  const tick = monoOf(realClock), begin = tick();
  const end = begin + Math.min(timeoutS ?? START_WAIT_DEFAULT_S, io.waitCapS ?? Infinity) * 1000;
  const left = () => end - tick();
  const waited = () => Math.round((tick() - begin) / 1000);
  async function read<T>(work: (signal?: AbortSignal) => Promise<T>): Promise<T | typeof LATE> {
    if (io.signal?.aborted) return LATE;
    if (!wait) return work(io.signal);
    const ms = left();
    return ms <= 0 ? LATE : within(work, ms, io.signal);
  }
  return { wait, left, waited, read };
}

/** The same wait as a watch: until the press or the page's end, then the run itself. Its flag is a terminal's, so it is no tool call. */
const startWatch = (wait: Next): Next =>
  ({ argv: [...wait.argv.slice(0, -1), "--until", "done", "--json"], tool: null, arguments: { ...wait.arguments, until: "done" } });

/** A check can name the price's end in its step or in the quote. The run's own end says nothing about Start. */
function priceUntil(read: CheckData, body: Record<string, unknown> | undefined | null): number {
  const step = read.step, time = step?.code === "pay_run" || step?.code === "start_run" ? step.until_utc : null;
  const valid = utcTime(obj(body?.quote_v2 ?? body?.quote).valid_until);
  return Math.min(time ? Date.parse(time) : Infinity, valid ? Date.parse(valid) : Infinity);
}

/** A matching offer here counts only for the hours the check actually named. */
function localPressBy(read: CheckData | null, spot: Spot, workspace: string | undefined, count: number, kind: string): number | null {
  if (spot.runs_on !== "theirs" || spot.between || !workspace || !read?.card_hours || otherCardHere(kind)) return null;
  const until = offerEndsHere(process.env, workspace, count);
  return until == null ? null : Math.min(until - Math.max(0, read.card_hours.longest - 1) * 3_600_000, unusedEndsHere(process.env) ?? Infinity);
}
/** This computer is lent with another listed type than the one asked about. A GPU that nobody can read decides nothing. */
function otherCardHere(kind: string): boolean {
  const list = listAtHand(undefined, true), card = list && offeredCard(process.env), is = list && card ? listedType(list, cardWords(card)) : undefined;
  return is !== undefined && is.kind !== kind && !!list?.gpus.some(g => g.kind === kind);
}
function alreadyLent(read: CheckData | null, spot: Spot, workspace: string | undefined, count: number, model: string, kind: string): boolean {
  if (spot.runs_on !== "theirs" || !read || read.lent_too_short || otherCardHere(kind)) return false;
  if (read.lent_press_by) return Date.parse(read.lent_press_by) > Date.now();
  const by = localPressBy(read, spot, workspace, count, kind);
  if (by !== null) return by > Date.now();
  if ("model_here" in read || (workspace && !read.card_hours && !spot.between && offerEndsHere(process.env, workspace, count) !== null)) return true;
  return !!(workspace && read.model_revision && ownCommand()?.modelHereFor(process.env, workspace, count, model, read.model_revision));
}

/** Say what ends first. The longest time from the check is the hours to lend, and one of them is to spare: it is there to be used before Start, which asks for the rest. */
function startLimit(page: string | null, price: number, read: CheckData | null, spot: Spot, workspace: string | undefined, count: number, kind: string): string {
  const end = page ? Date.parse(page) : Infinity;
  const limit = price < end ? `This price holds until ${whenHere(price)}.` : page ? `This page ends at ${whenHere(end)}.` : "";
  if (spot.runs_on === "theirs" && read?.lent_too_short) return [lentShortSay(read.lent_too_short, count), limit].filter(Boolean).join(" ");
  if (spot.runs_on === "theirs" && read?.lent_press_by && Date.parse(read.lent_press_by) > Date.now())
    return [lentPressSay(read.lent_press_by), limit].filter(Boolean).join("\n");
  const last = localPressBy(read, spot, workspace, count, kind);
  if (last !== null) {
    if (last <= Date.now()) return ["This computer is no longer lent for enough hours.", limit].filter(Boolean).join(" ");
    if (last <= Math.min(end, price)) return `On this computer, start by ${whenHere(last)} to leave enough hours. Fetching the model and pauses take extra time.`;
  }
  return limit;
}

/**
 * The order ask while RightNow's Start is open (2.6.17, POST /optimizations answered start_open: nothing was stored).
 * The run starts on the workspace's Start page, so the person gets that page filled in with what the check confirmed
 * (startLink), in one human block (start_run), and the agent gets the same ask with --wait as its one next step. A
 * matching open run could belong to another request. When Check offers a session-bound return,
 * register the complete public ask once and read only that attempt. Otherwise poll the check
 * until an open run needs the person's confirmation, the time runs out
 * (exit 7) or Ctrl-C stops the wait (exit 130). A registered wait can report a still-pending
 * attempt at its default limit. Offer only that lookup, never another registration or order.
 * A read RightNow does not answer (the network, a busy RightNow: retrySafe) waits on, for the time RightNow asked (up to an hour) or twice the last pause up
 * to a minute (startWait); any other refusal (signed out, forbidden, closed) will not change, so it ends the wait as that
 * error. Before the wait the person's step goes out once: as text at a terminal, as the run_waits_on_person event
 * (action start_run) to an agent. Without an address RightNow named, the refusal stands as it came.
 */
async function startHandoff(o: {
  session: Session; io: Io; spot: Spot; model: string; body: Record<string, unknown>; ask: ReturnType<typeof oneJobAsk>;
  sameSignIn: () => void; attempt?: string; startOnly?: boolean; resumeRead?: Next;
  /** The same read, told that the open payment was shown already: it goes on until the run starts. */
  resumePaid?: Next; paymentShown?: boolean;
  /** What the check showed its person, from that very command. Without it a registration has its two members and no more. */
  prepared?: Shown | null;
  /** --until done: an agent's background task. It lasts as long as the page, and ends early only for what its person has to hear. */
  watch?: boolean;
  again: OrderFlags; refusal: CliError | null; window: ReturnType<typeof startWindow>;
  workspaceId: string | undefined; addressHash: string | undefined;
  /** The GPU that this very command read here. */
  here?: Gpu | undefined;
  checkedHere?: boolean;
}): Promise<Result> {
  o.io.order = o.startOnly ? "registering" : "checking";
  const { read, wait, left, waited } = o.window;
  // A generated wait just checked its identity in orderAsk. Each subsequent
  // poll and the first read after a submission send the model again.
  let checked = o.refusal === null;
  const check = async (signal?: AbortSignal) => {
    try {
      if (!checked) await modelWorkspace(o.session, o.again.workspace ?? null, o.workspaceId, signal, o.sameSignIn);
      checked = false;
  const recorded = namesRecord({ has: name => (o.again as Readonly<Record<string, unknown>>)[name] !== undefined });
      const look = async (body: Record<string, unknown>) => {
        const r = await checkAt(o.session, o.spot, body, o.sameSignIn, signal, undefined, undefined, recorded);
        o.model = checkedName(o.model, r.body?.model, o.body, o.again);
        return { r, said: checkDecision(r.body ?? {}, o.model, o.ask, true, o.again.revision, PLACE_LIST.get(o.session)?.lendOne, recorded) };
      };
      // As in the check: the record goes along only where this very order heard before that it may. Else no page and no registration has it.
      const waits = RECORD.waits(o.body), first = await look(waits ? RECORD.none(o.body) : o.body);
      const { r, said } = waits && !first.r.update && !first.said.offer && RECORD.goes(o.body, first.r.body ?? {}, !first.said.noRun && !first.said.startBlocked, o.again) ? await look(o.body) : first;
      const { read, noRun, notYet, notYetWord, startBlocked, packedOf, offer, older } = said;
      Object.assign(read, acceptedCopy(r.body ?? {}, o.body));
      const commit = o.spot.runs_on === "theirs" && said.matches && lendRevision(r.body ?? {}, PLACE_LIST.get(o.session));
      if (commit) read.model_revision = commit;
      // Only a full Check can offer registration. The preceding refusal is never a capability.
      const pending = !read.open_order_id && !noRun && !startBlocked ? pendingReview(r, read, o, o.spot) : null;
      const most = atMostCents(readQuote(r.body?.quote_v2 ?? r.body?.quote), runPrice(r.body ?? {}));
      const terms = o.io.agentOrder && pageTerms(r.body ?? {}, most, said.candidates);
      const no = !read.open_order_id && (noRun || startBlocked) ? readNo(r.body ?? {}) : null;
      // A later press can be the first time a recording is requested. Only this check can allow one.
      const record = (reason: No) => RECORD.missing(o.body, r.body, reason, recordWith(o.again));
      return { ...read, no, record, update: r.update, noRun, notYet, notYetWord, startBlocked, packedOf, offer, older, pending, most, terms, priceUntil: priceUntil(read, r.body), sizes: sizesHeard(o.body.sizes, r.body, o.spot), canReturn: r.status === 200 && r.body?.start_return === true, kit: kitPayment(r.body), saidHere: ownCardSaid(r.body?.own_card, o.here), payer_waits: payerWaitsSay(r.body), fixed: fixedPart(r.body?.fixed_share, r.body?.no_fixed_part) };
    } catch (error) {
      if (error instanceof CliError && explained(error.data)) throw error;
      if (error instanceof CliError && error.code === "order_invalid" && !gpuUnread(error) && o.body.sizes) throw checkedError(sizesUnread(o.body.sizes as Size[]), checkedOf(error.data));
      if (error instanceof CliError && error.code === "target_not_taken") throw Object.assign(checkedError(withoutTarget(RECORD.folder(o.body) ?? o.model, o.again, o.io), checkedOf(error.data)), { startRead: true });
      // The first status read can fail in the original command, before there is a generated wait.
      if (error instanceof CliError) throw Object.assign(error, { startRead: true });
      throw error;
    }
  };
  const named = startUrlOf(o.refusal?.data?.start_url);
  const changedAddress = () => new CliError("other_workspace", "The Start page does not match this workspace.",
    "auth", "Check the signed-in workspace before continuing.");
  if (o.addressHash && named && startAddressHash(named) !== o.addressHash) throw changedAddress();
  let firstPauseMs = RUN_POLL_MS;
  // A registered wait is only a lookup. Never resend the ask, even to /check.
  const initial = o.attempt ? null : await read(check).catch((e) => {
    // Nobody has a page yet and nothing was stored: the target goes first, so no page opens with it.
    if (e instanceof CliError && explained(e.data)) throw e;
    if (o.refusal && e instanceof CliError && e.code === "target_not_taken") throw checkedError(withoutTarget(RECORD.folder(o.body) ?? o.model, o.again, o.io), checkedOf(e.data));
    if (o.startOnly) throw e;
    firstPauseMs = startRetrySleep(e, startRetryDelay(e, RUN_POLL_MS));
    return null;
  });
  const first = initial === LATE ? null : initial;
  async function faceAtStart(why: No, press?: EndedWhy): Promise<Result> {
    const record = needsRecord(why) ? await first?.record(why) : undefined, no = record?.ends ?? why;
    const { next, next_step, ifYes } = noAction(no, { record, check: own =>
      nextStep(["check"], { name: "model", value: RECORD.folder(o.body) ?? o.model },
        { ...o.again, ...(own && !o.again.personal && { own: true }), "dry-run": true }) });
    return { command: "optimize", exit: "refused", ...(next && { next }), ...(ifYes && { ifYes }),
      data: { asked: false, start_open: false, ...noData(no), ...(first?.checked && { checked: first.checked }),
        ...(press && { ended_why: press, waited_s: waited(), start_state: "ended", last_press: "refused" }),
        next_step: press ? `${next_step} ${PAYMENT_PAGE}` : next_step },
      text: [noSays(no), ...(press ? [PAYMENT_PAGE] : []), ...(ifYes ? [shellLine(ifYes, o.io)] : []), ...(next ?? []).map(n => `Next: ${shellLine(n, o.io)}`)].join("\n") };
  }
  const base = first?.start_url ?? named;
  if (first?.because) first.because = withPage(first.because, base ? startLink(base, first, o.ask.target, o.again.revision, undefined, o.spot, o.again["converted-copy-of"]) : NEW_RUN_PAGE);
  // These validated addresses identify a console workspace. The saved sign-in has an API workspace id,
  // in a different namespace. Its --workspace pin was checked separately against the slug from /me.
  const checkWorkspace = (c: CheckData | null) => {
    const address = c?.start_url;
    if (address && ((o.addressHash && startAddressHash(address) !== o.addressHash) ||
        (named && named !== address) || (base && base !== address))) {
      throw changedAddress();
    }
  };
  checkWorkspace(first);
  const review = linkReview(o, first, o.spot);
  const revision = o.again.revision;
  const openAlready = (pending: PendingStart): Result => ({ command: "optimize", exit: "refused",
    data: { asked: false, start_pending: pending, review_required: true, ...requestedCommit(revision), next_step: openStartStep(pending) },
    ...(pending.waiting_for === "opening" && { next: [nextStep(["runs"], null, { workspace: o.again.workspace, "workspace-id": o.again["workspace-id"] })] }),
    text: [orderWorkspace(o.again), requestLine(revision), pendingReviewText(pending)].filter(Boolean).join("\n") });
  function unconfirmed(stopped: boolean, unlinked = false, registered = !!o.attempt): Result {
    const elapsed = waited();
    const workspace = o.again.workspace;
    // A registered press has exactly one source of identity. Do not widen it to a workspace search.
    // So no read goes along as a next step. The words say how a person finds the run.
    const lookup = !registered && o.workspaceId ? nextStep(["runs"], null, { workspace, "workspace-id": o.workspaceId }) : null;
    const lost = lostStart({ workspace, "workspace-id": o.workspaceId });
    const text = [
      `${marks().going} ${stopped ? "Stopped waiting" : "Wait ended"} after ${span(elapsed)}. No run ID was confirmed.`,
      ...(unlinked ? ["An open run was found. Its ID could not be linked to this Start."] : []),
      ...(lookup ? ["A run may have started. Do not submit again.", "Check this workspace for the run ID, by the model, the GPUs and the hour. Confirm it before continuing.", shellLine(lookup, o.io)] : [lost.person]),
    ].join("\n");
    return {
      command: "optimize", text, exit: stopped ? "stopped" : "network",
      data: { asked: false, start_open: true, waited_s: elapsed, started: null,
        ...(registered ? { start_unconfirmed: true } : { model: o.model, start_review: review }),
        ...(unlinked || registered ? { review_required: true } : {}),
        ...(stopped ? { stopped: true, start_unconfirmed: true } : {}), ...(lookup ? { lookup_requires_permission: true } : { next_step: lost.hint }) },
      ...(lookup ? { next: [lookup] } : {}),
    };
  }
  // An interrupted submission can receive start_open just as the user leaves.
  // A new browser action would invite a second attempt.
  if (o.io.signal?.aborted) return o.startOnly ? stoppedBeforeStart() : unconfirmed(true);
  if (o.attempt) return waitForPress(o.attempt, o.addressHash!);
  if (first?.pending?.waiting_for === "opening") return openAlready(first.pending);
  if (first?.update) return updateAtStart(first.update);
  if (first?.no && (o.refusal || o.startOnly)) return faceAtStart(first.no);
  if (!o.refusal && !o.startOnly) {
    // A transient first failure carries no address to compare. Continue the same read-only
    // wait after its retry delay. A delivered reply without an address cannot be used.
    if (first && !first.start_url) return unconfirmed(o.io.signal?.aborted === true);
    if (first?.open_order_id) return unconfirmed(o.io.signal?.aborted === true, true);
    return waitForOpen();
  }
  if (first?.open_order_id) {
    // A check only identifies a model's open run. It never proves which request created it.
    const open = first.open_order_id;
    return { command: "optimize", exit: "refused",
      data: { asked: false, started: null, open_order_id: open, review_required: true, start_review: review },
      text: "Open run " + open + ". Confirm the run ID in the original workspace. Do not submit again." };
  }
  // This is the first invitation, before any browser step or progress event. A later refusal overrides
  // the earlier start_open address. A generated wait and any pre-existing run were handled above.
  const refusedStart = (e: CliError) => checkedError(e, first?.checked);
  if (first?.why_exact === TOO_LARGE) throw refusedStart(sizesTooLarge(o.body.sizes));
  if (first?.offer && !RECORD.folder(o.body)) return offerCopy("optimize", first.offer, o.model, o.body, o.again, o.io,
    { asked: false });
  if (first?.older && o.again["converted-copy-of"] && !first.packedOf && !RECORD.folder(o.body)) return copyGone("optimize", o.model, o.again, o.io, { asked: false, why: "weights_pickle_only" });
  if (first?.noRun) {
    const hint = "Do not submit again. Review the settings before checking a change.";
    // What is wrong with the model's own files is said in the Start page's words, and where RightNow names the original, that is the step.
    const cause = fileCause(first, first.notYetWord);
    if (cause) {
      const original = first.packedOf && originalOf(first.packedOf, cause, o, "error.data");
      throw refusedStart(Object.assign(new CliError(first.notYet ? "not_yet" : "engine_cannot_run", `${asNamed(exactFact(cause), o.again.revision)} No order was placed.`, "refused",
        original ? original.next_step : `Do not submit again. ${exactStep(cause)}${cause === "weights_pickle_only" && first.takes_converted_copy ? " " + MAKE_COPY : ""}`,
        { data: { ...(first.notYetWord && first.notYetWord !== "unknown" && { not_yet: first.notYetWord }), ...(first.takes_converted_copy && { takes_converted_copy: true }), ...(fileReason(first.notYetWord, first.why) && { why: first.why }), ...(first.why_exact && { why_exact: first.why_exact }), ...original?.data },
          ...(original?.step && { next: [original.step], ifYes: original.step }) }), original && { person: original.text }));
    }
    const because = hasNo(first.checked) && (!first.notYetWord || first.notYetWord === "unknown") ? first.because : null;
    if (first.notYet) {
      const reason = first.notYetWord;
      // Only the matching Check can supply a file detail. A direct refusal cannot.
      const detail = fileReason(reason, first.why) ? { why: first.why } : {};
      throw refusedStart(new CliError("not_yet", because?.says ?? asNamed(notYetSay(reason, first.why), o.again.revision), "refused", hint,
        reason && reason !== "unknown" ? { data: { not_yet: reason, ...detail } } : {}));
    }
    const why = first.why;
    const reason = why && why !== "unknown" ? " because " + cannotRunWords(why, o.body.engine)
      : first.reach === "cannot_run" && first.declined_reason === "model_unreadable" ? " because " + asNamed(UNREAD_MODEL, o.again.revision) : "";
    throw refusedStart(new CliError("engine_cannot_run", because?.says ?? "The latest check ruled out this run" + reason + ".", "refused", hint));
  }
  // Somebody else pays for this workspace: the page is prepared for that person, and nobody waits here for the press.
  const payers = !!o.startOnly && first?.start_stop === "payer_only" && !first.start_stop_why && !!first.start_url;
  if (first?.startBlocked && !payers) {
    if (stopOf(first)) throw refusedStart(startStopError(stopOf(first)!));
    throw refusedStart(new CliError("request_closed", hasNo(first.checked) && first.because ? first.because.says : first.start_open === false ? START_CLOSED : "The latest check could not confirm Start.", "refused",
      "Do not submit again. If you already started a run, confirm its ID in the original workspace."));
  }
  if (first?.pending && (first.pending.waiting_for || first.earlier?.state === "payment_open")) return openAlready(first.pending);
  function cannotLink(): Result {
    return { command: "optimize", exit: "refused",
      data: { asked: false, review_required: true, ...requestedCommit(revision) },
      text: (revision ? REVISION_REVIEW : "This Start could not be linked to the checked settings.") +
        " No order was submitted. Do not submit again." };
  }
  if (!base) {
    if (o.refusal) throw o.refusal;
    return cannotLink();
  }
  // The rule for the answers that takes the load, as the check says it. An order sent without a check meets its own refusal of it here.
  const noText = !!first && writesNoText(first), usualAt = noText && o.spot?.runs_on === "theirs" ? undefined : o.again["usual-load"];
  const wish = o.again.answers as AnswerRule | undefined, asked = askedLoad(o.ask.target, o.body.focus as Goal[] | undefined, usualAt, first?.answers_with, noText);
  let rules = first?.answers ?? null;
  if (rules) {
    const read1 = rulesByLoad(rules, asked, wish) && (!wish || o.refusal) ? await read(signal => listOnce(o.session, o.sameSignIn, signal).then(list => list && offerOf(list))) : null;
    if (o.io.signal?.aborted) return o.startOnly ? stoppedBeforeStart() : unconfirmed(true);
    const offer = read1 === LATE ? null : read1, clash = wish ? answersStop(rules, offer, asked, wish) : null;
    if (clash) throw refusedStart(rulesClash(clash, nextStep(["check"], { name: "model", value: RECORD.folder(o.body) ?? o.model }, { ...o.again, answers: clash.stands }), o.io));
    rules = answersAt(rules, offer, asked, wish);
  }
  // Where RightNow says nothing of the rules, the page hears what the person said, and answers it there.
  const rule = rules ? answersFor(rules, wish) : wish;
  // After a check the question said it already. An order that was sent without one says it here.
  let notice = [linkNotice(review), !o.startOnly && rules && rule && (rules.why || !wish && rule !== rules.stands) ? `Answers: ${answersName(rule)}.${rules.why ? ` ${rules.why}` : ""}` : ""].filter(Boolean).join(" ");
  // Do not put a different model or a combination of type and count that was never requested into the Start link.
  const selected = first && { ...first, ...(review.different.includes("model") ? { model: null } : {}),
    ...(review.different.includes("hardware") ? { gpu: null, count: null } : {}) };
  const samePage = o.startOnly ? !!o.addressHash && !!first?.start_url : named && first?.start_url === named;
  const askHash = first && (payers || first.canReturn && first.start_open === true) && samePage && o.workspaceId &&
      (first.reach === "quote_at_once" || first.reach === "quote_by_hand") &&
      !review.different.length && review.unconfirmed.every(field => field === "baseline") ? startAskDigest(o, selected, o.spot) : undefined;
  const address = wishedLink(withAnswers(startLink(base, selected, o.ask.target, revision, usualAt, o.spot, o.again["converted-copy-of"]), rule), o.body);
  let attempt: string | undefined, other: OpenPage | undefined, pageEnds: string | null = null;
  if (first?.pending) {
    // A page for this model and these GPUs is open. One with other settings may be prepared beside it, only where the one
    // that RightNow means is known here, and it says now of each one that nobody pressed it. With the same settings the person gets that very page back.
    const waiting: (OpenPage & { until: string })[] = [];
    for (const known of openPages(o.session, o.workspaceId, askHash, first.pending.expires_utc)) {
      const said = await read(signal => authed<unknown>(o.session, { method: "GET", path: "/starts/" + startRef(known.attempt), signal, retry: false, pass: [404] }, o.sameSignIn)
        .then(readRegisteredStart, e => { if (e instanceof CliError && e.exit !== "auth") return null; throw e; }));
      if (o.io.signal?.aborted) return stoppedBeforeStart();
      o.sameSignIn();
      // An older one that somebody pressed: no run is open any more, or this check had named it. It is used up.
      if (said && said !== LATE && said.state === "started" && known.until_ms !== Date.parse(String(first.pending.expires_utc))) continue;
      if (!said || said === LATE || (said.state !== "pending" && said.state !== "ended")) return openAlready(first.pending);
      if (said.state === "ended" && said.update) return updateAtStart(said.update, { ended_why: said.why!, waited_s: waited() });
      if (said.state === "ended" && said.no) return faceAtStart(said.no, said.why);
      if (said.state === "pending" && said.paying) return openAlready({ state: "pending", expires_utc: first.pending.expires_utc, waiting_for: "payment" });
      if (said.state === "pending" && said.opening) return openAlready({ state: "pending", expires_utc: said.until, ...said.opening });
      if (said.state === "pending") waiting.push({ ...known, until: said.until });
    }
    if (!waiting.length) return openAlready(first.pending);
    const same = waiting.find(known => addressOf(known.link) === address);
    attempt = same?.attempt;
    pageEnds = same?.until ?? null;
    if (!attempt) other = waiting.at(-1);
  }
  if (o.io.agentOrder && (!askHash || !first?.terms || o.io.agentOrder.terms !== first.terms)) {
    return { command: "optimize", exit: "refused", data: { review_required: true,
      next_step: "The latest check could not confirm the same Start page, fit and amount. Review the settings in the original workspace. Do not submit again." } };
  }
  const lastNow = async (): Promise<KitLastStart | undefined> => o.spot.runs_on !== "theirs" ? undefined
    : lastStartOf(PLACE_LIST.get(o.session) ?? await listOnce(o.session, o.sameSignIn, o.io.signal), o.spot, o.ask.candidates[0]!.gpu_kind, o.here, first?.saidHere);
  // The page asks by the type alone, so it goes on with what the check said of this very GPU. Another word of the list since then is a changed term.
  const heard = o.io.agentOrder?.last, now = heard && await lastNow();
  if (heard && now && now !== heard.listed && now !== heard.told) {
    o.io.agentOrder!.last = undefined;
    return { command: "optimize", exit: "refused", data: { review_required: true,
      next_step: `Where the finished kit starts for the last time has changed since the check. ${lastStartWords(now).says} No Start page was made. Tell the person this, then prepare the run again.` } };
  }
  if (askHash && !attempt) {
    o.io.order = "registering";
    const candidate = o.io.agentOrder?.attempt?.(askHash) ?? newStartAttempt();
    const ref = startRef(candidate);
    // A reference is optional on older servers. Never issue a second reference or a second order.
    // The same reference sent again is the same page there. While none of the tries is answered there is no association
    // to trust, even if the browser later starts a run.
    const plain = { ref, ask_sha256: askHash };
    const register = async (body: object) => {
      for (let i = 1; ; i++) {
        let lost: CliError | null = null;
        const got = await read(async signal => {
          try {
            return RECORD.refused(o.body, await authed<unknown>(o.session, {
              method: "POST", path: "/starts", body,
              retry: false, signal, pass: [...(body === plain ? [] : [400, 413]), 404, 405, 409, ...RECORD.starts(o.body), 501],
            }, o.sameSignIn));
          } catch (e) {
            if (e instanceof CliError && e.exit === "network") { lost = e; return null; }
            if (e instanceof CliError) throw Object.assign(e, { startRead: true });
            throw e;
          }
        });
        const why = lost as CliError | null;
        if (got !== null || why === null || i === REGISTER_TRIES || o.io.signal?.aborted || blocksRetry(why) || !retrySafe(why.code)) return got;
        const pause = pauseAfter(why, i * 1_000);
        // The person waits for the link. A page without a way back now is better than one in minutes.
        if (pause > REGISTER_PAUSE_MS || (wait && left() <= pause)) return got;
        await realClock.sleep(pause, o.io.signal);
        if (o.io.signal?.aborted) return got;
        o.sameSignIn();
      }
    };
    const whole = o.prepared ? withPrepared(plain, preparedBody(o.prepared, { usual_load: usualAt ?? null, target: cardFacts({ target: o.ask.target }).target,
      goals: (o.body.focus ?? []) as Goal[], sizes: (o.body.sizes ?? []) as Size[] })) : plain;
    let ack = await register(whole);
    const release = (reply: typeof ack) => reply && reply !== LATE && updateRefusal(reply.body, o.spot.runs_on === "theirs");
    const update = release(ack);
    if (update) return updateAtStart(update);
    const no = ack && ack !== LATE && [400, 409, 410, 422].includes(ack.status) && refusalFace(ack.body);
    if (no) return faceAtStart(no);
    // A page that does not take the finished order still takes its reference: the same one, once more, as it always went.
    // Only a refusal that arrived says so, never a lost answer.
    if (whole !== plain && ack && ack !== LATE && (ack.status === 400 || ack.status === 413) && !o.io.signal?.aborted) {
      o.sameSignIn();
      ack = await register(plain);
      const paused = release(ack);
      if (paused) return updateAtStart(paused);
      const refused = ack && ack !== LATE && [400, 409, 410, 422].includes(ack.status) && refusalFace(ack.body);
      if (refused) return faceAtStart(refused);
    }
    if (o.io.signal?.aborted) return stoppedBeforeStart();
    if (ack === LATE) return unconfirmed(false);
    o.sameSignIn();
    if (ack && registeredStart(ack, ref)) {
      attempt = candidate;
      pageEnds = utcTime(obj(ack.body).expires_utc);
      await keepPage(o.session, { workspace: o.workspaceId!, ask: askHash, attempt, link: registeredPage(address, ref), until_ms: Date.parse(String(obj(ack.body).expires_utc)) });
    }
  }
  if (o.io.agentOrder && !attempt) return { command: "optimize", exit: "refused",
    data: { review_required: true, start_unconfirmed: true, next_step: "The Start page was not confirmed. Check the original workspace. Do not submit again." } };
  // No fallback on a changed Check or a chosen revision. If only registration
  // failed, the freshly checked public page remains usable for manual review.
  if (o.startOnly && !attempt && (!askHash || revision)) return cannotLink();
  const page = attempt ? registeredPage(address, startRef(attempt)) : address;
  const matched = !review.different.length ? first : null;
  // Where the check could not name the place, its step was for the GPUs that RightNow rents.
  const priced = o.spot.runs_on === "ours" || PLACE_LIST.get(o.session)?.checkRunsOn === true;
  const limit = startLimit(pageEnds, priced ? matched?.priceUntil ?? Infinity : Infinity, matched, o.spot, o.workspaceId, o.ask.candidates[0]!.gpu_count, o.ask.candidates[0]!.gpu_kind);
  if (o.io.agentOrder && pageEnds) o.io.agentOrder.pageUntil = Math.min(Date.parse(pageEnds), priced ? matched?.priceUntil ?? Infinity : Infinity);
  o.io.order = "checking";
  const last = heard?.told ?? await lastNow(), lastSaid = last && { last_start: last };
  if (payers) {
    const find = o.workspaceId ? nextStep(["runs"], null, { workspace: o.again.workspace, "workspace-id": o.workspaceId }) : null, say = payerReadySay(page, first?.payer_waits, last);
    return { command: "optimize", data: { asked: false, start_open: false, start_stop: "payer_only", start_url: page, model: o.model, ...(first?.converted_copy && { converted_copy: first.converted_copy }), ...lastSaid, start_review: review, ...requestedCommit(revision), next_step: PAYER_READY_STEP },
      text: [`${marks().going} No order was created. The page is prepared for the person who pays.`, linkNotice(review), orderWorkspace(o.again), requestLine(revision), limit].filter(Boolean).join("\n"),
      human: { action: "start_run", link: page, say: [say, limit].filter(Boolean).join("\n"), wait_command: "" }, ...(find && { next: [find] }) };
  }
  const link = backToAgent(page, o.io.entry === "mcp");
  const beside = attempt && other ? otherPage(other, link) : null;
  if (beside) notice = [notice, beside.says].filter(Boolean).join(" ");
  // The person hears the price beside the link. A check of other settings than the asked ones gives no figure for them.
  const price = { ...(first && first.most !== null && !review.different.length ? { at_most_cents: first.most } : {}), ...(first?.sizes && { sizes: first.sizes }) };
  // On their own GPUs the page asks which computer it is, so that one is lent before anybody presses.
  const folder = RECORD.folder(o.body), lent = o.ask.candidates[0]!, already = !folder && alreadyLent(matched, o.spot, o.workspaceId, lent.gpu_count, o.model, lent.gpu_kind);
  const connect = o.spot.runs_on === "theirs" && !already ? folder ? folderLine(o.spot, o.model) : lendLine(o.spot, undefined, o.model, revision ?? first?.model_revision) : null;
  const get = folder ? null : getThere(o.spot, o.model, revision ?? matched?.model_revision), theirs = !!folder || get !== null;
  const agentLends = !!(connect && !folder && matched && o.checkedHere && o.io.entry === "shell" && o.io.json && !o.io.agentOrder &&
    await gpusNamed().then(({ gpu }) => {
      if (!gpu || gpu.mixed || gpu.count < lent.gpu_count) return false;
      const list = PLACE_LIST.get(o.session) ?? listAtHand(), found = gpuHere(list, gpu);
      return found.kind === lent.gpu_kind && !found.unlisted && (!list || !onNoList(list, found, gpu));
    }).catch(() => false));
  const countAdvice = connect ? lendFewer(lent.gpu_count, typeStarts(PLACE_LIST.get(o.session), lent.gpu_kind), PLACE_LIST.get(o.session)?.lendOne === true) : "";
  // The person reads the fact alone. The line with the numbers is their agent's.
  const local = agentLends && connect ? { line: connect, fewer: countAdvice } : undefined;
  const fewer = connect ? [...(folder ? [FOLDER_HERE, TEST_DATA] : []), ...lentNeeds(), local ? countAdvice.split(/(?<=\.) /).filter(said => !/--|rightnow /.test(said)).join(" ") : countAdvice].filter(Boolean).join(" ") : "";
  if (o.startOnly && !attempt) {
    // The press on such a page is known to the page alone. What finds it is a list that only reads.
    const find = theirs && o.workspaceId ? nextStep(["runs"], null, { workspace: o.again.workspace, "workspace-id": o.workspaceId }) : null;
    return { command: "optimize",
      data: { asked: false, start_open: true, start_url: link, ...(first?.converted_copy && { converted_copy: first.converted_copy }), ...price, ...lastSaid, start_review: review, review_required: true, ...(theirs && { next_step: FIND_PRESS }), about_start: aboutStart(false, get, connect !== null, limit, already, theirs, local) },
      text: [orderWorkspace(o.again), "No order placed. Review At most and the terms.", ...(limit ? [fitHint(limit, 80)] : []), ...(theirs ? [FIND_PRESS, ...(find ? [shellLine(find, o.io)] : [])] : [NO_RETURN])].join("\n"),
      human: { action: "start_run", link, say: RECORD.first(o.body, startPageSay(link, false, undefined, first?.kit, limit, connect, get, fewer, false, first?.fixed, undefined, last, agentLends)), wait_command: "" }, ...(find && { next: [find] }) };
  }
  // MCP progress contains no address. Return the invitation before polling, even if the first
  // tool call asked to wait. Only the generated continuation can wait for this press.
  const needsInvitation = !!attempt && o.io.entry === "mcp";
  const waitLine = wait && !needsInvitation ? null : continueOrder(o.session, o.model, ...(attempt ? startPageAsk(o.body, o.again) : [o.body, o.again] as const), true, base, attempt);
  const human: Human = { action: "start_run", link, say: RECORD.first(o.body, startPageSay(link, !!attempt, revision, first?.kit, [notice, limit].filter(Boolean).join(" "), connect, get, fewer, !!attempt && o.io.entry === "mcp" && !o.io.agentOrder, first?.fixed, o.io.agentOrder?.machineCode, last, agentLends)), ...(waitLine ? waitFor(waitLine) : { wait_command: "" }) };
  const data = { asked: false, start_open: true, start_url: link, model: o.model, ...(first?.converted_copy && { converted_copy: first.converted_copy }), ...price, ...lastSaid, ...(beside && { open_page: beside }), start_review: review, ...requestedCommit(revision), about_start: aboutStart(!!attempt, get, connect !== null, limit, already, theirs, local) };
  const m = marks();
  const head = waitLine?.tool === "rightnow_optimize"
    ? [m.going + " " + orderWorkspace(o.again) + " · No order", linkNotice(review, true), limit && fitHint(limit, 80)].filter(Boolean).join("\n")
    : [m.going + " No order was created here. Review At most and the terms.", notice, orderWorkspace(o.again), limit && fitHint(limit, 80)].filter(Boolean).join("\n");
  if (waitLine) {
    const text = o.workspaceId ? head : head + "\nCheck the workspace ID and slug first, with permission. Stop if either is missing. Do not submit again.";
    // An agent with a shell gets the watch, and keeps the short wait for a host that has no background tasks (output.ts showFirst).
    const watches = !!attempt && o.io.json && o.io.entry !== "mcp";
    return { command: "optimize", data, text, human, next: [watches ? startWatch(waitLine) : waitLine] };
  }
  // The person's step comes before the wait, which can take minutes: at a terminal as text, to an agent as the one
  // structured event a run waiting on a person sends (on stderr under --json, a progress note over MCP), never a
  // second document on stdout.
  if (initial !== LATE && !o.io.signal?.aborted && left() > 0) {
    if (!o.io.json) o.io.err([head, ...humanLines(human, false, undefined, { width: terminalWidth(o.io.tty?.errColumns) }), `${m.going} Waiting for Start. Ctrl-C stops waiting, never a run.`].join("\n"));
    event(o.io, { event: "run_waits_on_person", action: "start_run", link, before_start: [addLastStart(beforeStart(o.spot.runs_on === "theirs"), last), limit].filter(Boolean).join(" "), ...lastSaid });
  }
  return attempt ? waitForPress(attempt, startAddressHash(base)) : waitForOpen();

  async function waitForPress(attempt: string, checkedAddress: string): Promise<Result> {
    const ref = startRef(attempt);
    let checkedNow = !!o.attempt;
    let pending: Answer<unknown> | undefined;
    let lastDeclined = false, sawDecline = false, refusedNow = false, lastLost = false, paying = false as boolean;
    let why = undefined as EndedWhy | undefined, works = undefined as string | undefined;
    // What the last answer said of the page. The watch ends for good on an answer that no longer knows it.
    let seen: { until: string; paying: boolean; refused: boolean; unpaid?: boolean; opening?: Opening } | undefined;
    const tick = monoOf(realClock);
    let step: "" | "paying" | "refused" = "", since = 0, first = true, known = false;
    /** Leave the person time on the page. A resumed watch can begin with an already reported refusal. */
    const patient = (): boolean => !!o.watch && (known || tick() - since < START_PATIENCE_MS);
    // This wait only reads, for up to a day, and its sign-in renews itself every hour: that makes a new object of the same
    // sign-in. What has to stay is the address and the workspace that was confirmed. Before each look /me confirms it again.
    const api = o.session.creds.api, sameWorkspace = (): void => {
      if (!o.session.fixed && (o.session.creds.api !== api || checkedWorkspaceId(o.session.creds.workspace.id) !== o.workspaceId)) throw new CliError("workspace_unverified",
        "The sign-in changed after the workspace check. The command stopped.", "auth", ERRORS.workspace_unverified.next);
    };
    const poll = async (signal?: AbortSignal) => {
      // A failed or incomplete lookup must not turn an earlier refusal into a final answer.
      lastDeclined = false;
      try {
        // A generated wait just confirmed its workspace in orderAsk. Check again after every pause.
        if (!checkedNow) await modelWorkspace(o.session, o.again.workspace ?? null, o.workspaceId, signal, sameWorkspace);
        checkedNow = false;
        const reply = await authed<unknown>(o.session, {
          method: "GET", path: "/starts/" + ref, signal, retry: false, pass: [404],
        }, sameWorkspace);
        const value = readRegisteredStart(reply);
        pending = value.state === "pending" ? reply : undefined;
        const open = value.state === "pending" && value.paying === true;
        const opening = value.state === "pending" ? value.opening : undefined;
        if (opening && opening.tries_until_utc !== seen?.opening?.tries_until_utc) {
          event(o.io, { event: "start_pressed", ...opening });
          if (!o.io.json) o.io.err(openingSay(opening.tries_until_utc));
        }
        if (open && !paying && !o.paymentShown) event(o.io, { event: "start_pressed", waiting_for: "payment" });
        if (open && !paying && !o.io.json) o.io.err("Start was pressed. Waiting for its card payment. The run starts by itself once it is paid.");
        // Once in this command. The page counts one opening, so after it nobody asks for the link again.
        const opens = value.state === "pending" && value.opened !== undefined;
        if (opens && !o.io.pageOpened && !open && !opening) {
          event(o.io, { event: "start_page_opened" });
          if (!o.io.json) o.io.err("The page is open. Waiting for you to press Start.");
        }
        if (opens) o.io.pageOpened = true;
        paying = open;
        lastLost = false;
        if (value.state === "pending") seen = { until: value.until, paying: open, refused: false, opening };
        else if (value.state === "ended" && seen) seen = { until: seen.until, paying: false, refused: true, unpaid: value.why === "not_paid" };
        const at = open ? "paying" : value.state === "ended" ? "refused" : "";
        if (at !== step) {
          step = at; since = tick();
          // Don't silence an actionable reason just because it arrived before the first read.
          known = first && value.state === "ended" && (!value.why || value.why === "not_paid" || !!value.works_for);
        }
        first = false;
        return value;
      } catch (error) {
        // The wait deadline aborts the final read. Only a completed refusal or
        // failed read (including Retry-After) supersedes the last pending reply. A read that never reached RightNow, or
        // met a fault of its site, says nothing about the Start: the last pending reply stands, and the answer says so.
        if (!signal?.aborted) {
          if (error instanceof CliError && (error.code === "network" || error.code === "server")) lastLost = true;
          else pending = undefined;
        }
        throw error;
      }
    };
    const end = await pollStart<StartRead, StartRead>({
      capS: left() / 1000, firstPauseMs: 0, beforeMs: o.io.waitedMs?.(), rest: o.watch, signal: o.io.signal, read: poll,
      named: value => value.state === "pending" ? value.poll_after_s : undefined,
    }, value => {
      // An agent hears of an open payment only when its command ends, and its person may be waiting to be told. So the
      // first read that finds one ends the wait, and the next one goes on until the run starts.
      if (value.state === "pending" && value.paying && o.io.json && o.resumePaid && !o.paymentShown && !patient()) return value;
      if (value.state === "pending") {
        if (refusedNow && !value.opening) event(o.io, { event: "start_waiting" });
        refusedNow = false;
        return null;
      }
      if (value.state !== "ended" || value.update || value.no) return value;
      // Only this press was refused. The same open reference can later point to
      // another press of the same ask. Stay within the original read-only wait.
      lastDeclined = true;
      const other = why !== value.why || works !== value.works_for;
      why = value.why;
      works = value.works_for;
      if (!refusedNow || other) {
        if (refusedNow && other) known = false;
        event(o.io, { event: "start_refused", ...(why && { why }), ...(works && { works_for: works }) });
        if (!o.io.json) {
          const say = works ? `${WORKS_SAY} See it at ${runPage(works)}\n${PAYMENT_PAGE}` : why ? endedPressSay(why) : "Start was declined. The page says why, and you can press again there.";
          o.io.err(`${say} Still checking the same request. Ctrl-C stops waiting.`);
        }
      }
      refusedNow = true;
      sawDecline = true;
      return o.watch && !patient() ? value : null;
    }).catch(e => {
      if (e instanceof CliError) throw Object.assign(e, { startRead: true });
      throw e;
    });
    if ("state" in end && end.state === "ended" && end.update) return updateAtStart(end.update, { ended_why: end.why!, waited_s: waited() });
    if ("state" in end && end.state === "ended" && end.no) return faceAtStart(end.no, end.why);
    const still = pending && readRegisteredStart(pending);
    const told = "state" in end && end.state === "pending", refused = "state" in end && end.state === "ended";
    // Even an explicit timeout or an interruption cannot turn a receipt into a request for payment or a run search.
    if (seen?.opening && !("state" in end && end.state === "started")) {
      const stopped = "stopped" in end || o.io.signal?.aborted;
      const active = still?.state === "pending" ? still.opening : undefined;
      const resume = active && !stopped ? o.resumeRead : undefined;
      const say = active ? openingSay(active.tries_until_utc) : OPENING_PAGE;
      return { command: "optimize", exit: stopped ? "stopped" : active ? "network" : "refused",
        data: { asked: false, waited_s: waited(), ...(stopped && { stopped: true }), ...(lastLost ? { last_check: "not_reached" } : {}),
          ...(active ? { start_state: "pending", start_until: seen.until, ...active, ...(still?.state === "pending" && still.opened !== undefined && { opened_at: still.opened }) }
            : { started: null, start_unconfirmed: true, review_required: true }),
          next_step: active && resume ? openingStep(active.tries_until_utc, true) : active ? `${say} Check the Start page for the result.` : say },
        text: [lastLost && "The last check did not reach RightNow.", say, ...(resume ? ["Keep waiting with this command:", shellLine(resume, o.io)] : active ? ["Check the Start page for the result."] : [])].filter(Boolean).join("\n"),
        ...(resume && { next: [resume] }) };
    }
    if (("timed_out" in end || told) && o.resumeRead && !o.io.signal?.aborted && still?.state === "pending") {
      const resume = paying && o.resumePaid ? o.resumePaid : o.resumeRead;
      // The lookup has the address digest, not the original URL. Do not rebuild a
      // page from a model name or assume the person has not already pressed Start.
      return { command: "optimize", exit: "network", data: { asked: false, start_state: "pending", start_until: still.until, ...(still.opened !== undefined && { opened_at: still.opened }), ...(paying && { waiting_for: "payment" }), ...(lastLost ? { last_check: "not_reached" } : {}), waited_s: waited(), next_step: !paying ? (still.opened !== undefined ? OPENED_START_STEP : PENDING_START_STEP) : o.watch ? WATCH_PAYING_STEP : PAYING_START_STEP },
        text: [
          lastLost ? "The last check did not reach RightNow. The check before it said that Start was still pending." : "Start was still pending at the last check.",
          ...(sawDecline || paying ? [] : [still.opened !== undefined ? "The Start page is open. If you have not pressed Start, press it there." : "If you have not pressed Start, use only the original Start page."]),
          ...(paying ? ["Its card payment is still open. Once it is paid, the run starts by itself.", "If your card was refused, you can pay with another card on that page."] : ["If you pressed Start and are paying by card now, finish it on that page. The run then starts by itself."]),
          "If you already pressed Start, get the run ID from the run page. Do not press again.",
          `To check again, use only this private status command for the same Start. It answers until ${untilUtc(still.until)}.`,
          shellLine(resume, o.io),
        ].join("\n"), next: [resume] };
    }
    if (("timed_out" in end || refused) && lastDeclined && !o.io.signal?.aborted) {
      const unpaid = why === "not_paid";
      const say = works ? [WORKS_SAY, `See it at ${runPage(works)}`, "That press ordered nothing. The same page still holds. Press Start there again once that run is over.", PAYMENT_PAGE]
        : unpaid ? [UNPAID_SAY, "The same page still holds."] : why ? [endedPressSay(why)]
        : ["At the last check, the page had refused the press, and that press ordered nothing. The page says why.", "The same page still holds. Press Start there again once that is put right."];
      const next_step = works ? `${worksStep(works, !!o.watch)} ${PAYMENT_PAGE}` : unpaid ? o.watch ? WATCH_UNPAID_STEP : UNPAID_START_STEP
        : why ? `Tell the person "${say.join(" ")}"${o.resumeRead ? " The same wait in next only reads this Start." : ""}` : o.watch ? WATCH_REFUSED_STEP : REFUSED_START_STEP;
      return { command: "optimize", exit: "network", data: { asked: false, start_state: "pending", last_press: unpaid ? "not_paid" : "refused", ...(why && { ended_why: why }), ...(o.watch && (known as boolean) ? { last_press_told: true } : {}), ...(works && { works_for: works }), waited_s: waited(), next_step },
        text: [...say, ...(o.resumeRead ? ["To check again, use only this private status command for the same Start.", shellLine(o.resumeRead, o.io)] : why ? [] : ["If a later press started a run, its ID is on the run page. Do not submit again."])].join("\n"),
        ...(o.resumeRead && { next: [o.resumeRead] }) };
    }
    if (o.watch && "stopped" in end && o.resumeRead) {
      const stopped = unconfirmed(true, false, true);
      return { ...stopped, data: { ...stopped.data as object, next_step: WATCH_STOPPED_STEP }, next: [o.resumeRead] };
    }
    if (o.watch && !("stopped" in end) && ("timed_out" in end || end.state !== "started")) {
      // A clock that runs behind reads the end as early, and the words for that hold for both.
      const over = !!seen && Date.now() >= Date.parse(seen.until) - 2 * START_PAUSE_MAX_MS;
      const say = watchOverSay(seen, over);
      return { command: "optimize", exit: over ? "ended" : "refused",
        data: { asked: false, started: null, start_unconfirmed: true, review_required: true, ...(seen && { start_until: seen.until }),
          ...(lastLost ? { last_check: "not_reached" } : {}), waited_s: waited(), next_step: `${say} ${watchOverStep(seen, over)}` },
        text: `${say}\n${over && seen?.unpaid ? "If you pressed Start once more after that, the run is on your runs page. Else check again: it prepares a new page." : "If you pressed Start, the run is on your runs page. Do not press again."}` };
    }
    if ("stopped" in end || "timed_out" in end) return unconfirmed("stopped" in end, false, true);
    if (end.state !== "started") {
      const lost = lostStart({ workspace: o.again.workspace, "workspace-id": o.workspaceId });
      return { command: "optimize", exit: "refused",
        data: { asked: false, started: null, start_unconfirmed: true, review_required: true, waited_s: waited(), next_step: lost.hint },
        text: `No run ID was confirmed.\n${lost.person}` };
    }
    // Commit the exact ID before a status read can time out or be interrupted. A status lookup
    // cannot authorize a payment, a download or another submission.
    const { id } = end;
    const selectedRevision = o.again.revision;
    const scope: RunScope = { workspace: o.again.workspace, "workspace-id": o.workspaceId,
      ...(selectedRevision && selectedRunModel(id, o.model, selectedRevision)) };
    const recorded: Extract<Io["order"], object> = { id, scope };
    o.io.order = recorded;
    if (o.spot.runs_on === "theirs") ORDERED_FOR.set(id, o.spot.kind === "personal" ? "personal" : "own");
    const status = await read(signal => orderFollowups(id, scope)(() => orderReadback(o.session, recorded, o.ask, o.io, signal)));
    const now = status === LATE ? null : status;
    const access = now && runAccess.get(now);
    const compared = runReview(o, now, gpuWords, access?.orderChoices), other = changedOnPage(o, now, gpuWords, access?.orderChoices);
    // This order answers this very reference, so what differs is what the person changed. Only the rest is a question.
    const unexplained = compared.different.filter(k => !other.some(c => c.setting === k));
    const page = runViewHash(access?.suppliedView, id, checkedAddress);
    const wrongPage = !!now && (!page || !sameConsoleRun({}, now, checkedAddress));
    if (wrongPage) compared.unconfirmed.push("run");
    const stopped = o.io.signal?.aborted === true;
    const reviewRequired = !now || wrongPage || stopped || unexplained.length > 0 ||
      compared.unconfirmed.length > 0 || access?.invalidSelection || access?.measurementReview || access?.costConflict || access?.offerSuppressed;
    // While a person has to look first, nothing is called their own change, and all that differs stands there as before.
    const changed = reviewRequired ? [] : other, matched = reviewRequired ? compared : { ...compared, different: unexplained };
    if (page) scope["run-page-sha256"] = page;
    if (now && !reviewRequired) scope["run-settings"] = runSettings(now);
    if (changed.some(c => c.setting === "hf_revision")) { delete scope.revision; delete scope["run-model-sha256"]; }
    const next = nextStep(["run"], { name: "id", value: id }, { ...scope, "status-only": reviewRequired ? true : undefined });
    return { command: "optimize", exit: stopped ? "stopped" : !now ? "network" : reviewRequired ? "refused" : "ok",
      data: { id, asked: false, started: true, start_state: "started", waited_s: waited(), start_review: matched, ...(changed.length && { changed_on_page: changed, next_step: `${changedSay(changed)} Say this to the person, then follow the run.` }),
        ...requestedCommit(selectedRevision), ...(selectedRevision && now?.hf_revision && { hf_revision: now.hf_revision }),
        ...(stopped && { stopped: true }), ...(now && { run_state: now.state }), ...(reviewRequired && { review_required: true }) },
      text: ["Start confirmed for run " + id + ".", changedSay(changed), runNotice(matched),
        ...(reviewRequired ? ["Review the original run. Do not submit again."] : []), shellLine(next, o.io)].filter(Boolean).join("\n"),
      next: [next] };
  }

  async function waitForOpen(): Promise<Result> {
    // Without a private reference, only the original page can identify the run once it opens.
    const end: StartWaitEnd = o.io.signal?.aborted ? { stopped: true } : initial === LATE ? { timed_out: true } : await startWait({
      capS: left() / 1000, firstPauseMs,
      ...(o.io.signal ? { signal: o.io.signal } : {}),
      read: async (signal) => {
        const reply = await check(signal);
        checkWorkspace(reply);
        if (reply.update || reply.pending?.waiting_for === "opening") return reply;
        if (!o.refusal && !reply.start_url) throw new CliError("workspace_unverified",
          "The Start address could not be verified.", "auth", "Confirm the original workspace and run ID. Do not submit again.");
        return reply;
      },
    });
    if ("opening" in end) return openAlready(end.opening);
    if ("update" in end) return updateAtStart(end.update);
    // A later open order may be someone else's, even after an identical check. Never read or act on it here.
    if ("id" in end) return unconfirmed(o.io.signal?.aborted === true, true);
    // The page may have started a run even when the last check returned no ID. No second Start or optimize.
    return unconfirmed("stopped" in end);
  }
}

/** What marks a run's progress: its state, its kit's state, who it waits on and since when it is held, its trace, its result's end, grade, rows and yes on identical outputs, its newest kit, its next step, and whether no kit is sold for it. */
export function progressKey(d: RunData): string {
  return JSON.stringify([d.state, d.kit_state, d.waiting_on, d.held_at, d.trace?.accepted ?? null, d.trace?.rows ?? null, d.result?.end ?? null, d.result?.grade ?? null, d.result?.rows.map((r) => r.state) ?? null, d.result?.identical_on_tested ?? null, d.kit?.kit_id ?? null, d.kit?.state ?? null, d.step?.code ?? null, d.step?.until_utc ?? null, d.kit_not_taken ?? null, d.buyer_stopped ?? null, d.run_cancelled ?? null, ...(d.question ? [d.question.id] : []), ...(ownMove(d.own_run) !== null ? [ownMove(d.own_run)] : [])]);
}

/**
 * A run nothing moves on RightNow's side any more, so waiting on it is no use: it has ended without a kit (its state, or
 * its order's step, says so), or its kit is ready to pull (or verified) and no newer kit waits on a payment.
 */
export function settled(d: RunData): boolean {
  if (awaitingSettlement(d)) return false;
  if (noKitEnd(d)) return true;
  if (kitOnHold(d)) return false;
  return d.step?.code === "sale_not_open" || deliveryLocked(d) || readyKit(d);
}

/** Steps that end an order without a kit to come: nothing on RightNow's side moves it any more. */
const ENDED_STEPS: readonly string[] = ["ended", "quote_ended", "cannot_run", "no_kit"];

/** The run waits on its owner, for a step this CLI does not know. */
const ownerUnread = (d: RunData): boolean => d.step?.code === "unknown" && d.step.who === "owner" && !settled(d) && !kitOnHold(d);

/** An order that ended with no kit to come, read from its step, whatever its state still reads. */
export const endedStep = (d: { step?: Step | null }): boolean => (d.step ?? null) !== null && ENDED_STEPS.includes(d.step!.code);

/**
 * A question is open that this wait was not told of. `shown` is the one the wait before it handed back: with it the next
 * wait goes on, and without it every wait would return at once until the person has answered.
 */
export const asksNow = (d: RunData, shown?: string): boolean => d.question !== undefined && d.question.id !== shown;

/** So long a wait stands by while a lent machine looks through the model's files and RightNow says nothing of it. */
const OWN_TAKES_MS = 2 * 60_000;
/**
 * RightNow says `waiting` where the person can help: a look through the model's files that found some missing, or a paid run
 * that no machine took. So a wait speaks at that word. Only a wait that began with it stands by this long: right after a Start
 * a lent machine says so too, until it asks the next time and takes the run by itself. A minute, since a wait reads the run every
 * few seconds then, and a machine that took it has to be seen at work first.
 */
const OWN_ASKS_MS = 60_000;
/** Whether that machine looks through the model's files and nothing else comes first: no hold, no Stop and no last start. No piece of the run works meanwhile. */
const looksThere = (d: RunData): boolean => d.own_run?.state === "checking" && ["waiting", "measuring", "provisional"].includes(d.state) && !waitingReview(d) && !lastStart(d) && ![ON_HOLD, "stopping"].includes(goingWords(d) ?? "");
/**
 * What a run on the person's own machine waits for that only they can give, or null: the machine does not answer, it needs a
 * newer program of ours, or it has not taken the run. A rest that it keeps itself needs nobody. `waitedMs`: how long this wait
 * saw nothing else but that it has not taken the run, or but that it looks through the model's files.
 * While its kit waits for its last start there, everything that keeps that machine away needs them, but a rest that ends in time.
 * `stays`: also what a machine at work has to do then, which is to stay on. Only whoever reads the answer alone is told so, since
 * a terminal has it on its own line.
 */
export function ownNeeds(d: RunData, waitedMs = 0, stays = false): string | null {
  const own = d.own_run;
  if (own && looksThere(d)) return waitedMs >= OWN_TAKES_MS ? "not taken" : null;
  const until = lastStart(d)?.until;
  if (stays && own && own.state !== "ended" && until !== undefined && goingWords(d) === "running") return "last start here";
  if (!own || !waitsForMachine(d)) return null;
  if (until !== undefined && !(own.rests_until_utc !== undefined && Date.parse(own.rests_until_utc) < Date.parse(until))) return `last start ${ownMove(own)}`;
  if (own.recover_until_utc) return `reconnect ${ownMove(own)}`;
  return own.state === "away" ? (own.away_why ? `away ${own.away_why}` : "away") : own.take_runner !== undefined ? `runner ${own.take_runner}` : own.state === "waiting" && waitedMs >= OWN_ASKS_MS ? "not taken" : null;
}

/** Whether RightNow's own figures of a run at work show it faster. Without any, its word that a version was kept stands. */
const measuredFaster = (d: RunData): boolean => {
  const rows = (d.result?.headline ? [d.result.headline] : d.result?.rows ?? []).filter(r => r.stock !== null && r.ours !== null);
  return !rows.length || rows.some(r => r.metric === "tokens_per_second_per_user" ? r.ours! > r.stock! : r.ours! < r.stock!);
};
/** Whether a stage may be told now, since each comes with "Nothing for you to do.": never on a hold, a Stop, an away machine or a person's step. */
const canTellNews = (d: RunData): boolean => goingWords(d) === "running" && !d.step?.ending && !d.question && !unreadRun(d) &&
  (d.waiting_on == null || d.waiting_on === "none") && (!d.step || ["us", "timer", "nobody"].includes(d.step.who)) &&
  !unpaid(d) && !underReview(d) && !awaitingSettlement(d) && !notTaken(d) && !looksThere(d) && !lastStart(d)?.until;
/** How far a run is for whoever waits (run-news.ts). `gpu`: its events showed one at work. */
function standsAt(d: RunData, gpu: boolean): Told {
  if ((d.state !== "measuring" && d.state !== "provisional") || goingWords(d) !== "running" || d.step?.ending === true) return "press";
  return d.state === "provisional" && measuredFaster(d) ? "first_faster" : gpu || d.own_run !== undefined && d.own_run.state !== "unknown" ? "gpu_started" : "press";
}

/**
 * Where `run --wait --until done` hands the run back to the agent: it settled (its order ended included), or something
 * new since the wait began is to be told: its kit's payment started clearing (exit 6 says so), or it waits on the
 * person (a payment or a press on its page), or on their own machine in a way that needs them and that nobody heard yet
 * (`needs`, waitForRun's own count). A wait that began on the person's step keeps waiting for them, and one
 * that began while a payment clears keeps waiting until the kit is ready, so the same wait run again after the agent
 * was told never returns at once.
 */
export function waitEnds(d: RunData, first: RunData, shown?: string, needs = false): boolean {
  if (settled(d) || asksNow(d, shown)) return true;
  if (needs) return true;
  if (!kitOnHold(d) && (d.kit_state === "payment_pending" || d.step?.code === "kit_clearing")
      && first.kit_state !== "payment_pending" && first.step?.code !== "kit_clearing") return true;
  return (unpaid(d) || ownerUnread(d)) && progressKey(d) !== progressKey(first);
}

/** How long `run --wait --until done` waits, by default and at most: a run of hours, with its queue, in one call. */
export const UNTIL_DONE_MAX_S = 86_400;

/** One shell call fits inside a two-minute host limit. The page keeps its own lifetime. */
export const JSON_BROWSER_WAIT_S = 90;
/** At a person's own terminal: whoever makes an account first needs longer, and the page lives as long. */
const PERSON_BROWSER_WAIT_S = 600;

/** How long a wait sleeps between two reads of the run. */
export const RUN_POLL_MS = 5_000;

// The wait clock lives in core/clock.ts, so logs/logs.ts reads it without loading this file first.
export { span };
export { realClock, type WaitClock };

/** What within() gives back when the time ran out, or `outer` stopped it, before the work ended. */
export const LATE: unique symbol = Symbol("late");
/** What a wait's events read gives back when it failed while the run read already holds a move or an end. */
const HELD: unique symbol = Symbol("held");

/**
 * `work`, or LATE when `ms` of real time pass (or `outer` stops it) first. The work's reads take the signal it is handed,
 * and are cancelled when it is late, so none keeps running in a long-lived MCP server. A POST in it is never cut off
 * halfway: it runs to its end in the background, so what the server did (a sign-in approved, a token rotated) is kept.
 */
export async function within<T>(work: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T | typeof LATE> {
  const reads = new AbortController();
  const timer = new AbortController();
  const end = () => timer.abort();
  if (outer?.aborted) timer.abort();
  outer?.addEventListener("abort", end, { once: true });
  const p = work(reads.signal);
  p.catch(() => {});
  try {
    const r = await Promise.race<T | typeof LATE>([p, sleep(Math.min(ms, 2_147_483_647), timer.signal).then((): typeof LATE => LATE)]);
    if (r === LATE) {
      reads.abort();
      if (outer?.aborted) {
        // An interrupt can beat the parser of a reply already in memory. Let that turn finish
        // before suggesting a resume. Never wait on I/O or treat late success as an approval.
        const parsed = p.then(() => {}, (e: unknown) => { if (isRunMismatch(e)) throw e; });
        await Promise.race([parsed, new Promise<void>((done) => setImmediate(done))]);
      }
    }
    return r;
  } finally {
    timer.abort();
    outer?.removeEventListener("abort", end);
  }
}

/** When one call over MCP must have ended (now plus io.waitCapS), every read and sign-in step in it included. Null in a terminal. */
const callEnd = (io: Io): number | null => (io.waitCapS === undefined ? null : Date.now() + io.waitCapS * 1000);

/** A call over MCP that RightNow did not answer before the call's time was up: nothing moved, and the same call goes on. */
function late(again: Next): CliError {
  return new CliError("network", "RightNow did not answer before this call's time was up.", "network", `Nothing changed. Run it again: ${nextLine(again)}`, { next: [again] });
}

/**
 * `work` by the call's end, or late(again) thrown when the end comes first. With no end (a terminal), `work` as it is.
 * `now` is the clock `end` was set on (the wall clock, or a terminal --timeout's forward-only one).
 */
async function byEnd<T>(end: number | null, work: (signal?: AbortSignal) => Promise<T>, again: Next, outer?: AbortSignal, now: () => number = Date.now): Promise<T> {
  if (end === null) return work();
  const r = await within(work, Math.max(0, end - now()), outer);
  if (r === LATE) throw late(again);
  return r;
}

export interface Waited {
  data: RunData;
  changed: boolean;
  previous_state: RunData["state"];
  /** Only where the run waited for the customer's own machine: the word it had then. The state itself says that work went on. */
  was?: string;
  waited_s: number;
  settled: boolean;
  /** The events read said nothing moves any more (a null pace), and the run read after it was the last word. */
  still?: boolean;
  /** RightNow's engine asks something that this wait was not told of before. */
  asks?: true;
  /** It came back early because the run waits for something that only the person can give on their own machine (ownNeeds). */
  needs?: true;
  /** What the run needs there now was told before this wait ended, and it still stands. */
  heard?: true;
  /** It came back early to tell this once (run-news.ts). The run goes on. */
  news?: RunNews;
  /** What RightNow said of its versions since the last news (run-said.ts), told with this one, the oldest first. */
  said?: readonly RunSaid[];
  /** Since when that machine says nothing, for the next wait. */
  silent?: NewsCursor["silent"];
  /** It reached its own limit while the run simply goes on (AGENT_WAIT_S): what is told of it then. */
  atWork?: string;
}

/**
 * What the run's events read says about pace (GET /optimizations/{id}/events, optimization-run-events.v1): the order's
 * state as a word, how long to wait before the next read (null: nothing moves any more; undefined: a server that does
 * not say), the cursor past the events read, whether more wait to be read, and the page's events, each read member by
 * member as `rightnow logs` reads them (logs/logs.ts pageFrom: one reader, not two).
 */
type Pace = ReturnType<typeof pageFrom>;
type Attempt = Pick<Pace, "attempt" | "restarted">;

async function readPace(session: Session, id: string, after: string | null, o: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Pace> {
  const q = new URLSearchParams();
  if (after !== null) q.set("after", after);
  q.set("limit", "200");
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}/events?${q}`, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) });
  return pageFrom(r.body ?? {});
}

/** A first-attempt end can predate a restart. An optional read gets at most
 * one second of the current MCP wait. Never use it to authorize an action. */
async function runningAgain(session: Session, id: string, ms: number, outer?: AbortSignal): Promise<boolean> {
  const answer = await within(signal => authed<Record<string, unknown>>(session, {
    method: "GET", path: "/optimizations/" + id + "/detail", timeoutMs: ms, retry: false, signal,
  }).catch(optionalRunFailure), ms, outer);
  if (!answer || answer === LATE || answer.body?.id !== id) return false;
  const raw = obj(answer.body.live);
  const live = readRunLive(raw, id);
  // The detail's stage and last event can lag the lease. Only use the
  // matching live identity, start time and explicit running restart.
  return raw.id === id && live?.phase === "running" && live.started_again && live.started_at !== null &&
    raw.ended_at === null && raw.result === null && !live.stop.requested_at;
}

/**
 * A run that worked and waits for its GPUs again: its attempt ended by a fault on our side, and RightNow runs it again at
 * its own cost. Only a read of the run says so. The feed cannot: the last event of that attempt may as well be the run's
 * end. A run on the customer's own GPUs has its own words (run-own.ts).
 */
const backInLine = (was: { state: string }, now: RunData): boolean =>
  was.state === "measuring" && now.state === "waiting" && now.step?.code === "queued" && now.runs_on !== "theirs" && !now.own_run;
const BACK_IN_LINE = `${ATTEMPT_LOST} ${IN_LINE_AGAIN}`;
const backNote = (d: RunData): string => liveInLine(d)?.wait?.why === "shop_closed" ? ATTEMPT_LOST : BACK_IN_LINE;
const sayBackInLine = (say: (line: string) => void, m: MarkSet): void => {
  say(`${m.going} ${ATTEMPT_LOST}`);
  say(`  ${IN_LINE_AGAIN}`);
};

/** The pace RightNow asks for, kept between 1 s and 5 minutes whatever it says. */
const PACE_MIN_MS = 1_000;
const PACE_MAX_MS = 300_000;
/** Until the word that GPU work has begun was told, at most so long between two reads: from then on a stop can cost money. */
const PACE_GPU_MS = 15_000;
/** The run itself is read that often for so long in one wait alone: it is the heaviest read, and a machine that never comes would keep it up for hours. */
const PACE_GPU_FOR_MS = 600_000;
/** A paced wait still reads the run itself this often: a kit's lock shows on the run read only. */
export const RUN_SAFETY_MS = 300_000;
/** The same on the customer's own GPUs: no event says that their machine went away, and a run that waits for it ends within the hour. */
export const OWN_RUN_MS = 60_000;

/**
 * Where a wait that follows the run's events read stands in it. A watch keeps it from one wait to the next, so each
 * event is read once and the order's state is not taken for a change at every wait.
 */
export interface RunFeed {
  cursor: string | null;
  /** Keep the latest known attempt with the cursor across watch rounds. */
  newestAttempt?: number;
  /** The latest accepted attempt across concurrent waits for this exact run. */
  sharedAttempt?: { latest: number };
  order_state: string | null;
  /** False once an event of the latest attempt was read: a machine has the run. */
  quiet?: boolean;
  /** The events read is not there (404), refused or does not say its pace, or said nothing moves any more: the run is read in the pauses of unnamedPause. */
  off: boolean;
  /** When RightNow last named its pace, or when the first wait began, by the wait's clock. */
  unnamed_from?: number;
  /** When the events read is due next by the wait's clock (RightNow's pace after the last one), so the next wait keeps it. */
  due_at?: number;
  /** A failed read still pending across watch rounds. Times are on the wait's forward-only clock. */
  retry?: { error: CliError; run: boolean; at: number; final: boolean; /** How many reads in a row did not get through. */ tries: number };
}

/** A timer can wake early. The deadline, or cancellation, releases the next request. */
async function sleepTo(clock: WaitClock, at: number, signal?: AbortSignal): Promise<void> {
  const tick = monoOf(clock);
  do {
    await clock.sleep(Math.max(0, Math.ceil(at - tick())), signal);
  } while (!signal?.aborted && tick() < at);
}

/**
 * Wait until a run moves (progressKey), it has settled, `capS` passes, or `signal` stops it. With `until: "settled"` a
 * move does not end the wait: only the run's end, or a new step of the person's, does (`run --wait --until done`).
 *
 * A wait for one move reads the run in the pauses of unnamedPause. A wait for the end follows the run's events read instead, a
 * small read whose poll_after_s says how long to wait before the next one (RightNow sets it by who moves the order
 * next, and null when nothing moves any more): the run itself is read only when the order's state changes, when
 * nothing moves any more, or every RUN_SAFETY_MS. A server with no events read (404), one that refuses it, or one that
 * does not say its pace, is read the first way.
 *
 * A wait RightNow asks for (a 429 or 503 past what call() waits by itself) is slept, as is a read that did not reach
 * RightNow, within the same cap. Every read is bounded by the time left, so the cap is wall-clock time. When the last
 * read failed and the cap passed, that failure is thrown, with its own exit code, unless a run read already showed the
 * move or the end the wait is for (a watch reads the events after it, and that read failed): the wait ends with it.
 */
export async function waitForRun(o: {
  session: Session;
  id: string;
  first: RunData;
  capS: number;
  signal?: AbortSignal;
  clock?: WaitClock;
  until?: "move" | "settled";
  /** The question that an earlier wait has shown already (--question-shown). */
  shown?: string;
  /**
   * What whoever waits has heard of what the run needs at the person's own machine: null, nothing yet, so a need that
   * stands already ends the wait at once. Without it, what the first read says: it was said as the wait began.
   */
  needHeard?: string | null;
  /** A watch's place in the events read, kept from one wait to the next. With it, a wait for one move follows the events read too. */
  feed?: RunFeed;
  /** Pause a redirected watch before polling for more output. */
  watchDrain?: () => Promise<boolean>;
  /** The events each read of the events read brings, oldest first, as `rightnow logs` reads them. */
  onEvents?: (events: RunEvent[], page: Attempt) => void;
  /** Each read of the run itself, as it comes back. */
  onRead?: (d: RunData) => void;
  /** An agent's wait alone: what it ends with before the run does (run-news.ts). An end or a step of the person's comes first. */
  news?: (d: RunData) => RunNews | null;
  /** Since when an earlier short wait saw that machine say nothing (run-news.ts), so the minutes count on from there. */
  silent?: NewsCursor["silent"];
  /** How long the wait sleeps before its first read (default RUN_POLL_MS): a watch reads the events at once. */
  firstSleepMs?: number;
  /** How often a wait that follows the events read still reads the run itself (default RUN_SAFETY_MS). */
  runEveryMs?: number;
  /** The longest pace kept between two reads of the events read (default PACE_MAX_MS). */
  paceMaxMs?: number;
  /** Whether the first word of GPU work is still to come (run-news.ts awaitsGpu), and whether an event said already that the GPU runs. */
  awaitsGpu?: () => boolean;
  gpuSeen?: () => boolean;
  /** Each page of the events read, before the pause after it is chosen. */
  onPage?: (page: Pace) => void;
  /**
   * A person's watch alone: the run's page, read in the place of one read of the run that nothing but the pace asks for, so
   * that no more is asked than without it. Undefined while the page has nothing new. The read of the run after it is never given up.
   */
  inPlace?: (d: RunData) => ((signal: AbortSignal) => Promise<unknown>) | undefined;
  /**
   * Each read that did not reach RightNow (a network exit), as it is waited out: how long to pause before the next read
   * (a watch backs off as logs --follow does). It may end the wait by throwing (a watch that gives up). Without it, the
   * wait pauses 5 s, then twice as long each time up to a minute, or as long as RightNow asked.
   */
  onLost?: (e: CliError) => number | undefined;
  /** A non-interactive watch limits a lost connection from its last answer, even across rounds. */
  reconnectEnd?: () => number;
  /** Return the changed reading to a waiting caller before any owner prompt. A watch keeps following. */
  stopOnConflict?: boolean;
  /** A scoped MCP wait may have just lost the previous process's attempt history. */
  checkFirstEnd?: boolean;
  /** Each read that RightNow answered (a watch says it is back after a loss). */
  onBack?: () => void;
}): Promise<Waited> {
  const clock = o.clock ?? realClock;
  // The wait's own time: a wall clock set back or on while it waits never stretches it or makes it negative.
  const tick = monoOf(clock);
  const started = tick();
  const deadline = started + o.capS * 1000;
  const key = progressKey(o.first);
  let last = o.first;
  let settings = observedSettings(o.id) ?? runSettings(o.first);
  let retry = o.feed?.retry;
  let still = false;
  let quiet = o.feed ? o.feed.quiet ?? o.feed.cursor === null : true, inLineNow = false;
  // Told once. Another need is told again, and so is the same one after that machine was back.
  const need = (waitedMs?: number): string | null => ownNeeds(last, waitedMs, o.needHeard !== undefined);
  let heard = o.needHeard === undefined ? need() : o.needHeard;
  // Since when that machine looks through the model's files, as this wait read it. Each other word of it ends that look.
  const state = looksThere(o.first) ? "checking" : "waiting", from = started - (o.silent?.state === state ? Math.max(0, clock.now() - o.silent.at) : 0);
  let looksFrom = state === "checking" ? from : null;
  // Whether it has said nothing but that no machine took the run since this wait began. After any other word that one is told at once.
  let onlyWaits = o.first.own_run?.state === "waiting" && o.silent?.state !== "checking";
  const silent = (): NewsCursor["silent"] => looksFrom === null && !onlyWaits ? undefined : { state: looksFrom === null ? "waiting" : "checking", at: Math.floor(clock.now() - tick() + (looksFrom ?? from)) };
  const needs = (): boolean => {
    if (need(Infinity) === null) heard = null;
    const now = o.until === "settled" && !settled(last) ? need(looksFrom !== null ? tick() - looksFrom : onlyWaits ? tick() - from : Infinity) : null;
    return now !== null && now !== heard;
  };
  // A read of the loop can bring the whole page, and the wait can go on for minutes after it.
  const done = (): Waited => (forgetStopCharge(last), inLineNow && quiet && noMachineYet.add(last), { data: last, changed: progressKey(last) !== key, previous_state: o.first.state, ...(waitsForMachine(o.first) && { was: stateWords(o.first) }), waited_s: Math.max(0, Math.round((tick() - started) / 1000)), settled: settled(last), ...(still ? { still } : {}), ...(needs() ? { needs: true as const } : heard !== null && heard === need(Infinity) && { heard: true as const }), ...(silent() && { silent: silent() }), ...(asksNow(last, o.shown) ? { asks: true as const } : {}) });
  // The same end the loop below checks, before its first sleep: a wait whose run is already there ends without one.
  if (o.until === "settled" ? waitEnds(last, o.first, o.shown, needs()) : settled(last) || asksNow(last, o.shown)) return done();
  const due = (): RunNews | null => canTellNews(last) ? o.news?.(last) ?? null : null;
  // What a Stop would charge grows while the run works. From the first pause on, the read before it no longer says it.
  forgetStopCharge(last);
  const feed = o.feed;
  // Without a word of RightNow's on the pace, the looks at the run become fewer the longer that lasts, over every round of a watch.
  let unnamedFrom = feed?.unnamed_from ?? started;
  if (feed) feed.unnamed_from = unnamedFrom;
  let paced = feed ? !feed.off : o.until === "settled";
  let cursor: string | null = feed?.cursor ?? null;
  let newestAttempt = feed?.newestAttempt ?? 0;
  let firstEnd = false;
  const superseded = (attempt: number) => attempt < Math.max(newestAttempt, feed?.sharedAttempt?.latest ?? 0);
  let orderState: string | null = feed?.order_state ?? null;
  let runReadAt = started;
  // On the customer's own GPUs the run read alone says that the work has begun, so for the first minutes it keeps that pace
  // too, but never while that machine rests: nothing begins there then. The events read keeps the pace for longer: it is small.
  const quickRun = (): boolean => o.awaitsGpu?.() === true && tick() - started < PACE_GPU_FOR_MS && last.own_run?.state !== "resting";
  const runEvery = (): number => (o.runEveryMs !== undefined && quickRun() ? Math.min(PACE_GPU_MS, o.runEveryMs) : o.runEveryMs ?? RUN_SAFETY_MS);
  let gpuSeenAt: number | null = null;
  let delay = o.firstSleepMs ?? unnamedPause(started - unnamedFrom);
  // When the events were last read: the next read of them is due `delay` (RightNow's pace) after it, however often the
  // run itself is read.
  let eventsAt = started;
  // The events read said nothing moves this order any more.
  let stop = false;
  // The run's last read moved or ended on a wake for the run read alone: it is said only after the events read, so the
  // stages since the last one come before it.
  let pending = false;
  // When RightNow itself was last heard, and whether a page on the way was what turned the events read off.
  let heardAt = started, offOnTheWay = false;
  // Whether something beside the pace asks for the run itself now, and whether the last read of it gave its place away.
  let wanted = false, gaveWay = false;
  const strange = (e: unknown): boolean => inTheWay(e) && tick() - heardAt < IN_THE_WAY_MS;
  // Keep the failed endpoint and its full delay together. An events success cannot reset a run outage.
  const lost = (e: CliError, run = false): void => {
    const tries = (retry?.tries ?? 0) + 1;
    // Keep the server's pause even if onLost ends a watch while we hold its final run read.
    retry = { error: e, run, at: tick() + pauseAfter(e, 0), final: run && stop, tries };
    if (feed) feed.retry = retry;
    // A watch names its own pause. With neither, this wait asks more and more seldom until RightNow is back, and never sooner
    // than the pace that RightNow gave it while it answered.
    const own = o.onLost?.(e);
    retry.at = Math.max(retry.at, tick() + (own !== undefined ? spreadMs(own / 1000, false) : askedS(e) !== null ? 0 : Math.max(delay, spreadMs(doubled(tries) / 1000, false))));
  };
  const answered = (): void => {
    retry = undefined;
    heardAt = tick();
    if (feed) delete feed.retry;
    o.onBack?.();
  };
  const timeoutFor = (left: number): number => Math.max(1_000, Math.min(30_000, left));
  /**
   * One read of the events read: "lost" when it did not reach RightNow (the loop waits it out), LATE when the time ran
   * out, else whether the run itself is to be read now.
   */
  const readEvents = async (left: number): Promise<"lost" | typeof LATE | boolean> => {
    let p: Pace | typeof LATE | null;
    try {
      p = await within((signal) => readPace(o.session, o.id, cursor, { timeoutMs: timeoutFor(left), signal }), left, o.signal);
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      // A refusal of just the optional feed turns it off. Read the run itself below,
      // without retrying the denied endpoint. An explicit stop still wins.
      const answeredNo = unreadable4xx(e);
      if (e.retry === false || (!answeredNo && blocksRetry(e) && !strange(e))) throw e;
      offOnTheWay = answeredNo && strange(e);
      if (e.exit === "network" && !answeredNo) {
        lost(e);
        return "lost";
      }
      // A server with no events read, or one that refuses this read (a cursor it no longer takes, with a code or with
      // none): the run itself, in the pauses of unnamedPause, from here on. A refusal that holds for the run too ends the wait on
      // the run read.
      if (e.exit !== "not_found" && e.exit !== "refused" && !answeredNo) throw e;
      p = null;
    }
    if (p === LATE) return LATE;
    eventsAt = tick();
    // An earlier attempt cannot change the cursor or end this feed. Keep
    // checking the run itself even if the events endpoint stays behind.
    if (p && p.attempt !== null && superseded(p.attempt)) {
      answered();
      delay = Math.max(RUN_POLL_MS, delay);
      if (feed) feed.due_at = eventsAt + delay;
      return tick() - runReadAt >= runEvery();
    }
    if (p === null || p.poll_after_s === undefined) {
      paced = false;
      if (feed) feed.off = true;
      rememberPosition(null);
      delay = RUN_POLL_MS;
      return true;
    }
    answered();
    unnamedFrom = eventsAt;
    if (feed) feed.unnamed_from = unnamedFrom;
    // A page that left rows behind (more) is followed at once only when it brought events and moved the cursor: a page
    // that says more but brings nothing, or names the same place again, keeps the pace (at least PACE_MIN_MS), so a
    // pager that moves nowhere is never read in a tight loop.
    const onward = p.more && p.events.length > 0 && p.next !== null && p.next !== cursor;
    firstEnd = o.checkFirstEnd === true && cursor === null && newestAttempt === 0 && p.id === o.id &&
      p.attempt === 1 && !p.restarted && !p.more && !p.more_expected && p.poll_after_s === null;
    if (p.next !== null) cursor = p.next;
    rememberPosition(cursor);
    stop = p.poll_after_s === null;
    quiet = p.events.length === 0 && (quiet || (p.attempt ?? 0) > newestAttempt);
    inLineNow = p.order_state === "run_paid";
    // What happened since the run was read makes its "can be cancelled" old: the next read of the run says it anew.
    if (p.events.length && last.may_cancel) delete last.may_cancel;
    if (p.agent_events?.length) last.agent_events = p.agent_events;
    o.onPage?.(p);
    const gpuSoon = o.awaitsGpu?.() === true;
    if (o.gpuSeen?.()) gpuSeenAt ??= tick();
    // The GPU runs, and the run as it was last read does not say so yet: it is read at once, so the word waits for no other read.
    wanted = stop || p.order_state !== orderState || (gpuSoon && last.state === "waiting" && gpuSeenAt !== null && tick() - gpuSeenAt < PACE_GPU_FOR_MS);
    const readNow = wanted || tick() - runReadAt >= runEvery();
    orderState = p.order_state;
    delay = onward ? 0 : p.poll_after_s === null ? RUN_POLL_MS : Math.min(gpuSoon ? PACE_GPU_MS : o.paceMaxMs ?? PACE_MAX_MS, Math.max(PACE_MIN_MS, p.poll_after_s * 1000));
    newestAttempt = p.attempt ?? newestAttempt;
    if (feed) {
      feed.quiet = quiet;
      feed.newestAttempt = newestAttempt;
      if (feed.sharedAttempt) feed.sharedAttempt.latest = Math.max(newestAttempt, feed.sharedAttempt.latest);
      feed.cursor = cursor;
      feed.order_state = orderState;
      feed.due_at = eventsAt + delay;
    }
    if (p.events.length || p.restarted) o.onEvents?.(p.events, p);
    return readNow;
  };
  /**
   * The events read, while the run read may already hold a move or an end (pending): a failure that ends the wait (a
   * watch's onLost that gives up, or an error RightNow answered) ends it with that move or end, never without it. HELD
   * says so: the stages since the last events read are not said, the move or the end is.
   */
  const readEventsHeld = async (left: number): Promise<"lost" | typeof LATE | typeof HELD | boolean> => {
    try {
      return await readEvents(left);
    } catch (e) {
      if (pending && e instanceof CliError && !isRunMismatch(e)) return HELD;
      throw e;
    }
  };
  for (;;) {
    if (o.watchDrain && !await o.watchDrain()) return done();
    const by = retry ? Math.min(deadline, o.reconnectEnd?.() ?? Infinity) : deadline;
    const now = tick();
    if (now >= by || o.signal?.aborted) break;
    const runAt = paced && o.runEveryMs !== undefined ? runReadAt + runEvery() : Infinity;
    const eventsDue = paced ? eventsAt + delay : now + delay;
    // During a retry, neither endpoint is due before the full pause. Retry the failed read first.
    const runOnly = paced && (retry ? retry.run : Math.max(now, runAt) < Math.max(now, eventsDue));
    await sleepTo(clock, Math.min(by, retry?.at ?? Math.min(eventsDue, runAt)), o.signal);
    // The first sleep is the caller's (firstSleepMs). Without the events read to pace it, every later read of the run
    // is a pause of unnamedPause apart, never at once.
    if (!paced) delay = unnamedPause(tick() - unnamedFrom, by - tick());
    let left = by - tick();
    if (left <= 0 || o.signal?.aborted) break;
    stop = retry?.final ?? false;
    wanted = false;
    if (paced && !runOnly) {
      const r = await readEventsHeld(left);
      if (r === HELD) return done();
      if (r === "lost") continue;
      if (r === LATE) break;
      // A question, a payment or an end stands on the run alone: it is read right before news, which says that there is nothing to do.
      if (!r && !pending && !due()) continue;
      if (o.watchDrain && !await o.watchDrain()) return done();
      left = deadline - tick();
      if (left <= 0 || o.signal?.aborted) break;
    }
    const inPlace = paced && !wanted && !pending && !retry && !gaveWay ? o.inPlace?.(last) : undefined;
    if (inPlace) {
      gaveWay = true;
      // The run's own read comes soon after this one: a question to the person or a kit that is held stands there alone.
      runReadAt = tick() - Math.max(0, runEvery() - WATCH_RUN_MS);
      // It says less when this fails, and nothing else: the next read of the run hears what is wrong.
      await within(inPlace, Math.min(left, 5_000), o.signal).catch(() => {});
      continue;
    }
    gaveWay = false;
    let d: RunData | typeof LATE;
    try {
      d = await within(async (signal) => withLastStart(o.session, await readForAction(o.session, o.id, { timeoutMs: timeoutFor(left), signal, settings }), last, signal), left, o.signal);
    } catch (e) {
      // A wait RightNow asked for, or a read that did not get through, is waited out. Anything else ends the wait, a 4xx
      // with no code the CLI can read included (the same read gets it again, so waiting it out would only blind the
      // wait), with the move or the end the run read before it showed when it holds one (pending).
      if (!(e instanceof CliError)) throw e;
      try {
        const way = strange(e);
        if (!way && (e.exit !== "network" || blocksRetry(e) || unreadable4xx(e))) throw e;
        // The page on the way refused the run too, so it was no refusal of the events read alone.
        if (way && offOnTheWay) {
          offOnTheWay = false;
          paced = true;
          if (feed) feed.off = false;
        }
        lost(e, true);
      } catch (x) {
        if (pending && x instanceof CliError && !isRunMismatch(x)) return done();
        throw x;
      }
      continue;
    }
    if (d === LATE) break;
    answered();
    settings = observedSettings(o.id) ?? runSettings(d, settings);
    last = d;
    runReadAt = tick();
    looksFrom = looksThere(d) ? looksFrom ?? runReadAt : null;
    onlyWaits &&= d.own_run?.state === "waiting";
    pending = false;
    o.onRead?.(d);
    if ((o.stopOnConflict && offerSuppressed(d)) || nothingToWait(d)) return done();
    const ends = (o.until !== "settled" && progressKey(d) !== key) || (o.until === "settled" ? waitEnds(d, o.first, o.shown, needs()) : settled(d) || asksNow(d, o.shown));
    if (ends && runOnly && !stop && o.runEveryMs !== undefined) {
      // Seen on the run read alone: the events read comes first, so the stages since the last one are said before the
      // move or the end, and none is missed at the end. Lost on the way, both are read again after the pause.
      left = deadline - tick();
      if (left <= 0 || o.signal?.aborted) return done();
      pending = true;
      const r = await readEventsHeld(left);
      if (r === "lost") continue;
    }
    if (ends) return done();
    // RightNow says nothing moves this order any more: the run read is as final as it gets.
    // A parallel wait can learn of a restart during the final run read.
    if (stop && !superseded(newestAttempt)) {
      if (awaitingSettlement(d)) {
        // A finished feed cannot close the order. Follow status at the usual
        // interval within this same deadline, without polling the feed again.
        if (feed) feed.off = true;
        paced = false;
        delay = RUN_POLL_MS;
        continue;
      }
      // After a server restart the first page alone cannot disprove a later
      // attempt. Only the same run's explicit live restart can contradict it.
      const ms = Math.min(1_000, deadline - tick());
      if (firstEnd && feed && ms > 0 && !o.signal?.aborted && o.first.state === "measuring" &&
          d.state === "measuring" && (!d.step || d.step.code === "measuring") && !d.result?.end && !kitOnHold(d)) {
        // A cancelled check must not commit the disputed page.
        feed.cursor = cursor = null;
        feed.order_state = null;
        rememberPosition(null);
        const restarted = await runningAgain(o.session, o.id, ms, o.signal);
        if (superseded(newestAttempt)) continue;
        if (restarted) {
          // Reuse the summary-only wait. Never infer an attempt number.
          feed.off = true;
          paced = false;
          delay = RUN_POLL_MS;
          continue;
        }
      }
      still = true;
      return done();
    }
    const news = due();
    if (news) return { ...done(), news };
  }
  // The time passed while the events read stayed lost after the run read showed a move or an end: the wait ends with
  // it, never with the failure (the next wait reads on from the same place in the events).
  if (retry && !pending && !o.signal?.aborted) throw retry.error;
  return done();
}

/**
 * The first read of a wait, read again within the wait's own time as every later read of the wait
 * is: one that did not reach RightNow, or one RightNow asked this machine to wait on past what a call waits by itself
 * (a 429 or 503 with Retry-After), is read again after the wait RightNow asked for, else after 5 s, then twice as long
 * each time up to a minute, never at once. Every read is bounded by the time left, so a RightNow that does not answer ends the wait at its time, not later.
 * When the time passes, the last failure is thrown with its own code, or, for a read that never came back, a network
 * error that names the same wait (`again`). spent_ms is the time it took when its first try failed (0 when it did not),
 * which the wait after it does not get again. Anything else (a sign-in to make, a run not found) ends it at once.
 * `onLost` hears each failure that is read again, so a person's terminal is never blank while it waits. `until` and spent_ms are on the clock the rest of
 * the wait counts on, its forward-only one (monoOf), so a wall clock set back or on never stretches the first read.
 */
export async function firstRead(o: { session: Session; id: string; until: number; again: Next; signal?: AbortSignal; opening?: boolean; clock?: WaitClock; onLost?: (e: CliError) => void }): Promise<{ first: RunData; spent_ms: number }> {
  const clock = o.clock ?? realClock;
  const tick = monoOf(clock);
  const started = tick();
  let failed = null as CliError | null, tries = 0;
  for (;;) {
    const left = o.until - tick();
    if (left <= 0 || o.signal?.aborted) break;
    let d: RunData | typeof LATE;
    try {
      d = await within((signal) => readForAction(o.session, o.id, { timeoutMs: Math.max(1_000, Math.min(30_000, left)), signal, opening: o.opening }), left, o.signal);
    } catch (e) {
      if (!(e instanceof CliError) || e.exit !== "network" || blocksRetry(e) || unreadable4xx(e)) throw e;
      failed = e;
      tries++;
      const pause = pauseAfter(e, askedS(e) === null ? doubled(tries) : 0);
      o.onLost?.(e);
      // A pause that reaches the wait's end is slept to that end, and the wait ends with this answer: no read goes out
      // at the edge of its time.
      await sleepTo(clock, Math.min(o.until, tick() + pause), o.signal);
      continue;
    }
    if (d === LATE) break;
    return { first: d, spent_ms: failed === null ? 0 : tick() - started };
  }
  if (failed !== null) throw failed;
  throw new CliError("network", "RightNow did not answer before the wait's time was up.", "network", `Nothing changed. Run it again: ${nextLine(o.again)}`, { next: [o.again] });
}

/**
 * Why a wait's first read is read again, as a person reads it before ", for at most <time>": RightNow not reached,
 * RightNow asking this machine to wait (its Retry-After), or any other answer the read could not use yet.
 */
function lostWords(e: CliError): string {
  const asked = askedS(e);
  if (e.code === "network") return "RightNow is not reached. Reading the run again until it answers";
  if (asked !== null) return `RightNow asks this machine to wait ${span(Math.round(asked))}. Reading the run again after that`;
  return "The run could not be read just now. Reading it again until it can be";
}

/**
 * Resume the next MCP wait from the last event in the same API, known workspace and run.
 * An unnamed workspace starts each call from the first page. A refused cursor is discarded.
 * A terminal that shows the run's stages reads them all and keeps none.
 */
const WAIT_CURSORS = new Map<string, {
  cursor: string | null; attempt: number; shared: { latest: number }; readers: number; revision: number;
}>();

/** Within an attempt the first completed read wins, even if the cursor text
 * is unchanged. A confirmed newer attempt supersedes an older one in either order. */
function waitCursor(key: string | null) {
  const entry = key ? WAIT_CURSORS.get(key) ?? { cursor: null, attempt: 0, shared: { latest: 0 }, readers: 0, revision: 0 } : null;
  const revision = entry?.revision;
  if (entry && key) {
    entry.readers++;
    WAIT_CURSORS.set(key, entry);
  }
  const feed: RunFeed = {
    cursor: entry?.cursor ?? null, newestAttempt: entry?.attempt ?? 0, sharedAttempt: entry?.shared,
    order_state: null, off: false,
  };
  return {
    feed,
    finish() {
      if (!entry || !key) return;
      // An ignored page sets the next poll time but never supplies an order state.
      const attempt = feed.newestAttempt ?? 0;
      if ((feed.off || feed.order_state !== null) && attempt === entry.shared.latest &&
          (entry.revision === revision || attempt > entry.attempt)) {
        entry.cursor = feed.off ? null : feed.cursor;
        entry.attempt = attempt;
        entry.revision++;
      }
      // An empty first page of a restart can have no cursor. Keep its attempt
      // so a delayed terminal page cannot settle the next wait.
      if (--entry.readers === 0 && entry.cursor === null && entry.attempt <= 1) WAIT_CURSORS.delete(key);
    },
  };
}

/**
 * How a `run --wait --until done` ended, as a closed word, each with its exit code from the CLI's closed list: the kit
 * is ready (0), the kit is verified (0), no gain was measured (3, as kit pull's no_kit), the run failed (1), the run ended
 * before it could look for a gain to the end (ended: 9, as an order that was stopped or withdrawn), the time ran
 * out while a kit waits on its payment (6, as payment_not_cleared), the time ran out on anything else (7, as a call
 * over MCP whose time is up), RightNow says nothing moves on the run any more while this CLI cannot read where it
 * stands, a state or a step newer than it (still: 9, as a run that ended, since no wait moves it: its run page says
 * where it stands, and a current rightnow reads it), or the person stopped the wait with Ctrl-C (130, never the run:
 * stoppedWait). A read that failed at the end is thrown with its own code, as any wait's is.
 */
export const OUTCOMES = ["kit_ready", "verified", "no_gain", "failed", "ended", "payment", "timeout", "still", "stopped", "review", "question", "machine", ...RUN_NEWS, "news"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_EXIT: Readonly<Record<Outcome, ExitName>> = { kit_ready: "ok", verified: "ok", no_gain: "refused", failed: "failed", ended: "ended", payment: "payment", timeout: "network", still: "ended", stopped: "stopped", review: "payment", question: "network", machine: "network", gpu_started: "network", first_faster: "network", news: "network" };

/** How a wait that ran to its end stands (never stopped: that is the stop's own word). */
export function outcomeOf(w: Waited): Exclude<Outcome, "stopped"> {
  const d = w.data;
  if (w.asks) return "question";
  if (w.needs) return "machine";
  if (w.news) return w.news === "gpu_started" || w.news === "first_faster" ? w.news : "news";
  if (w.atWork !== undefined) return "news";
  // A gain without a kit is a result with nothing more to wait for, as a result whose kit is not sold.
  // Nor did a run that was broken off find anything out, so it is no answer about the model.
  if (d.state === "no_gain") return d.agent_end === "gain_no_kit" || cutShort(d) ? "ended" : "no_gain";
  // A run that ended before a result (its quote ended, withdrawn, declined, stopped, cancelled): its own end, never failed.
  if (endedKind(d) !== null) return "ended";
  if (awaitingSettlement(d)) return "timeout";
  // A final result no kit is sold for needs no further action.
  if (d.kit_not_taken === true) return "ended";
  if (d.state === "failed") return "failed";
  // An order that ended with no kit to come, whatever its state still reads: no_kit is the no-gain end, the rest end it.
  // It is settled too, so it comes before the kit's end.
  if (endedStep(d)) return d.step?.code === "no_kit" ? "no_gain" : "ended";
  if (kitOnHold(d)) return w.still === true ? "still" : "timeout";
  // The measurement stands. A closed sale has neither a buyer step nor a pending payment.
  if (d.step?.code === "sale_not_open" || deliveryLocked(d)) return "ended";
  if (w.settled) return d.state === "verified" ? "verified" : "kit_ready";
  // A locked kit alone does not mean a payment is due or clearing.
  if (unpaid(d) || d.kit_state === "payment_pending" ||
      (atResult(d) && (d.step?.code === "kit_clearing" || d.kit?.state === "payment_pending"))) return "payment";
  // RightNow said nothing moves this order any more, and the run read does not say how it ended: no wait moves it.
  if (w.still === true) return "still";
  // The run waits on its owner for a step newer than this CLI. The wait gives it back at once, and its page says it.
  if (ownerUnread(d) && w.changed) return "review";
  return "timeout";
}

/** How a wait that is over ended, as a person reads it after "Done after 5 s:" or "Ended after 5 s:". */
const OUTCOME_TEXT: Readonly<Record<"kit_ready" | "verified", string>> = {
  kit_ready: "the kit is ready.",
  verified: "the kit is verified.",
};

/** The two steps of an agent at such an end. The kit's own command stands in `next`, and it is the person who wants it or not. */
const KIT_STEP = "Tell the person data.say word for word and show them the result. Ask before you go on with the kit: after a yes, run next.";
/** One question for both choices. Only deploy needs the machine with the GPUs. */
const KIT_TWO_WAYS = "Tell the person data.say word for word and show them the result. Then ask once which of the two in next they want, and run only that one. The first is for the machine with the GPUs. It downloads and checks the kit with deploy. If they type it there themselves, give them the short line, rightnow deploy RUN with this run's ID: the long one is yours. The second is kit pull for download only. It starts nothing and shows any lines for their program (data.after_check).";
const PLAN_HERE = "It fetches the kit here, starts nothing and shows any lines for your program.";
const kitStep = (next: readonly Next[]): string => next[1]?.tool === "rightnow_kit_pull" ? KIT_TWO_WAYS : KIT_STEP;
const KIT_NO_STEP = "Tell the person data.say word for word and show them the result and data.run_url. Then stop.";
/** What an agent does after any other end, once its words are said: with a command in `next`, with a check that only the person can name, or nothing. */
const AGAIN_STEP = "Ask whether they want another run. After a yes, run next: it shows a check, and it orders nothing.";
const CHANGED_STEP = "Ask whether they want another run, and what to change. After a yes, run next with that change: it shows a check, and it orders nothing.";
const AGAIN_OWN_STEP = "If they want another run, start with the same rightnow check as before, --own or --personal included. It orders nothing.";
const CHANGED_OWN_STEP = "If they want another run, ask what to change. Then make a rightnow check with it, --own or --personal as before. It orders nothing.";
const CHANGED_ALONE_STEP = "If they want another run, ask what to change. Then make a fresh rightnow check with it. It orders nothing.";
const OTHER_RULE_STEP = "Ask whether they want another run with that rule. After a yes, run next: it shows a check, and it orders nothing.";
/** In place of "run next", where nobody said whose run it was. */
const WHOSE_STEP = "Ask too whether it is for their company's GPUs or for their own use on their own computer: each has its own total. For their company run data.if_yes. For their own use run that line with --personal in place of --own. It shows a check, and it orders nothing.";
const OTHER_RULE_ALONE_STEP = "If they want another run with that rule, start with the same rightnow check as before and --answers as_accurate, --own or --personal included. It orders nothing.";
const UNPAID_STEP = "If they want a new run, make a fresh rightnow check in this workspace. Never send the old submission again.";
const SETTINGS_STEP = "Show them the settings in data.live.agent_work.settings too. They apply them themselves: change nothing for them.";
const PASTE_STEP = "Show them data.live.agent_work.settings.paste.text as it stands, in a block of its own. They paste it themselves: change nothing for them, and do not run it.";

/**
 * What an agent says at the end of a run, and the one thing that it does then: what happened, the money, why, and what
 * comes next, in the words of the notes beside it. Null while the run goes on, is held or looked at, or where two
 * readings of it differ. Every end has both, or it reads as no answer.
 */
function endTold(d: RunData, told: ReturnType<typeof reportedRun>, next: readonly Next[], fixed: boolean, whose = false): { say: string; next_step: string } | null {
  const access = runAccess.get(d);
  // Before what keeps the rest of an end back: a kit that we took back is no open question, whatever else is unread beside it.
  if (calledBack(d)) return { say: takenBackSay(d).join(" "), next_step: next.length
    ? "Tell the person data.say word for word and show them the result and data.run_url. Use next only if they ask to read the status again." : KIT_NO_STEP };
  if (underReview(d) || kitOnHold(d) || reviewResultOnly(d) || nothingToWait(d) || awaitingSettlement(d) || access?.measurementReview) return null;
  const outcome = outcomeOf({ data: d, changed: false, previous_state: d.state, waited_s: 0, settled: settled(d) });
  if (outcome === "kit_ready" || outcome === "verified") return { say: OUTCOME_TEXT[outcome].replace(/^the /, "Your "), next_step: next.length ? kitStep(next) : KIT_NO_STEP };
  if (outcome !== "no_gain" && outcome !== "failed" && outcome !== "ended") return null;
  const kind = endedKind(d), ours = ourEnd(d), money = told.money_note ?? null, first = noGainNext(d), again = whose || next.length > 0;
  const face = d[END_FACE];
  if (face && d.end_name && told.says) {
    const title = facedTitle(d), say = [title === UNTRIED.head ? "This run is over." : `${title}.`, told.says.fact, money ?? faceMoney(d).join(" "),
      told.gain_note, told.why_note?.replace(told.says.fact, "").trim(), facedNext(d, face)].filter(Boolean).join(" ");
    return { say, next_step: "Tell the person data.say and show them data.run_url." + (whose ? ` Ask whether they want another run. ${WHOSE_STEP}` : again ? " Ask before checking again." : "") };
  }
  const heading = endHeading(d) ?? (kind !== null ? stateWords(d) : d.live?.result === "ended_ours" ? END_NAMES.ours.toLowerCase() : null), head = heading === null || heading === "ended" || heading === "failed" ? "This run is over." : `This run is over: ${heading}.`;
  // The advice stands last, also where the note begins with it.
  const why = told.why_note ?? null, led = first.first && first.next && why?.startsWith(`${first.next} `) ? [why.slice(first.next.length + 1), first.next] : [why];
  const parts: (string | null | undefined)[] = d.our_look ? lookLines(d.our_look)
    // RightNow ended it and nobody cancelled it, so no heading says so.
    : ours ? ["This run is over.", ...ourEndLines(ours, ownNeverBegan(d.own_run, false)), money, ...(settledEndLines(d, kind) ?? [])]
    : kind === "stopped" || kind === "cancelled" ? [OWN_END[kind], money ?? plainEnd(d, kind, fixed)]
    : kind === "quote_ended" ? [head, UNPAID_END]
    : kind !== null ? [head, plainEnd(d, kind, fixed), money]
    : d.state === "no_gain" ? [head, money ?? noGainText(d, false), told.gain_note, ...led, ownPaused(d) ? pausedLines(d).join("\n") : null]
    : d.state === "failed" ? [head, money ?? plainEnd(d, null, fixed), ...(ownPaused(d) ? [why, told.failure_note] : [told.failure_note, why])]
    : d.kit_not_taken === true ? [plainEnd(d, null, fixed), money]
    : deliveryLocked(d) ? ["The access to your kit is locked. Check it on the run page. Do not pay again.", money]
    : d.step?.code === "sale_not_open" ? ["This run is over. Its kit is not for sale.", money] : [head, plainEnd(d, null, fixed), money];
  // The step says it itself, and an agent asks before it.
  const lines = parts.map(x => x?.replace(FRESH_CHECK, "").trim()).filter((x): x is string => !!x);
  const noKit = noKitEnd(d) && !d.our_look && kind !== "withdrawn" && kind !== "declined" && kind !== "quote_ended";
  if (noKit && !/\bno (?:kit|faster version)\b/i.test(lines.join(" "))) lines.splice(1, 0, "There is no kit.");
  // The sentence after the heading can begin with the heading itself.
  if (heading !== null && lines[0] === head && lines.slice(1).join(" ").toLowerCase().includes(`${heading}, so there is no kit`)) lines[0] = "This run is over.";
  // Behind what is there to be copied, the next sentence begins on a line of its own.
  const settings = told.live?.agent_work?.settings, copied = settings ? `\n${settingsCopy(settings)}` : null;
  const say = lines.reduce((all, line) => (all === "" ? line : `${all}${(copied !== null && all.endsWith(copied)) || (money?.includes("\n") && all.endsWith(money)) ? "\n" : " "}${line}`), "");
  const same = say.includes(SAME.slice(0, -1)) || say.includes(SAME_NOW) || say.includes(SAME_FROM), advised = endWords(d)?.next != null || first.next !== null;
  const own = !!d.own_run || ours === "machine_gone", lapsed = kind === "quote_ended" || d.withdrawn_reason === "quote_lapsed" || d.withdrawn_reason === "unquoted_lapsed";
  // On their own GPUs a finished comparison leaves one other way, or none: the same run would cost again and find the same.
  const done = first.first && d.runs_on === "theirs", other = first.next !== OTHER_RULE ? "Then stop." : whose ? `Ask whether they want another run with that rule. ${WHOSE_STEP}` : again ? OTHER_RULE_STEP : OTHER_RULE_ALONE_STEP;
  const then = lapsed ? UNPAID_STEP : d.our_look || ownPaused(d) ? "Then stop." : done ? other : own ? (advised && !same ? CHANGED_OWN_STEP : AGAIN_OWN_STEP)
    : again ? (advised && !same ? CHANGED_STEP : AGAIN_STEP) : advised ? (same ? "Then stop." : CHANGED_ALONE_STEP) : "Then stop.";
  // Its link stands in the words already where they ask to write.
  const write = told.report_note && !say.includes("/dashboard/support");
  return { say, next_step: [`Tell the person ${write ? "data.say and data.report_note" : "data.say"} word for word and show them data.run_url.`,
    modelMissing(d) ? `This line gets the model on that computer: ${modelMissing(d)}` : null,
    d.agent_end === "settings_only" && settings ? settings.paste ? PASTE_STEP : SETTINGS_STEP : null, then].filter(Boolean).join(" ") };
}

/** Said wherever a wait ends at its time limit with nothing wrong: an agent must not read the end of a wait as a fault. */
export const WAIT_ENDED = "This is not a failure: the wait reached its time limit.";

/**
 * Said when a wait for the end stops on a run RightNow says nothing moves any more, and the run read does not say how it
 * ended: waiting again would only return at once, so the run page is the way on.
 */
export const STILL_TEXT = "RightNow says nothing moves on this run any more. Its run page says where it stands.";

// Only a completed event feed can say that nothing else will change.
const UNREAD_TEXT = "This CLI cannot read the run state or next step. Check the run page.";
export const STILL_UNREAD_TEXT = `RightNow reports no further changes. ${UNREAD_TEXT} ${upgradeAdvice()}`;

const OWNER_UNREAD_TEXT = "The run page shows the next step.";

/** The kit state is deliberately separate. It can be unknown on a run with no kit. */
const unreadRun = (d: RunData): boolean => d.state === "unknown" || d.step?.code === "unknown";

/**
 * The same wait again: until done when `until` (the wait for the end, and the one wait every result names while a step
 * is the person's), else for one move. Over MCP a call that asked for a longer wait (`timeout`) keeps asking for it.
 */
function waitAgain(id: string, until: boolean, timeout?: number, shown?: string, told?: Told | typeof NEED_TOLD, saidTo?: number, cursor?: string): Next {
  // A wait that was told of the first faster version speaks on only with a number beside it, so a script that names that word alone goes on in one piece.
  const heard = until && saidTo !== undefined && (saidTo > 0 || told === "first_faster") ? saidTo : undefined;
  return nextStep(["run"], { name: "id", value: id }, { wait: true, until: until ? "done" : undefined, timeout, "question-shown": shown, told: until ? told : undefined, heard, "news-cursor": cursor });
}

/** `--news-exit 0`, only on a wait for the end: the exit of every other end stays as it is. */
export function newsExit(p: Parsed): boolean {
  const exit = str(p, NEWS_EXIT);
  if (exit !== undefined && (exit !== "0" || !bool(p, "wait") || str(p, "until") !== "done")) throw usage("--news-exit takes 0 and goes with --wait --until done.", "Run the returned next as it is.");
  return exit !== undefined;
}

/** Nothing is open, asked, held, paid or pressed: the run works or stands in line, and whoever waits has only to wait. */
const goesOn = (d: RunData): boolean => ["running", "queued"].includes(goingWords(d) ?? "") && (d.waiting_on === "none" || d.waiting_on == null) && d.step?.ending !== true
  && ![unreadRun, unpaid, ownerUnread, underReview, kitOnHold, waitingReview, conflictingKitEnd, reviewResultOnly, nothingToWait, awaitingSettlement, endedStep, lastStart, notTaken].some(is => is(d))
  && endedKind(d) === null && !d.question && !runAccess.get(d)?.measurementReview && !runAccess.get(d)?.costConflict;
/** What an agent's wait says of such a run at its own limit: one bounded read more, for the sentence alone. Undefined: only the limit is said, as before. */
async function atWorkSay(session: Session, d: RunData, signal?: AbortSignal): Promise<string | undefined> {
  if (!goesOn(d)) return undefined;
  if (goingWords(d) === "queued") return atWorkSays({ in_line: true });
  let read: RunData | typeof LATE = LATE;
  try { read = await within(stop => withDetail(session, d, stop, { timeoutMs: LOOK_MS, retry: false }), LOOK_MS, signal); } catch (e) { if (isRunMismatch(e)) throw e; }
  const now = read === LATE ? d : read, live = now.live;
  // A stop, a hold or an end that only the detail shows.
  if (!goesOn(now) || (live && live.phase !== "running")) return undefined;
  const quiet = silentSays(live?.sign, Date.now(), "utc");
  if (quiet) return quiet;
  const work = live?.agent_work, since = live?.started_at && !live.started_again ? Math.floor((Date.now() - Date.parse(live.started_at)) / 60_000) * 60 : 0, rows = live?.tries ?? [];
  const tries = work?.tries ?? (rows.length < 200 && rows.every((t, i) => t.n === i + 1) ? rows.length : 0);
  return atWorkSays({ ...(since >= 60 && { seconds: since }), original: typeof work?.original_ms === "number" || (d.agent_events ?? []).some(e => e.word === "original_measured"), ...(tries && { tries }) });
}
const WAIT_LIMIT_STEP = "Tell the person that only this wait reached its limit, not the run. Then run next.";
/**
 * A wait's result. shown.here: whether this machine serves kits (Io.servesKits), so a ready kit names its pull here, or
 * the deploy for the Linux machine with the GPUs.
 */
function waitedResult(w: Waited, until = false, shown: { viewed?: boolean; watched?: boolean; report?: string; timeout?: number; here?: boolean; fixed?: boolean; question?: string; /** What this agent's person has heard of the run by now. */ told?: Told | typeof NEED_TOLD; cursor?: string; /** The number of the last thing said of the run before this wait. */ saidTo?: number; /** News ends this wait with 0. */ newsWell?: boolean } = {}): Result {
  w = { ...w, data: finalReading(w.data) };
  const id = w.data.id;
  const here = shown.here !== false;
  if (reviewResultOnly(w.data) || nothingToWait(w.data)) return runResultOf(w.data, runText(w.data, here, shown.fixed === true), here, false, shown.fixed === true, until && shown.watched === undefined);
  const outcome = until ? outcomeOf(w) : null;
  // A run RightNow says nothing moves any more, read in a state this CLI does not know: settled for an agent that waits
  // while data.settled is false, and said as still, so no wait is named again.
  const still = outcome === "still";
  const line = w.news ? newsSays(w.news, w.data.runs_on === "theirs") : w.atWork;
  const news = line === undefined ? null : [...(w.said ?? []).map(e => e.says), line].join(" ");
  const data = { ...reportedRun(w.data), ...(w.changed && backInLine({ state: w.previous_state }, w.data) && { why_note: backNote(w.data) }), changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled || still, ...(still ? { still: true } : {}), ...(outcome ? { outcome } : {}), ...(outcome === "machine" && { next_step: ownNeedsStep(w.data) }), ...(news !== null && { say: news, next_step: NEWS_STEP }), ...(ownerUnread(w.data) ? { review_required: true } : {}) };
  const pull = pullNext(w.data, here);
  const person = unpaid(w.data);
  const asks = w.asks ? w.data.question : undefined;
  // The next wait is told which question was shown, so it goes on until that one is answered.
  const again = waitAgain(id, until || person, shown.timeout, w.data.question?.id, shown.told, shown.saidTo, shown.cursor);
  // A settled run needs no more polling. After an unpaid expiry, only offer a workspace read.
  const over = w.settled || still || outcome === "review" || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed" || endedKind(w.data) !== null;
  const onward = over ? endSteps(w.data) : { next: [again] }, ifYes = onward.ifYes;
  const next = over ? [...pull, ...expiredNext(w.data, shown.fixed === true), ...onward.next] : [...pull, again];
  if (over && !asks && !person) Object.assign(data, endTold(w.data, data, next, shown.fixed === true, !!ifYes));
  if (!over && !asks && !person && !news && awaitingSettlement(w.data) && !kitOnHold(w.data) && !runAccess.get(w.data)?.costConflict && !data.review_required) {
    const paid = [data.live?.phase === "ended" ? data.live.money : null, data.one_job?.cost].find(wholeAmounts);
    if (paid) Object.assign(data, {
      say: `${usd(paid.held_cents!)} was held, ${usd(paid.charged_cents!)} was charged and ${usd(paid.returned_cents!)} was returned.`,
      next_step: kitMaking(w.data) ? "Tell the person data.say and data.kit_note. Then run next." : "Tell the person data.say. Then run next.",
    });
  }
  // A run may last longer than the wait an agent gave it: the agent runs the same wait again, and its person hears that only the wait ended.
  if (!over && !asks && (outcome === "timeout" || (outcome === null && !w.changed))) Object.assign(data, { next_step: (data as { next_step?: string }).next_step ?? WAIT_LIMIT_STEP });
  // In a terminal: the run's block (its page only when the wait did not say it already), one marked line for how the
  // wait ended, then the one Next line. A wait for the end that stops on the person's step says so under their mark,
  // and their step comes in its own block after it (emit adds it), so no second command to wait with is printed beside
  // it. A watch already said the end on its last line, and says the run's page once more at the end, before the pull
  // (the reference CLI's last line names the run's page too): a watch of hours scrolls its first line away.
  const m = marks();
  const after = span(w.waited_s);
  // The run's own time, when its page says it. The wait's own says nothing about a run that was over before it began.
  const began = Date.parse(w.data.live?.started_at ?? ""), over_at = Date.parse(w.data.live?.ended_at ?? "");
  const itRan = over_at > began ? ` It ran ${span(Math.round((over_at - began) / 1000))}.` : "";
  const ended = !w.changed && w.waited_s < 2 ? "This run is over" : `Ended after ${after}`;
  // An order that ended has no wait to run again, as next says.
  const waitAgainLine = person || over ? [] : [`Next: ${nextLine(again)}`];
  // A run that ended before a result (withdrawn, stopped, its quote ended) and no gain are ends with an outcome: both end
  // neutral, never under the failed mark, and the end says which.
  const kind = endedKind(w.data);
  const ending = outcome === "kit_ready" || outcome === "verified" ? `${m.done} Done after ${after}: ${OUTCOME_TEXT[outcome]}`
    : kind !== null ? `${m.going} ${ended}: ${endedWord(w.data, kind)}.${itRan}`
    : outcome === "ended" && w.data.kit_not_taken === true ? `${m.going} ${ended}: no kit is sold for this result.${itRan}`
    : outcome !== null && w.data.state === "no_gain" ? `${m.going} ${ended}: ${endHeading(w.data) ?? END_NAMES.no_gain.toLowerCase()}.${itRan}`
    : outcome === "failed" ? `${w.data.our_look ? m.going : m.failed} ${ended}: ${endHeading(w.data) ?? "failed"}.${itRan}`
    : still ? `${m.going} Stopped waiting after ${after}. ${unreadRun(w.data) ? STILL_UNREAD_TEXT : STILL_TEXT}`
    : outcome === "review" ? `${m.wait} This run is waiting for its owner, so this command stopped. ${OWNER_UNREAD_TEXT}` : null;
  // A wait for the end on a kit whose payment clears ends when the payment starts clearing, or at its time limit: the
  // line says what it waits for, true either way, never that the time limit was reached.
  const notDone = ownerUnread(w.data) ? `${m.wait} Not done after ${after}. This run is waiting for its owner. ${OWNER_UNREAD_TEXT}` : !kitOnHold(w.data) && w.data.step?.code === "kit_clearing" ? `${m.going} Not done after ${after}: ${STEP_WORDS.kit_clearing}.` : `${m.going} Not done after ${after}. ${WAIT_ENDED}`;
  const lines = asks
    ? [`${m.wait} Stopped waiting after ${after}: RightNow's engine asks you something. The run goes on.`]
    : outcome === "machine"
    ? [`${m.wait} Stopped waiting after ${after}: the run needs you at your own machine.`, ...waitAgainLine]
    : news !== null
    ? [`${m.going} ${news}`, ...waitAgainLine]
    : outcome
    ? over
      ? shown.watched || ending === null ? [] : [ending]
      : person
        ? [`${m.wait} Stopped waiting after ${after}: the next step is yours.`]
        : [notDone, ...waitAgainLine]
    : w.changed
      ? [`${runMark(w.data, m)} Moved after ${after} (it was ${w.was ?? workedWords(w.previous_state)}).`, ...waitAgainLine]
      : w.settled
        ? [`${runMark(w.data, m)} Nothing left to wait for on RightNow's side.`]
        : [`${m.going} Did not move in ${after}. ${WAIT_ENDED}`, ...waitAgainLine];
  const pageAgain = shown.watched && over ? [`View the run at ${w.data.run_url}`] : [];
  const pullAfter = pullLine(w.data, here);
  // An unpaid kit moves only once the person pays on the run's page: the agent shows them that page, then waits again.
  return {
    command: "run",
    data, cardNote: runLengths(w.data)[0],
    text: [runBlock(w.data, !shown.viewed, here, shown.fixed === true, shown.report ? { shown: shown.report } : undefined), ...lines, ...pageAgain, ...(pullAfter ? [pullAfter] : [])].join("\n"),
    // The person's block names the same wait as next, with the --timeout this wait was given.
    ...(asks ? { human: askPerson(w.data, asks, again) } : person ? { human: payFor(w.data, again) } : {}),
    ...(next.length ? { next } : {}), ...(ifYes && { ifYes }),
    ...(outcome ? { exit: news !== null && shown.newsWell ? "ok" : OUTCOME_EXIT[outcome] } : {}),
    // This gain is confirmed. It has no kit, so the outcome and its exit stay what a script knows.
    ...(outcome === "no_gain" && w.data.agent_end === "settings_only" && { exitMeans: "The gain comes from settings alone, so there is no kit. This command did not fail." }),
  };
}

// Stopping a local read does not tell us whether the run started or is still active.
function afterLocalStop(d: RunData | null): string {
  if (!d) return "No status received. No stop request was sent.";
  return settled(d) || endedStep(d) ? "Check the run page for the final status." : "No stop request was sent.";
}

/**
 * A wait the person stopped with Ctrl-C offers the exact same wait again. It never says the wait
 * reached its time limit. data.stopped says it was stopped, a wait for the end says so as its outcome (stopped), and it
 * exits 130 (EXIT.stopped).
 */
function stoppedWait(w: Waited, until: boolean, timeout?: number, told?: Told | typeof NEED_TOLD, saidTo?: number, cursor?: string): Result {
  // A normal owner handoff can wait until done. An interruption must preserve even the shorter one-change wait.
  const again = waitAgain(w.data.id, until, timeout, undefined, told, saidTo, cursor);
  return {
    command: "run",
    data: { ...reportedRun(w.data), changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled, ...(until ? { outcome: "stopped" } : {}), stopped: true },
    text: `${marks().going} Stopped waiting after ${span(w.waited_s)}. ${afterLocalStop(w.data)}\nNext: ${nextLine(again)}`,
    next: [again],
    exit: "stopped",
  };
}

/**
 * A wait the person stopped before its first read came back. The run status is unknown.
 * A wait for the end (`until`) says stopped as its outcome too.
 */
function stoppedEarly(id: string, again: Next, until = false): Result {
  return { command: "run", data: { id, ...(until ? { outcome: "stopped" } : {}), stopped: true }, text: `${marks().going} Stopped. ${afterLocalStop(null)}\nNext: ${nextLine(again)}`, next: [again], exit: "stopped" };
}

/**
 * A watch the person stopped with Ctrl-C, or an MCP cancel (main.ts exits 130 after it). The block
 * says how to come back, as the reference CLI's detached run does. The run's page, the line that follows it again, and
 * its log from the last complete event page.
 */
function stoppedWatch(id: string, d: RunData | null, m: MarkSet, io: Io): Result {
  const watch = runWatch(id);
  const after = readPosition();
  const logs = logsStep(id, true, null, after);
  const notice = `${m.going} Stopped following. ${afterLocalStop(d)}`;
  const links = [
    ["View", d?.run_url ?? (scopedRead() ? null : runPage(id))],
    ["Follow", nextLine(watch)],
    ["Logs", nextLine(logs)],
  ] as const;
  const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
  const compact = rows(links);
  // Keep the page and each command intact on a line of their own when the labels no longer fit.
  const choices = width && compact.some(line => Bun.stringWidth(line) > width)
    ? links.flatMap(([label, value]) => value ? [label + ":", value] : []) : compact;
  return {
    command: "run",
    data: d ? { ...reportedRun(d), following: false } : { id, following: false },
    text: personsScreen()
      // The page was named when the watch began. A run that waits for its owner, or whose end is not read yet, keeps its own words.
      ? `${d && !settled(d) && !endedStep(d) && !unpaid(d) ? `${m.going} Stopped following. The run goes on.` : notice}\nFollow it again:\n${nextLine(watch)}`
      : [width ? fitHint(notice, width) : notice, ...choices].join("\n"),
    // A new watch replays the stages. Only logs can continue after a confirmed event page.
    next: after ? [watch, logs] : [watch],
    exit: "stopped",
  };
}

/** Whether a failure already names the watch to follow the run again (watchEnds put it there): its argv carries --watch. */
const namesWatch = (e: CliError): boolean => (e.next ?? []).some((n) => n.argv.includes("--watch"));

/**
 * A failure that ends a watch, as logs --follow ends: the same error, code and exit, with the same watch as its last
 * next step (the run lives on RightNow, so following it again loses nothing), and that line for a person under the hint.
 */
function watchEnds(e: unknown, id: string): unknown {
  if (!(e instanceof CliError) || isRunMismatch(e) || blocksRetry(e) || namesWatch(e)) return e;
  // A sign-in the CLI cannot make by itself (a fixed RIGHTNOW_TOKEN, refused with no human block): the watch ends with
  // the error as it is, and no next step. Following the run again would answer the same sign-in error at once.
  if ((e.code === "signed_out" || e.code === "token_expired") && e.human === undefined) return e;
  const again = runWatch(id);
  const out = new CliError(e.code, e.message, e.exit, e.hint, { next: [...(e.next ?? []), again], data: e.data, human: e.human });
  return Object.assign(out, { person: `${personHint(e, "run")}\nNext: ${nextLine(again)}` });
}

/** The done mark as the terminal draws it. */
export const tick = (env: Env = process.env, platform: string = process.platform): string => marks(env, platform).done;

/** The line that follows a run again: `rightnow run RUN --watch`. Watch is not an MCP flag, so the step has no tool form. */
export const runWatch = (id: string): Next => ({ ...nextStep(["run"], { name: "id", value: id }, { watch: true }), tool: null });

// Steps a watch line need not repeat: its state says them, or the run's own block and Next line do at the end.
const WATCH_QUIET: readonly string[] = ["measuring", "ended", "quote_ended", "no_kit", "done", "pull_kit", "sale_not_open"];

/** The person's step. After a result, a missing step cannot confirm an offer. */
const beforeFunding = (d: RunData) => d.state === "waiting" && ["pay_run", "start_run", "add_funds"].includes(d.step?.code ?? "")
  ? { before_start: beforeStart(d.runs_on === "theirs") } : {};
const personStep = (d: RunData, m: MarkSet, width = 80): string => {
  const code = d.step && d.step.code !== "unknown" ? d.step.code : null;
  const notice = beforeFunding(d).before_start;
  return (notice ? fitHint(notice, width) + "\n" : "") + `${m.wait} Your step: ${code !== null ? STEP_WORDS[code] : "check the run page"}`;
};

/**
 * One line of a wait or a watch: the run's mark as its state reads (done, the person's step, failed, still going), the
 * state, the kit, and the next step when it says something more. A step only a person takes is never folded into it:
 * with `person`, a run that waits on one gets it on a second line under the person's mark, so it is painted as theirs
 * (a wait says it so). The offer's readout precedes that step. A watch says both separately with the run's page.
 */
function watchLine(d: RunData, m: MarkSet, person = false, report?: string, width = 80): string {
  const st = d.step && d.step.code !== "unknown" && !WATCH_QUIET.includes(d.step.code) && !unpaid(d) ? d.step : null;
  const step = visibleStep(d, st);
  const kit = d.step?.code === "buy_kit" && unpaid(d) && runAccess.get(d)?.detailed ? "offered" : kitWords(d);
  const status = kit === "ready" && runAccess.get(d)?.measurementReview
    ? `kit ${d.state === "verified" ? "verified" : "ready"}, result unconfirmed`
    : `${stateWords(d)}${withKit(d, kit)}`;
  const line = `${runMark(d, m)} ${status}${step ? `, ${step.replace(/^\s*next step: /, "")}` : ownerUnread(d) ? ", waiting for its owner. The run page shows the next step" : ""}`;
  return person && unpaid(d) ? [line, ...(report ? [report] : []), personStep(d, m, width)].join("\n") : line;
}

/**
 * Says how the run goes on each time it begins to wait for the customer's own machine, or waits for it in another way, and
 * once that their kit is made and starts once more. `here`: the reader sits at the window that lends that machine.
 */
function tellsOwn(say: (line: string) => void, width: number, here = false): (d: RunData) => void {
  let told = "";
  return d => {
    const more = onceMore(d) && (here || canTellNews(d)), ours = here && more, waits = !ours && ownSay(d, hereWords, here).length > 0;
    const now = waits ? `${goingWords(d)} ${ownMove(d.own_run)} ${lastStart(d)?.until}` : more ? "once more" : "";
    const made = ours ? `${KIT_ONCE_MORE} Leave this window open until then.` : newsSays("last_start");
    if (now !== "" && now !== told) say(waits ? ownLines(d, width, here).join("\n") : fitHint(`  ${made}`, width));
    told = now;
  };
}

/** One human view of a checked kit offer, whether reconnecting with --watch or a bounded wait. */
function offerReport(d: RunData, io: Io, session: Session): string | undefined {
  if (io.json || d.step?.code !== "buy_kit" || !unpaid(d)) return;
  return runBlock(d, false, io.servesKits !== false, session.fixed, { offer: true }) || undefined;
}

/** Whether a wait's and a watch's own lines go to stderr as they happen: only when stderr is a terminal and --json is off. */
const live = (io: Io): boolean => !io.json && io.tty?.err === true;

/**
 * Writes a wait's and a watch's own lines to stderr, painted by their marks, only when stderr is a terminal: nothing in
 * a pipe, under --json or over MCP. The result on stdout (emit, core/output.ts) still says what matters there. The live
 * line (core/live.ts), when one is drawn, is erased first and drawn again under the new line, so a line that stays
 * never lands on it.
 */
const sayTo = (io: Io, m: MarkSet, status?: LiveLine) => (line: string): void => {
  if (!live(io)) return;
  status?.clear();
  io.err(paintLines(line, colourOn(true), m));
  status?.draw();
};

/**
 * Whether the result on stdout may leave out what a wait or a watch already said live (the run's page, a watch's end):
 * only when stdout is the same terminal. When stdout goes to a file or a pipe, the person keeps the run page link there.
 */
const saidHere = (io: Io): boolean => live(io) && io.tty?.out === true;

/**
 * The run's stages as its page names them, in the order a run goes through them: each of the server's closed stages
 * (logs/logs.ts holds the list) reads as its phrase (run-live.ts stagePhrase: queued is "Waiting for a GPU", kernel work
 * and serving setup are both "Optimizing"), and stages that share a phrase are one line. A stage outside the list names
 * nothing.
 */
const PHASES: readonly string[] = [...new Set(RUN_STAGES.map((st) => stagePhrase(st)!))];
const phaseOf = (stage: string): string | null => stagePhrase(stage);

/** The statuses a stage line may name: the run's own closed words. */
const STAGE_STATUSES: readonly string[] = RUN_STATUSES;
// The run's own closed steps, as the server keeps them: an event whose step is outside them still counts for its time.
// The machine that came is one too: it only parts the wait for a GPU from the preparing (run-usual.ts).
const STAGE_STEPS: ReadonlySet<string> = new Set(RUN_STEPS.filter(step => step !== "gpu_running"));

/** A stage line's first column: as wide as the longest phrase ("Measuring the original"), so a watch's lines line up. */
const STAGE_W = Math.max(...PHASES.map((x) => x.length));

interface StageSeen {
  first: number | null;
  last: number | null;
  status: string | null;
  eta_s: number | null;
  /** When the event the line names happened. */
  step_at: number | null;
  failed: boolean;
  gpu: string | null;
  /** Which step our agent began last, and when. Null on every other run. */
  work: { step: WorkStep; at: number | null } | null;
}
/** Those words where a clock or nothing follows them, so without their full stop. */
const workLine = (step: WorkStep): string => workSays(step).slice(0, -1);
/** Whether a line says them: its clock counts from when that step began, so it says already how long nothing changed. */
const saysWork = (line: string): boolean => (["working", "judging"] as const).some(step => line.includes(workLine(step)));

/** A host event's GPUs ("1x B200"), only from a GPU name of the run host's shape and a whole count. */
function hostGpu(e: RunEvent): string | null {
  if (e.gpu === null || !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(e.gpu)) return null;
  return e.count !== null && Number.isInteger(e.count) && e.count >= 1 && e.count <= MAX_GPUS ? `${e.count}x ${gpuWords(e.gpu)}` : null;
}

/** A server time in milliseconds, or null when it did not read. */
const timeOf = (at: string | null): number | null => {
  if (at === null) return null;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
};

export interface StageLine {
  line: string;
  /** When it happened by the server's clock (ms), for a line that stays in a pipe or a log. Null when no time read. */
  at: number | null;
}

/**
 * A run's stages as a watch draws them, as a tree under the run's own line, by the phrases its page says (PHASES): from
 * the events read, by the server's own rule (the console's run page reads the same), a stage is finished once a later
 * stage has events, or once the run has ended. A finished stage is one line that stays, under the done mark (the failed
 * mark when one of its events failed, or when the run failed in it), with how long it took by the server's clock, its
 * first event to its last. The stage under way is the live line in a terminal, or a line each time it says something new
 * anywhere else. A line names the stage's phrase, its status, the time left and its GPUs: never a step's own word, which
 * stays in --json and in rightnow logs --json. While our agent works, the stage under way says in a sentence which of its
 * two steps goes on, and since when.
 */
export function stageList(m: MarkSet, onRestart?: (attempt: number | null) => void) {
  const track = trackAttempts(), timed = runClock();
  const keys = new Set<string>();
  const seen = new Map<string, StageSeen>();
  const said = new Set<string>();
  let goingSaid = "";
  const current = (): string | null => PHASES.reduce<string | null>((at, ph) => (seen.has(ph) ? ph : at), null);
  const reset = (): void => {
    keys.clear();
    seen.clear();
    said.clear();
    goingSaid = "";
  };
  const person = personsScreen();
  // A person watched the stage's clock run until the next stage began, so the line that stays counts to there too.
  const endOf = (phase: string, s: StageSeen): number | null => {
    const next = person ? PHASES.slice(PHASES.indexOf(phase) + 1).map(p => seen.get(p)?.first ?? null).find(t => t !== null) : undefined;
    return s.last === null || next == null ? s.last : Math.max(s.last, next);
  };
  const took = (s: StageSeen, end = s.last): string | null => (s.first !== null && end !== null && end - s.first >= 1_000 ? span(Math.round((end - s.first) / 1_000)) : null);
  // The time left as the stage's own estimate says it. With `now` (the live line) it counts down from when the event
  // that said it happened, and says nothing once the estimate has run out; a line that stays (going) keeps the estimate
  // as sent. A clock behind the server's counts no time gone, as the time the stage has run does.
  const left = (s: StageSeen, now?: number): string | null => {
    if (s.eta_s === null) return null;
    if (now === undefined) return `~${Math.round(s.eta_s / 60)} min left`;
    const rest = s.eta_s - Math.max(0, now - (s.step_at ?? s.first ?? now)) / 1_000;
    return rest >= 60 ? `~${Math.ceil(rest / 60)} min left` : rest > 0 ? "under a minute left" : null;
  };
  const detail = (s: StageSeen, now?: number): string[] =>
    [s.status !== null && s.status !== "started" ? s.status : null, left(s, now), s.gpu].filter((x): x is string => x !== null);
  const line = (mark: string, phase: string, parts: readonly (string | null)[]): string =>
    `  ${mark} ${phase.padEnd(STAGE_W)}  ${parts.filter((x): x is string => x !== null).join("  ")}`.trimEnd();
  return {
    /** The attempt is over and the run waits again: no stage of it is under way any more. */
    reset,
    /** Takes a read's events, each once. True when one of them was new. */
    add(events: readonly RunEvent[], page?: Attempt): boolean {
      // A new attempt can return to an earlier stage. The restart flag can stay set across pages.
      const progress = page && track(page);
      if (progress === "previous") return false;
      if (progress === "restart") {
        reset();
        onRestart?.(page!.attempt);
      }
      let fresh = false;
      for (const e of events) {
        const at = timed(e), phase = phaseOf(e.stage);
        if (phase === null) continue;
        const key = JSON.stringify([e.source, e.seq, e.at_utc, e.stage, e.step, e.status]);
        if (keys.has(key)) continue;
        keys.add(key);
        fresh = true;
        const s = seen.get(phase) ?? { first: null, last: null, status: null, eta_s: null, step_at: null, failed: false, gpu: null, work: null };
        const t = timeOf(at);
        if (t !== null) {
          s.first = s.first === null ? t : Math.min(s.first, t);
          s.last = s.last === null ? t : Math.max(s.last, t);
        }
        if (e.status === "failed") s.failed = true;
        // An event of a step outside the closed lists changes nothing the line says: only its time counts.
        if (STAGE_STEPS.has(e.step)) {
          s.status = STAGE_STATUSES.includes(e.status) ? e.status : null;
          s.eta_s = e.eta_s !== null && e.eta_s >= 0 ? e.eta_s : null;
          s.step_at = t;
          const step = workStep(e);
          // The same step told twice goes on from its first word. The note on a far target says nothing of the work.
          if (step === null ? e.step !== "target_beyond" : step !== s.work?.step) s.work = step && { step, at: t };
        }
        s.gpu = hostGpu(e) ?? s.gpu;
        seen.set(phase, s);
      }
      return fresh;
    },
    /** The lines of the stages finished since the last call, in order. `all`: the run ended, so every stage is. */
    finished(all: boolean, lastMark = m.done): StageLine[] {
      const cur = current();
      const out: StageLine[] = [];
      for (const phase of PHASES) {
        const s = seen.get(phase);
        if (s === undefined || said.has(phase)) continue;
        if (phase === cur && !all) break;
        said.add(phase);
        const mark = s.failed ? m.failed : phase === cur ? lastMark : m.done;
        out.push({ line: line(mark, phase, [phase === PHASES[0] && mark === m.done ? s.gpu : null, took(s, endOf(phase, s))]), at: s.last });
      }
      return out;
    },
    /** The stage under way as a line under the going mark, only when what it says changed since the last one. */
    going(): StageLine | null {
      const cur = current();
      if (cur === null || said.has(cur)) return null;
      const s = seen.get(cur)!;
      const text = line(m.going, s.work ? workLine(s.work.step) : cur, detail(s));
      if (text === goingSaid) return null;
      goingSaid = text;
      return { line: text, at: s.step_at ?? s.last };
    },
    /** The stage under way as the live line says it: the spinner's frame, its phrase, and how long it has run so far. */
    live(frame: string, now: number): string | null {
      const cur = current();
      if (cur === null || said.has(cur)) return null;
      const s = seen.get(cur)!;
      // "done" is said of one step inside the stage. On a line that still turns, a person reads it as the stage's own end.
      const over = person && s.status === "done";
      const parts = detail(over ? { ...s, status: null } : s, now);
      // Nothing comes after the last stage: once it is done its clock stands at its own end, which the line that stays says too.
      const until = over && cur === PHASES.at(-1) && s.last !== null ? Math.min(now, s.last) : now, since = s.work ? s.work.at : s.first;
      return line(frame, s.work ? workLine(s.work.step) : cur, [...parts, since !== null ? span(Math.max(0, Math.round((until - since) / 1_000))) : null]);
    },
  };
}

/**
 * What the live line says while a wait or a watch waits (core/live.ts): the person's step under their mark, the stage
 * under way, or where the run stands, each with the time since it last moved. Never a link.
 */
function waitingText(frame: string, d: RunData, sinceMs: number, m: MarkSet, stage: string | null, retryInMs?: number, usual?: string | null, figures: (line: string) => string = line => line): string {
  // The last stage cannot tell us what is happening during a lost read.
  if (retryInMs !== undefined) return retryInMs > 0
    ? `${frame} Retry in ${span(Math.ceil(retryInMs / 1_000))}`
    : `${frame} Waiting to reconnect`;
  const time = span(Math.max(0, Math.round(sinceMs / 1_000)));
  if (deferFinalLine(d) || pendingKitDetail(d)) return `${frame} Checking final status  ${time}`;
  if (unpaid(d)) return `${m.wait} Waiting on your step  ${time}`;
  // The last stage was under way when the machine still worked.
  if (waitsForMachine(d) || lastStart(d)) stage = null;
  // Where the step's usual time is known, that and the step's own clock say more than how long nothing changed.
  if (usual) return figures(`${stage === null ? "" : "  "}${frame} ${usual}`);
  if (stage && saysWork(stage)) return figures(stage);
  // Repeated reads may succeed without a single new event. Describe what
  // this terminal has seen, never guess that a worker is running or stuck.
  // A person's line stays where it stands, and only its end changes.
  if (personsScreen()) return stage ? figures(sinceMs >= 60_000 ? `${stage}  no change for ${time}` : stage) : `${frame} ${stateWords(d)}${withKit(d)}  ${time}`;
  if (sinceMs >= 60_000) {
    const last = stage?.trimStart() ?? `${frame} ${stateWords(d)}${withKit(d)}`;
    return `No change for ${time}  ${last}`;
  }
  return stage ?? `${frame} ${stateWords(d)}${withKit(d)}  ${time}`;
}

/** The least time between two reads of the run's page for the figures, and how long they still stand once something newer was told. */
const FIGURES_EVERY_MS = 60_000, FIGURES_STAND_MS = 90_000;
/**
 * How many tries there were and what is the best so far, for the line that moves on a person's own screen
 * (run-live.ts atWorkFigures). They stand in the run's page alone, so where RightNow told of something new the page takes the
 * place of the next read of the run (waitForRun inPlace), and nothing more is asked. What was read before the news goes
 * from the line soon after it.
 */
function workFigures(o: { session: Session; on: boolean; now: () => number; columns: () => number }) {
  let parts: string[] = [], heard = 0, news = 0, read = -1, newsAt = 0, askedAt = -Infinity;
  const told = (): void => {
    if (news === read) newsAt = o.now();
    news++;
  };
  /** The page as it was asked for when so much had been told. No page, or one that says nothing of the work, takes the figures away. */
  const keep = (live: RunLive | undefined, upTo: number): void => void (read = upTo, parts = atWorkFigures(live));
  return {
    told, keep,
    /** Asked now, by whoever asks: what comes back holds all that was told so far. */
    asks: (): number => (askedAt = o.now(), news),
    said: (rows: readonly RunSaid[] | undefined): void => {
      const n = rows?.at(-1)?.n ?? 0;
      if (n > heard) heard = n, told();
    },
    /** The run began again: so do its tries. */
    forget: (): void => void (parts = [], read = -1),
    inPlace: !o.on ? undefined : (d: RunData) => {
      if (read === news || d.state !== "measuring" || runAccess.get(d)?.detailed || o.now() - askedAt < FIGURES_EVERY_MS) return undefined;
      return async (signal: AbortSignal): Promise<void> => {
        const upTo = (askedAt = o.now(), news);
        let live: RunLive | undefined;
        try { live = (await withDetail(o.session, d, signal, { timeoutMs: 5_000, retry: false })).live; }
        finally { keep(live, upTo); }
      };
    },
    /** Behind the line, as many of them as stand there whole. */
    behind: (line: string): string => !o.on || (read !== news && o.now() - newsAt >= FIGURES_STAND_MS) ? line
      : parts.reduce((all, part) => (Bun.stringWidth(`${all}  ${part}`) < o.columns() ? `${all}  ${part}` : all), line),
  };
}

/**
 * The usual time of the step under way, for whoever waits (run-usual.ts). The events say which step it is and since when.
 * The figures come with the run's page alone, which a wait does not read, so that is read once beside it, at the first step
 * that has a usual time. A read that fails takes only the figure away. `tell` hears a step once, and once more when it
 * takes longer than usual.
 */
function usualTime(o: { session: Session; first: RunData; signal?: AbortSignal; now: () => number; tell: (time: StepTime) => void; figures?: ReturnType<typeof workFigures> }) {
  const track = trackAttempts(), timed = runClock(), over = new AbortController(), asked = new Set<UsualStep>();
  const signal = o.signal ? AbortSignal.any([o.signal, over.signal]) : over.signal;
  let last = o.first, seen = NO_STEP, usual: UsualMinutes | undefined, page = false, told = "", step: UsualStep | null = null;
  const look = (): void => {
    markAccess(last, { began: seen, ...(usual && { usual }) });
    const on = stepNow(last);
    if (on === null || signal.aborted) return;
    if (!page && !asked.has(on.step)) {
      asked.add(on.step);
      const from = last, upTo = o.figures?.asks() ?? 0;
      void within(stop => withDetail(o.session, from, stop, { timeoutMs: 5_000, retry: false }), 5_000, signal).then(read => {
        if (read === LATE || !read.live || signal.aborted) return;
        page = true;
        o.figures?.keep(read.live, upTo);
        usual = read.live.usual_minutes;
        look();
      }).catch(() => {});
    }
    const time = stepTime(last, o.now()), key = `${on.step} ${time?.longer_than_usual === true}`;
    // A step without a figure is told only where the time of the one before it would go on standing.
    if (time?.says ? key === told : !told || on.step === step) return;
    told = time?.says ? key : "", step = on.step;
    o.tell(time?.says ? time : { step: on.step });
  };
  const read = (d: RunData): void => {
    if (d.live) page = true, usual = d.live.usual_minutes ?? usual;
    if (backInLine(last, d)) seen = NO_STEP, told = "";
    seen = laterSeen(seen, runAccess.get(d)?.began);
    last = d;
    look();
  };
  read(o.first);
  return {
    read, look,
    events(rows: readonly RunEvent[], from?: Attempt): void {
      const attempt = from && track(from);
      if (attempt === "previous") return;
      if (attempt === "restart") seen = NO_STEP, told = "";
      for (const e of rows) seen = nextStepSeen(seen, e, timeOf(timed(e)));
      look();
    },
    /** The step and its times for the one line that moves, or null where no usual time is known. */
    live(): string | null {
      const on = stepNow(last), now = o.now(), time = stepTime(last, now), parts = on && time ? stepLive(on, time, now) : [];
      return on && parts.length ? [usualPhrase(on.step), ...parts].join("  ") : null;
    },
    stop: (): void => over.abort(),
  };
}

/** What a coding agent hears of it while it waits, beside the stage that the step belongs to. */
const stepEvent = ({ says, ...time }: StepTime) => {
  const stage = time.step === "measuring" ? "measuring_stock" : "preparing";
  return { event: "run_stage", stage, say: says ?? stagePhrase(stage), ...(says && { step_time: time }) };
};

/** How often a watch reads the run itself while it follows the events read: a kit that opens shows within this. */
export const WATCH_RUN_MS = 15_000;

/** The longest a watch waits between two reads of the events read: a person sees a new step within a minute. */
const WATCH_PACE_MAX_MS = 60_000;

/** The time on a line that stays in a pipe or a log: the clock time in UTC, and saying so. */
const stamp = (at: number): string => `${new Date(at).toISOString().slice(11, 19)} UTC`;

/**
 * `rightnow run RUN --watch` follows a run through its result and kit availability. The run's
 * page comes first, then one line each time the run moves (its mark, the state, the kit, the next step), the page for
 * each distinct owner action and the run's stages as they finish, as a tree under it (stageList). The run lives on
 * RightNow: Ctrl-C stops following, never the run, and the same line follows it again from any machine. It ends as
 * `run --wait --until done` does, by outcome: 0 kit ready or verified, 3 no gain, 1 failed, 9 ended before a result
 * (its quote ended, withdrawn, declined, stopped or cancelled), and with the run's page.
 *
 * In a terminal its lines go to stderr, with one live line under them that moves while it waits (core/live.ts).
 * Anywhere else they are what the watch prints, so they go to stdout in order, before its result, each with its time in
 * UTC: a watch in a pipe or a log still shows each move, each stage and the person's step, and when.
 */
export async function watchRun(o: { session: Session; id: string; first: RunData; io: Io; clock?: WaitClock; env?: Env; platform?: string; term?: LiveTerminal; ticker?: Ticker }): Promise<Result> {
  const { io, id } = o;
  const reviewOffer = (d: RunData) => runResultOf(d, runText(d, io.servesKits !== false, o.session.fixed), true, false, o.session.fixed);
  if (nothingToWait(o.first)) return reviewOffer(o.first);
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const m = marks(env, platform);
  const clock = o.clock ?? realClock;
  const status = liveLine(io, { env, platform, term: o.term, ticker: o.ticker });
  const tick = monoOf(clock);
  const toPerson = sayTo(io, m, status);
  const say = (line: string, at: number | null = null): void => {
    if (live(io)) return toPerson(line);
    if (io.json) return;
    const on = colourOn(io.tty?.out === true);
    const when = stamp(at ?? clock.now());
    io.out(line.split("\n").map((l) => `${when}  ${paintLines(l, on, m)}`).join("\n"));
  };
  // Said on stdout itself, or on the terminal stdout is: the result leaves out the run's page and the end it said.
  const shown = !live(io) || saidHere(io);
  let last = o.first;
  // The run's page as its read named it (run_url, checked by orderPage): the page of the run's own workspace.
  say(`View the run at ${last.run_url}`);
  if (!deferFinalLine(last) && !pendingKitDetail(last)) say(watchLine(last, m));
  const tellOwn = tellsOwn(say, terminalWidth(io.tty?.errColumns), io.holds !== undefined);
  tellOwn(last);
  let announced: { step: string; link: string } | undefined;
  let report: string | undefined;
  const sayOwnerStep = (): void => {
    if (!unpaid(last) || !last.step) {
      announced = undefined;
      return;
    }
    const step = last.step.code, link = ownerPage(last);
    const current = offerReport(last, io, o.session);
    if (current && current !== report) {
      say(current);
      report = current;
    }
    if (announced?.step === step && announced.link === link) return;
    announced = { step, link };
    say(`${personStep(last, m, terminalWidth(io.tty?.errColumns))}: ${link}`);
    event(io, { event: "run_waits_on_person", action: "pay", link, ...beforeFunding(last) });
  };
  sayOwnerStep();
  const feed: RunFeed = { cursor: null, order_state: null, off: false };
  const startedTick = tick();
  let movedAt = startedTick, beyondSaid = false;
  // A run that waits in the queue waited before anybody looked, so its time counts from RightNow's own last word of it.
  const queuedAt = personsScreen() && last.step?.code === "queued" ? await lastWordOf(o.session, last, io.signal) : null;
  if (queuedAt !== null) movedAt -= Math.max(0, clock.now() - queuedAt);
  const stages = stageList(m, (attempt) => {
    movedAt = tick();
    beyondSaid = false;
    figures.forget();
    say(restartLine(m.going, attempt));
    event(io, { event: "run_restarted", attempt: attempt ?? 0 });
  });
  const sayMove = (d: RunData, showStatus = true) => {
    const end = endedKind(d);
    if (settled(d) || endedStep(d)) {
      // A cancelled stage did not finish. Preserve explicitly failed stages.
      const mark = end !== null || d.kit_not_taken ? m.going : d.state === "failed" ? m.failed : m.done;
      for (const f of stages.finished(true, mark)) say(f.line, f.at);
    }
    if (showStatus) say(watchLine(d, m));
    const state = end === "stopped" || end === "cancelled" ? end : d.state;
    event(io, { event: "run_move", state, kit_state: reviewResultOnly(d) ? "unknown" : d.kit_state ?? null, step: d.step?.code ?? null, ...(d.own_run && { own_state: d.own_run.state }), ...(d.own_run?.recover_until_utc && { recover_until_utc: d.own_run.recover_until_utc }), at: nowUtc() });
  };
  const holds = () => lastStart(last) || settled(last) ? undefined : io.holds;
  // Each stage is said once, in the words an agent's wait has, on a read of the run itself: only that knows whether the person has to do something.
  let stage: NewsStage | null | undefined, saidStage: Told = "press", pages = false;
  const sayStage = (d: RunData): void => {
    const now = lastStart(d) ? "last_start" : stage;
    if (pages || !now || !canTellNews(d) || TOLD.indexOf(now) <= TOLD.indexOf(saidStage)) return;
    saidStage = now;
    if (now === "last_start" && onceMore(d)) tellOwn(d);
    else say(`  ${newsSays(now)}`);
  };
  const figures = workFigures({ session: o.session, on: status.on && personsScreen(), now: tick, columns: () => {
    const note = holds();
    return (io.tty?.errColumns || 80) - (note ? note.length + 3 : 0);
  } });
  figures.said(last.agent_events);
  const time = usualTime({ session: o.session, first: last, signal: io.signal, now: () => clock.now(), figures, tell: t => {
    // The live line says it by itself. Without one it is a line of its own.
    if (!status.on && t.says) say(`  ${t.says}`);
    event(io, stepEvent(t));
  } });
  // Once the kit is made, the warning about ending the run no longer applies.
  status.set((frame) => waitingText(frame, last, tick() - movedAt, m, stages.live(frame, clock.now()),
    feed.retry && feed.retry.at - tick(), time.live(), figures.behind), () => holds() ?? "");
  const onEvents = (events: RunEvent[], page: Attempt): void => {
    onStages(events, page);
    time.events(events, page);
  };
  const onPage = (page: Pace): void => {
    figures.said(page.agent_events);
    pages = page.more;
    const now = eventNews(page.events);
    if (now !== undefined || page.restarted) stage = now;
  };
  const onStages = (events: RunEvent[], page: Attempt): void => {
    if (!stages.add(events, page)) return;
    movedAt = tick();
    figures.told();
    for (const f of stages.finished(false)) say(f.line, f.at);
    // Once in an attempt, and as soon as the original is measured: the person can still stop before more is spent. Its line
    // says where the run stands too, so the stages before and after it are said as for any other.
    const far = beyondSaid ? undefined : events.find(e => e.step === "target_beyond");
    if (far) {
      beyondSaid = true;
      say(`  ${beyondWords(far.least_ms, false)}`, timeOf(far.at_utc));
    }
    // The stage under way is the live line in a terminal. Without one, each new step of it is a line of its own.
    const g = stages.going();
    if (g !== null && !status.on) say(g.line, g.at);
  };
  // A watch outlives a lost connection (a laptop that slept, a network that dropped) as logs --follow does, across its
  // rounds of reads: it reads again from where the run stood, 1 s, 2 s, 4 s and so on up to a minute apart. On a
  // person's terminal it keeps trying until RightNow answers or Ctrl-C, and says so in one dim line when it lost
  // RightNow and one when it is back. In a pipe, under --json or in an agent's shell it gives up RECONNECT_GIVE_UP_MS
  // after the last read that answered. A failure that ends it names the same watch (watchEnds).
  const endless = live(io);
  let lastOk = clock.now();
  let lastOkTick = startedTick;
  const reconnectEnd = () => endless ? Infinity : lastOkTick + RECONNECT_GIVE_UP_MS;
  let lostAt: number | null = null, waySaid = false;
  let tries = 0;
  const quiet = (line: string): void => say(live(io) ? dimLine(line, colourOn(true)) : line);
  const onLost = (e: CliError): number => {
    const way = inTheWay(e) && tick() - lastOkTick < IN_THE_WAY_MS;
    if ((!way && !passing(e)) || tick() >= reconnectEnd()) throw watchEnds(e, id);
    tries++;
    if (way && !waySaid) {
      waySaid = true;
      quiet(`${IN_THE_WAY} The run goes on.`);
    }
    if (lostAt === null) {
      lostAt = clock.now();
      // A line on stdout carries its own time already.
      quiet(lostLine(live(io) ? lostAt : null, endless, holds()));
    }
    event(io, { event: "reconnecting", attempt: tries, last_ok_utc: `${new Date(lastOk).toISOString().slice(0, 19)}Z` });
    return Math.min(RECONNECT_MAX_MS, RECONNECT_FIRST_MS * 2 ** (tries - 1));
  };
  const onBack = (): void => {
    lastOk = clock.now();
    lastOkTick = tick();
    time.look();
    if (lostAt === null) return;
    // Time disconnected is not evidence that the last status held.
    movedAt = lastOkTick;
    lostAt = null;
    waySaid = false;
    tries = 0;
    quiet(backLine(live(io) ? lastOk : null));
    event(io, { event: "reconnected" });
  };
  let w: Waited = { data: last, changed: false, previous_state: last.state, waited_s: 0, settled: settled(last) };
  let firstWait = true;
  let pipeOpen = true;
  const drain = io.watchDrain;
  const watchDrain = drain ? async () => (pipeOpen = await drain()) : undefined;
  const keys = status.on && personsScreen() ? quietKeys() : undefined;
  try {
    while (!w.settled && !endedStep(w.data) && !io.signal?.aborted) {
      // While RightNow is lost, the next round waits out the pause the last failed read asked for, then reads on. After a
      // move it keeps RightNow's pace for the events read, never a fresh first sleep.
      const paceLeft = feed.due_at !== undefined && !feed.off ? { firstSleepMs: Math.max(0, feed.due_at - tick()) } : {};
      const first = firstWait ? { firstSleepMs: 0 } : paceLeft;
      try {
        w = await waitForRun({ session: o.session, id, first: last, capS: 600, signal: io.signal, clock: o.clock, until: "move", ...(last.question && { shown: last.question.id }), feed, onEvents, onRead: sayStage, watchDrain, runEveryMs: WATCH_RUN_MS, paceMaxMs: WATCH_PACE_MAX_MS, onLost, onBack, reconnectEnd, inPlace: figures.inPlace, onPage, ...first });
      } catch (e) {
        if (isRunMismatch(e)) throw e;
        if (io.signal?.aborted) break;
        if (e instanceof CliError && namesWatch(e)) throw e;
        // The round's time passed while RightNow was lost: the next round reads on from the same place.
        if (passing(e) && tick() < reconnectEnd()) continue;
        throw watchEnds(e, id);
      }
      if (!pipeOpen) return stoppedWatch(id, last, m, io);
      if (nothingToWait(w.data)) return reviewOffer(w.data);
      firstWait = false;
      // RightNow said nothing moves any more, and the run did not end: it is followed by its own reads from here.
      if (w.still && !w.changed) feed.off = true;
      const again = backInLine(last, w.data);
      last = w.data;
      time.read(last);
      if (w.changed) {
        movedAt = tick();
        if (again) {
          stage = undefined;
          stages.reset();
          figures.forget();
          sayBackInLine(say, m);
          event(io, { event: "run_in_line_again", say: BACK_IN_LINE });
        }
        if (!deferFinalLine(last)) sayMove(last, !pendingKitDetail(last));
        tellOwn(last);
      }
      sayOwnerStep();
    }
  } catch (e) {
    if (!io.signal?.aborted || isRunMismatch(e)) throw e;
  } finally {
    status.stop();
    time.stop();
    keys?.();
  }
  const total = Math.max(0, Math.round((tick() - startedTick) / 1000));
  // Stopped from outside (Ctrl-C, or an MCP cancel): the run goes on, and the same line follows it again.
  if (io.signal?.aborted || (!w.settled && !endedStep(w.data))) return stoppedWatch(id, last, m, io);
  if (drain && !await drain()) return stoppedWatch(id, last, m, io);
  // The run ended: it is read once more in full, as a wait's end is, so its result reads as its page shows it (the live
  // view: how it ended, the best beside stock, the money) and a cancel before the start ends as that, never as failed.
  // A held final result can outlive a lost events read. Its optional detail must respect the same delay.
  const data = feed.retry && tick() < feed.retry.at ? w.data : await withDetail(o.session, w.data, io.signal);
  if (io.signal?.aborted) return stoppedWatch(id, last, m, io);
  if (deferFinalLine(w.data) || pendingKitDetail(w.data)) {
    if (w.changed && deferFinalLine(w.data)) sayMove(data);
    else say(watchLine(data, m));
    if (io.signal?.aborted) return stoppedWatch(id, data, m, io);
  }
  return waitedResult({ ...w, data, previous_state: o.first.state, waited_s: total }, true, { viewed: shown, watched: shown, report: shown ? report : undefined, here: io.servesKits !== false, fixed: o.session.fixed });
}

export interface PullCommandOptions {
  expectKit?: string;
  /** Ask for the current server answer even if a complete kit is present. */
  refresh?: boolean;
  /** Internal to deploy --start on a shared home. No archive or home changes. */
  existingOnly?: boolean;
  id: string;
  dir: string;
  io: Io;
  /** --post: RightNow is told the closed code of a refused kit. Without it nothing is sent. */
  post?: boolean;
  session?: Session;
  /** --shared: other users of this machine may read the kit (kit/pull.ts PullOptions). */
  shared?: boolean;
  /** --gpu: the GPU type whose kit was asked for. A kit RightNow sends for another one is refused before it downloads. */
  gpu?: string;
  /** Tests only: the kit keys (the CLI always uses the pinned ones). */
  keys?: Readonly<Record<string, string>>;
}

export interface PulledHere extends Pulled {
  /** The kit home for updates, when it belongs to this run. For this exact download, use kit_dir. */
  home: string | null;
  /** The kit the home names in use, when it is not the one just pulled (`rightnow update` switches it after verify). */
  home_current: string | null;
  /** The Python that rightnow connect made here, where it has all that this kit needs and the person's own has not. */
  made_python?: Made;
  /** The lines for the person's own program, on a computer that cannot run the kit. */
  after_check?: { use: string[]; says: string };
}

/** Why a finished run has no kit, in its own page's words, or null where its read does not say it. Never a guess. */
function noKitWhy(d: RunData): string | null {
  if (underReview(d) || kitOnHold(d) || reviewResultOnly(d) || readyKit(d) || d.agent_end === "kept") return null;
  // A gain is no reason for a missing kit. Its line of the kit says what that waits for.
  if (d.says && d.end_name !== "gain") return d.says.fact;
  if (missingAtEnd(d)) return missingLine();
  const kind = endedKind(d), ours = oursOnRecord(d) || d.end_name === "ours", before = ourEnd(d);
  if (before) return ourEndLines(before, ownNeverBegan(d.own_run)).join(" ");
  if (kind !== null) return NO_KIT_ENDS[kind];
  if (d.kit_not_taken) return "No kit is sold for this result.";
  if (d.state !== "no_gain" && d.state !== "failed") return null;
  if (d.our_look) return LOOKING;
  const end = endWords(d);
  if (end) return d.agent_end === "our_fault" && !d.slow_line ? "It stopped on our side. " + end.line : end.line;
  if (d.state === "failed") return ours ? "It stopped on our side." : d.end_name === "could_not_run" ? "It could not run." : null;
  return d.end_reason ? noGainWords(d.end_reason, false, ours) : "It ended without a confirmed gain.";
}
const NO_KIT_ENDS: Readonly<Record<EndedKind, string | null>> = {
  quote_ended: "It ended before it was paid.", withdrawn: "It was withdrawn before it started.", declined: "RightNow declined it.",
  stopped: "It was stopped before its end.", cancelled: "It was cancelled before it started.", ended: null,
};

/**
 * How a run ended and what became of its money, for the computer that worked for it. `why`: null where the read fails, or names no
 * end yet. `money`: the sentence of the run's own view where it has one, and of a run with a gain the two settled amounts in the
 * same words. Null where nothing is settled yet, where two readings differ, or where the read fails: then its page says it.
 */
export async function endBeside(session: Session, id: string, io: Pick<Io, "signal">, sameSignIn: () => void): Promise<{ says?: Says; why: string | null; money: string | null; recover_until_utc?: string; /** RightNow says that this run ended. */ over?: true }> {
  const limit = AbortSignal.timeout(5_000), signal = io.signal ? AbortSignal.any([io.signal, limit]) : limit;
  const first = await readRun(session, id, { signal, once: true, requireRunId: true, sameSignIn }).catch(() => null);
  if (first === null) return { why: null, money: null };
  if (first.own_run?.recover_until_utc && waitsForMachine(first) && !lastStart(first)) return { why: null, money: null, recover_until_utc: first.own_run.recover_until_utc };
  // Only the run's detail has its amounts. One that still goes has no end to tell of, so it is not asked.
  const d = signal.aborted || UNDER_WAY.includes(first.state) || first.money_note !== undefined ? first
    : await withDetail(session, first, signal, { retry: false, sameSignIn }).catch(() => first);
  // This read fills in a stop without a reason on the lent computer. Only its own list can confirm a file there.
  if (d.own_run) delete d.own_run.end_missing;
  const paid = !underReview(d) && !endedWithoutGain(d) && endTotals(d) && d.live?.phase === "ended" ? d.live.money : null;
  const said = paid && paid.charged_cents !== null && paid.returned_cents !== null ? moneyBack({}, { charged: paid.charged_cents, returned: paid.returned_cents }, wholeBack(d.live!), "other") : null;
  const over = brokeOff(first) || first.state === "ended" || first.state === "no_gain" || first.state === "verified" || (first.state === "confirmed" && settled(first));
  return { ...(over && !underReview(d) && { over: true as const, ...(d.says && { says: d.says }) }), why: readyKit(d) && !underReview(d) && !kitOnHold(d) ? "Your kit is ready." : noKitWhy(d), money: d.money_note ?? (said ? moneyNote(said, paid?.usable_until) || null : null) };
}

/** The refusal of a run that made no kit, with its reason. The read that it names holds the money and what can come next. */
function noKitRefusal(d: RunData): CliError | null {
  const why = noKitWhy(d), read = nextStep(["run"], { name: "id", value: d.id }), page = d.run_url;
  if (why === null) return null;
  const end_missing = missingAtEnd(d);
  return Object.assign(new CliError("no_kit", "This run has no kit to pull.", "refused",
    `${why} Nothing was downloaded. What it cost and what can come next: ${nextLine(read, true)}.`, { next: [read], ...(end_missing && { data: { end_missing } }) }),
  { person: `${fitHint(end_missing ? missingLine(end_missing) : why, 80)}\nWhat it cost and what can come next: ${personLine(read)}${page ? `\nIts page: ${page}` : ""}` });
}

/**
 * One short read beside a refusal that already stands. Whatever goes wrong with it leaves that refusal as it was. Only the
 * run's detail counts its tries, so it is asked once where the reason would be that nothing passed the checks, and where a
 * run on the customer's own machine names none.
 */
async function readBeside(session: Session, id: string, io: Pick<Io, "signal">): Promise<RunData | null> {
  const limit = AbortSignal.timeout(5_000), signal = io.signal ? AbortSignal.any([io.signal, limit]) : limit;
  const d = await readRun(session, id, { signal, once: true }).catch(() => null);
  if (d === null) return null;
  const end = endWords(d), ask = end?.line === NOTHING_PASSED || end?.line === CHECK_NOT_PASSED.line || (end === null && d.runs_on === "theirs" && d.state === "no_gain");
  return ask && !signal.aborted ? withDetail(session, d, signal, { retry: false }).catch(() => d) : d;
}

/** A refused pull, with what the run's own read adds: why there is no kit, or, for a person, that the run still goes. */
async function pullRefusal(session: Session, id: string, e: unknown, io: Io): Promise<unknown> {
  if (!(e instanceof CliError) || isKitKey(session) || e.data?.kit_lock !== undefined || "person" in e) return e;
  if (e.code !== "no_kit" && (e.code !== "kit_not_ready" || io.json)) return e;
  const d = await readBeside(session, id, io);
  if (d === null) return e;
  if (e.code === "no_kit") return noKitRefusal(d) ?? e;
  const going = kitOnHold(d) || unpaid(d) ? null : paidInLine(d) ? "The run is still in line." : d.state === "measuring" ? "The run is still going." : null;
  return going === null ? e : Object.assign(e, { person: `${going} Follow it to its end:\n${humanWaitLine(nextLine(runUntilDone(id), true), io)}\nThen run the same command again.` });
}

/** A machine that no kit runs on, for a run that made none: another machine would not help, so the reason comes instead. */
export async function noKitAnywhere(e: CliError, id: string, io: Io): Promise<CliError> {
  const session = await current().catch(() => null);
  const d = session === null || isKitKey(session) ? null : await readBeside(session, id, io);
  return (d && noKitRefusal(d)) ?? e;
}

/** A pull refused for its folder: the same pull with a folder of this account alone, when one can be made here. Only --dir changes. */
function pullInOwnFolder(e: unknown, id: string, flags: ReadonlyMap<string, string | true>, io: Io): unknown {
  if (!(e instanceof CliError) || e.message !== pullFolderUnsafe().message) return e;
  const dir = runFolder(id), missing = foldersToMake(dir), given = flags.get("dir");
  try {
    if (!foldersAboveSafe(realpathSync(missing.length ? dirname(missing.at(-1)!) : pathArg(dir)), SELF)) return e;
  } catch {
    return e;
  }
  if (resolve(pathArg(typeof given === "string" ? given : ".")) === resolve(pathArg(dir))) return e;
  const step = nextStep(["kit", "pull"], { name: "id", value: id }, { ...Object.fromEntries([...flags].filter(([name]) => name !== "json")), dir });
  return Object.assign(e, { next: [step], person: `Nothing was downloaded. Other users may be able to change this folder.\nPull it into one that only you can change:\n${shellLine(step, io)}` });
}

/** A pull that brings no kit, at a person's own terminal: the run says why, and that line is the one next step. */
function noKitYet(e: unknown, id: string): unknown {
  if (!personsScreen() || !(e instanceof CliError) || e.data?.kit_lock !== undefined || (e as CliError & { person?: string }).person !== undefined) return e;
  const run = ownLine("run", id);
  if (e.code === "no_kit") return Object.assign(e, { person: `Nothing was downloaded. How this run ended:\n${run}` });
  if (e.code === "kit_not_ready") return Object.assign(e, { person: `Nothing was downloaded. Where the run stands:\n${run}\nWhen its kit is ready, run the same pull again.` });
  return e;
}

/**
 * `kit pull`: the kit is downloaded and checked into `--dir`, and `--dir` becomes its kit home when it is not one yet,
 * so every kit command takes `--dir` itself and `rightnow update` takes effect at the engine's next start. A home that
 * already names a kit is never switched here: `rightnow update` does that, after warm and verify.
 */
export async function pullCommand(o: PullCommandOptions): Promise<Result> {
  checkExpectedKit(o.expectKit);
  requireRunId(o.id, "Nothing was downloaded. Run `rightnow runs --json` for your runs (data.items[].id).");
  // Validate any explicit token as usual. A missing folder cannot supply a
  // local answer, so a signed-out invocation must not create it just to lock.
  const initial = o.session ?? (process.env.RIGHTNOW_TOKEN || !existsSync(pathArg(o.dir)) ? await current() : undefined);
  const key = initial !== undefined && isKitKey(initial);
  const options = {
    id: o.id,
    dir: o.dir,
    keys: o.keys,
    expectKit: o.expectKit,
    signal: o.io.signal,
    ...(o.shared ? { shared: true } : {}),
    ...(o.gpu !== undefined ? { gpu: o.gpu } : {}),
  };
  const request = async () => {
    const session = initial ?? (await current());
    // A key for a server can read the kit but cannot read the run. pullKit also
    // checks the GPU against the signed list before it downloads any archive.
    try {
      if (o.gpu !== undefined && !isKitKey(session)) await kitFor(session, o.id, o.gpu, !o.post);
      return await pullKit({ ...options, session, progress: downloadEvents(o.io), existingOnly: o.existingOnly, post: o.post });
    } catch (e) { throw await pullRefusal(session, o.id, e, o.io); }
  };
  // Never use a local copy as proof of access, selection or workspace membership.
  const fresh = o.expectKit !== undefined || o.refresh || o.existingOnly || key || scopedRead() || !!activeProfile();
  const made = foldersToMake(o.dir);
  const k = await withOneUser(() => (fresh ? request() : reuseOrPull(options, request))).catch((e: unknown) => {
    dropEmpty(made);
    throw e;
  });
  if (o.existingOnly) return { command: "kit pull", data: k };
  const folder = dirname(k.kit_dir);
  const name = basename(k.kit_dir);
  let home: string | null = null;
  let homeCurrent: string | null = null;
  try {
    // A home file is made only while the folder has none: a pull of another run into the same folder at the same moment
    // that made one first keeps it, and this pull reads what it names.
    const h = readHome(folder) ?? (k.local_only ? null : createHome(folder, { run_id: k.run_id, current: name, previous: null }));
    if (h !== null && h.run_id === k.run_id) {
      home = folder;
      if (h.current !== name) homeCurrent = h.current;
    }
  } catch {
    // A home file that does not read stays as it is: the kit folder itself is given below.
    home = null;
  }
  // A later update may change the selected folder before the printed line or MCP step is used.
  const at = k.kit_dir;
  // A kit of the form that every engine loads runs on Linux with its GPUs alone. This computer has checked it whole, so
  // the one step left is on that machine. A step kit names its systems itself: where this is none of them, the same.
  const there: PulledThere | null = o.io.servesKits === false ? (await import("./kit/local.ts")).pulledFor(at, o.keys) ?? await (await import("./kit/run.ts")).pulledElsewhere(at, o.keys) : null;
  // Whoever plans the change sits here, so the lines for their program are read from the kit already now.
  const lines = there?.after_check ?? (o.io.servesKits === false ? await (await import("./kit/run.ts")).linesWithoutGpu(at, o.keys) : undefined);
  // Said before anybody makes an environment by the kit's page.
  const python = there ? null : await (await import("./kit/step-made.ts")).pulledPython(at, o.keys, initial?.env ?? process.env);
  const data: PulledHere = { ...k, home, home_current: homeCurrent, ...python?.data, ...(lines && { after_check: lines }) };
  const next = there?.next ?? [nextStep(["kit", "check"], { name: "dir", value: at })];
  const fits = `  It fits ${k.order.gpu_count}x ${k.order.gpu_name} with ${k.order.engine} ${k.order.engine_version}.`;
  const said = personsScreen() && !key
    ? [k.local_only || k.already ? "The kit is already here." : `The kit is whole, as RightNow signed it: ${fmt(k.files)} files.`, `  It lies in ${at}`, fits]
    : k.local_only
    ? [`The kit of this run is already here and checked: ${k.kit_dir}`,
       "  Nothing was downloaded. To check current access or get a corrected kit,",
       "  add --refresh to the same command."]
    : k.already
    ? [`The kit is already here: ${k.kit_dir}`]
    : [`Kit ${k.kit_id} checked and unpacked: ${fmt(k.files)} files in ${k.kit_dir}`, fits];
  // --shared on a kit already here changes nothing of it, so the person is told, with the exact lines.
  const share = o.shared === true && k.already ? shareLines(k.kit_dir) : [];
  if (share.length > 0) said.push("  Other users cannot read it yet: it keeps the access it was pulled with. To let them, run:", ...share.map((l) => `    ${l}`));
  if (k.moved_aside) said.push(`  The folder that had changed is kept aside: ${k.moved_aside}`);
  if (homeCurrent) {
    said.push(`  ${folder} still selects ${homeCurrent}. Pulling a new kit leaves that selection unchanged.`);
    said.push("  Verify this copy separately on the intended hardware with the same model revision. A check of the other copy does not cover it.");
  }
  if (key) said.push("  A key for a server only downloads kits. Keep --no-send on any further pull or deploy.");
  if (python) said.push(...python.lines.map((l) => `  ${l}`));
  // One next step. How a copy moves to another machine and how updates are read stand in kit pull --help.
  if (there) said.push(...there.lines);
  else said.push(`Next: ${shellLine(next[0]!, o.io)}`);
  if (lines) said.push("The lines for your own program, once its check passed on the machine with the GPUs:", ...lines.use.map(l => `  ${l}`));
  return { command: "kit pull", data, text: said.join("\n"), next };
}

const PROFILE_SIGN_IN = "Before signing in, set RIGHTNOW_PROFILE to the same local profile in this shell. Confirm the workspace after sign-in.";

/** Whether a page or a code of this machine still waits for its Authorize. */
export function signInWaits(env: Env): boolean {
  try {
    const r = store.readPending(env);
    return r !== null && Date.parse(r.expires_utc) > Date.now() && !("method" in r && (r.outcome !== undefined || keeperGone(r)));
  } catch {
    return false;
  }
}

/** For an agent, where RightNow did not confirm it: its person believes to be out. */
const SIGN_IN_MAY_STAND = "RightNow did not confirm the sign-out, so this sign-in may still work. Tell the person, and show them data.end_session_url: there they end it under Signed-in terminals.";

/** Sign out locally. An empty server acknowledgement says nothing about which session matched. */
async function logout(): Promise<Result> {
  const fixed = !!process.env.RIGHTNOW_TOKEN;
  const profile = activeProfile();
  // A sign-in that still waits for its Authorize ends here too: without its record nothing can save it (auth/browser.ts, auth/login.ts).
  const waiting = signInWaits(process.env);
  const out = await signOut(process.env);
  const m = marks();
  const lines: string[] = [];
  if (out === null) {
    lines.push(fixed ? `${m.going} No sign-in is saved on this machine` : waiting ? `${m.going} Nobody was signed in on this machine yet.` : `${m.going} Not signed in: nothing to do`);
  } else {
    lines.push(fixed
      ? `${m.going} The sign-in saved on this machine was deleted.`
      : out === "ended" ? `${m.done} Signed out. This sign-in no longer works.` : `${out === true ? m.done : m.going} Signed out on this machine.`);
    if (out === true || out === "ended") {
      lines.push("  If this sign-in may have been copied, open Signed-in terminals in the console and end any sessions you do not recognize.",
        ...rows([["Open", END_SESSION_URL]]));
    } else {
      const why = out === "unreadable" ? "The saved sign-in could not be read." : "RightNow did not confirm the sign-out, so this sign-in may still work.";
      lines.push(`${m.wait} ${why} End the session in the console, under Signed-in terminals.`,
        ...rows([["Open", END_SESSION_URL], ["Then", "pick this terminal's workspace there and end its session"]]));
    }
  }
  if (fixed) {
    const unset = process.platform === "win32"
      ? "Remove it from this shell with Remove-Item Env:RIGHTNOW_TOKEN in PowerShell, or set RIGHTNOW_TOKEN= in cmd, and from wherever it was set (a profile, a .env file, setx)."
      : "Remove it from this shell with unset RIGHTNOW_TOKEN, and from wherever it was set (a profile or a .env file).";
    lines.push(`${m.wait} RIGHTNOW_TOKEN is set, so every rightnow command in this shell still signs in with it. ${unset}`);
  }
  if (waiting) lines.push(`${m.done} The sign-in that was still open is cancelled.`, "  Its page or code cannot sign in this machine any more.");
  if (profile) lines.push("  " + PROFILE_SIGN_IN);
  return {
    command: "logout",
    data: {
      signed_out: !fixed, ...(waiting ? { open_sign_in_cancelled: true } : {}), ...(fixed ? { token_from_env: true } : {}),
      ...(profile ? { profile_selected: true, sign_in_hint: PROFILE_SIGN_IN } : {}),
      ...(out === null ? { revoked: null } : revokeResult(out === true || out === "ended" ? out : false)),
      ...(out === "unreadable" ? { unreadable: true } : {}),
      ...(out === false ? { next_step: SIGN_IN_MAY_STAND } : {}),
    },
    text: lines.join("\n"),
    // Whoever signed out asked for no new sign-in: its line waits for their word.
    ...(fixed || profile ? {} : { ifYes: nextStep(["login"], null) }),
  };
}

// A null run explicitly covers the workspace. Never infer that grant from an incomplete answer.
function kitKeyOf(body: Record<string, unknown>) {
  const key = Object.hasOwn(body, "kit_key") ? obj(body.kit_key) : {};
  const name = s(key.name, 64);
  const run = Object.hasOwn(key, "run") ? key.run : undefined;
  // An explicit uncertainty must survive even if another field looks like a broad grant.
  if (key.run_scope !== "unknown" && (run === null || (typeof run === "string" && run !== RUN_PLACEHOLDER && ID.test(run)))) return { name, run };
  return { name, run_scope: "unknown" as const };
}

/**
 * What a person reads beside the workspace: what they may do in it, whether the sign-in lasts, and where it lies. Only what
 * the answer and this computer already say, and never the key itself.
 */
function signInRows(source: "fixed" | "session", data: { role: string | null; can_request: boolean; expires_utc: string | null; expires_note?: string }, kept: "keychain" | "file" | null | undefined): string[] {
  const admin = data.role === "admin", ends = data.expires_utc === null ? NaN : Date.parse(data.expires_utc);
  return rows([
    ["your role", admin ? "admin, for reading runs and paid kits" : data.role],
    ["a new run", admin ? "an owner starts it" : source === "session" && data.can_request ? "you press Start in the browser. This sign-in may also ask for one" : "you press Start in the browser"],
    ["sign-in", source === "fixed" ? `the key in RIGHTNOW_TOKEN${Number.isFinite(ends) ? `, until ${untilTime(ends, Date.now())}` : ""}` : data.expires_note === RENEWS ? "renews by itself" : data.expires_note ?? null],
    ["kept in", source === "fixed" || !kept ? null : kept === "keychain" ? "this computer's keychain" : "a private file on this computer"],
  ]);
}

export function whoamiResult(body: Record<string, unknown>, source: "kit_key" | "fixed" | "session", io?: Io, kept?: "keychain" | "file" | null): Result {
  checkProfileIdentity(body);
  const ws = obj(body.workspace);
  // A kit key can only identify itself and download a kit, even if /me describes a wider sign-in.
  const scopes = scopesOf(body.scope).filter(scope => source !== "kit_key" || scope === "kit");
  const data = {
    // The ID is used as a selector. Never shorten or rewrite one into a different ID.
    workspace: { id: checkedWorkspaceId(ws.id) ?? null, name: s(ws.name, 120), slug: slugOf(body) },
    scope: scopes.length ? scopes.join(" ") : null,
    scopes,
    can_request: scopes.includes(REQUEST_SCOPE),
    expires_utc: signInTime(body.expires_utc),
    // One for a direct order ends with that order. A key from outside is nobody's to renew here.
    ...(source === "session" && signInDay(body, !scopes.includes(REQUEST_SCOPE))),
    role: source !== "kit_key" && (body.role === "owner" || body.role === "admin") ? body.role : null,
    kit_key: source === "kit_key" ? kitKeyOf(body) : null,
  };
  const name = workspaceSaid(data.workspace.name);
  if (data.kit_key) {
    const { name: called, run } = data.kit_key;
    const access = run === undefined ? "unconfirmed" : run === null ? "every paid kit of this workspace" : `the kit of run ${run}`;
    const next = run === undefined ? "Ask the workspace owner which kits this key opens."
      : run === null ? "Choose a paid kit and use its exact run ID with rightnow kit pull."
      : shellLine(nextStep(["kit", "pull"], { name: "id", value: run }, { "no-send": true }), io);
    // Without a run of its own the key opens many kits, and no one step names them.
    const steps = run ? [nextStep(["kit", "pull"], { name: "id", value: run }, { "no-send": true })] : undefined;
    const text = [
      `${marks().done} RIGHTNOW_TOKEN holds a key for a server of ${name}${called ? `: ${called}` : ""}`,
      ...rows([["kit access", access], ["it ends", data.expires_utc ?? "?"]]),
      `Next: ${next}`,
    ].join("\n");
    return { command: "whoami", data, text, ...(steps ? { next: steps } : {}) };
  }
  // Reading the catalog, checking a model or following a run never requires permission to order.
  const text = [
    `${marks().done} Signed in to ${data.workspace.slug ? `${name} (${data.workspace.slug})` : name}`,
    // "can order" speaks of an agent's own order. A person orders on the Start page, whatever stands there.
    ...(personsScreen() ? signInRows(source === "fixed" ? "fixed" : "session", data, kept)
      : data.role === "admin" ? rows([["signed in as", "an admin: it reads this workspace's runs and downloads its paid kits"]])
      : rows([["can order", data.can_request ? "yes" : "no. A person orders on the Start page"]])),
    ...(!personsScreen() && data.expires_note ? [data.expires_note] : []),
    ...(personsScreen() || data.role === "admin" || data.can_request || source === "fixed" ? []
      : ["You can read the catalog, check a model and follow a run.",
        data.workspace.id
          ? `For a direct order only: ${shellLine(nextStep(["login"], null, { request: true, workspace: data.workspace.slug ?? undefined }), io)}`
          : "Confirm the workspace before asking to place a direct order."]),
    // An admin's sign-in reads runs and starts none.
    personsScreen() && data.role === "admin" ? `See your runs:\n${ownLine("runs")}` : workspaceRuns(io, data.workspace.id, data.workspace.slug),
  ].join("\n");
  return { command: "whoami", data, text };
}

/**
 * `rightnow login` on a machine whose RIGHTNOW_TOKEN holds a key for a server (kit-01, 2026-12-19): the key stands in
 * for a sign-in, so the answer is the key's own whoami and `rightnow login && rightnow kit ...` goes on. A key never
 * signs in, orders or changes workspace: --request, --new and another --workspace are refused with nothing sent. Any
 * other fixed token keeps the old answer: a sign-in here would not be used.
 */
async function keyInPlace(p: Parsed, io: Io): Promise<Result> {
  if (!kitKeySet(process.env)) {
    // A key cut short or with a stray line end: the session's own reading says so (set the whole key), nothing sent.
    if ((process.env.RIGHTNOW_TOKEN ?? "").startsWith("rnkit_")) await current();
    throw usage("RIGHTNOW_TOKEN is set, so a sign-in here would not be used.", "Unset it first.");
  }
  if (bool(p, "request") || bool(p, "new")) {
    throw usage("RIGHTNOW_TOKEN holds a key for a server, which never signs in or orders.", "Nothing was sent. Only a workspace owner orders, from a sign-in of their own.");
  }
  const session = await current();
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
  const who = whoamiResult(meOf(r.body), "kit_key", io);
  const data = who.data as Record<string, unknown> & { workspace: { slug: string | null } };
  const wanted = str(p, "workspace");
  if (wanted !== undefined && data.workspace.slug === null) {
    throw new CliError("workspace_unverified", "RightNow did not say which workspace this key for a server is in, so nothing was downloaded.", "auth", ERRORS.workspace_unverified.next);
  }
  if (wanted !== undefined && data.workspace.slug !== wanted) {
    throw new CliError("other_workspace", "The key for a server in RIGHTNOW_TOKEN is for another workspace.", "auth", "Nothing was downloaded. Confirm the workspace with a workspace owner.");
  }
  return { ...who, command: "login", data: { ...data, state: "kit_key" }, text: `${who.text}\nNo sign-in is needed on this machine: it downloads with its key for a server.` };
}

export const REMOTE_COMMANDS: Command[] = [
  {
    words: ["login"],
    summary: "Sign in here. Only the workspace owner presses Authorize. Open the returned browser link here if needed. For a device code, enter it on the page, press Continue, then Authorize. " + LOGIN_DETAILS + " Reuses matching access unless renewed or expanded. A server key in RIGHTNOW_TOKEN reads GET /me without signing in. Returns data.state kit_key and whoami fields. Refuses --request and --new.",
    params: [
      { name: "wait", type: "number", numeric: { minimum: 0, maximum: 900 }, description: "Seconds to wait for Authorize. Default 90. With --json a new code, or a link that no browser opened, comes back at once. Use 0 to return a page at once too. While pending, follow data.next_step." },
      { name: "label", type: "string", description: "Both browser and device sign-ins send this label, even if you enter a machine name. Shown for device codes only (--device). Up to 64 ASCII letters, digits, spaces, dots, dashes or underscores." },
      { name: "new", type: "boolean", description: "Start a new sign-in even if signed in." },
      { name: "request", type: "boolean", description: "Ask first. The owner may allow one direct order. Access ends after one order or earlier. It never pays. Ordinary access covers the catalog, checks and status." },
      { name: "device", type: "boolean", description: "Use a device code, including over SSH. Keep --device on the returned wait to reuse that code." },
      { name: "no-browser", type: "boolean", description: "Show the link for you to open here. Without a browser, use a device code." },
      { ...WORKSPACE_PARAM, description: "Require the slug from rightnow whoami --json (data.workspace.slug). A mismatch returns other_workspace, exit 4." },
    ],
    booleans: ["new", "request", "device", "no-browser"],
    readOnly: false,
    async run(p, io) {
      forgetList();
      forgetNoTarget();
      only(p, ["wait", "label", "new", "request", "device", "no-browser", "workspace"]);
      const base = apiBase();
      if (process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "") return keyInPlace(p, io);
      const given = str(p, "label");
      if (given !== undefined && !LABEL.test(given)) throw usage("--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.");
      // No --label: the coding agent this runs inside (Claude Code, Cursor, VS Code, Codex), as a claim, and the kind of computer.
      const host = hostLabel(process.env), label = given ?? (host ? agentLabel(host) : undefined);
      // Over MCP one call never waits past the server's own cap, whatever the arguments say: its reads and sign-in
      // steps included, from here on.
      const end = callEnd(io);
      let renew = bool(p, "new");
      const request = bool(p, "request");
      const method = loginMethod(p);
      const deviceFlag = method === "device";
      const noBrowser = bool(p, "no-browser");
      const scope: SignInScope = request ? REQUEST_SCOPE : PLAIN_SCOPE;
      // --workspace rides along every step of this sign-in: the keeper, the wait it names, and the sign-in to run again.
      const pin = pinOf(p);
      const asked = num(p, "wait", 0, 900);
      // A keychain sign-in an older CLI saved is settled first (O4): kept as this folder's own when RightNow names
      // the same workspace for it, else let go, so it is never read as this machine's sign-in on a guess.
      await settleLegacy(process.env);
      // A sign-in whose tokens the keychain holds, which this session cannot read: no new sign-in starts over it, since
      // its save would leave those live tokens with no record that names them.
      const held = await store.readOr(process.env);
      if ("miss" in held && held.miss === "keychain_unread") throw keychainUnread();
      // The line that goes on with a code names no --new. A code beside a saved sign-in was asked for in its place, and the
      // old sign-in is no answer to it: the line makes a new code when that one ran out, and a refusal names --new again.
      const code = deviceFlag && "creds" in held && held.creds.api === base ? codeHere(base, process.env, scope, pin) : null;
      if (code === "ran_out" && asked !== undefined) renew = true;
      const again = loginAgain(renew, request, method, pin);
      // Warn before asking for approval. Only saving a new sign-in replaces the unreadable record.
      const warning = "miss" in held && held.miss === "unreadable"
        ? "The saved sign-in could not be read. A new sign-in will replace it." : undefined;
      if (warning && !io.json) io.err(warning);
      const loginResult = async (pending: Promise<Result>): Promise<Result> => {
        const result = await pending;
        // The person of a coding agent reads human.say, so what is replaced stands there before the press.
        const human = warning && io.json && result.human?.action === "approve_terminal" ? { ...result.human, say: `${warning} ${result.human.say}` } : result.human;
        const data = obj(result.data), told = human !== result.human && typeof data.next_step === "string" ? { next_step: data.next_step.replace(result.human!.say, () => human!.say) } : {};
        return warning ? { ...result, ...(human && { human }), data: { ...data, ...told, warning } } : result;
      };
      // The sign-in saved before this call starts anything: a page's record that goes is answered with `already` by it.
      const before = "creds" in held ? held.creds.refresh_token : null;
      // A start (no --wait) on a browser sign-in that already ended by itself (its window ran out, or its exchange
      // failed) begins afresh, as does a page whose keeper is gone with no answer. A turn-down or workspace
      // refusal stays the answer until read. A watcher (--wait) reads every end.
      if (asked === undefined && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const ended = store.readPending(process.env);
        if (ended !== null && "method" in ended && ended.pid !== process.pid
          && (ended.outcome === "expired" || ended.outcome === "failed" || (ended.outcome === undefined && keeperGone(ended)))) {
          await store.dropPending(() => {
            const current = store.readPending(process.env);
            return current !== null && "method" in current && current.link === ended.link && current.outcome === ended.outcome;
          }, process.env);
        }
      }
      // Only a live code or page of this scope at this address (a login --new not approved yet) is picked up, never the
      // old session. A code that ran out, or one of another scope, leaves the saved sign-in the answer.
      if (!renew && pendingHere(base, process.env, Date.now(), scope, pin) === null && liveBrowser(base, process.env, scope, pin) === null) {
        // A sign-in saved here is checked with RightNow. Who is signed in hears nothing of it unless the answer is slow.
        const quiet = "creds" in held && held.creds.api === base ? askingRightNow(io, null) : () => {};
        let now: Awaited<ReturnType<typeof signedIn>>;
        try {
          now = await byEnd(end, (signal) => signedIn(base, signal), again, io.signal);
        } finally { quiet(); }
        // Never ask for more access over a different or unknown workspace.
        // Only a separately chosen --new may start over a mismatched sign-in.
        if (now) pinHolds(now.slug, pin);
        if (now && (!request || now.scopes.includes(REQUEST_SCOPE))) {
          return loginDone(now.workspace, now.session.creds.expires_utc, true, again, io);
        }
      }
      // --new asks for a new page: a browser sign-in this machine still waits on is let go (its record cleared, so the
      // new keeper's page is the one answered), never watched. Its keeper is not stopped by pid, which another process
      // may hold by now: its window ends on its own, it writes only its own record, and an Allow on its page from here
      // on saves nothing (its pair is revoked). The clear holds the settle lock that keeper's save holds, so it lands
      // either before that keeper looks at its record or after its save, never between the two.
      if (renew && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const unlock = await store.lockSettle(process.env, { strict: true });
        try {
          const old = store.readPending(process.env);
          if (old !== null && "method" in old && old.api === base && old.pid !== process.pid) store.clearPending(process.env);
        } finally {
          unlock();
        }
      }
      // A live browser record waits on one: a later call only watches it, and in a terminal says where the page is.
      let browserLive = renew ? null : liveBrowser(base, process.env, scope, pin);
      // A keeper is started to open a page. An end another keeper left on the record (an expiry, a refused exchange or
      // a turn-down, which can land a moment after the call that started this keeper cleared it) is not its answer: it
      // opens its own page, and the call that watches reads the end of that one.
      if (browserLive?.outcome !== undefined && process.env.RIGHTNOW_LOGIN_KEEPER === "1" && browserLive.pid !== process.pid) browserLive = null;
      // An agent's call without --wait never waits on what its person may not have seen: a code, or a link that nothing opens.
      const wait = Math.min(asked ?? (!io.json && personsScreen() ? PERSON_BROWSER_WAIT_S : io.json && noBrowser ? 0 : JSON_BROWSER_WAIT_S), io.waitCapS ?? Infinity);
      // A run that stands here hangs on the sign-in that this one would replace. What stands is read before the question,
      // because the yes is a yes to that alone. A keeper asks nobody: the call that started it went on because nothing stood.
      let stood: Stands | null | undefined = (renew || request) && "creds" in held && process.env.RIGHTNOW_LOGIN_KEEPER === "1" ? null : undefined;
      if ((renew || request) && "creds" in held && process.env.RIGHTNOW_LOGIN_KEEPER !== "1" && !(browserLive && !deviceFlag)) {
        stood = await standsHere(process.env);
        const kept = await keepsRunHere(io, "login", `rightnow login ${renew ? "--new" : "--request"}`, held.creds.workspace?.id ?? null);
        if (kept) return kept;
      }
      if (browserLive && !deviceFlag && process.env.RIGHTNOW_LOGIN_KEEPER === "1") return browserPendingResult(base, process.env, browserLive, again, io, false);
      if (browserLive && !deviceFlag) return loginResult(watchBrowser(base, process.env, scope, wait, again, io, given !== undefined, before, browserLive.link, retryOf(renew, request, pin, noBrowser), end));
      // The method: --device always the code; no browser here, the code (--no-browser on such a machine too).
      // Else the browser, always first: a code this machine still holds, whatever its why, never holds it back. That
      // code is shown again only when the browser cannot start, and the wait handed on for it carries --device.
      const browserOpen = browserHere(process.env) === "open";
      if (!deviceFlag && browserOpen) {
        try {
          const windowS = !io.json && asked ? requestWindow(asked) : REQUEST_WINDOW_S;
          return await loginResult(runBrowser(base, process.env, scope, label, wait, again, io, end, renew, request, given !== undefined, noBrowser, before, pin, stood, windowS));
        } catch (e) {
          // Only a browser that could not start falls back. An expiry, a denial, a failed exchange or a keeper gone
          // is that answer, thrown as it is.
          if (!(e instanceof BrowserNotStarted)) throw e;
          // A closed order gate (400 invalid_scope with --request) is a refusal, not a fallback.
          if (e.reason instanceof ParRefused && e.reason.status === 400 && request && e.reason.error === "invalid_scope") throw requestClosed();
        }
      }
      // A keeper never runs the device flow: it ends, and the call that started it shows the code (startKeeper).
      if (process.env.RIGHTNOW_LOGIN_KEEPER === "1") throw keeperNotStarted();
      // A fresh login can prefer a browser. A returned wait follows this very code.
      const why = deviceFlag ? "device_flag" : browserOpen ? "fallback" : "no_browser";
      return loginResult(runDevice(base, process.env, scope, label, io.json && asked === undefined ? 0 : wait, loginAgain(renew, request, "device", pin), io, end, why, { renew: renew || code === "stands", method }, request, pin, stood));
    },
  },
  {
    words: ["logout"],
    summary: "Delete the saved sign-in and ask RightNow to end its session. RIGHTNOW_TOKEN stays set.",
    params: [],
    readOnly: false,
    async run(p, io) {
      forgetList();
      forgetNoTarget();
      only(p, []);
      const now = await store.readOr(process.env);
      if ("miss" in now && now.miss === "keychain_unread") throw keychainUnread();
      return await keepsRunHere(io, "logout", "rightnow logout", "creds" in now ? now.creds.workspace?.id ?? null : null) ?? logout();
    },
  },
  {
    words: ["whoami"],
    summary: "Show the workspace and scopes. can_request allows a direct order. Ordinary access covers the catalog, checks and run status.",
    params: [],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      try {
        const session = await current();
        if (io.agentOrder && isKitKey(session)) throw kitKeyOnly();
        const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
        return whoamiResult(meOf(r.body), isKitKey(session) ? "kit_key" : session.fixed ? "fixed" : "session", io, session.fixed ? null : store.where(process.env));
      } catch (e) {
        const profile = activeProfile();
        if (!profile || profile.tokenOverride || !(e instanceof CliError)) throw e;
        // The same for the new sign-in after a refused read, where the flag alone named the profile.
        if ((e.code === "forbidden" || e.code === "insufficient_scope") && !process.env.RIGHTNOW_PROFILE) {
          throw Object.assign(new CliError(e.code, e.message, e.exit, e.hint, { data: { ...e.data, profile_selected: true } }), { person: `An owner of its workspace can change that with a new sign-in on this computer. ${PROFILE_SIGN_IN}` });
        }
        if (e.code !== "signed_out") throw e;
        // A bare login after whoami --profile would change the default session.
        throw Object.assign(new CliError("signed_out", "This profile needs a sign-in.", "auth", PROFILE_SIGN_IN,
          { data: { profile_selected: true } }), { person: PROFILE_SIGN_IN });
      }
    },
  },
  {
    words: ["optimize"],
    summary: "Prepare a run for a Hugging Face model. Ask first. Use the exact step from check. Ordinary access covers browser review and the status wait. Only the workspace owner presses Start and pays. Direct orders require rightnow login --request.",
    params: [
      ...ORDER_PARAMS.map(p => (p.name === "shared-card" || p.name === "half-precision" ? { ...p, description: "As checked." } : p)),
      ...modelsParams("optimize"),
      ...OWN_PLACES,
      { name: "workspace-id", type: "string", generated: true, description: "Verify the original workspace ID before submitting. Keep it from the checked command." },
      { name: "check-sha256", type: "string", generated: true, description: "Keep this command's digest. The Start wait has its own. Stop if settings change. Grants no permission." },
      { name: "start-sha256", type: "string", generated: true, description: "Keep the original Start address digest. This does not confirm a run ID." },
      { name: "payment-shown", type: "boolean", generated: true, description: "Only for a generated wait that already showed a payment step." },
      { name: "start-only", type: "boolean", generated: true, description: "Use only when returned by check. Prepare a browser review without submitting an order. The owner presses Start." },
      { name: "prepared", type: "string", generated: true, description: "Keep this value from check with start-only. Start shows the check's numbers and fixed terms." },
      { name: "start-attempt", type: "string", generated: true, description: "Only for the generated status wait. Keep this attempt private and unchanged. It cannot start a run." },
      { name: "wait", type: "boolean", generated: true, description: `Show Start, then use the exact generated wait once. A registered Start can return its run ID. An open run alone cannot identify your Start. MCP waits up to ${MCP_CALL_WAIT_S} s per call. Only for data.start_state pending, ask before waiting longer. Reuse the same returned status command. Otherwise, without an ID, confirm the workspace and exact run ID. List runs only in the confirmed workspace. Ctrl-C ends the wait with 130. The run continues.` },
      { name: "until", type: "string", generated: true, mcp: false, enum: ["done"], description: "Generated background wait only. Watch Start until pressed or expired (24 hours). Then it follows the run as rightnow run --wait --until done does. Read only. Safe to repeat." },
      { name: NEWS_EXIT, type: "string", generated: true, mcp: false, enum: ["0"], description: "Only on the supplied watch. News ends it with 0. Read data.outcome." },
      ...NO_LEND,
      { name: "timeout", type: "number", generated: true, numeric: { minimum: 1, maximum: START_WAIT_MAX_S }, description: `Seconds --wait waits at most: default ${START_WAIT_DEFAULT_S}, at most ${START_WAIT_MAX_S}. If no run ID is confirmed, list runs only in the original confirmed workspace. Never submit again.` },
    ],
    booleans: ["wait", "start-only", "payment-shown", ...NO_LEND.map(f => f.name), ...OWN_PLACES.filter(f => f.type === "boolean").map(f => f.name)],
    readOnly: false,
    sendsOut: true,
    run: offersPlace(saysTheLink(withModels("optimize", async (p, io) => {
      const startWait = bool(p, "wait");
      const startTimeout = num(p, "timeout", 1, START_WAIT_MAX_S);
      if (startTimeout !== undefined && !startWait) throw usage("--timeout goes with --wait.");
      const watch = startWait && str(p, "until") === "done";
      const window = startWindow(io, startWait, watch ? Math.min(START_WATCH_S, io.watchS ?? Infinity) : startTimeout);
      // Ctrl-C can arrive in the very turn the local sign-in resolves, before
      // the timer race has had a chance to cancel its own reads.
      const prepared = await window.read(signal => orderAsk(p, "optimize", io,
        startWait && signal && io.signal ? AbortSignal.any([signal, io.signal]) : signal));
      function beforeOrderEnded(): Result {
        // No verified workspace is available for a follow-up after a timed-out lookup.
        const checking = p.flags.has("start-sha256"), stopped = io.signal?.aborted === true;
        const end = stopped ? "Stopped waiting." : "Wait ended.", lost = lostStart(Object.fromEntries(p.flags));
        return { command: "optimize", exit: stopped ? "stopped" : "network",
          data: { asked: false, waited_s: window.waited(), ...(stopped && { stopped: true }),
            ...(checking && { started: null, start_unconfirmed: true, next_step: lost.hint }) },
          text: checking ? `${end}\n${lost.person}` : `${end} No order was submitted.` };
      }
      if (prepared === LATE) return io.signal?.aborted && bool(p, "start-only") ? stoppedBeforeStart() : beforeOrderEnded();
      const { spot, model, session, workspaceId, machineLine, addressHash, guarded, sameSignIn } = prepared;
      // A checked line holds the listed name and its digest. An unchecked line can have a different body and key
      // once the list changes or expires. Only a retry within this call keeps the body below.
      const { body, ask, again } = (!guarded && !prepared.attempt && !prepared.startOnly && machineLine === null ? asListed(p, justRead(session) ?? listAtHand(NAMES_MS), prepared, false) : null) ?? prepared;
      // Whether a run starts on these GPUs is RightNow's to say: the CLI refuses no GPU type, count or preference of its
      // own, and RightNow's own refusal (not_yet, an ask it does not take) comes back as its answer, with nothing stored.
      const here = io.servesKits !== false;
      // A checked browser handoff only registers an invitation. Its wait only reads status.
      // Neither command needs the older order route or its broader sign-in scope.
      if (prepared.startOnly || (startWait && guarded)) {
        // A generated read can outlive the default terminal or tool wait. An
        // explicit timeout remains a stop. Keep even an explicitly absent slug.
        const plain = (paid: true | undefined) => prepared.attempt && startTimeout === undefined
          ? nextStep(["optimize"], { name: "model", value: RECORD.folder(body) ?? model }, { ...again, workspace: prepared.kept.workspace,
            "check-sha256": str(p, "check-sha256"), "start-sha256": addressHash,
            "start-attempt": prepared.attempt, "payment-shown": paid, wait: true }) : undefined;
        const resume = (paid: true | undefined) => { const step = plain(paid); return step && watch ? startWatch(step) : step; };
        const paymentShown = bool(p, "payment-shown");
        return startHandoff({ session, io, spot, model, body, ask, again, workspaceId, addressHash, sameSignIn, here: READ_HERE.get(p), refusal: null,
          window, attempt: prepared.attempt, startOnly: prepared.startOnly, checkedHere: prepared.checkedHere, prepared: prepared.prepared, resumeRead: resume(paymentShown || undefined), resumePaid: resume(true), paymentShown, watch });
      }
      if (io.agentOrder) throw usage("Preparation cannot submit an order.");
      // The order ask is idempotent by key (2.2.0): the same body from the same sign-in, sent again whenever after a lost
      // answer, gets the first answer back, never a second order. The key is our own closed value, never anything of the
      // machine.
      // Credential renewal can use the rest of the wait. Check once more before
      // dispatch, but never discard a reply or change an in-flight order's retry key.
      const beforeOrder = () => {
        if (!startWait || window.left() > 0) return sameSignIn();
        if (io.order !== "submitting" && io.order !== "rate_limited") throw LATE;
        // A 401 can trigger a successful refresh after the first attempt.
        // Keep the saved sign-in, without a late send or a claim we never tried.
        throw new CliError("network", "The wait ended before another attempt.", "network",
          "Check the original workspace and review your request. Do not submit again automatically.", { retry: false });
      };
      // A 429 precedes admission. After a 503 even a later refusal leaves
      // the first attempt unresolved. Each actual resend restores submitting.
      let uncertain = false;
      const response = (status: 429 | 503) => {
        if (status === 503) uncertain = true;
        else if (!uncertain) io.order = "rate_limited";
      };
      let r: Answer<Record<string, unknown>>;
      try {
        r = await sendUnlessStopped<Record<string, unknown>>(session, io, {
          method: "POST", path: "/optimizations", body, idempotencyKey: idempotencyKey(body),
          retryWindow: { left: startWait ? window.left : undefined, signal: io.signal, response },
        }, { sameSignIn: beforeOrder });
      } catch (e) {
        if (e === LATE) return beforeOrderEnded();
        if (e instanceof CliError && explained(e.data)) throw e;
        // RightNow starts runs on the Start page (2.6.17): nothing was stored, and the person gets that page filled in.
        if (!again.revision && e instanceof CliError && e.code === "start_open") {
          return startHandoff({ session, io, spot, model, body, ask, again, workspaceId, addressHash, sameSignIn, here: READ_HERE.get(p), refusal: e, window });
        }
        if (e instanceof CliError && e.code === "target_not_taken") throw checkedError(withoutTarget(RECORD.folder(body) ?? model, again, io), checkedOf(e.data));
        throw closedFor(e, again.revision);
      }
      // Only a 201 (including the same idempotency key's original answer) links an ID to this request.
      let order = readOrder(r.status === 201 ? r.body ?? {} : {});
      // Preserve every confirmed constraint. A saved sign-in may only name the API ID.
      const revision = again.revision;
      const requested = requestedCommit(revision);
      const scope: RunScope = { workspace: again.workspace, "workspace-id": workspaceId,
        ...(revision && selectedRunModel(order.id, model, revision)),
        "run-page-sha256": runViewHash(suppliedRunView(r.body ?? {}, order.id), order.id, addressHash) };
      const recorded: Extract<Io["order"], object> = { id: order.id, scope };
      io.order = recorded;
      const reviewRead = () => nextStep(["run"], { name: "id", value: order.id }, { "status-only": true, ...scope });
      // The ID is known even when an old response describes a different selection.
      const receiptModel = r.body?.model;
      if (revision && (!revisionAgrees(r.body ?? {}, revision) || (receiptModel != null && !sameModel(model, receiptModel)))) {
        return { command: "optimize", exit: "refused",
          data: { id: order.id, ...requested, review_required: true },
          text: "Run " + order.id + " was recorded. Confirm the original model and commit. Do not submit again.",
          next: [reviewRead()] };
      }
      const oneJob = { candidates: readCandidates(r.body?.candidates), quote: readQuote(r.body?.quote_v2 ?? r.body?.quote) };
      // A terminal answer has no follow-up. A stale step cannot reopen it, even if a status read would stall.
      const terminal = order.state === "declined" || endedStep(order);
      if (terminal) order = { ...order, waiting_on: "none", step: endedStep(order) ? readStep(order.step?.code) : null };
      // An idempotent replay can carry an old payment step. Check only the acknowledged run before offering it.
      const confirmed = (signal?: AbortSignal) => orderReadback(session, recorded, ask, io, signal);
      const now = terminal ? null : await window.read(confirmed);
      const request = { model, body, ask };
      const follow = orderFollowups(order.id, scope);
      if (now === LATE || (!terminal && (now === null || io.signal?.aborted))) {
        const next = reviewRead();
        const state = recorded.state ? " Last state: " + recorded.state.replaceAll("_", " ") + "." : "";
        return { command: "optimize", exit: io.signal?.aborted ? "stopped" : "network",
          data: { id: order.id, ...requested, review_required: true, start_review: runReview(request, null, gpuWords),
            ...(io.signal?.aborted ? { stopped: true } : {}), ...(recorded.state ? { run_state: recorded.state } : {}) },
          text: "Run " + order.id + " was recorded." + state + " Check its status. Do not submit again.\n" + shellLine(next, io),
          next: [next] };
      }
      const choices = now ? runAccess.get(now)?.orderChoices : undefined;
      const review = runReview(request, now, gpuWords, choices);
      const missingChoices = ask.oneJob && !choices;
      if (missingChoices && !review.different.includes("hardware") && !review.unconfirmed.includes("hardware")) review.unconfirmed.push("hardware");
      if (now !== null && !sameConsoleRun(r.body ?? {}, now, addressHash)) {
        return { command: "optimize", exit: "refused",
          data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review },
          text: "Run " + order.id + " was recorded. Confirm the original console workspace and run ID. Do not submit again.",
          next: [reviewRead()] };
      }
      // An older receipt may omit the address. Only learn it from an agreeing status,
      // never from a generated fallback or from the other side of a mismatch.
      if (now !== null) scope["run-page-sha256"] ??= runViewHash(runAccess.get(now)?.suppliedView, order.id, addressHash);
      const missingModel = revision && review.unconfirmed.some(k => k === "model" || k === "hf_revision");
      if (now !== null && (review.different.length || missingModel)) {
        return { command: "optimize", exit: "refused",
          data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review },
          text: [runNotice(review), ...(missingModel && !review.different.length ? ["Check the model and commit. Do not submit again."] : []),
            "View the run at " + now.run_url].join("\n"),
          next: [reviewRead()] };
      }
      if (now !== null && overNoKit(now)) throw orderEnded(now, session.fixed);
      const identity = { ...requested, ...(revision && now?.hf_revision && { hf_revision: now.hf_revision }) };
      if (now !== null) {
        const access = runAccess.get(now);
        const invalid = access?.invalidSelection || missingChoices;
        const measurement = access?.measurementReview;
        if (invalid || measurement || offerSuppressed(now) || (ask.target && !now.one_job?.target && (unpaid(now) || needsKitDetail(now)))) {
          const confirm = invalid ? "Check the recorded settings on the original run." :
            measurement ? REVIEW_WORDS[measurement.reason] + " Check this run again." :
            access?.costConflict ? "The amounts disagree. Check this run again." :
            access?.separateSaleExcluded ? "Kit status is unavailable. Check the original run." : "Confirm the target and load on the original run.";
          return { command: "optimize", exit: "refused",
            data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review,
              ...(measurement && { measurement_review: measurement }) },
            text: [runNotice(review), confirm + " Do not submit again.", "View the run at " + now.run_url].join("\n"),
            next: [reviewRead()] };
        }
        const stale = !unpaid(now) && OWNER_PRESSES.includes(order.step?.code ?? "");
        if (!unpaid(now) && (now.state === "waiting" || now.state === "unknown") &&
            (!now.step || now.step.code === "unknown") && (stale || now.waiting_on === "payment")) {
          return { command: "optimize", exit: "refused",
            data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review },
            text: [runNotice(review), "Run " + order.id + " was recorded. Check its current status in the original workspace. Do not submit again."].filter(Boolean).join("\n"),
            next: [reviewRead()] };
        }
        // Observations cannot select a commit or become arguments of a new order.
        scope["run-settings"] = runSettings(now);
        if (now.state !== "waiting" || stale) {
          const result = follow(() => askedBefore(now, model, here, order));
          return { ...result, data: { ...obj(result.data), ...identity, start_review: review },
            text: [result.text, runNotice(review)].filter(Boolean).join("\n") };
        }
        order = orderNow(order, now);
      }
      const step = order.step !== null && order.step.code !== "unknown" ? order.step : null;
      const ownerPays = now !== null && unpaid(now);
      // A current owner step may still leave requested settings unknown. Show them before the person acts.
      const showReview = ownerPays && review.unconfirmed.length > 0;
      const shownOrderPage = ownerPays && (step?.code === "pay_run" || step?.code === "start_run") && order.link === order.run_url
        ? order.link : undefined;
      const reviewWidth = showReview && shownOrderPage && !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
      // The person's wait and the agent's next point to the same run in the same workspace.
      const next = terminal ? [] : [follow(() => runUntilDone(order.id))];
      const human = ownerPays ? pay(order.id, order.link, true, pressOf(step), next[0], now?.runs_on === "theirs") : undefined;
      const declined = order.state === "declined";
      const stateWords = declined ? ORDER_STATE_WORDS.declined
        : step?.code === "cannot_run" ? "cannot run" : step?.code === "quote_ended" ? "quote expired"
        : step?.code === "no_kit" ? "ended without a kit" : terminal ? "ended" : ORDER_STATE_WORDS[order.state];
      const waits = declined ? "nothing: RightNow declined it and charged nothing. rightnow check shows what it takes"
        : ownerPays ? "the payment on the run's page" : order.waiting_on === "quote" ? "its price on the run's page"
        : order.waiting_on === "none" ? "nothing" : "unknown";
      // The Your step block names the owner's action once. Keep its deadline here.
      // If the API names no step, show what the run is waiting for.
      const stepWords = step?.code === "quote_ended" ? "none"
        : step !== null && !ownerPays ? stepLine(step)?.replace(/^\s*next step: /, "") ?? null : null;
      const until = ownerPays && step?.until_utc ? whenHere(step.until_utc) : null;
      const reason = order.why !== null && order.why !== "unknown" ? cannotRunWords(order.why, body.engine)
        : order.declined_reason !== null && order.declined_reason !== "unknown" ? DECLINED_WORDS[order.declined_reason] : null;
      const m = marks();
      const text = [
        `View the run at ${order.link}`,
        `${declined || step?.code === "cannot_run" ? m.failed : m.done} Asked for ${model} on ${candidateWords(ask.candidates)}.` +
          (terminal && !declined && step?.code !== "cannot_run" ? "" : " Nothing was paid or started."),
        ...rows([
          ["run", order.id],
          ["state", stateWords],
          ["declined", declined ? reason : null],
          // The payment is asked once, by the Your step block emit adds after the rows.
          ["requested commit", revision ?? null],
          ["model commit", revision ? now?.hf_revision ?? null : null],
          ["waiting on", human || stepWords !== null ? null : waits],
          ["next step", stepWords],
          [byWord(step?.code), until],
          ["target", ask.target ? targetWords(ask.target) : null],
          ...oneJobRows(oneJob.candidates, oneJob.quote, null, undefined, kitPayment(r.body)),
        ]),
        ...(showReview ? [runNotice(review, reviewWidth)] : []),
        // A step only the person takes comes alone, after the rows (emit adds it): no second "next" line beside it.
        ...(human || terminal ? [] : [`Next: ${shellLine(follow(() => runWatch(order.id)), io)}`]),
      ].join("\n");
      const data = { ...order, ...identity, ...(oneJob.candidates ? { candidates: oneJob.candidates } : {}), ...atMostData(oneJob.quote),
        ...kitWord(r.body),
        ...(showReview ? { start_review: review } : {}),
        ...(terminal && io.signal?.aborted ? { stopped: true } : {}) };
      return { command: "optimize", data, text: machineLine ? `${machineLine}\n${text}` : text, ...(human ? { human } : {}),
        ...(shownOrderPage ? { shownOrderPage } : {}),
        ...(terminal && io.signal?.aborted ? { exit: "stopped" as const } : {}), ...(next.length ? { next } : {}) };
    }))),
  },
  {
    words: ["catalog"],
    summary: "List GPU types, counts, preferences and concurrent request limits per output option. Read it first. Sends no personal details and creates no order. Without a sign-in it reads the public list or names its page.",
    params: [
      { name: "gpu", type: "string", description: "One GPU type alone, by its name." },
      { name: "all", type: "boolean", description: "The whole list of GPU types." },
    ],
    booleans: ["all"],
    readOnly: true,
    async run(p, io) {
      only(p, ["gpu", "all"]);
      const typed = str(p, "gpu"), kind = typed && typedKind(typed.trim().toLowerCase()), all = bool(p, "all");
      if (kind === "here") throw usage("The catalog reads no GPU of this computer.", "Ask the person, then run rightnow check ORG/NAME --gpu here --dry-run --json on the computer with the GPUs.");
      if (typed !== undefined && (all || !kind || !GPU_KIND.test(kind))) throw usage(all ? "Use --gpu or --all, not both." : "--gpu takes the name of one GPU type.", `All names: ${ownLine("catalog", "--all", "--json")}`);
      const profile = activeProfile();
      // A script reads counts as the list of numbers that every release gave it, with a full row said in short beside it, such
      // as "1 to 64". An agent reads the whole answer, and its host cuts a long one off: over MCP and in an agent's shell the short text stands alone.
      const inShort = (gpu: object) => Object.fromEntries(Object.entries(gpu).flatMap(([name, v]): [string, unknown][] => {
        const said = (name === "counts" || name === "open_counts") && Array.isArray(v) && v.length > 3 ? countWords(v as number[]) : "";
        return !said.includes(" to ") ? [[name, v]] : [...(io.entry === "mcp" || agentShell() ? [] : [[name, v] as [string, unknown]]), [`${name}_text`, said]];
      }));
      const full = (c: Catalog, { gpus, preferences, outputs, focus, sizesMost, ownSizesMost: ownMost, sharedCard, halfPrecision, modelsMost, takesRecord, takesOwnFiles, noTokenTarget } = c, own = onOwnToday(c)) => ({
        ...((today => today && { today })(startsToday(c))), money_rule: MONEY_RULE,
        ...(noTokenTarget && { no_token_target: noTokenTarget }),
        gpus: gpus.map(g => ({ ...inShort(g), ...(own && { own_today: own.has(g.kind) }) })),
        preferences, ...(outputs && { outputs: outputs.map(o => ({ ...o, says: ruleSays(o.outputs) })) }), ...(focus && { focus_offered: focus }), ...(sizesMost && { sizes_most: sizesMost }), ...(ownMost && { own_sizes_most: ownMost }), ...mostSaid({ modelsMost, takesRecord, takesOwnFiles }), ...(sharedCard && { shared_card: true }), ...(halfPrecision && { half_precision: true }),
        ...((step => step && { next_step: step })([focus && FOCUS_STEP, (sizesMost || ownMost) && SIZES_STEP].filter(Boolean).join(" "))),
      });
      const answer = (catalog: Catalog, anonymous = false): Result => {
        const c = kind ? catalogOf(catalog, kind) : catalog, whole = full(c);
        const unlisted = kind && !c.gpus.length ? `RightNow's list names no GPU type ${kind}. The check of the model answers for it: on the computer that has it, run rightnow check ORG/NAME --gpu here.` : null;
        const data = unlisted ? { ...whole, today: unlisted } : io.json && !all && !kind ? firstList(c, whole) : whole;
        return { command: "catalog", data: anonymous ? { signed_in: false, ...data } : data,
          text: (unlisted ?? catalogText(c, io, all)) + (anonymous ? "\nRead without a sign-in. A workspace can have more." : "") };
      };
      let session: Session;
      try {
        session = await current();
      } catch (e) {
        // A profile names one workspace, so an answer for anybody is not the one that was asked for.
        if (profile || !(e instanceof CliError) || e.code !== "signed_out") throw e;
        const read = await lookList(apiBase(process.env), io.signal).catch((why: unknown): CliError => { if (io.signal?.aborted || !(why instanceof CliError)) throw why; return why; });
        if (read instanceof CliError) throw noListCame(read, e);
        const catalog = read ? rememberList(readCatalog(read)) : null;
        if (!catalog) throw Object.assign(new CliError(e.code, `What can start today is public: ${PRICING_TEXT}`, e.exit,
          `Read ${PRICING_TEXT} first. It needs no sign-in. Nobody is signed in here, and RightNow gave this command no list. Only for the list of a workspace, ask the person, then run \`rightnow login --json\`.`,
          // No human block: it would start a sign-in, and the page answers this question without one.
          { ...(e.retry === false && { retry: false }), data: { ...e.data, ...PAGE_INSTEAD } }),
          { person: "Read that page. It needs no sign-in. This command got no list from RightNow.\nOnly for the list of a workspace, run rightnow login." });
        return answer(catalog, true);
      }
      if (profile) {
        if (isKitKey(session)) throw kitKeyOnly();
        await checkPin(session, profile.workspace, profile.workspaceId);
      }
      const catalog = await readCatalogOf(session);
      return answer(catalog);
    },
  },
  {
    words: ["check"],
    summary: "Check fit and At most, the most a run can cost. Use dry-run to preview typed settings locally. Otherwise RightNow receives the model ID and settings. Use --gpu here for this computer. See fit per GPU type, why a run cannot start and what to do next. Creates no order. Public checks need no sign-in. Private checks and runs need an ordinary sign-in.",
    params: [...ORDER_PARAMS, ...modelsParams("check"), ...OWN_PARAM, { name: "workspace-id", type: "string", generated: true,
      description: "Check data.workspace.id from whoami before sending model details. The browser ID can differ. With workspace, both must match." },
    { name: "personal", type: "boolean", description: "A run on the GPU of their own computer, for their own use. A machine that they rent counts as theirs. Only if the person says so. The check says whether it can start there." },
    { name: "why", type: "string", mcp: false, description: `Only in your own terminal, for Start. Give the reasons you know as gpu:WORD,target:WORD or either alone. For gpu use ${WHY.gpu.join(", ")}. For target use ${WHY.target.join(", ")}.` },
    { name: "body-sha256", type: "string", generated: true, description: "data.body_sha256 of the preview the person said yes to." },
    { name: "wait", type: "boolean", description: "If a signature is required, wait until signed and show the check. Other answers return immediately." },
    { name: "timeout", type: "number", numeric: { minimum: 1, maximum: SIGNATURE_WAIT_MAX_S }, description: `Seconds --wait looks again at most: default ${SIGNATURE_WAIT_DEFAULT_S}, at most ${SIGNATURE_WAIT_MAX_S}.` },
    { name: "dry-run", type: "boolean", description: `Preview data.body and the locally saved workspace. Only --gpu here${ownRoadHere() ? ", --own and --personal read" : " reads"} GPUs. Record previews check availability and workspace online. Omit --yours-today. Ask data.ask before sending.` }],
    booleans: ["dry-run", "personal", "wait", ...OWN_PARAM.filter(f => f.type === "boolean").map(f => f.name)],
    // A host may auto-approve a read. This tool can share the model and local measurements.
    // Only the separate plan-only preview always stays on this machine.
    readOnly: false,
    run: listLeft(offersPlace(tellsBusy(mayAskEarly(saysTheLink(namesBoard(withModels("check", saysWhatStarts(async (p, io) => {
      // The page would show it as the person's own word. An agent's guess at it is none: there the page names only what this command knows by itself.
      if (p.flags.has("why") && !io.noQuestion && !personalTerminal(io, process.env)) throw usage("--why is only for a person at their own terminal.", "Leave it out. The Start page then names only what this command knows by itself.");
      // A preview reads only the saved workspace locally and, for "here", this computer's GPU.
      if (p.flags.has("dry-run") && str(p, "gpu")?.split(",").some(isHere)) return previewHere(p, io);
      // The yes to that preview is for the GPU as it was named there, never for one that is described anew.
      if (p.flags.get("gpu") === "here" && p.flags.has("body-sha256")) {
        orderInput(p, "check");
        await nameHere(p, io, str(p, "body-sha256"));
      }
      if (p.flags.has("dry-run")) return besideHere(checkPreview(p, io), bool(p, "personal") ? rootOnly(closedToday(systemHere(), null)) : undefined);
      const waits = bool(p, "wait"), timeout = num(p, "timeout", 1, SIGNATURE_WAIT_MAX_S);
      if (timeout !== undefined && !waits) throw usage("--timeout goes with --wait.");
      // Without a model the answer is one question, and nothing stands before it.
      if ((p.words.length > 1 || namesRecord(p.flags)) && !io.json && !io.noQuestion && !p.flags.has("body-sha256") && personHere(io, process.env)) io.err(fitHint(CALL_TODAY, 78));
      const forAnybody = await checkSignedOut(p, io).catch(async e => { throw engineFirst(p, await withListed(p, e, io.signal)); });
      if (forAnybody) return forAnybody;
      if (io.agentOrder?.publicOnly) throw new CliError("signed_out", "A sign-in is needed to check this setup.", "auth");
      let { model, body, ask, again, ...rest } = await orderAsk(p, "check", io, io.signal).catch(async e => { throw engineFirst(p, unsent(await withListed(p, e, io.signal), str(p, "body-sha256") !== undefined)); });
      const { spot, kept, session, workspaceId, company, machineLine: asHere, why: chosenWhy, sameSignIn } = rest, own = OWN_MACHINE.has(p);
      CHECKED_BY.set(p, session);
      // Every page and every command from here on keeps the place. Where the road is not open yet, a page names none.
      const theirs = spot.runs_on === "theirs", startSpot = ownRoadHere() ? spot : OURS;
      let machineLine = asHere;
      const workspaceLine = company ? `Workspace: ${company}` : orderWorkspace(again);
      // The yes was given to one body. Another one is another question.
      const shown = str(p, "body-sha256");
      // With a record it was given for one workspace too, and what they measured themselves was in no preview.
      const yesTo = (): string => RECORD.yes(startPageAsk(body, again)[0], workspaceId) ?? bodySha(body);
      if (shown !== undefined && shown !== yesTo()) throw new CliError("usage", "This check is not the one that was shown to the person.", "usage", "Nothing was sent. Run the same command with --dry-run in place of --body-sha256, show data.ask again and wait for the answer.", { data: { sent: false } });
      // The names of RightNow's list, where this command holds one at this moment: a check of their own GPUs reads it before it goes, any other one asks for none.
      // The yes covers that ("also as RightNow writes that name"). The digest of every line from here on is that of the body which really goes.
      const placed = body.runs_on !== undefined;
      let placeSaid = placed ? await takesPlace(session, sameSignIn, io.signal) : undefined;
      if (io.agentOrder) {
        // The first question of rightnow prepare named a GPU that is on no list. It is described before RightNow is asked, and that has a yes of its own.
        const difference = placed && !own && namedOnNoList(p, PLACE_LIST.get(session));
        if (difference) io.agentOrder.onNoList = difference;
        if (difference || (io.agentOrder.described && !(own && io.agentOrder.described(sends(body))))) throw new CliError("usage", difference ? `${CARD_DIFFERENCE[difference]}.` : "The GPU description needs your approval.", "usage", "Nothing about it was sent. Run the same line again.", { data: { sent: false } });
      }
      if (!own && !NOT_AGAIN.has(p)) {
        const inHand = placed ? PLACE_LIST.get(session) : justRead(session) ?? listAtHand();
        ({ body, ask, again } = asListedHere(p, inHand, { body, ask, again }) ?? asListed(p, inHand, { body, ask, again }, placed) ?? { body, ask, again });
      }
      // A different GPU count changes neither the target nor the machine that produced the comparison.
      // A different request needs fresh approval. Keep any explicit workspace
      // selection on its example, never the digest of the old request.
      const measured = ask.todayGpu ?? ask.candidates[0]!;
      const retry = { ...kept, personal: again.personal, own: again.own, between: again.between, workspace: again.workspace, "workspace-id": again["workspace-id"], "target-ms": again["target-ms"], "at-load": again["at-load"],
        ...(ask.yoursToday ? { "yours-today": again["yours-today"], "today-gpu": `${measured.gpu_kind}:${measured.gpu_count}`,
          "today-engine": again["today-engine"], "today-engine-version": again["today-engine-version"] } : {}) };
      /** The check of another setup. It stays a check: nothing is ordered by it, and the person is asked first. */
      const checkOf = (flags: Record<string, string | number | true | undefined>) => nextStep(["check"], { name: "model", value: RECORD.folder(body) ?? model }, { gpu: again.gpu, count: again.count, ...retry, ...flags });
      let waitLeft: (() => number) | undefined;
      const post = async (sends = body): Promise<PlaceAnswer> => { try {
        const said = placeSaid;
        placeSaid = undefined;
        const answer = await checkAt(session, spot, sends, sameSignIn, io.signal, said, waitLeft, namesRecord(p.flags)), word = own ? kindOf(answer.body?.gpu) : null;
        model = checkedName(model, answer.body?.model, body, again, kept, retry);
        if (RECORD.folder(body)) p.flags.set("made-from", model);
        else p.words[1] = model;
        // This computer's GPU went out by its driver's name. RightNow answers with its own list's word for it, which holds from here on as if it had been typed.
        // Only a word of which every part stands in the driver's name is one for this GPU. Any other one is refused below, as another GPU.
        if (word && namesGpu(word, ownMachineOf(p)!.name)) ask = { ...ask, candidates: ask.candidates.map(c => ({ ...c, gpu_kind: word.toLowerCase() })) };
        return answer;
      } catch (e) {
        if (e instanceof CliError && e.message === CHECK_MISMATCH) throw e;
        if (e instanceof CliError && singleName(model) && (e.code === "order_invalid" || e.message.startsWith(NOT_ON_THEIRS))) throw nameNeeded(model);
        if (e instanceof CliError && explained(e.data)) throw e;
        // A refusal that names the signature is the same answer as a check that does.
        if (e instanceof CliError && e.code === "signature_needed" && e.data?.signature) return { status: 200, headers: new Headers(), body: { model, reach: "not_yet", not_yet: "gated", signature: e.data.signature, checks: checkedOf(e.data)?.map(({ id, said }) => ({ id, said })) } };
        // Every other setting was read here first. What such a request holds beyond them is the kind of run, or this machine.
        // The sizes come first: only a RightNow that takes sizes was sent any, and it is newer than the one that first took the other two.
        if (e instanceof CliError && e.code === "order_invalid" && !gpuUnread(e) && body.sizes) throw checkedError(sizesUnread(body.sizes as Size[]), checkedOf(e.data));
        if (e instanceof CliError && (e.message.startsWith(NOT_ON_THEIRS) || (e.code === "order_invalid" && !gpuUnread(e) && (theirs || own))))
          throw checkedError(ask.candidates.length > 1 ? oneTypeAtATime(ask.candidates.map(row => checkOf({ gpu: row.gpu_kind, count: row.gpu_count })), io) : e.message.startsWith(NOT_ON_THEIRS) ? e : notOnTheirsYet(), checkedOf(e.data));
        // The refusal of a count names it too. On their own GPUs a smaller number of the same ones is a way on without a name.
        const counted = e instanceof CliError && e.code === "gpu_count_not_run" ? e : null, named = readInstead(counted?.data?.instead);
        const smaller = counted && theirs && ownRoadHere() ? fewerOf(ask.candidates, counted.data?.counts as number[] | undefined) : undefined;
        if (e instanceof CliError && (named || smaller !== undefined)) {
          const step = checkOf(named ? insteadAgain(named) : { count: smaller });
          throw Object.assign(new CliError(e.code, e.message, e.exit, `${e.hint} Run error.data.if_yes only ${named ? "for the setup in error.data.instead" : `for ${gpusOf(smaller!)}`}, after a yes.`, { data: e.data, ifYes: step }),
            { person: `${personHint(e, "check")}\nNext: ${shellLine(step, io)}` });
        }
        if (e instanceof CliError && e.code === "target_not_taken") throw checkedError(withoutTarget(RECORD.folder(body) ?? model, again, io), checkedOf(e.data));
        if (kept.revision && e instanceof CliError && e.code === "server") {
          const seconds = e.data?.retry_after_s;
          const delay = typeof seconds === "number" ? "Wait " + seconds + " s. " : "";
          throw new CliError(e.code, "RightNow could not complete the check.", e.exit,
            delay + "Only with permission, repeat the same check with the selected revision.",
            { data: { ...e.data, requested_revision: kept.revision } });
        }
        throw closedFor(e, again.revision);
      } };
      /**
       * The person's measurement is of a server that writes text. Until RightNow said that this model does, the same question goes
       * out without it first. That holds nothing which the person did not see, so their yes covers it. The numbers follow where a
       * run can start, and stay here where the model writes no text, or nobody read it yet. A record waits for the same answer: it
       * follows only for a public model, and then the numbers go with it. So there are two questions at the most.
       */
      const askFirst = async (): Promise<PlaceAnswer> => {
        const numbers = ask.yoursToday !== null, waits = RECORD.waits(body);
        if (!waits && (!numbers || knownText(model, kept.revision))) return post();
        const plain = RECORD.none(startPageAsk(body, again)[0]), { gpu_kind: _kind, gpu_count: _count, ...unnamed } = plain;
        const first = await post(own ? unnamed : plain);
        if (first.update) return first;
        const { read, noRun, startBlocked, offer } = checkDecision(first.body ?? {}, model, ask, false, kept.revision, PLACE_LIST.get(session)?.lendOne, namesRecord(p.flags));
        if (offer) return first;
        const goes = RECORD.goes(body, first.body ?? {}, !noRun && !startBlocked, again, kept, retry);
        // Read from the answer itself: a word for its output that this version does not know is no text either.
        if (numbers && writesNoText(first.body ?? {})) throw noTextMeasured(RECORD.folder(body) ?? model, again, io);
        if (goes) return post();
        return !numbers || noRun || read.open_order_id || readSignature(first.body?.signature, model) ? first : post(RECORD.none(body));
      };
      const revision = kept.revision, card = own ? `${ask.candidates[0]!.gpu_count}x ${ownMachineOf(p)!.name}` : undefined;
      // Where a person has to sign for the model first: both steps, and the check again once they did. Nothing here signs.
      const unsigned = (s: Signature, answered: Record<string, unknown>, more: { waited_s?: number; stopped?: true } = {}): Result => {
        const read = readCheck(answered, PLACE_LIST.get(session)?.lendOne, namesRecord(p.flags)), pair = own ? null : ask.candidates[0]!, connect = startLink(read.start_url ?? NEW_RUN_PAGE, read.start_url ? { model, gpu: pair?.gpu_kind ?? null, count: pair?.gpu_count ?? null, model_public: true } : null, read.start_url ? ask.target : null, revision, theirs && writesNoText(read) ? undefined : kept["usual-load"], startSpot, kept["converted-copy-of"]);
        const lines = signatureLines(s, connect), step = nextLook(s, 0) === null ? null : nextStep(["check"], { name: "model", value: RECORD.folder(body) ?? model }, { ...again, "body-sha256": shown && yesTo(), wait: true, timeout });
        const byThem = s.step !== "owner_reviews" && s.step !== "owner_refused";
        return { command: "check", data: { ...read, step: null, start_url: undefined, signature: s, ...refused("access"), next_step: signatureStep(s), ...more },
          text: [machineLine, workspaceLine, requestLine(revision), `${marks().going} Checked ${model} on ${card ?? candidateWords(ask.candidates)}. No order placed.`, ...checkedRefusal(read.checked, lines.map(l => `  ${l}`)),
            ...(more.waited_s === undefined ? [] : [`${more.stopped ? "Stopped looking" : "Not signed yet"} after ${span(more.waited_s)}. Nothing was ordered.`])].filter(Boolean).join("\n"),
          ...(byThem && { human: { action: "sign_model" as const, link: s.step === "connect_again" ? connect : s.page, say: lines.join(" "), wait_command: step ? nextLine(step, true) : "" } }), ...(step && { next: [step] }), ...(more.stopped && { exit: "stopped" as const }) };
      };
      // A name of no list is another spelling first, and no word about the GPU. The list is read only where that is the reason.
      let listed: Catalog | null | undefined;
      const spelling = async (checked: CheckedRow[] | undefined, words?: ReadonlyMap<string, string>): Promise<Result | null> => {
        // Where an engine was named too, the reason can be about that one. This machine's own card is named by itself.
        if (own || body.engine != null) return null;
        listed ??= PLACE_LIST.get(session) ?? await listOnce(session, sameSignIn, io.signal);
        return !listed?.gpus.length ? null : spelledCheck(p, io, listed, offerOf(listed), ask.candidates, { ...(words && { words }), model, workspaceId, theirs, flags: { ...again, "yours-today": undefined, "today-gpu": undefined, "today-engine": undefined, "today-engine-version": undefined, "workspace-id": undefined, workspace: undefined } }, checked);
      };
      // What a personal run hears of a type that RightNow does not know is that it was not taken as one. The spelling is looked at before that.
      let r = await askFirst().catch(async (e: unknown) => {
        const other = theirs && e instanceof CliError && e.code === "refused" && !NOT_AGAIN.has(p) ? await spelling(checkedOf(e.data)) : null;
        if (!other) throw e;
        return other;
      });
      if ("command" in r) return r;
      let signature = readSignature(r.body?.signature, model);
      if (waits && signature) {
        const tick = monoOf(realClock), began = tick(), end = began + Math.min(timeout ?? SIGNATURE_WAIT_DEFAULT_S, (io.waitCapS ?? Infinity) - 1) * 1_000;
        const waited = () => Math.round((tick() - began) / 1_000);
        waitLeft = () => end - tick();
        for (let asked = 0, told = false; signature;) {
          const pause: number | null = nextLook(signature, waited());
          // A run of this model that is open already is the answer: nobody waits beside it.
          if (pause === null || r.body?.open_order_id != null) break;
          const after = Math.max(pause, asked) * 1_000;
          if (io.signal?.aborted || tick() + after > end) return unsigned(signature, r.body ?? {}, { waited_s: waited(), ...(io.signal?.aborted && { stopped: true as const }) });
          if (!told) {
            told = true;
            // The person needs the steps now, not when the wait is over.
            if (live(io)) io.err(`${unsigned(signature, r.body ?? {}).text}\nThis check goes on by itself then, for at most ${span(Math.round((end - began) / 1_000))}. Ctrl-C stops looking.`);
            event(io, { event: "signature_needed", step: signature.step, look_again_s: pause });
          }
          await realClock.sleep(after, io.signal);
          if (io.signal?.aborted) continue;
          asked = 0;
          try {
            r = await askFirst();
            signature = readSignature(r.body?.signature, model);
          } catch (e) {
            if (io.signal?.aborted) continue;
            // RightNow or Hugging Face did not answer just now. The next look asks again.
            if (!passing(e) && !(e instanceof CliError && e.code === "model_unreadable" && e.data?.why_exact === "hub_unanswered")) throw e;
            const later = e instanceof CliError ? e.data?.retry_after_s : undefined;
            asked = typeof later === "number" ? later : 0;
          }
        }
      }
      const { read, candidates: cands, noRun, notYet, notYetWord, matches, reviewOnly, startBlocked, packedOf, offer: copyOffer } = checkDecision(r.body ?? {}, model, ask, false, revision, PLACE_LIST.get(session)?.lendOne, namesRecord(p.flags));
      // What already runs is the whole answer. No place, no pause, no missing price and no other GPU stands beside it.
      if (read.open_order_id) {
        const id = read.open_order_id, same = matches && !revision, one = ask.candidates.length === 1 ? ask.candidates[0]! : null;
        const most = same && !reviewOnly ? atMostCents(readQuote(r.body?.quote_v2 ?? r.body?.quote), runPrice(r.body ?? {})) : null;
        // The answer is about the open run's own GPUs. Another type of the same check was looked at by nobody, so it is a check of its own.
        const left = same && read.gpu !== null && ask.candidates.length > 1 ? ask.candidates.filter(c => c.gpu_kind !== read.gpu || c.gpu_count !== read.count) : [];
        const alone = left.length > 0 && left.length < ask.candidates.length ? checkOf({ gpu: left.map(c => `${c.gpu_kind}:${c.gpu_count}`).join(","), count: undefined }) : null;
        const unlooked = alone && `This answer is about ${candidateWords([{ gpu_kind: read.gpu!, gpu_count: read.count! }])} alone. ${candidateWords(left)}: not looked at.`;
        const data = { ...readCheck({ open_order_id: id, ...(same && { model, gpu: read.gpu ?? one?.gpu_kind, count: read.count ?? one?.gpu_count }) }),
          ...(same && read.checked && { checked: read.checked }), ...(most !== null && { at_most_cents: most }), ...requestedCommit(revision), ...refused("open_order"), review_required: true, next_step: (same ? openRunAsk(id) : openRunUnsure(id)) + (unlooked ? ` ${unlooked} Tell the person. For those run next only with a yes to that check.` : "") };
        const text = same ? checkText(data, { model, candidates: ask.candidates, card, target: ask.target }, false, rows([["a new run", most === null ? null : `at most ${usd(most)}`]]), false, null)
          : `Open run ${id}. Confirm the run ID in the original workspace before continuing.`;
        return { command: "check", data, ...(alone && { next: [alone] }), text: [machineLine, workspaceLine, requestLine(revision), text, ...(alone ? [unlooked, `Check that by itself: ${shellLine(alone, io)}`] : [])].filter(Boolean).join("\n") };
      }
      if (signature) return unsigned(signature, r.body ?? {});
      if (r.update) {
        const { says, next_step, person, words, ...time } = r.update;
        const places = readPlaces(r.body?.places);
        return { command: "check", data: { model, gpu: read.gpu, count: read.count, ...requestedCommit(revision), ...refused("shop"),
          start_open: false, start_stop: "shop_closed", ...(read.checked && { checked: read.checked }), ...(places && { places }), because: { line: "starts_closed", says }, ...time, ...words, next_step },
          text: [machineLine, workspaceLine, requestLine(revision), ...checkedRefusal(read.checked, words ? [says] : [says, person])].filter(Boolean).join("\n") };
      }
      if (olderFiles(r.body ?? {}) && !RECORD.folder(body) && (copyOffer || (kept["converted-copy-of"] && !packedOf))) {
        const facts = { model, gpu: read.gpu, count: read.count, reach: read.reach, why: read.why, ...(read.not_yet && { not_yet: read.not_yet }), ...(read.takes_converted_copy && { takes_converted_copy: true }), ...(read.checked && { checked: read.checked }) };
        return copyOffer ? offerCopy("check", copyOffer, model, body, again, io, facts) : copyGone("check", model, again, io, facts);
      }
      Object.assign(read, acceptedCopy(r.body ?? {}, body));
      // One reason alone, and it is neither the model nor the GPU type: no other model, GPU or price stands beside it.
      if (read.why_exact === TOO_LARGE) {
        const { fact, step } = tooLargeWords(body.sizes), { instead: _instead, start_url: _page, answers: _answers, ...rest } = read;
        return { command: "check", data: { ...rest, start_open: false, ...refused("size"), ...(body.sizes ? { sizes: { sent: body.sizes, measured: null, says: fact } } : {}), ...requestedCommit(revision), next_step: `${fact} No order was placed. ${step} ${TOO_LARGE_AGENT}` },
          text: [machineLine, workspaceLine, requestLine(revision), ...[`${model} on ${card ?? candidateWords(ask.candidates)}`, ...checkedRefusal(read.checked, [fact, `No order was placed. ${step}`])].map(line => fitHint(line, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined)))].filter(Boolean).join("\n") };
      }
      // RightNow answers the one job's quote as quote_v2 (optimization-quote.v2), beside the order's own quote.
      const quote = readQuote(r.body?.quote_v2 ?? r.body?.quote);
      const price = runPrice(r.body ?? {});
      // A check does not confirm a commit. Never turn a server echo into a new selection.
      const listHere = PLACE_LIST.get(session);
      if (theirs && matches && listHere?.takesModelHere) {
        const commit = revision ?? lendRevision(r.body ?? {}, listHere);
        if (commit) read.model_revision = commit;
      }
      const c = { ...read, ...(read.gain_state === "none_yet" ? { gain_says: GAIN_NONE_YET } : {}), ...atMostData(quote, price), ...(cands ? { candidates: cands } : {}),
        ...requestedCommit(revision), ...checkCoverage(ask, cands) };
      const selection = RECORD.approved(body), earlier = obj(r.body?.earlier);
      if (!sameFiles(reportedFiles(earlier), selection.files_sha256)) delete c.earlier;
      // connect remains shell-only. A signed-in check here can read this offer without starting another look.
      const checkedGpu = READ_HERE.get(p) ?? NAMED_HERE.get(p)?.gpu;
      if (!selection.files_sha256 && read.model_revision && checkedGpu && workspaceId && ask.candidates.length === 1) {
        const report = ownCommand()?.modelHereFor(process.env, workspaceId, ask.candidates[0]!.gpu_count, model, read.model_revision, checkedGpu.shared);
        if (report) {
          Object.assign(c, { model_here: report });
          machineLine = [machineLine, ...report.lines].filter(Boolean).join("\n");
        }
      }
      // This machine was asked about, and not the listed type whose name it shares.
      const mine = ownMachineOf(p), licence = readLicence(r.body?.licence, model), region = r.body?.region_closed === true;
      // Beside a company's run alone, and never beside the line that the Start page asks for.
      const licenceNote = licence || body.kind === "personal" ? null : readLicenceNote(r.body?.licence_note, model), licenceLine = licence ? [licenceSay(licence)] : licenceNote ? [licenceNoteSay(licenceNote)] : [];
      const root = asHere === null && onTheirs(!!again.personal, r.body?.places) ? await rootHere() : undefined, shut = closedHereOf(p) ?? root;
      if (root) machineLine = root.says.join("\n");
      if (shut) Object.assign(c, thisComputer(shut));
      const already = theirs && !RECORD.folder(body) && ask.candidates.length === 1 && alreadyLent(c, startSpot, workspaceId, ask.candidates[0]!.gpu_count, model, ask.candidates[0]!.gpu_kind);
      if (already) ALREADY_LENT.add(p);
      const selected = SOME_HERE.get(p), some = already ? undefined : selected;
      if (selected?.asked) Object.assign(c, { gpus_here: { ...selected.asked, says: selected.asked.says.join(" ") } });
      if (licence) Object.assign(c, { licence });
      if (licenceNote) Object.assign(c, { licence_note: licenceNote });
      if (region) Object.assign(c, { region_closed: true });
      if (mine) {
        delete c.unconfirmed_fits;
        Object.assign(c, { machine: { name: mine.name, count: ask.candidates[0]!.gpu_count, memory_gb: mine.memory_gb } });
      }
      // The order is next only for a run RightNow says starts at once. A run it does not start names no order: the same
      // ask would get the same answer. Nor does a price not set at once (its run page is the person's), nor a count the
      // person is told to change.
      // Browser Start and its automatic return are different capabilities. A missing
      // return never converts an advertised browser review into a direct submission.
      const words = wordsInList(r.body, ask.candidates);
      // Of several GPUs the first can have its places while another one is asked about by a name that RightNow has a word for.
      if (!region && ((words.size > 0 && ask.candidates.length > 1) || (r.body?.places == null && [read.why, read.why_exact, notYetWord, ...(cands ?? []).map(row => row.not_yet)].some(word => word != null && BY_KIND.includes(word))))) {
        const other = await spelling(read.checked, words);
        if (other) return other;
      }
      const closed = startBlocked && !noRun, places = countedHere(readPlaces(r.body?.places), READ_HERE.get(p)?.memory_gb || undefined);
      // A total stands in one place only. Two that differ are no answer to show.
      const total = atMostCents(quote, price), openPlace = places?.find(place => place.open);
      // The run's own place says it: the one that is open, and where none is, RightNow's GPUs before the person's own.
      const its = openPlace ?? ["ours", "theirs"].map(where => places?.find(p => p.where === where && typeof p.at_most_cents === "number")).find(p => p);
      if (places && total !== null && its?.at_most_cents !== total) {
        throw new CliError("order_invalid", "The check returned two different totals.", "refused", "No order was placed. Repeat the check with the same settings. Do not submit an order.");
      }
      if (places) Object.assign(c, { places: ownFirst(places) });
      // No one can press Start, so there is no page to pass to whoever pays.
      if (closed && c.start_stop === "payer_only" && c.start_stop_why) {
        const says = startStopMeaning(stopOf(c)!);
        delete c.start_url;
        delete c.instead;
        delete c.lent_press_by;
        return { command: "check", data: { ...c, ...(again.workspace && { workspace: { slug: again.workspace, ...(rest.workspaceName && { name: rest.workspaceName }) } }), step: null, ...refused("shop"), next_step: says },
          text: [machineLine, workspaceLine, requestLine(revision), ...checkedRefusal(c.checked, [says])].filter(Boolean).join("\n"), ...exitOf("shop", false) };
      }
      // A payment opens a run that is only paused, never one that does not fit or a place that is shut for another reason.
      if (!closed || (places !== null && !places.some(p => p.why === "paused"))) for (const x of [read, c]) { delete x.pass_by; delete x.pay_cents; }
      const runs = !noRun && !startBlocked && (read.reach === "quote_at_once" || read.reach === "quote_by_hand");
      // What can be ordered today is RightNow's list to say. It is read only where a word below needs it, and it carries nothing of the ask.
      const reasons = [read.why_exact ?? read.why ?? notYetWord, ...(cands ?? []).map(c => c.not_yet)];
      // THE ONE DECISION (can-start.ts): what RightNow's own reason is about. Every sentence and every next step below goes by it.
      const word = region ? "access" : reasonOf(reasons.find(reason => reason != null)), onGpus = word === "gpu" || word === "count" || word === "kind", personal = bool(p, "personal");
      // The run does not take what was asked beside the model. No member says of the model that it cannot run.
      if (notYet && BY_ASK.has(word)) {
        Object.assign(c, { step: null, unquoted: null });
        if (c.unpriced === "engine_cannot_run") delete c.unpriced;
      }
      const byPlace = places !== null && !openPlace && (read.why === null || BY_GPU_WHY.includes(read.why));
      // RightNow's word about Start is about the first type asked. The one that starts is known by its own places, whichever stands first.
      const opened = !noRun && !read.start_stop ? (cands ?? []).filter(row => row.gpu_kind !== null && row.gpu_count !== null && row.level !== "not_yet" && row.places?.some(p => p.open)) : [];
      const starting = closed ? opened[0] : ask.candidates.length > 1 && opened.length === 1 && cands?.every(row => row.places) ? opened[0] : undefined;
      // Open on their own GPUs alone: its check keeps saying so, else it would ask about GPUs that RightNow rents.
      const placeOf = (row: { gpu_kind: string | null; places?: Place[] }) => !theirs && !own && ownRoadHere() && row.places?.some(p => p.open) && !row.places.some(p => p.open && p.where === "ours") ? { own: true as const } : {};
      const other = !theirs && !runs && !read.pass_by ? read.instead ?? null : null, instead = starting && (other?.gpu_kind !== starting.gpu_kind || other?.count !== starting.gpu_count) ? null : other;
      if (!instead) delete c.instead;
      // The list does not know of a stop: beside one it promises nothing.
      // No stop holds a setup whose every place is shut for another reason, neither a full shop nor a limit: no hour opens that one, so none is named and that reason is said.
      // A model whose owner wants a signature is such a reason itself.
      const sent = stopOf(read), beside = byPlace && sent !== null && sent.start_stop !== "gated_in_development" && !heldByStop(places) && !cands?.some(row => takesSetup(row.places));
      if (beside) for (const name of ["start_stop", "retry_at", "start_stop_why", "start_stop_runs"] as const) delete c[name];
      const stop = beside ? null : sent, ways = waysOf(stop), paused = byPlace && (stop !== null || places.some(p => p.why === "paused")), going = goingAt(stop, theirs);
      // Beside closed places the list says nothing either: RightNow itself names what this model can be ordered on, or nothing.
      // Which of several rules takes the load that was asked is the list's to say as well: the check hears a target's load and a goal's, and never a usual one.
      // Their own GPUs measure a model that writes no text with one in a call, so no number of theirs goes to the page as a usual load.
      const noText = writesNoText(read), usualAt = noText && theirs ? undefined : kept["usual-load"], asked = askedLoad(ask.target, body.focus as Goal[] | undefined, usualAt, read.answers_with, noText), wish = again.answers as AnswerRule | undefined;
      // A page stands in this answer for whoever pays too, and it opens with the rule that is named here.
      const forPage = !noRun && (ways !== null || !closed || read.start_stop === "payer_only"), byLoad = forPage && (ways !== null || !byPlace) && rulesByLoad(read.answers, asked, wish);
      const ofList = runs && !ask.target && !byPlace && !starting || byLoad || reasons.some(offerAnswers) && !(byPlace && onGpus);
      // Of the rules that RightNow has for some kinds of model alone, the ones that this very check offers count.
      const ruleList = Array.isArray(r.body?.answers_offered) && r.body.answers_offered.length ? r.body.answers_offered as unknown[] : null;
      const readList = () => listOnce(session, sameSignIn, io.signal), listAsked = !instead && (!paused || byLoad) && ofList;
      let list = listed;
      if (listAsked && list === undefined) list = await readList();
      const offer = offerFor(listAsked && list ? offerOf(list) : null, { named: ruleList, open: runs, answersWith: read.answers_with });
      // Only a page that RightNow named for this workspace and these GPUs. Without one the person finds the run in the dashboard.
      const payReview = ways && r.status === 200 && read.start_url && again["workspace-id"] && !revision && !mine && ask.candidates.length === 1 && read.gpu !== null && read.count !== null
        ? linkReview({ model, body, ask }, read, startSpot) : null;
      /** Whether the page of whoever pays opens with exactly these settings. */
      const payersPage = (): boolean => !!read.start_url && read.model_public === true && ask.candidates.length === 1 && !linkReview({ model, body, ask }, read, startSpot).different.length;
      const eligible = !noRun && !closed && (read.reach === "quote_at_once" || read.reach === "quote_by_hand");
      const ofCheck = forPage && (eligible || closed) ? read.answers : undefined, clash = ofCheck && wish ? answersStop(ofCheck, offer, asked, wish) : null;
      // The same setup again is said before it is offered. An open run is named by its ID already. Start was pressed and its payment
      // arrived: that comes before any no about a rule for the answers, which has no part in what was pressed.
      const open = !noRun && !closed ? pendingReview(r, read, { model, body, ask }, startSpot) : null, arrived = open?.waiting_for === "opening";
      if (clash && !arrived) throw checkedError(rulesClash(clash, checkOf({ answers: clash.stands }), io), read.checked);
      const rules = ofCheck ? answersAt(ofCheck, offer, asked, wish) : read.answers;
      if (rules) c.answers = rules;
      const rule = rules ? answersFor(rules, wish) ?? undefined : wish;
      const pay = payReview && !payReview.different.length ? { link: wishedLink(withAnswers(startLink(read.start_url!, read, ask.target, undefined, usualAt, startSpot), rule), body), review: payReview } : null;
      if (ways && !pay) delete c.start_url;
      const askedOf = (c: { gpu_kind: string | null; gpu_count: number | null; places?: Place[] }) => ({ gpu: c.gpu_kind, count: c.gpu_count, open: (c.places ?? (ask.candidates.length === 1 ? places : null))?.some(p => p.open),
        engine: body.engine, version: body.engine_version, load: ask.target?.at_load, preference: body.preference, focus: retry.focus });
      // The exact reason and its one step come first, with what can be ordered in its place where the list says it.
      const kind = ask.candidates.length === 1 ? ask.candidates[0]!.gpu_kind : null, strange = kind !== null && !!listed?.gpus.length && !listed.gpus.some(g => g.kind === kind);
      const found: Stop | null = !noRun ? null : region ? { ...REGION_CLOSED } : instead && strange && kind !== null ? unknownGpu(kind) : stopToday(reasons[0], offer, askedOf(cands?.find(row => row.gpu_kind === ask.candidates[0]!.gpu_kind) ?? ask.candidates[0]!))
        ?? (read.why_exact ? { fact: exactFact(read.why_exact), step: exactStep(read.why_exact) } : null);
      // Another count is one GPU type's own. Beside several types it names none of them, so the sentence stands and no line asks for all of them again.
      const exact: Stop | null = found?.again && ask.candidates.length > 1 && "count" in found.again && !("gpu" in found.again) ? { ...found, again: null } : found;
      // They named a packed copy, and RightNow names its original. Another model is another question, asked before anything about it goes out.
      const cause = noRun && word === "model" ? fileCause(read, notYetWord) : null;
      if (packedOf && cause) {
        const width = terminalWidth(io.tty?.out ? io.tty.outColumns : undefined), original = originalOf(packedOf, cause, { model, body, ask, again, card, io }, "data");
        c.step = null;
        delete c.start_url;
        delete c.instead;
        const move = hasNo(c.checked), reason = `${exactFact(cause)} No order was placed.`;
        const text = checkText(notYet ? c : { ...c, reach: "cannot_run" }, { model, candidates: ask.candidates, card, target: ask.target, said: exact }, notYet, notYet && !move ? [fitHint(reason, width)] : [], false, null, width,
          move ? [notYet && reason, original.text].filter(Boolean).join("\n") : undefined);
        return { command: "check", data: { ...c, ...refused("model"), ...original.data, next_step: original.next_step },
          text: [machineLine, workspaceLine, requestLine(revision), asNamed(text, revision), !move && original.text].filter(Boolean).join("\n"),
          ...(original.step ? { next: [original.step], ifYes: original.step } : {}), ...exitOf("model", original.step !== null) };
      }
      // Somebody else pays, and this very setup starts once the shop opens it again: their link still comes, and why no run starts now stands beside it.
      const payerWaits = byPlace && stop?.start_stop === "payer_only" && payersPage() ? payerWaitsSay(r.body) : undefined;
      if (payerWaits) c.payer_waits = payerWaits;
      // Not where only the day's number is used up: that comes back at its hour, and the page does not look before it. A bare link holds no named version.
      const timedFull = closed && stop?.retry_at && (openPlace || (!theirs && r.body?.places == null && matches && read.reach === "quote_at_once"));
      const keeps = ((byPlace && takesSetup(places)) || timedFull) && stop?.start_stop === "shop_full" && fullIs(stop) === "full" && !revision && payersPage()
        ? wishedLink(withAnswers(startLink(read.start_url!, read, ask.target, undefined, usualAt, startSpot), rule), body) : null;
      if (c.because) c.because = withPage(c.because, read.start_url ? wishedLink(withAnswers(startLink(read.start_url, read, ask.target, revision, usualAt, startSpot, kept["converted-copy-of"]), rule), body) : NEW_RUN_PAGE);
      // The next check is for other GPUs. What the person measured stays with the ones it was measured on.
      const catalog = PLACE_LIST.get(session), counts = theirs ? ownStarts(p, catalog, ask.candidates[0]!.gpu_kind) : undefined, local = READ_HERE.get(p), saidHere = theirs ? ownCardSaid(r.body?.own_card, checkedGpu) : undefined;
      // Said wherever this answer leads to Pay: by the next step, by the page that learns of a GPU from their computer, or by a link for later or for whoever pays.
      const byTheirPage = own && theirs && !noRun && !closed && openPlace?.where === "theirs";
      const payersOwn = !byPlace && closed && read.start_stop === "payer_only" && payersPage();
      const toPay = eligible || byTheirPage || !!keeps || !!pay || !!payerWaits || payersOwn;
      const last = toPay && !noRun && ask.candidates.length === 1 ? lastStartOf(catalog, startSpot, ask.candidates[0]!.gpu_kind, local, saidHere) : undefined;
      if (last) c.last_start = last;
      // An answer that ends before the money sentence below hands an agent these words alone.
      const lastAlone = last && { before_start: addLastStart(undefined, last) };
      // Whoever pays can start it, so their page stays the way on.
      const heardNo = !payerWaits && !(payersOwn && !noRun) && (noRun || closed || byPlace) && readNo(r.body ?? {});
      const recordFirst = (byPlace || heardNo) && !payerWaits ? await RECORD.missing(body, r.body, undefined, recordWith({ gpu: again.gpu, count: again.count, ...retry }, p)) : undefined;
      const face = heardNo && recordFirst?.ends || heardNo;
      if (recordFirst && !recordFirst.ends && io.agentOrder) io.agentOrder.recordFirst = recordFirst.say;
      // Their own GPUs take this very run too, or alone. That is a check of its own, with its own total and its own question.
      const onOwn = !theirs && !own && !noRun && ask.candidates.length === 1 ? openOnTheirs(places) : null, ownCheck = onOwn && checkOf({ own: true }), homeCheck = onOwn && checkOf({ personal: true });
      // Nobody said whose run it is, so the total of that place is a company's. At home it is another one.
      const ownSay = onOwn ? `Your own GPUs take this run today${typeof onOwn.at_most_cents === "number" ? `, at most ${usd(onOwn.at_most_cents)} for a company${onOwn.personal_at_most_cents !== undefined ? ` and ${usd(onOwn.personal_at_most_cents)} for your own use` : ""}` : ""}.` : "";
      const act = face && !waysOf(stop) ? noAction(face, { record: recordFirst, check: own => checkOf(own && !personal ? { own: true } : {}),
        change: exact?.again ? checkOf(exact.again) : instead ? checkOf(insteadAgain(instead)) : undefined }) : undefined;
      if (face && act && !byPlace) {
        const why = stop ? "shop" : places?.length ? placesReason(places, { gpu: ask.candidates[0]!.gpu_kind, count: ask.candidates[0]!.gpu_count, word, own: !!card, theirs, instead }) : word ?? "unknown";
        const { ifYes } = act, also = ownCheck && !act.next?.some(n => n.argv.join("\n") === ownCheck.argv.join("\n")) ? ownCheck : null, next = [...(act.next ?? []), ...(also ? [also] : [])];
        const next_step = [act.next_step, keeps && KEEPS_STEP, onOwn && `${ownSay} Tell the person. The one in next with --own is ${THEIR_CHECK} Run it only with their yes.`].filter(Boolean).join(" ");
        // No Start is open here, so the link of one stays out. Only the page of a full shop asks again by itself.
        const { start_url: _url, ...said } = c;
        const shown = places?.length ? placeRows(places, read.gpu, undefined, read.count)
          : (cands ?? []).flatMap(row => placeRows(row.places ?? null, row.gpu_kind, undefined, row.gpu_count));
        return { command: "check", data: { ...said, ...refused(why), ...noData(face), ...(keeps && { start_url: keeps }), next_step }, ...(next.length && { next }), ...(ifYes && { ifYes }), ...exitOf(why, next.length > 0 || !!ifYes),
          text: [machineLine, workspaceLine, requestLine(revision), `${marks().going} Checked ${model} on ${card ?? candidateWords(ask.candidates)}. No order placed.`,
            ...checkedLines(c.checked), ...rows(shown), fitHint(noSays(face), 80), ...kitLine(places, kitPayment(c)), keeps && `${KEEPS_SAY}\n${keeps}`, onOwn && fitHint(`${ownSay} ${OWN_OR_PERSONAL}`, 80),
            ...(ifYes ? [shellLine(ifYes, io)] : []), ...next.map(n => `Next: ${shellLine(n, io)}`)].filter(Boolean).join("\n") };
      }
      if (byPlace && !payerWaits) return placesAnswer({ ...c, ...lastAlone }, places, { model, folder: RECORD.folder(body), candidates: ask.candidates, ...(card && { card }), again: { gpu: again.gpu, count: again.count, ...retry, ...(word === "goal" && { preference: undefined }) }, io, head: [machineLine, workspaceLine, requestLine(revision)],
        personal, theirs: theirs && ownRoadHere() ? { oursOpen: r.oursOpen === true } : null, counts, here: local?.count, lendOne: catalog?.lendOne, word, said: onGpus ? null : exact ?? (notYetWord !== null && (word === "load" || word === "engine" || word === "choice") ? { fact: notYetSay(notYetWord, read.why), step: asSentence(notYetStep(notYetWord, model, retry)) ?? "" } : null), noEngine: body.engine != null || body.engine_version != null, ...(cands && { fits: cands }), instead: RECORD.folder(body) ? null : instead, record: recordFirst, ...(face && act && { face: { no: face, act } }), stop, stopped: beside, full: beside && (sent?.start_stop === "shop_full" || sent?.start_stop === "engine_full_today"), pay, keeps });
      const cardNote = selected?.asked?.says.join(" ") ?? (local && counts && !counts.includes(local.count) && counts.some(n => n < local.count)
        ? ownCountWords(counts, { here: local.count }) : undefined);
      if (cardNote && !selected?.asked) machineLine = [machineLine, fitHint(cardNote, 80)].filter(Boolean).join("\n");
      const mostSizes = list?.sizesMost ?? readSizesMost(r.body?.sizes_most), here = sizesHere(list, theirs && noText ? r.body : null, mostSizes), saidSizes = sizesHeard(body.sizes, r.body, spot);
      const cardWord = readSharedCard(r.body?.shared_card), halfWord = readHalf(r.body?.half_precision), facts = { ...(cardWord && { shared_card: cardWord }), ...(halfWord !== undefined && { half_precision: halfWord }) };
      // Asked where the list in hand takes the answer, and once.
      const halfOpen = body.half_precision === undefined && !!(list ?? PLACE_LIST.get(session))?.halfPrecision;
      const kit = kitPayment(r.body), job = oneJobRows(cands, quote, price, ask.candidates.length, kit,
        c => (exact && ask.candidates.length === 1 ? exact : stopToday(c.not_yet, offer, askedOf(c)))?.fact ?? null);
      // Only the first row is the single candidate's fit. Keep its totals, size limits and every comparison.
      if (ask.candidates.length === 1 && cands?.length === 1 && !specificFit(cands[0]) &&
          (hasMemory(c.checked) || (hasNo(c.checked) && notYet && notYetWord !== null && cands[0]!.not_yet === notYetWord))) job.shift();
      // Several setups with separate totals have no single payment to explain.
      const atMost = job.findIndex(([name]) => name === "at most");
      const pays = eligible && atMost >= 0 && !starting && !instead && !read.add_funds_first ? readPaysAtStart(r.body?.pays_at_start, total) : null;
      if (pays) c.pays_at_start = pays;
      const payment = paysAtStart(c);
      const folder = RECORD.folder(body);
      const lend = byTheirPage ? folder ? folderLine(spot, model, some?.choose ? gpuForm(some.choose) : some?.gpus) : lendLine(spot, some?.choose ? gpuForm(some.choose) : some?.gpus, model, revision ?? read.model_revision) : null;
      if (lend !== null && places) {
        const memoryDiffers = !!catalog && !!local && otherMemoryHere(catalog, local);
        const answer = ownCardAnswer({ ...c, ...facts, ...(here.own && { own_sizes_most: here.own, ...(saidSizes && { sizes: saidSizes }) }) }, places, { model, card: card!, count: ask.candidates[0]!.gpu_count ?? 1, spot: startSpot, target: ask.target, usual: kept["usual-load"], ...(here.most && { most: here.most }), ...(here.own && { own: here.own }), ...((texts => texts !== undefined && { texts })(takesText(r.body))), half: halfOpen, recorded: RECORD.took(body), ...(body.sizes ? { sizes: body.sizes as Size[] } : {}), again, io, head: [machineLine, workspaceLine, requestLine(revision)], connect: lend, body, some, already, stop: stopFirst(some?.gpus) }, memoryDiffers);
        if (io.agentOrder?.described && typeof openPlace?.at_most_cents === "number") io.agentOrder.plainPage = { ...(memoryDiffers && { otherMemory: true as const }), at_most_cents: openPlace.at_most_cents, count: ask.candidates[0]!.gpu_count ?? 1, link: String((answer.data as { start_url: string }).start_url), card: card!, connect: lend, ...(some?.gpus && { gpus: some.gpus }), ...(revision && { revision }), ...(kitPayment(r.body) && { kit: kitPayment(r.body) }), fixed: fixedPart(r.body?.fixed_share, r.body?.no_fixed_part), until: priceUntil(read, r.body) };
        return answer;
      }
      // One word of RightNow's covers an engine too. Where the reason is not the GPU type, or may not be, no answer names it alone.
      if (c.why_exact === "gpu_kind_not_offered" && exact?.again && "engine" in exact.again) delete c.why_exact;
      const another = (flags: Record<string, string | number | undefined>) => shellLine(nextStep(["check"], { name: "model", value: folder ?? model }, { gpu: again.gpu, count: again.count, ...retry, ...flags }), io);
      const more = exact && !region && MORE[String(reasons[0])] ? [MORE[String(reasons[0])]!] : [];
      // A sentence is no command: at a person's terminal "Next:" stands only before a line to run.
      const lead = personsScreen() ? "" : "Next: ";
      const otherCount = ask.candidates.length === 1 && noRun && read.why !== null && OTHER_COUNT_WHY.includes(read.why)
        ? [...(exact ? [`${lead}${exact.step}`, ...more] : read.reach === "cannot_run" ? [`${lead}${CANNOT_RUN_STEP[read.why]}`] : []), ...(exact?.again ? [`Try another ${exact.again.gpu ? "GPU type" : "count"}: ${another(exact.again)}`] : [])]
        : exact && read.reach === "cannot_run" ? [`${lead}${exact.step}`, ...more, ...(exact.again ? [`Then check it: ${another(exact.again)}`] : [])]
        : read.reach === "cannot_run" && read.why && CANNOT_RUN_STEP[read.why] ? [`${lead}${CANNOT_RUN_STEP[read.why]}`] : [];
      // With several setups each has its places of its own. Whose GPUs can take the run decides whose rule of the money is said.
      const placesTold = places ?? (cands ?? []).flatMap(row => row.places ?? []), opensAt = (where: Place["where"]): boolean => placesTold.some(p => p.where === where && p.open);
      const onlyTheirs = !opensAt("ours") && (opensAt("theirs") || theirs);
      const means = eligible && atMostCents(quote, price) !== null ? [...atMostMeans(r.body?.fixed_share, onlyTheirs, r.body?.no_fixed_part), ...(opensAt("theirs") ? [`On your own GPUs: ${ownRestart(r.body?.no_fixed_part).replace("If", "if")}`] : [])] : [];
      // What RightNow says of the target, before any figure is explained and before a person is sent to Start.
      // Rules were named, and theirs is none of them. Where none was named, the page hears their word and answers it there.
      if (eligible && wish !== undefined && !rules && ruleList && !ruleList.includes(wish) && !arrived) throw new CliError("usage", `Answers: ${answersName(wish)} is not offered for this setup, so --answers was not taken.`, "usage", "Nothing was ordered. Check again without --answers. The Start page says which rule holds.");
      const stands = eligible ? rule : undefined;
      const held = rules && stands ? [answersSay(rules, stands)] : [];
      // The rule that is named here goes with the next command, identical too: that command reads RightNow's list again, and the page has to open with this very one.
      // Whoever named none gets the recommended one, so the ready line taken word for word never opens the page with a rule that we advise against.
      const typedThen = usualAt === kept["usual-load"] ? again : { ...again, "usual-load": undefined }, byItself = !wish && rules && stands ? { ...typedThen, answers: stands } : typedThen;
      // An open page with other settings stops nothing: the next command asks RightNow about it again before it prepares another one.
      const address = open && read.start_url ? wishedLink(withAnswers(startLink(read.start_url, read, ask.target, revision, usualAt, startSpot, kept["converted-copy-of"]), rule), body) : "";
      const known = address && (arrived || !open!.waiting_for) && read.earlier?.state !== "payment_open"
        ? openPages(session, again["workspace-id"], startAskDigest({ model, body, ask }, read, startSpot), open!.expires_utc) : [];
      // Only the page that RightNow means right now is known to be unpressed. An older one is asked about by the next command.
      const samePage = known.find(page => addressOf(page.link) === address && page.until_ms === Date.parse(open!.expires_utc)), openPage = known.length && !samePage && !arrived ? otherPage(known.at(-1)!, address) : null, pending = openPage ? null : open;
      if (openPage) c.open_page = openPage;
      // A kit that this workspace already has comes before a new run. It is said only where its own step can stand in `next`.
      const foundKit = read.earlier && kind !== null && !pending && !instead && !starting && again["workspace-id"]
        ? await kitAlready(session, { models: [model, read.model], kind, count: ask.candidates[0]!.gpu_count, revision, engine: body.engine, earlier, ...selection },
          { workspaceId: again["workspace-id"], here: io.servesKits !== false, signal: io.signal, sameSignIn }) : null;
      if (foundKit && read.earlier) {
        if (foundKit.earlier) c.earlier = read.earlier;
        else delete c.earlier;
      }
      const kitRun = foundKit?.kit;
      let previous = c.earlier?.says;
      if (kitRun) {
        const its = earlier.order_id === kitRun.row.id, made = createdAt(kitRun.row);
        previous = `${previous ? previous + " " : ""}${its ? "Its kit is ready for you."
          : `${made > 0 ? `Your run of ${new Date(made).toISOString().slice(0, 10)}` : "An earlier run of yours"} made a kit for this model on these GPUs. It is ready for you.`} ${KIT_KEEPS}`;
        if (c.earlier) c.earlier = { ...c.earlier, kit: "ready", says: previous };
      }
      const before = [...(previous ? [previous] : []), ...(openPage ? [openPage.says] : [])];
      const terms = (includePayment: boolean) => beforeYes({ atMostCents: c.at_most_cents!, ...(payment && includePayment && { payment }), kit, gpu: gpuName(ask.candidates[0]!.gpu_kind), back: r.body?.no_fixed_part === true ? null : backWord(r.body?.no_gain_returns_fixed), theirs: startSpot.runs_on === "theirs", ...(r.body?.no_fixed_part === true && { fixed: false as const }) });
      const targets = (cands ?? []).flatMap(c => c.target_said ? [targetSaidWords(c.target_said, `${c.gpu_count ?? "?"}x ${gpuName(c.gpu_kind)}`, ask.target)] : []);
      // A page that this computer opened before stands below with its own words.
      const lastRows = pending && samePage ? [] : lastStartWords(last).rows, endsBy = job.findIndex(([name]) => name === "ends by");
      if (atMost >= 0) job.splice(endsBy < 0 ? job.length : endsBy, 0, ...lastRows);
      const quoted = rows(job, "  ", lastStartRow);
      if (payment) quoted.splice(atMost + 1, 0, fitHint(`  ${payment}`, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined)));
      const pricing = [...(eligible && read.answers_with && !body.focus ? rows([["Goal", goalSays(body.preference, read.answers_with)]]) : []), ...rows(placeRows(places, own ? null : ask.candidates[0]!.gpu_kind, undefined, ask.candidates[0]!.gpu_count, going)), ...quoted, ...(total !== null ? [`  ${ESTIMATE_TEXT}`] : kitLine(places, kit)), ...(atMost < 0 ? rows(lastRows, "  ", lastStartRow) : []),
        ...[...targets, ...held].map(line => fitHint(line, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined))),
        ...means.map(line => fitHint(line, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined))),
        ...before.map(line => fitHint(line, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined))), ...(openPage ? [openPage.link] : [])];
      if (pending) {
        delete c.start_url;
        c.step = null;
        if (pending.waiting_for === "opening") {
          // An agent of a new session has no wait of its own. The page that this computer kept has one, else the runs tell it.
          const wait = samePage ? continueOrder(session, model, ...startPageAsk(body, byItself), true, read.start_url, samePage.attempt) : null;
          return { command: "check",
            data: { ...c, ...refused("open_start"), start_pending: pending, review_required: true, next_step: wait ? openingStep(pending.tries_until_utc, true) : openStartStep(pending) },
            text: [workspaceLine, requestLine(revision), pendingReviewText(pending)].filter(Boolean).join("\n"),
            next: [wait ? io.json && io.entry !== "mcp" ? startWatch(wait) : wait : nextStep(["runs"], null, { workspace: again.workspace, "workspace-id": again["workspace-id"] })] };
        }
        if (payment) c.about_run = [payment];
        const limit = samePage ? startLimit(pending.expires_utc, priceUntil(read, r.body), read, startSpot, again["workspace-id"], ask.candidates[0]!.gpu_count, ask.candidates[0]!.gpu_kind) : "";
        const lines = [machineLine, workspaceLine, requestLine(revision),
          checkText(c, { model, candidates: ask.candidates, target: ask.target }, false, pricing, false, "pending"),
          pendingReviewText(pending, limit)];
        if (samePage) {
          if (io.agentOrder && c.at_most_cents !== undefined) {
            c.before_yes = terms(true);
            io.agentOrder.pageUntil = Math.min(Date.parse(pending.expires_utc), priceUntil(read, r.body));
          }
          const waitLine = continueOrder(session, model, ...startPageAsk(body, byItself), true, read.start_url, samePage.attempt);
          return { command: "check", data: { ...c, ...refused("open_start"), start_pending: pending, review_required: true, next_step: KNOWN_START_STEP }, text: lines.filter(Boolean).join("\n"),
            human: { action: "start_run", link: backToAgent(samePage.link, io.entry === "mcp"), say: RECORD.first(body, startPageSay(backToAgent(samePage.link, io.entry === "mcp"), true, revision, kit, limit, already ? null : folder ? folderLine(spot, model, some?.gpus) : lend, folder ? null : getThere(startSpot, model, revision), [...(folder ? [FOLDER_HERE, TEST_DATA] : []), ...lentNeeds()].join(" "), io.entry === "mcp" && !io.agentOrder, fixedPart(r.body?.fixed_share, r.body?.no_fixed_part), io.agentOrder?.machineCode, last)), ...waitFor(waitLine) }, next: [io.json && io.entry !== "mcp" ? startWatch(waitLine) : waitLine] };
        }
        return { command: "check", data: { ...c, ...lastAlone, ...refused("open_start"), start_pending: pending, review_required: true, next_step: openStartStep(pending) },
          text: lines.filter(Boolean).join("\n") };
      }
      const funds = eligible ? readFundsFirst({ ...c }) : null;
      if (!funds) { delete c.missing_cents; delete c.add_funds_first; }
      else {
        // The money comes first, and it can take days on its way. No Start page is prepared that would wait for it meanwhile.
        delete c.start_url;
        c.step = null;
        return { command: "check", data: { ...c, ...lastAlone, ...refused("funds"), review_required: true, next_step: FUNDS_STEP },
          text: [machineLine, workspaceLine, requestLine(revision), checkText(c, { model, candidates: ask.candidates, target: ask.target }, false, pricing, false, "funds"), ...fundsFirst(funds)].filter(Boolean).join("\n") };
      }
      // What RightNow names for this very ask stands in place of the reason's own step, whatever the reason. It is asked about with a check, never ordered.
      if (instead || starting) {
        if (c.because) c.because = withCheck(c.because);
        const said = instead ? insteadWords(instead, gpuName, { noEngine: body.engine != null || body.engine_version != null, theirs: body.kind === "personal" || body.runs_on === "theirs" }) : openWords(starting!.gpu_kind!, starting!.gpu_count!, !starting!.places!.some(p => p.open && p.where === "ours"), gpuName) + (placeOf(starting!).own ? ` ${OWN_OR_PERSONAL}` : "");
        const step = checkOf(instead ? insteadAgain(instead) : { gpu: starting!.gpu_kind!, count: starting!.gpu_count!, ...placeOf(starting!) }), shut = starting ? "Start takes one GPU type and count." : NOT_THIS_SETUP;
        const why = read.why && read.why !== "unknown" ? CANNOT_RUN_WORDS[read.why] : "the run cannot start. The check did not confirm why";
        const halted = closed || !!starting, fact = notYet ? exact ? `${exact.fact} No order was placed.` : notYetSay(notYetWord, read.why)
          : halted ? stop ? startStopMeaning(stop) : shut
          : exact?.fact ?? `${why[0]!.toUpperCase()}${why.slice(1)}.`;
        if (halted) c.step = null;
        delete c.start_url;
        const move = hasNo(c.checked);
        const text = checkText(noRun && !notYet ? { ...c, reach: "cannot_run" } : c, { model, candidates: ask.candidates, card, target: ask.target, said: exact, shut }, notYet, [...pricing, ...(notYet && !move ? [fact] : [])], false, halted ? "closed" : null, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined),
          move ? [notYet && fact, said].filter(Boolean).join("\n") : undefined);
        return { command: "check", data: { ...c, ...refused(noRun ? word ?? "unknown" : starting ? "choice" : stop ? "shop" : instead!.gpu_kind === ask.candidates[0]!.gpu_kind ? "count" : "gpu"), next_step: asNamed(`${fact} ${said} ${INSTEAD_STEP}`, revision) },
          text: [machineLine, workspaceLine, requestLine(revision), asNamed(text, revision), !move && said, `Next: ${shellLine(step, io)}`].filter(Boolean).join("\n"), next: [step] };
      }
      if (eligible) c.before_start = beforeStart(onlyTheirs);
      // The hours are of their own GPUs. On ours nobody waits for a card, and nobody's computer is lent.
      if (!theirs) { delete c.card_hours; delete c.lent_too_short; delete c.lent_press_by; delete c.reads; }
      const lentShort = c.lent_too_short ? [lentShortSay(c.lent_too_short, ask.candidates[0]?.gpu_count)] : [], lengths = kitLengths(c.reads, kit !== "none");
      { const goals = body.focus as Goal[] | undefined; if (goals) c.focus = { goals, says: focusSay(goals) }; }
      if (saidSizes) c.sizes = saidSizes;
      if (eligible && here.own) c.own_sizes_most = here.own;
      if (eligible) Object.assign(c, facts);
      // Goals of their own say it better than the usual one, so the two never stand side by side.
      if (eligible && !c.focus && read.answers_with) c.goal_says = goalSays(body.preference, read.answers_with);
      if (eligible && kit) c.kit_payment = kit;
      if (eligible && kit === "included" && coversSaid(r.body?.kit_covers)) c.kit_covers = r.body!.kit_covers as string;
      if (ask.yoursToday !== null && writesNoText(read)) throw noTextMeasured(folder ?? model, again, io, true, true);
      const browser = eligible && (read.start_open === true || r.body?.start_return === true);
      const startNeeds = !browser ? null : ask.candidates.length !== 1 ? "hardware"
        // RightNow offers the agent's Start return for a setup without a target only where Start takes one.
        : !ask.target && r.body?.start_return !== true && !read.no_token_target ? "target" : null;
      // A target is a time per token, so a model that answers with something else is never asked for one.
      // Whoever said how many are usual is not asked for it. Their run is measured at that number, unless its answers are identical.
      const usual = !asked.heard && (asked.load ?? 1) > 1, ownLoad = usual && !!rules && !!stands, ruleThere = usual && !ownLoad, atUsual = ruleThere || (ownLoad && stands !== "identical");
      const several = ruleThere ? [noText ? ruleThereCalls(asked.load!) : RULE_THERE] : ownLoad || asked.heard || read.no_token_target || (read.answers_with && read.answers_with !== "text") ? [] : severalToday(offer, stands, startNeeds === "target");
      // A model that writes no text: their own number stands in the sentence, and sizes of their own have said it already.
      const callsAt = !noText || asked.heard ? null : ownLoad && stands !== "identical" ? asked.load! : null, unsaid = noText ? ruleThere || (!!c.sizes && c.sizes.measured !== "none") : atUsual;
      // A number that they named themselves is said already, and RightNow answers here for a check that named none.
      { const says = eligible && !c.sizes && !usual && !asked.heard ? unnamedSaid(r.body?.measured_for) : undefined; if (says) c.measured_says = says; }
      // On their own GPUs, how many go in one call: which calls the kit answers itself, or that the run is measured with one.
      const oneThere = noText && theirs && !asked.heard && !body.sizes, there = RECORD.took(body) ? [CALL_MEASURED] : c.sizes?.kit_says ? [c.sizes.kit_says, ...(namesMore(c.sizes.sent) ? [FAST_FOR] : [])]
        : oneThere && here.own ? (c.measured_says ? null : [oneNamed(kit !== "none")]) : oneThere && !here.most ? [oneOnOwn(kit !== "none")] : null;
      const takes = theirs ? ownTakes(c.card_hours, c.lent_press_by) : [];
      const computer = theirs ? [...takes, ...(some ? [someLook()] : []), ...lentShort, ...(lentShort.length ? lendLonger() : []),
        // On a computer that RightNow rents none like, a new version starts here first. No line says the other place beside it.
        ...lengths, ...lentNeeds(), ...(r.weRent && (saidHere ? saidHere !== "theirs" : !(local && catalog?.firstHere)) ? [FIRST_THERE] : [])] : [];
      if (eligible) c.about_run = [...before, ...(c.focus ? [c.focus.says] : []), ...(c.sizes ? [c.sizes.says] : c.measured_says ? [c.measured_says] : []), ...factsSaid(c), ...targets, ...held, ...(means.length ? [`${AT_MOST} ${means.join(" ")}`] : []), ...computer, ...aboutRun(ask.candidates, asked.heard ? asked.load! : callsAt, !!ask.target, several, kit, unsaid || (noText && saysSeveral(c.measured_says)), noText, there), ...(read.answers_with === "text" ? [TEXT_NOT_TESTED] : []), ...licenceLine, ...noGainReturns(r.body?.no_fixed_part === true ? undefined : r.body?.no_gain_returns_fixed)];
      // Facts specific to this run go into the Start question when it is asked.
      const onThisRun = [...lengths, ...targets, ...(c.sizes && c.sizes.measured !== "all" ? [c.sizes.says] : []), ...(c.sizes?.kit_says ? [c.sizes.kit_says] : []), ...factsSaid(c), ...(!usual || rules?.why ? [] : ruleThere ? several : unsaid ? [] : (c.about_run ?? []).filter(line => line.startsWith(WE_MEASURE))), ...licenceLine];
      const named = browser && r.status === 200 && read.start_open === true && !!read.start_url && !!again["workspace-id"];
      const publicSetup = named && !!startAskDigest({ model, body, ask }, read, startSpot);
      const startOnly = publicSetup && r.body?.start_return === true;
      const leftOut = startOnly && ask.yoursToday !== null ? linkReview({ model, body, ask }, read, startSpot) : null;
      const privateReview = eligible && read.reach === "quote_at_once" && read.model_public === false;
      const reviewBrowser = browser && !startOnly;
      const reviewRevision = !!revision && !startOnly && !noRun && !closed &&
        (privateReview || read.reach === "quote_by_hand" || browser || r.body?.start_url != null);
      if (closed || reviewRevision || privateReview || reviewBrowser) c.step = null;
      const forStart = !reviewRevision && !privateReview && !reviewBrowser && eligible && (startOnly || c.reach === "quote_at_once");
      // The page behind the link opens as this very answer, where RightNow takes that. Its catalog says so, and it is read once in a check.
      // One that failed before is asked for once more: without it the page would ask for everything again.
      if (startOnly && forStart && again["workspace-id"] && !list && !io.signal?.aborted) list = await readList();
      // The word on the shared card goes to the page only where its person has read that line: in the question, or at their own terminal.
      const hand = (measured: Measured | null, read = true) => startOnly && forStart && list?.startPrepared ? handedText({ card: cardFacts({ ...c, wish, ...(!read && { shared_card: undefined }) }, spot.runs_on), measured, why: { ...chosenWhy, ...((asHere !== null || (theirs && chosenWhy.gpu === null)) && { gpu: "their_own" as const }) } }) : undefined;
      const figures = list?.startPrepared && !io.noQuestion ? measuredOf(body.yours_today, asked.load, list.gpus) : null, withFigures = figures ? hand(figures) : undefined;
      // The second question, with the figure and the fit of this very answer: a new answer asks again.
      // When the page follows without a question, the agent reads the time from about_run.
      const timeInQuestion = withFigures !== undefined || kitRun || before.length ? [...takes, ...lentShort] : [];
      const asks = startOnly && forStart && again["workspace-id"] ? startQuestion({ body, company: again.workspace && company, fit: cands?.length === 1 ? cands[0] : undefined, fitWords: cands?.length === 1 ? fitWords(cands[0]!) : "", atMostCents: c.at_most_cents, goal: read.answers_with && c.goal_says,
        // A rule that nobody chose and that nothing explains is the page's to show. One that we put there in place of the standing one is said.
        answers: wish || rules && (rules.why || !rules.offered.includes("identical") || stands !== rules.stands) ? stands : undefined, usualLoad: usualAt, calls: noText, why: [rules?.why, ...timeInQuestion, ...onThisRun].filter(Boolean).join(" ") || undefined, place: theirs && ownRoadHere() ? personal ? "personal" : "company" : onOwn ? "ours" : undefined, measured: withFigures !== undefined ? figures : null }) : null;
      // Their own figures go to the page only behind the question that says so, and only where somebody is shown it.
      const figuresShown = asks !== null && withFigures !== undefined, handed = figuresShown ? withFigures : hand(null, asks !== null || !!io.noQuestion || personsScreen());
      const checkedHere = startOnly && theirs && !io.agentOrder && (!!checkedGpu || BOARD_HERE.has(p));
      const next = forStart ? [continueOrder(session, model, ...(startOnly ? startPageAsk(body, byItself) : [body, byItself] as const), false, read.start_url, undefined, startOnly, handed, checkedHere)] : [];
      const unresolved = next[0]?.tool === "rightnow_whoami";
      const resolveWorkspace = kept.workspace ? "RightNow did not confirm the workspace ID. Stop here." :
        "To prepare a run, first confirm the workspace with rightnow whoami. " +
        "With permission, repeat the same check using --workspace-id WORKSPACE_ID. Stop if access is denied or its ID is missing.";
      if (unresolved && kept.workspace) next.length = 0;
      // The question about the rule says what the next command carries, and only where it carries one.
      if (rules?.next_step) c.answers = { ...rules, ...askRule(rules.offered, rules.stands, rules.recommended, ANSWER_RULES.find(r => r === next[0]?.arguments.answers)) };
      // A run RightNow does not start: its reason on a line of its own, said once, and nothing asked.
      const underNo = hasNo(c.checked) && (noRun || closed);
      const because = underNo && noRun && !exact && !otherCount.length && (!notYetWord || notYetWord === "unknown") ? c.because : null;
      const reason = !notYet ? [] : exact ? [`${exact.fact} No order was placed.`] : [because?.says ?? notYetSay(notYetWord, read.why)];
      const extra = underNo ? pricing : [...pricing, ...reason, ...otherCount];
      // A person reads the same next step as the agent: the very order next names, every flag of the check kept. A reason
      // about the GPUs or the size names the check to run with another type or a smaller model, and any other reason
      // nothing. A price not set at once can name the console's page.
      // A generic link opens the viewer's default workspace. Never send a pinned or
      // targeted request there. A named page can carry the same five fields as Start.
      const pricePage = eligible && !browser && !reviewRevision && read.reach === "quote_by_hand";
      const plain = !kept.workspace && !p.flags.has("workspace-id") && !ask.oneJob && !kept.engine && !kept.preference && ask.candidates[0]!.gpu_count === 1;
      const pageOpen = r.body?.start_open === undefined || read.start_open === true;
      const available = pricePage && pageOpen;
      const manual = reviewBrowser && named && !startNeeds && !revision && c.at_most_cents !== undefined &&
        (publicSetup || (privateReview && !!read.model && !!read.gpu && read.count !== null));
      const review = read.start_url && (manual || (available && (plain || again["workspace-id"]))) ? linkReview({ model, body, ask }, read, startSpot) : null;
      const link = review && !review.different.length && read.start_url ? wishedLink(withAnswers(startLink(read.start_url, read, ask.target, undefined, usualAt, startSpot), stands), body) : null;
      // Whoever pays may be another person: this is their page, with these settings. It holds no reference, so nothing waits for their press.
      const forPayer = closed && read.start_stop === "payer_only" && payersPage();
      if (forPayer && again["workspace-id"] && list === undefined) list = await readList();
      // With no figure in it: this person was not shown one.
      // Where RightNow takes no finished order yet, a named version still needs the reference: a bare link cannot hold it.
      const payerNext = forPayer && again["workspace-id"] && (list?.startPrepared || revision) && read.reach === "quote_at_once"
        ? continueOrder(session, model, ...startPageAsk(body, byItself), false, read.start_url, undefined, true, list?.startPrepared ? handedText({ card: { ...cardFacts({ ...c, answers: c.answers ?? rules, wish, usual_load: usualAt, shared_card: undefined }, spot.runs_on), at_most_cents: {} }, measured: null, why: { ...chosenWhy, ...((asHere !== null || (theirs && chosenWhy.gpu === null)) && { gpu: "their_own" as const }) } }) : undefined) : null;
      const payerLink = forPayer && !payerNext && !revision && read.start_url
        ? wishedLink(withAnswers(startLink(read.start_url, read, ask.target, undefined, usualAt, startSpot), rule), body) : null;
      // Do not return an old page alongside a refusal, an existing run or a request for identity.
      // A separate review below can return a confirmed page with the selected settings.
      if (!pay && (startOnly || revision || unresolved || !pageOpen || !next.length)) delete c.start_url;
      const question = next.length && !unresolved ? asks : null;
      // On their own GPUs the page is made of what this check sent, and nobody presses anything there but them: the lending has its own question.
      if (question && startSpot.runs_on === "theirs" && next[0]?.arguments["start-only"] === true && !figuresShown && !kitRun && before.length === 0) c.next_step = THEIR_PAGE_NEXT;
      // With a kit there are two ways on. The question itself stays word for word, and a yes to it is a yes to the page alone.
      if (question && onOwn) c.next_step = `${ownSay} If the person wants that instead, run the same check again: with --own for their company's GPUs, or with --personal for their own use on their own computer. Each has its own total and its own question.`;
      const inAbout = !question || c.next_step === THEIR_PAGE_NEXT;
      if (question) Object.assign(c, { before_yes: terms(!inAbout), ask: [...before, ...(kitRun ? ["If you want that kit, say kit. For a new run:"] : []), question].join(" ") });
      if (payment && inAbout && c.about_run) c.about_run.splice(c.about_run.findIndex(line => line.startsWith(`${AT_MOST} `)) + 1, 0, payment);
      // The combined command replaces the second question with a message. Keep the facts and payment words from that question.
      if (io.agentOrder && startOnly && c.at_most_cents !== undefined) {
        io.agentOrder.terms = pageTerms(r.body ?? {}, total, cands);
        io.agentOrder.last = c.last_start && { told: c.last_start, listed: lastStartOf(catalog, startSpot, ask.candidates[0]!.gpu_kind) };
        c.before_yes = [...before, ...held, rules?.why, ...onThisRun, terms(true)].filter(Boolean).join(" ");
      }
      const generic = available && r.body?.start_url === undefined && plain;
      // Two setups or more: each that starts, or may start, is one whole command. What does not hold the model is no choice.
      const could = (cands ?? []).filter(row => row.gpu_kind !== null && row.gpu_count !== null && row.level !== "not_yet" && !row.not_yet && row.fit.verdict !== "does_not_fit");
      const pairs = startNeeds === "hardware" ? (opened.length ? opened : could.length ? could : ask.candidates).map(row => checkOf({ gpu: row.gpu_kind!, count: row.gpu_count!, ...placeOf(row) })) : [];
      const leavesOut = startLeavesOut(body), lighter = leavesOut && (privateReview || reviewBrowser) && !(review && link) && !startNeeds && !reviewRevision ? checkOf(leavesOut.without) : null;
      const goingRuns = closed && going ? nextStep(["runs"], null, { workspace: again.workspace, "workspace-id": again["workspace-id"] }) : null;
      const ownStep = ways ? payLines(stop!, ways, pay).slice(1).join("\n")
        : goingRuns ? `Nothing was charged.\nNext: ${shellLine(goingRuns, io)}`
        : closed ? stop ? payerNext ? `${PAYER_ASK}${c.payer_waits ? `\n${c.payer_waits}` : ""}\nThis prepares the page for them, with these settings. It creates no order:\n${shellLine(payerNext, io)}` : startStopHint(stop) + (payerLink ? `${c.payer_waits ? `\n${c.payer_waits}` : ""}\n${PAYER_LINK_SAY}\n${payerLink}` : "")
        // Their own GPUs take it, so nobody is told to wait. What is shut is one place, and its line says which.
        : read.start_open === false ? ownCheck || read.because ? null : ERRORS.shop_closed.say
        : "Keep your settings. Do not submit again."
        : startNeeds === "hardware"
        ? ["Start takes one GPU type and count. Choose one and check again:", ...pairs.map(pair => "  " + shellLine(pair, io))].join("\n")
        : startNeeds === "target"
        ? ["Start needs your target. MS is the milliseconds per token you want.", `LOAD is the requests at once${typeof loadToday(offer, stands) === "number" ? `, today at most ${loadToday(offer, stands)}` : ""}.`,
          "No numbers yet? rightnow bench measures what your engine does today.", "Check again with both:",
          "  " + shellLine(nextStep(["check"], { name: "model", value: folder ?? model }, { ...again, "target-ms": "MS", "at-load": "LOAD" }), io)].join("\n")
        : reviewRevision ? REVISION_REVIEW
        : otherCount.length > 0 ? null
        // A missing listing may be checked again for the same repository.
        // Preserve the original request for human review. Never retry or submit on its own.
        : notYet && exact
        ? [`${lead}${exact.step}`, ...more, ...(exact.again ? [`Then check it: ${another(exact.again)}`] : [])].join("\n")
        : notYet && notYetWord === "listing_unread"
        ? ["Check the model's files on Hugging Face.",
          ...(ask.yoursToday ? ["Review the benchmark file before sharing its measurements again."] : []),
          "Only with approval, repeat the same check.\n  " + nextLine(nextStep(["check"], { name: "model", value: folder ?? model }, again))].join("\n")
        : notYet ? (notYetWord !== null && notYetWord !== "unknown" ? personsScreen() ? asSentence(notYetStep(notYetWord, model, retry)) : notYetStep(notYetWord, model, retry) : null)
        : noRun ? null
        : privateReview || reviewBrowser ? review && link ? [linkNotice(review, true),
          privateReview ? "Only the owner can continue. Enter the model on the page and confirm the workspace and all settings."
            : `Only the owner can continue. Confirm the workspace, model, ${read.no_token_target ? "" : "target, "}${noText ? "how many go in one call" : "simultaneous requests"} and GPUs on the page.`,
          "Keep this link private. There is no automatic return. Confirm the exact run ID before following a run.",
          link].filter(Boolean).join("\n")
          : lighter ? `${leavesOut!.said}\nIf that is fine for you, check again without ${"engine" in leavesOut!.without && "preference" in leavesOut!.without ? "them" : "it"}:\n  ${shellLine(lighter, io)}`
          : `No Start page from this check: ${startGap(c, read, !saysSpot(body, startSpot))}. Keep your settings. The workspace owner can start this run in the console.`
        : next.length || c.reach === "quote_at_once" ? null
        : review && link ? [linkNotice(review, true),
          ask.target ? "Confirm the workspace, target, simultaneous requests and GPUs on the page. Stop if any differ."
            : "Confirm the workspace and GPUs on the page. Stop if either differs.",
          "Next: continue this run at " + link].filter(Boolean).join("\n")
        : generic ? "Check the default workspace and GPU settings first.\nNext: continue this run at " +
          startLink(NEW_RUN_PAGE, { ...read, gpu: null, count: null }, null)
        : available && !again["workspace-id"] ? resolveWorkspace
        : pricePage ? "No workspace Start link was confirmed. Keep the original settings and check the workspace before continuing." : null;
      // Show the open ID for confirmation without an executable suggestion.
      const display = noRun && !notYet ? { ...c, reach: "cannot_run" as const } : c;
      const reviewReason = closed ? "closed" : reviewRevision && !startNeeds ? "revision" : reviewBrowser ? "browser" : null;
      const follow = (stop?.start_stop === "limit_reached" && !ways ? `\n${startStopMeaning(stop).split(/(?<=\.) /).slice(1).join(" ")}` : "") + (ownStep !== null ? `\n${ownStep}` : "");
      const text = asNamed(checkText(display, { model, candidates: ask.candidates, card, target: ask.target, said: exact, ...(ownCheck && { shut: "no run starts today on GPUs that RightNow rents" }), ...(theirs && ask.candidates.length > 1 && !opened.length && cands?.every(row => row.places?.length) && { shut: "no run starts today on your own GPUs with any of these types" }),
        start: lighter ? "does not start as asked (reason below)" : startNeeds === "hardware" ? "Start takes one GPU type and count" : startNeeds === "target" ? "Start needs your target" : undefined }, notYet, extra, unresolved, reviewReason, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined),
        underNo ? ([...reason, ...otherCount].join("\n") + follow).trimStart() : undefined)
        + (underNo ? "" : follow), revision);
      const step = next[0];
      const start = !step ? unresolved ? resolveWorkspace : null
        : unresolved ? `With permission, confirm the workspace.\nNext: ${nextLine(step, true)}\nStop if its ID is missing. With permission, check again using --workspace-id WORKSPACE_ID.`
        : startOnly ? `${leftOut ? (figuresShown ? MEASUREMENTS_SHOWN : MEASUREMENTS_LEFT_OUT) + "\n" : ""}After approval, prepare the review page once. Only the owner can press Start.\nNext: ${shellLine(step, io)}`
        : `Preview only. After approval, run the exact command once.\nNext: ${shellLine(step, io)}`;
      const takeKit = !kitRun ? null : kitRun.step.run_on ? `${ON_GPU_MACHINE}\n${awayLine(kitRun.step)}` : `Next: ${shellLine(kitRun.step, io)}`;
      const elsewhere = ownCheck && homeCheck && `${ownSay}\nCheck it for your company:\n  ${shellLine(ownCheck, io)}\nOr for your own use on your own computer:\n  ${shellLine(homeCheck, io)}`;
      const action = [elsewhere, takeKit, takeKit && step ? `Or a new run. ${start!.replace(/^Next: /m, "New run: ")}` : start].filter(Boolean).join("\n");
      const checkLater = keeps ? checkOf({}) : null;
      const answer = [machineLine, workspaceLine, requestLine(revision), text, action, keeps && KEEPS_SAY, keeps, checkLater && `Next: ${shellLine(checkLater, io)}`].filter(Boolean).join("\n");
      // The terminal has its own rows. In JSON keep a fact in the question itself when the person must read it there.
      // The one page of `rightnow prepare` never shows this question, so there the check keeps every sentence.
      if (!io.agentOrder && question && c.before_start && question.includes(c.before_start)) delete c.before_start;
      // The text has them in its own rows. An agent hands them on with this member.
      if (last) c.before_start = addLastStart(c.before_start, last);
      if (!io.agentOrder && question && timeInQuestion.length && c.about_run)
        c.about_run = c.about_run.filter(line => !timeInQuestion.includes(line) || !question.includes(line));
      // An agent reads data, never the text beside it. Without a command to run, it gets the same step in words.
      const left = leavesOut && "engine" in leavesOut.without && "preference" in leavesOut.without ? "them" : "it";
      const said = startNeeds === "hardware" ? "Start takes one GPU type and count. Ask the person which one, and run the check in next for it."
        : startNeeds === "target" ? "Ask the person for a target: milliseconds per token after the first, and how many requests run at once. Then check again with target-ms and at-load added and every other setting kept."
        : payerNext || payerLink ? `${payerNext ? PAYER_ASK_STEP : PAYER_LINK_STEP}${c.payer_waits ? " Tell them data.payer_waits beside the link." : ""}${last ? ` ${LAST_BESIDE}` : ""}`
        : lighter ? `${leavesOut!.said} If that is fine for the person, run next. It checks the same setup without ${left}.`
        // The private link is in data.start_url, and the model name is untrusted text an agent already holds.
        : (ownStep?.split("\n").filter(line => line !== link).map(line => line.trim()).join(" ") ?? otherCount[0])?.replaceAll(model, "this model");
      if (because) c.next_step = becauseStep(because);
      else if (!exact && read.reach === "cannot_run" && read.why == null && read.declined_reason === "model_unreadable") c.next_step = UNREAD_MODEL_STEP;
      else if (!exact && (read.why === "private_model" || read.not_yet === "internal") && !read.open_order_id) c.next_step = MODEL_STEP;
      else if (exact) c.next_step = [exact.fact, exact.step, ...(word === "goal" && exact.again ? ["Ask whether that is fine, and only then run next."] : []), ...(ownStep?.split("\n").slice(1) ?? otherCount.slice(1))].join(" ").replaceAll(model, "this model");
      // The fact comes with the step: a bare word such as "architecture" was explained to a person by a guess.
      else if (!next.length && notYet) c.next_step = [notYetSay(notYetWord, read.why), said].filter(Boolean).join(" ").replaceAll(model, "this model");
      // A stop says why beside its time: a time alone was told to a person as a pause that nobody explains.
      else if (!next.length && said) c.next_step = closed && stop && !payerLink && !payerNext ? `${startStopMeaning(stop)} ${said}` : said;
      else if (!next.length && c.because) c.next_step = becauseStep(c.because);
      if (ways) c.next_step = payAgent(stop!, pay !== null);
      if (goingRuns) c.next_step = goingStep(!!ownCheck || !!kitRun);
      // Closed is the other place alone, and the way on is theirs.
      if (closed && ownCheck) c.next_step = `${ownSay} Tell the person, and with their yes run next: it is ${THEIR_CHECK} On GPUs that RightNow rents: ${c.next_step ?? "no run starts today."}`;
      // How many go in one call is asked once, before any page that a run starts from. On their own GPUs it is one, and that is said.
      if (noText && (pay || link || payerLink || payerNext || (next.length > 0 && !unresolved)))
        c.next_step = [...(RECORD.took(body) ? [recordedStep] : [!body.sizes && asked.load === undefined && (here.own ? ownCallQuestion(kept["usual-load"], false, takesText(r.body)) : theirs && !here.most ? oneOnOwnStep(kept["usual-load"]) : callQuestion(mostSizes)), PYTHON_ASK]), halfOpen && HALF_STEP, c.next_step].filter(Boolean).join(" ");
      if (next.length > 0 && !unresolved && cardWord === "alone") c.next_step = [c.next_step, CARD_STEP].filter(Boolean).join(" ");
      // What the text shows as the next check stands in next too, whole. An order's own next step is never one of these.
      if (keeps) {
        c.start_url = keeps;
        c.next_step = [c.next_step, KEEPS_STEP, last && LAST_BESIDE, CHECK_PLACE].filter(Boolean).join(" ");
      }
      const leads = [...(kitRun ? [kitRun.step] : []), ...(next.length ? next : checkLater ? [checkLater] : payerNext ? [payerNext] : pairs.length ? pairs : exact?.again ? [checkOf(exact.again)] : lighter ? [lighter] : ownCheck ? [ownCheck] : [])];
      // While the question stands nothing is to be run: a yes to it is a yes to the page alone, and with a kit "kit" is the other answer.
      const waiting = question !== null && c.next_step !== THEIR_PAGE_NEXT, ifYes = waiting ? next[0] : payerNext && leads.includes(payerNext) ? payerNext : question !== null ? null : undefined;
      if (waiting && kitRun) c.if_kit = asTask(kitRun.step);
      if (c.next_step) c.next_step = asNamed(kitRun ? `${c.if_kit ? "data.if_kit" : `The ${leads.length > 1 || goingRuns ? "first " : ""}command in next`} gets the kit that this workspace already has. About a new run: ${c.next_step}` : c.next_step, revision);
      const why: CheckReason | null = noRun ? word ?? "unknown" : closed ? "shop" : lighter ? ("engine" in leavesOut!.without ? "engine" : "choice")
        : startNeeds || reviewRevision ? "choice" : eligible ? null : "unknown";
      const decided = why === null ? { startable: true } : refused(why);
      return { command: "check", data: pay ? { ...c, ...decided, start_url: pay.link, start_review: pay.review, review_required: true }
        : unresolved ? { ...c, ...decided, workspace_help: resolveWorkspace }
        : startNeeds ? { ...c, ...decided, start_needs: startNeeds }
        : link && review ? { ...c, ...decided, start_url: link, start_review: review, review_required: true }
        : available && !plain && !again["workspace-id"] ? { ...c, ...decided, review_required: true, workspace_help: resolveWorkspace }
        : closed || reviewRevision || reviewBrowser || privateReview || pricePage ? { ...c, ...decided, ...(payerLink && { payer_link: payerLink }), review_required: true }
        : leftOut && step && !figuresShown ? { ...c, ...decided, start_review: leftOut } : { ...c, ...decided },
        text: answer, ...(cardNote && { cardNote }), ...(leads.length || goingRuns ? { next: [...leads, ...(goingRuns ? [goingRuns] : [])] } : {}), ...(ifYes !== undefined && { ifYes }), ...exitOf(why, leads.length > 0) };
    })))))))),
  },
  {
    words: ["withdraw"],
    summary: "Only a person can withdraw an unpaid run. In your terminal, confirm after rightnow login --request. Agents, pipes and --json only return the run page (end_needs_person). Check workspace and run ID there. Withdrawal cannot be undone.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id), or its first 8 characters." },
      { ...WORKSPACE_PARAM, description: "Check this workspace slug before a terminal withdrawal. A page handoff keeps the slug for the status check only." },
      { name: "workspace-id", type: "string", generated: true, description: "Check the original API workspace ID before a terminal withdrawal. A page handoff keeps it for the status check only. Use data.workspace.id from rightnow whoami --json." },
    ],
    readOnly: false,
    ends: true,
    async run(p, io) {
      only(p, ["workspace", "workspace-id"]);
      const typed = endId(p);
      // Only the person ends a run, in their own terminal: an agent, a pipe or a script gets the run page and sends nothing.
      const pin = pinOf(p);
      const expected = expectedWorkspace(p);
      const id = await wholeRunId(typed, io, true);
      const page = endByPerson(io, id, pin, expected);
      if (page !== null) {
        const seen = await runToEnd(p, id, "withdraw", io.signal);
        if (seen === null) throw page;
        if (seen.run === "none") throw noRunHere(seen.scope);
        throw notToWithdraw(seen.run, id, seen.scope, endWait(id, pin, expected)) ?? endByPerson(io, id, pin, expected, seen.run.run_url) ?? page;
      }
      const session = await current();
      // The pin, and a sign-in that may withdraw: read before the question, so nobody says yes to a call that cannot go.
      const workspace = await endScope(session, pin, id, "withdraw", expected);
      const checkedSignIn = session.creds;
      const sameSignIn = () => {
        if (checkedSignIn !== session.creds) throw new CliError("workspace_unverified", "The sign-in changed after the workspace check. Withdrawal stopped.", "auth", ERRORS.workspace_unverified.next);
      };
      // Only the person's terminal reaches the question. JSON and agents get the page above.
      const no = await withdrawAsked(session, id, io, workspace, sameSignIn);
      if (no !== null) return no;
      let r: { body: Record<string, unknown> | null };
      try {
        // The person's own send carries the key of this run in this workspace: sent again after a lost answer, RightNow
        // gives back its first answer instead of a refusal of what it already did. A call cancelled first sends nothing.
        r = await sendUnlessStopped<Record<string, unknown>>(session, io, { method: "POST", path: `/optimizations/${id}/withdraw`, idempotencyKey: repeatKey("w", `${id}:${workspace.keyWorkspace}`) }, { sameSignIn });
      } catch (e) {
        throw endRefused(e, id, "withdraw", workspace.read);
      }
      const d = endAnswer(id, r.body, workspace.read);
      // A late withdrawal can carry the reason the quote or request expired.
      const why = d.withdrawn_reason === "quote_lapsed" ? "The quote expired."
        : d.withdrawn_reason === "unquoted_lapsed" ? "The request expired before it was priced."
        : d.withdrawn_reason === "replaced" ? "A newer request replaced it." : null;
      const done = why ? `Run ${id} was withdrawn. ${why}` : `Withdrew run ${id}. It never starts.`;
      return { command: "withdraw", data: d, text: `View the run at ${d.run_url}\n${marks().done} ${done}` };
    },
  },
  {
    words: ["stop"],
    summary: "Only the person can stop a run on its page (end_needs_person). This reads status if signed in and sends no stop request. It reports missing, ended, stopping or unstarted runs. If RightNow's records show that its own side failed, the payment comes back to their balance by itself. A Stop can cost them." + ownStops(),
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id), or its first 8 characters." },
      { ...WORKSPACE_PARAM, description: "Keep this slug for the status check. The link does not check the workspace." },
      { name: "workspace-id", type: "string", generated: true, description: "Keep the original API workspace ID from rightnow whoami --json for the status check only. The link does not check the workspace." },
    ],
    readOnly: false,
    ends: true,
    async run(p, io) {
      only(p, ["workspace", "workspace-id"]);
      const pin = pinOf(p), typed = endId(p), expected = expectedWorkspace(p);
      // The newest run, or the first part of an ID, is looked for in the workspace of the sign-in. Where another one was named, nothing is looked for.
      if ((pin || expected) && isRunPart(typed) && !(typed === LAST_RUN && !personHere(io, process.env)) && !kitKeySet(process.env)) await modelWorkspace(await current(), pin, expected, io.signal, undefined, "Nothing was sent.");
      const id = await wholeRunId(typed, io, true);
      // Whoever wants to stop a run hears first whether there is one to stop, in a shell and over MCP alike.
      const seen = await runToEnd(p, id, "stop", io.signal);
      // A stop is the run page's alone: RightNow takes no stop from a terminal, so nothing is asked or sent, for any
      // caller. The person's own terminal gets the same page as an agent does.
      if (seen === null) throw stopOnPage(id, pin, expected);
      if (seen.run === "none") throw noRunHere(seen.scope);
      const d = seen.run, about = { id, state: d.state, ...(d.end_name !== undefined ? { end_name: d.end_name } : {}), run_url: d.run_url };
      // The wait after this answer looks in the workspace that this read was made in.
      const goesOn = (): Next => orderFollowups(id, seen.scope)(() => runUntilDone(id));
      if (runIsOver(d)) {
        return { command: "stop", data: { ...about, over: true, next_step: "Tell the person that this run is over, so there is nothing to stop." },
          text: `${marks().going} This run is over (${stateWords(d)}), so there is nothing to stop.` };
      }
      const stopping = (run: RunData): Result => {
        const packed = packingStop(run);
        if (packed) return { command: "stop", data: { ...about, over: false, stopping: true, kit_waits: run.kit_waits, stop_note: packed, next_step: packed },
          text: packed, next: [goesOn()] };
        return { command: "stop", data: { ...about, over: false, stopping: true, next_step: "Tell the person that Stop was already pressed and the run is ending, so there is nothing more to press." },
          text: `${marks().going} Stop was already pressed, so the run is ending. There is nothing more to do.`, next: [goesOn()] };
      };
      if (goingWords(d) === "stopping" && !d.kit_waits) return stopping(d);
      const made = (kit: RunData): Result => {
        if (kit.kit_waits?.for === "last_start") {
          const text = "The work is done. A Stop changes nothing now.";
          return { command: "stop", data: { ...about, over: false, kit: "last_start", kit_waits: kit.kit_waits, next_step: text }, text, next: [goesOn()] };
        }
        const waits = kit.runs_on !== "theirs" ? agentNow(kit.live!.agent_work!) : ownSay(kit).join(" ") || KIT_ONCE_MORE;
        return { command: "stop", data: { ...about, over: false, kit: "last_start", next_step: `Tell the person that the work is done and a Stop changes nothing now, so there is nothing to press. ${waits}` },
          text: `${marks().going} The work is done, so there is nothing to stop. ${waits}`, next: [goesOn()] };
      };
      if (kitMade(d) || d.kit_waits?.for === "last_start") return made(d);
      if (paidInLine(d) && d.may_cancel === false) {
        // The run goes on, so whoever asked for a stop never reads this as done.
        throw new CliError("run_not_running", `${standsPaid(d)}, so there is nothing to stop yet. Nothing was sent.`, "refused", `Once it works, its page shows Stop run: ${d.run_url}`, { next: [goesOn()], data: { ...about, over: false, may_cancel: false } });
      }
      if (paidInLine(d) || paidForMachine(d)) throw endInLine(d, id, endWait(id, pin, expected), "stop");
      if (beforePayment(d)) throw withdrawOnPage("This run is not paid yet, so there is nothing to stop and nothing was sent.", id, d.run_url, endWait(id, pin, expected));
      const page = await seen.page?.();
      if (page?.kit_waits?.for === "last_start") return made(page);
      if (page && goingWords(page) === "stopping") return stopping(page);
      if (page && kitMade(page)) return made(page);
      if (goingWords(d) === "stopping") return stopping(d);
      const charge = [stopNote(page?.live), packingStop(page ?? d, true)].filter(Boolean).join(" ") || null;
      throw stopOnPage(id, pin, expected, d.run_url, charge !== null && page?.runs_on ? onOwnMachine(charge) : charge);
    },
  },
  {
    words: ["runs"],
    summary: "List one page of optimization runs (50 by default) and whether each kit is ready.",
    params: [
      { ...WORKSPACE_PARAM, description: "Check the original workspace slug before listing runs. With --workspace-id, both must match." },
      { name: "workspace-id", type: "string", generated: true, description: "Ask permission first. Check the original data.workspace.id with rightnow whoami --json. The browser link can use a different ID. Confirm the exact run ID with the person before following it." },
      { name: "limit", type: "number", numeric: { integer: true, minimum: 1, maximum: RUNS_MAX, default: RUNS_DEFAULT }, description: `The most matches on this page: 1 to ${RUNS_MAX} (default ${RUNS_DEFAULT}). JSON ends a long page earlier, and next goes on there.` },
      { name: "all", type: "boolean", description: "The whole page, however long." },
      { name: "state", type: "string", enum: [...LIST_STATES], description: "Filter this page by state. Use the returned state or its displayed label." },
      { name: "after", type: "string", description: "Read one older page with permission. Use data.next_cursor unchanged in the same workspace. Never pick a run by list position." },
    ],
    short: { n: "limit" },
    readOnly: true,
    run: readCommand(async (p, io) => {
      only(p, ["limit", "all", "state", "workspace", "workspace-id", "after"]);
      const workspace = pinOf(p) ?? undefined;
      const expected = expectedWorkspace(p);
      const whole = bool(p, "all"), limit = num(p, "limit", 1, RUNS_MAX) ?? (whole ? RUNS_MAX : RUNS_DEFAULT);
      if (!Number.isInteger(limit)) throw usage("--limit must be a whole number.");
      const state = str(p, "state");
      // The table's own words count too: whoever read "running" there asks for exactly that. So does the older word of an end.
      const cell = state === undefined ? undefined : stateTyped(state).replace(/^no gain confirmed$/, "no gain");
      if (cell !== undefined && !rowStates().has(cell)) {
        throw Object.assign(usage("--state is not a state a run reads.", `The states: ${LIST_STATES.join(", ")}.`),
          { person: `Take a state as the table names it, such as running.\nSee your runs:\n${ownLine("runs")}` });
      }
      const after = str(p, "after");
      const from = after === undefined ? null : listFrom(after);
      if (after !== undefined && !from) throw usage("--after needs the exact cursor from the previous run list.", "Use data.next_cursor from the same workspace.");
      const session = await current();
      // Use the same scoped read as run and logs. A renewed sign-in is checked before the list is read again.
      const { all, cursor } = await readRunPage(session, from?.page, io.signal);
      const verified = readWorkspaceId(), slug = workspace ?? readWorkspaceSlug();
      // A paged response is already newest first by request time. Preserve the
      // older API's local creation-time selection for unordered legacy lists.
      const listed = cursor === undefined ? [...all].sort(newestFirst) : all, onPage = runsFrom(listed, from);
      const matched = cell === undefined ? onPage : onPage.filter((x) => inState(x, cell));
      // Newer runs can push the place where this list goes on to an older page. The cursor takes it along.
      const older = cursor && from?.id && !onPage.length ? cutCursor(cursor, from.id, from.at) : cursor;
      const id = verified ?? checkedWorkspaceId(session.creds.workspace?.id);
      /** The answer with the first `count` of them. The cursor and the step go on at the first one that it leaves out. */
      const listOf = (count: number) => {
        const shown = new Set(matched.slice(0, count)), left = matched.slice(count), unfinished = left.filter(x => !runOver(x)).length;
        const goes = left.length > 0 ? cutCursor(from?.page, left[0]!.id, createdAt(left[0]!)) : older;
        // An older page counts as more, too: whoever stops at false has seen every run.
        const data = { items: all.filter(x => shown.has(x)).map(listedRun), more: left.length > 0 || Boolean(goes), ...(unfinished > 0 && { unfinished_left_out: unfinished }),
          ...(verified && { workspace: { id: verified, ...(slug && { slug }) } }), ...(goes !== undefined && { next_cursor: goes }) };
        return { command: "runs", data, ...(id && goes && { next: [nextStep(["runs"], null, { limit, ...(whole && { all: true }), state, after: goes, workspace, "workspace-id": id })] }) };
      };
      let count = Math.min(limit, matched.length);
      if (io.json && !whole) while (count > 1 && !fitsAnswer(listOf(count))) count--;
      const answer = listOf(count), { data } = answer, more = matched.length > count;
      const kept = new Set(matched.slice(0, count)), items = all.filter(x => kept.has(x)).map(oneKitWord);
      const goesOn = io.json && answer.next ? { next: answer.next } : {};
      // The table fits the terminal it prints on: a pipe, a file, --json and MCP read every row whole.
      const columns = (personsScreen() ? io.tty?.outColumns : process.stdout.columns) ?? 0;
      const width = !io.json && io.tty?.out === true && columns > 0 ? columns : undefined;
      const here = io.servesKits !== false;
      if (cursor !== undefined && (after || cursor || more)) {
        // Never jump over a match hidden by the local display limit. Offer one read, never a guessed run.
        const step = id && (more || older) ? nextStep(["runs"], null, {
          limit: more ? RUNS_MAX : limit, state, after: more ? after : older ?? undefined, workspace, "workspace-id": id,
        }) : undefined;
        const list = personsScreen() && items.length ? personsRuns(items, width, after ? undefined : all) : undefined;
        const lines = [items.length ? runsShown(items, width, list) : "No matching runs on this page."];
        if (personsScreen()) {
          return { command: "runs", data, ...(step && { next: [step] }), ...(list && { painted: list.painted }),
            // How many there are is known only where this page is the first and the last one.
            text: [...lines, ...(more ? [older || from ? `Showing ${items.length === 1 ? "1 run" : `${items.length} runs`}. There are older ones.` : `Showing ${items.length} of ${matched.length} runs.`] : []),
              ...personsNext(items, { filtered: true, scope: workspace && id ? { workspace, "workspace-id": id } : undefined, here, older: step, io })].join("\n") };
        }
        if (more) lines.push(`Showing ${items.length} of ${matched.length} matches on this page.`);
        if (step) lines.push(more ? "Show this whole page with permission" : "Older runs with permission", shellLine(step, io));
        else if (more || older) lines.push("Confirm the workspace ID before listing more runs.");
        lines.push(CONFIRM_RUN);
        return { command: "runs", data, ...(step && { next: [step] }), ...goesOn, text: lines.join("\n") };
      }
      const expand = () => shellLine(nextStep(["runs"], null, { limit: String(RUNS_MAX), state, after, workspace, "workspace-id": verified }), io);
      const rest = !more ? "" : `\nShowing the newest ${items.length} of ${matched.length}. ` +
        (limit < RUNS_MAX ? `Show up to ${RUNS_MAX}: ${expand()}` : "Use the exact run ID from your run page.");
      if (personsScreen()) {
        const none = state === undefined ? "No runs yet." : "No runs match that state.";
        const scope = workspace && verified ? { workspace, "workspace-id": verified } : undefined;
        const list = items.length ? personsRuns(items, width, after ? undefined : all) : undefined;
        return { command: "runs", data, ...(list && { painted: list.painted }), text: [list ? runsShown(items, width, list) + rest : none, ...personsNext(items, { filtered: state !== undefined, scope, here, io })].join("\n") };
      }
      if (expected !== undefined) {
        const listed = { workspace, "workspace-id": expected };
        const text = [items.length ? runsShown(items, width) + rest : state === undefined ? "No runs were listed." : "No matching runs were listed.",
          // This is also the read after an uncertain Start. Listed runs get no command: a person confirms the ID first.
          items.length || state !== undefined ? CONFIRM_RUN : runsNext([], here, listed, false, io)].join("\n");
        return { command: "runs", data, ...goesOn, text };
      }
      const scope = workspace && verified ? { workspace, "workspace-id": verified } : undefined;
      const none = state === undefined ? "No runs listed." : "No runs match that state.";
      const showLocalHelp = !io.json && io.tty?.out === true && p.flags.size === 0;
      const next = !items.length && state !== undefined ? NEXT_RUNS(io, workspace, verified)
        : more ? selectRunExample(scope, io) : runsNext(items, here, scope, showLocalHelp, io);
      return { command: "runs", data, ...goesOn, text: `${items.length ? runsShown(items, width) + rest : none}\n${next}` };
    }),
  },
  {
    words: ["run"],
    summary: "Show one run's GPUs, state, measurements, kit and page. --wait returns changed for a state, kit, trace or result change. For an outcome use --wait --until done. Read data.outcome before interpreting the exit code. For a ready kit, use kit pull or deploy on the intended Linux GPU machine. Keep --no-send unless sharing is approved.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id, its first 8 characters, or last for the newest run." },
      ...READ_WORKSPACE_PARAMS,
      ...RESUME_PARAMS,
      { name: "all", type: "boolean", description: "Leave nothing out of a long JSON answer." },
      { name: "status-only", type: "boolean", generated: true, description: "Read the current state once for review. Keep this option when supplied. A successful read returns data.review_required true and exit 3. No outcome, wait, link, payment or kit action." },
      { name: "revision", type: "string", generated: true, description: "Check the expected 40-character lowercase model commit on this run. Keep it on run retries. A missing or different commit stops the read. No new order." },
      { name: "run-model-sha256", type: "string", generated: true, description: "Keep this value and revision from the original run command. Checks the selected model locally. Never add it to logs or kit commands." },
      { name: "run-page-sha256", type: "string", generated: true, description: "Keep this value from the original run command. A changed or missing run page stops this read." },
      { name: "run-settings", type: "string", generated: true, description: "Keep this value on run reads only. Locally checks the model, hardware, runtime and target already observed. A mismatch stops the read." },
      { name: "wait", type: "boolean", description: "Wait for a change or timeout. Read data.changed. MCP waits 50 s by default, up to 600 s if requested. Outside review, repeat while data.changed is false and data.settled is false. Ctrl-C ends the wait with 130. The run continues." },
      { name: "timeout", type: "number", numeric: { minimum: 1, maximum: UNTIL_DONE_MAX_S }, description: "Seconds per wait. Default 600, maximum 3600. With --until done the maximum is 86400 (24 hours), also the terminal default. Agent shells default to 6000 s (100 minutes) to avoid host timeouts. On timeout, read status and keep the wait from next or the human step. MCP defaults to 50 s per call, up to 600 s." },
      { name: "question-shown", type: "string", generated: true, description: "With wait: the question that was shown already, as next has it." },
      { name: "told", type: "string", generated: true, enum: [...TOLD, NEED_TOLD], description: "Keep the last stage from next." },
      { name: "heard", type: "number", generated: true, numeric: { integer: true, minimum: 0, maximum: Number.MAX_SAFE_INTEGER }, description: "As next has it." },
      { name: "news-cursor", type: "string", generated: true, description: "Keep this value from next." },
      { name: NEWS_EXIT, type: "string", generated: true, mcp: false, enum: ["0"], description: "With wait and until done, exit 0 on gpu_started, first_faster and news. Read data.outcome. Other exits stay unchanged. Keep this option from next." },
      { name: "watch", type: "boolean", mcp: false, description: "Follow the run and kit without buying anything. Human output leads with the measured result. Shows the page, changes, stages and one link per owner decision. Reconnects after drops. If retryable, next repeats the watch. Ctrl-C leaves the run going and exits 130. Exit 0 for a ready or verified kit, 3 for no gain, 1 for failure. Exit 9 for an ended run, no kit or unknown ending. Over MCP use --wait --until done." },
      { name: "open", type: "boolean", mcp: false, description: "Open the run's page in this computer's browser, from your own shell only. The page is printed either way. Not with --json and not over MCP." },
      { name: "until", type: "string", enum: ["done"], description: "With --wait, follow until completion, Start, payment or timeout. Read error.code on failure. Interpret exits only with data.outcome. 0 kit_ready or verified, 3 no_gain, 1 failed, 9 ended or still. For still, show the page and stop. 6 payment may mean Start or clearing. Never ask for a second payment. 7 timeout, 130 stopped. During review continue only an approved settlement read. For timeout or no outcome, require data.settled false. Also require a settling step or data.kit_not_taken true. Resume only the unchanged wait in next for the same confirmed run and workspace. JSON also pauses for gpu_started, first_faster or news with 7, or 0 with --news-exit 0. Stage updates come at most once every 15 minutes. Say data.say word for word and run next." },
    ],
    booleans: ["all", "wait", "watch", "open", "status-only", "agent-config"],
    short: { w: "wait" },
    readOnly: true,
    run: inShort(resumableRead(async (p, io) => {
      only(p, ["all", "wait", "timeout", "until", "watch", "open", "workspace", "workspace-id", "run-page-sha256", "status-only", "revision", "run-model-sha256", "run-settings", "save-resume", "question-shown", "told", "heard", "news-cursor", NEWS_EXIT]);
      const shownQuestion = str(p, "question-shown");
      if (shownQuestion !== undefined && (!bool(p, "wait") || !isQuestionId(shownQuestion))) throw usage("--question-shown goes with --wait and takes the ID from the wait before it.", "Run the returned next as it is.");
      const toldBefore = str(p, "told") as Told | typeof NEED_TOLD | undefined, newsBefore = toldBefore === NEED_TOLD ? undefined : toldBefore;
      if (toldBefore !== undefined && (![...TOLD, NEED_TOLD].includes(toldBefore) || !bool(p, "wait") || str(p, "until") !== "done")) throw usage("--told goes with --wait --until done, as the wait before it named it.", "Run the returned next as it is.");
      const heardBefore = num(p, "heard", 0, Number.MAX_SAFE_INTEGER, "Run the returned next as it is.");
      if (heardBefore !== undefined && (!Number.isInteger(heardBefore) || !bool(p, "wait") || str(p, "until") !== "done")) throw usage("--heard goes with --wait --until done, as the wait before it named it.", "Run the returned next as it is.");
      const cursorBefore = str(p, "news-cursor"), cursor: NewsCursor | null = cursorBefore === undefined ? {} : readNewsCursor(cursorBefore);
      if (cursor === null || (cursorBefore !== undefined && (!bool(p, "wait") || str(p, "until") !== "done" || (cursor.prior && toldBefore !== NEED_TOLD)))) throw usage("--news-cursor goes with --wait --until done, as the wait before it named it.", "Run the returned next as it is.");
      const newsWell = newsExit(p);
      const statusOnly = bool(p, "status-only");
      if (statusOnly && ["wait", "timeout", "until", "watch", "open"].some(flag => p.flags.has(flag))) {
        throw usage("Use --status-only without --wait, --timeout, --until, --watch or --open.");
      }
      const id = await wholeRunId(runId(p, 1, true), io);
      const waits = bool(p, "wait");
      // The run's page in the person's own browser: their own shell only, never for an agent or over MCP. Only a page
      // RightNow named for this run opens (openRunPage), and the page is printed whatever opens.
      const open = bool(p, "open");
      if (open && (io.json || io.entry !== "shell")) throw usage("--open opens the run's page for a person in their own shell, so it goes without --json.", "Leave --open out: the run's page is in data.run_url.");
      const openPage = (d: RunData, s: Session): void => {
        if (open && !io.signal?.aborted) openRunPage(d.run_url, id, s.base);
      };
      if (bool(p, "watch")) {
        if (waits || str(p, "until") !== undefined || p.flags.has("timeout")) {
          throw usage("--watch follows the run and its kit, so it goes with no --wait, --until or --timeout.", p.flags.has("timeout")
            ? "Keep the original --timeout, run ID and workspace. For a bounded wait, use --wait without --watch."
            : `Follow the run: ${nextLine(runWatch(id))}`);
        }
        if (io.waitCapS !== undefined) throw usage("--watch is not a tool call: one call over MCP waits a bounded time.", `Over MCP, follow a run with: ${nextLine(runUntilDone(id))}`);
        rememberRead(() => runWatch(id), nextLine);
        const session = await current();
        let first: RunData;
        try {
          first = await readForAction(session, id, { signal: io.signal, opening: open });
        } catch (e) {
          if (isRunMismatch(e)) throw e;
          if (io.signal?.aborted) return stoppedWatch(id, null, marks(), io);
          // RightNow not reached, or a sign-in to make first: the same watch follows the run once it can.
          throw e instanceof CliError && (e.exit === "network" || e.exit === "auth") ? watchEnds(e, id) : e;
        }
        openPage(first, session);
        return watchRun({ session, id, first: await withLastStart(session, first, null, io.signal), io });
      }
      const until = str(p, "until");
      // A wait for the run's end lasts as long as a run does (hours, its queue included); a wait for one move stays short.
      const timeout = num(p, "timeout", 1, until === "done" ? UNTIL_DONE_MAX_S : 3600);
      if (until !== undefined && until !== "done") throw usage("--until takes done.", `Wait until the run is done: ${nextLine(waitAgain(id, true, timeout))}`);
      if (until !== undefined && !waits) throw usage("--until goes with --wait.", `Wait until the run is done: ${nextLine(waitAgain(id, true, timeout))}`);
      if (timeout !== undefined && !waits) throw usage("--timeout goes with --wait.", `Wait on the run: ${nextLine(waitAgain(id, false, timeout))}`);
      // Keep explicit short waits too. Otherwise the next MCP call can take the default 50 seconds.
      const again = rememberRead(() => waits ? waitAgain(id, until !== undefined, timeout, shownQuestion, toldBefore, heardBefore, cursorBefore)
        : nextStep(["run"], { name: "id", value: id }, statusOnly ? { "status-only": true } : {}), nextLine);
      // Over MCP a wait ends by io.waitCapS as one whole call: the sign-in check and the first read count, and the wait
      // gets the time left. A first read that is not back by then is cancelled, and the same wait is named again. In a
      // terminal a Ctrl-C cancels it.
      const mono = monoOf(realClock);
      const started = mono();
      const end = waits && io.waitCapS !== undefined ? started + io.waitCapS * 1000 : null;
      // The wait of an agent in a shell, where nobody typed a limit. A script that names --told first_faster alone goes on in one piece.
      const quietScript = toldBefore === "first_faster" && heardBefore === undefined && cursorBefore === undefined;
      const ownLimit = timeout === undefined && until !== undefined && io.json && io.entry !== "mcp" && !quietScript;
      const waitS = timeout ?? (until ? ownLimit ? Math.min(AGENT_WAIT_S, io.watchS ?? Infinity) : UNTIL_DONE_MAX_S : 600);
      // Both interfaces spend one explicit timeout, including a successful first
      // read. The host cap can shorten it. Keep the cap separate for retry reporting.
      const waitEnd = started + waitS * 1000;
      const budget = waits && timeout !== undefined ? Math.min(waitEnd, end ?? Infinity) : end;
      // A tool can report the reads already in this wait. Never send the run,
      // page, event text or error, and never change the reader's retry delay.
      const progress = waits && io.entry === "mcp" ? io.onEvent : undefined;
      // An agent's own wait says on stderr what happens to it. Silence there reads as a run that hangs.
      const tells = waits && io.json && io.entry !== "mcp";
      let failures = 0, known = false, waySaid = false;
      const interrupted = (e?: CliError) => {
        failures++;
        progress?.({ event: "reconnecting", attempt: failures });
        if (tells && failures === 1) event(io, { event: "reconnecting", attempt: 1, say: `RightNow could not be read just now. Trying again.${known ? " The run goes on." : ""}` });
        // Once in an outage, also where the line was gone before: the person can sign in to that network, and nothing else is to do.
        if (tells && known && !waySaid && inTheWay(e)) { waySaid = true; event(io, { event: "network_in_the_way", say: `${IN_THE_WAY} The run goes on, and this wait too for an hour. They can sign in to the network, or use another one.` }); }
        return undefined;
      };
      const resumed = () => {
        if (failures) progress?.({ event: "reconnected" });
        if (tells && failures) event(io, { event: "reconnected", say: "RightNow answers again." });
        failures = 0;
        waySaid = false;
      };
      // In a terminal the wait is never silent, its first read included: while RightNow is not reached or asks to wait,
      // the run's page and why the wait goes on, once, on stderr. Nothing of it in a pipe, under --json or over MCP.
      let lostSaid = false;
      const onLost = (e: CliError): void => {
        if (progress || tells) interrupted(e);
        if (lostSaid || !live(io)) return;
        lostSaid = true;
        const m = marks();
        const sayNow = sayTo(io, m);
        if (!scopedRead()) sayNow(`View the run at ${runPage(id)}`);
        sayNow(`${m.going} ${lostWords(e)}, for at most ${span(waitS)}. Ctrl-C stops waiting, not the run.`);
      };
      let got: { session: Session; first: RunData; spent_ms: number };
      try {
        got = await byEnd(
          end,
          async (signal) => {
            const stop = signal ?? io.signal;
            // The outer deadline already covers sign-in unless the caller asked for less.
            const session = budget === end ? await current() : await byEnd(budget, () => current(), again, stop, mono);
            // A wait's first read is read again within the wait's time when RightNow is not reached or asks to wait, as
            // its later reads are: never an end at once, and never past the wait's time (waitEnd, which is the budget
            // when --timeout is given). It counts on the wait's forward-only clock. Over MCP it gives up a second
            // before the call's end, so a read RightNow keeps refusing ends with its own code (rate_limited and its
            // retry_after_s), never as a call RightNow did not answer.
            const by = Math.min(waitEnd, end === null ? Infinity : end - 1_000);
            if (waits) {
              const read = await firstRead({ session, id, until: by, again, onLost, opening: open, ...(stop ? { signal: stop } : {}) });
              return { session, ...read, first: await withLastStart(session, read.first, null, stop, Math.min(LOOK_MS, by - mono())) };
            }
            const first = statusOnly ? await readRun(session, id, { signal: stop })
              : await readForAction(session, id, { signal: stop, detail: true });
            if (statusOnly && observedSettings(id)) runSettings(first, observedSettings(id));
            return { session, first, spent_ms: 0 };
          },
          again,
          io.signal,
          mono,
        );
      } catch (e) {
        if (isRunMismatch(e)) throw e;
        if (waits && end === null && io.signal?.aborted) return stoppedEarly(id, again, until !== undefined);
        throw e;
      }
      const { session, first } = got;
      known = true;
      resumed();
      const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
      if (statusOnly) {
        // Only a failed summary can need detail to distinguish a stop or cancellation.
        return reviewStatus(brokeOff(first) ? await withDetail(session, first, io.signal) : first, width);
      }
      if (waits && (reviewResultOnly(first) || nothingToWait(first))) return runResultOf(first, runText(first, io.servesKits !== false, session.fixed, width), true, false, session.fixed, until !== undefined);
      if (!waits) {
        await checkOwnStarts(session, first, io.signal);
        // The one-shot read has checked detail before opening the browser.
        openPage(first, session);
        const here = io.servesKits !== false;
        // A plain read can identify a known ending without understanding a new step.
        const result: Result = unreadRun(first) && !noKitEnd(first)
          ? {
            command: "run",
            // A status read succeeded. Preserve any separate refusal and never overwrite a saved name.
            ...(reviewResultOnly(first) || p.flags.has("save-resume") ? { exit: "refused" as const } : {}),
            data: { ...reportedRun(first), review_required: true },
            text: [runBlock(first, true, here, session.fixed), fitHint(UNREAD_TEXT, width ?? 80),
              "For update instructions, run", "rightnow version --human"].join("\n"),
          }
          : runResultOf(first, runText(first, here, session.fixed, width), here, checkedFollow(first, p), session.fixed);
        return saveConfirmedRun(p, session, id, result, io);
      }
      openPage(first, session);
      const left = budget === null ? Infinity : Math.max(0, (budget - mono()) / 1000);
      // A first read that had to be read again took its time out of the wait's (with a budget, left already holds it).
      const capS = Math.min(Math.max(0, waitS - got.spent_ms / 1000), left);
      // In a terminal the wait is never silent: the run's page, what it waits for and for how long at most, where the
      // run stands now, and the person's step when it waits on one, on stderr, with one live line under them that
      // moves while it waits (the stage under way, when a wait for the end reads it). Nothing of it in a pipe, under
      // --json or over MCP.
      const m = marks();
      const status = liveLine(io);
      const say = sayTo(io, m, status);
      // The run's page once: a first read that had to wait already named it, unless the run read names its workspace's.
      if (!lostSaid || scopedRead() || first.run_url !== runPage(id)) say(`View the run at ${first.run_url}`);
      if (!settled(first) && !(until && endedStep(first))) say(`${m.going} Waiting ${until ? "until it is done" : "for it to move"} (at most ${span(Math.round(capS))}). Ctrl-C stops waiting, not the run.`);
      // Leave an ambiguous ending to the same bounded final detail read as the result.
      // A resumed wait may sit on a kit decision until its timeout. Put the
      // result before that decision, even if the person interrupts the wait.
      let report: string | undefined;
      if (!deferFinalLine(first) && !pendingKitDetail(first) && live(io)) {
        report = offerReport(first, io, session);
        say(watchLine(first, m, true, report, terminalWidth(io.tty?.errColumns)));
      }
      const tellOwn = tellsOwn(say, terminalWidth(io.tty?.errColumns));
      tellOwn(first);
      // A step only the person takes that the run already waits on is said once, now, to an agent too: a wait started
      // again on it (a new session) never sits silent until its time is up. The wait then goes on without saying it again.
      if (unpaid(first)) event(io, { event: "run_waits_on_person", action: "pay", link: ownerPage(first), ...beforeFunding(first) });
      const stages = until !== undefined && status.on ? stageList(m) : null;
      // An MCP server can outlive the current sign-in. Resume only within the same known workspace.
      const workspaceId = readWorkspaceId() ?? checkedWorkspaceId(session.creds.workspace.id);
      const feedKey = workspaceId ? `${session.base} ${workspaceId} ${id}` : null;
      let last = first;
      const attempts = trackAttempts();
      let stageSaid: string | undefined, stepSaid: string | undefined, workSaid: WorkStep | null = null;
      // Each stage once, in RightNow's closed words. No text of the run's. Our agent's two steps are told each time the
      // work goes from one to the other: the same words twice in a row are one.
      // Nothing here says that the run is done: an attempt that broke on our side ends with the same stage, and the
      // wait's own answer says how the run ended.
      let whole = true;
      // Only an agent's wait for the end speaks in between. A person's terminal goes on in one piece, and a wait for one move ends with that move.
      const news = until !== undefined && !quietScript && (io.json || io.entry === "mcp") ? newsSince(newsBefore, first.state, cursor, realClock.now) : null;
      // Of its versions, only what comes after the last one told. A wait that follows another one without a number has heard none, and a new one has seen what its first read shows.
      const heard = news ? heardBefore ?? (toldBefore !== undefined || cursorBefore !== undefined ? 0 : first.agent_events?.at(-1)?.n ?? 0) : undefined;
      // A machine of theirs that works as this wait begins was told of before, or is no news to whoever typed the wait now.
      if (toldBefore === undefined && standsAt(first, false) === "gpu_started") news?.started();
      if (lastStart(first)) news?.stage("last_start", true);
      const newStage = (rows: readonly RunEvent[], page?: Attempt): void => {
        const attempt = page && attempts(page);
        if (attempt === "previous") return;
        if (attempt === "restart") {
          stageSaid = stepSaid = undefined;
          event(io, { event: "run_restarted", attempt: page?.attempt ?? 0 });
        }
        time.events(rows, page);
        const at = rows.findLast(row => row.stage !== "done" && stagePhrase(row.stage) !== null)?.stage;
        const work = at === "kernel_work" ? rows.map(workStep).findLast(step => step !== null) ?? null : null;
        if (at === undefined || (at === stageSaid && (work === null || work === workSaid))) return;
        stageSaid = at;
        workSaid = work;
        // A step told with its usual time names its stage already, so nobody hears of it twice.
        if (stepSaid !== undefined && (at === stepSaid || at === "preparing")) return;
        event(io, { event: "run_stage", stage: at, ...(work && { step: work }), say: work ? workSays(work) : stagePhrase(at) });
      };
      let movedAt = mono();
      const figures = workFigures({ session, on: status.on && personsScreen(), now: mono, columns: () => io.tty?.errColumns || 80 });
      figures.said(first.agent_events);
      const time = usualTime({ session, first, signal: io.signal, now: Date.now, figures, tell: t => {
        const said = stepEvent(t);
        stepSaid = said.stage;
        event(io, said);
      } });
      status.set((frame) => waitingText(frame, last, mono() - movedAt, m, stages?.live(frame, Date.now()) ?? null,
        failures ? 0 : undefined, time.live(), figures.behind));
      let w: Waited;
      const resume = until !== undefined && stages === null ? waitCursor(feedKey) : null;
      // A renewed sign-in can fail before the first new page confirms another cursor.
      if (resume && readWorkspaceId()) rememberPosition(resume.feed.cursor);
      whole = !resume?.feed.cursor;
      // Only a terminal that shows a wait's own lines says at its start what the run needs there. Whoever reads the answer alone hears it by the answer, at once.
      const byAnswer = until !== undefined && !live(io);
      const toldNow = (w: Waited): Told | typeof NEED_TOLD | undefined => {
        const d = w.data;
        if (byAnswer && (w.heard || w.needs && outcomeOf(w) === "machine")) return NEED_TOLD;
        return news && !unpaid(d) && ["waiting", "measuring", "provisional"].includes(d.state) ? news.upTo(w.news ?? "press") : newsBefore;
      };
      const interruptedWait = (w: Waited) => {
        const told = toldNow({ ...w, needs: undefined, news: undefined });
        return stoppedWait(w, until !== undefined, timeout, told, heard, news?.cursor(undefined, false, told === NEED_TOLD, w.silent));
      };
      try {
        w = await waitForRun({
          session,
          id,
          first,
          capS,
          signal: io.signal,
          until: until ? "settled" : "move",
          ...(shownQuestion !== undefined && { shown: shownQuestion }),
          ...(byAnswer && { needHeard: toldBefore === NEED_TOLD ? ownNeeds(first, Infinity, true) : null }),
          ...(until !== undefined && (first.runs_on === "theirs" || first.own_run) && { runEveryMs: OWN_RUN_MS }),
          ...(news && {
            silent: cursor.silent,
            news: (d: RunData) => news.of(standsAt(d, news.gpu())),
            awaitsGpu: news.awaitsGpu,
            gpuSeen: news.gpu,
            onPage: (page: Pace) => {
              news.events(page.events, whole, page.more);
              whole &&= page.more;
            },
          }),
          stopOnConflict: true,
          checkFirstEnd: io.entry === "mcp" && !!readWorkspaceId(),
          onRead: (d) => {
            if (lastStart(d)) news?.stage("last_start");
            if (progressKey(d) !== progressKey(last)) {
              movedAt = mono();
              progress?.({ event: "run_move" });
            }
            if (backInLine(last, d)) {
              news?.stage(null);
              stages?.reset();
              figures.forget();
              stageSaid = stepSaid = undefined;
              if (status.on) sayBackInLine(say, m);
              if (tells) event(io, { event: "run_in_line_again", say: BACK_IN_LINE });
            }
            last = d;
            tellOwn(d);
            time.read(d);
          },
          ...(progress || status.on || tells ? {
            onLost: interrupted,
            onBack: () => {
              if (failures) movedAt = mono();
              resumed();
              time.look();
            },
          } : {}),
          ...(progress ? {
            onEvents: (rows: RunEvent[], page: Attempt) => {
              if (rows.length) progress({ event: "run_events", count: rows.length });
              newStage(rows, page);
            },
          } : {}),
          // An agent that waits in the background hears each stage once.
          ...(tells && !stages ? { onEvents: newStage } : {}),
          // A person's terminal reads the events at once, so the live line names the stage under way from the start.
          ...(stages ? {
            onEvents: (rows: RunEvent[], page: Attempt) => {
              if (stages.add(rows, page)) movedAt = mono(), figures.told();
              time.events(rows, page);
            },
            firstSleepMs: 0,
            // A wait of an agent has its own word for each page (news), and no line that moves.
            ...(!news && { inPlace: figures.inPlace, onPage: (page: Pace) => figures.said(page.agent_events) }),
          } : {}),
          ...(resume ? { feed: resume.feed } : {}),
        });
      } catch (e) {
        // This wait already read the run. A later outage needs the same wait, without a fresh diagnosis of this machine.
        if (io.entry === "mcp" && e instanceof CliError && e.code === "network" && !blocksRetry(e) && !io.signal?.aborted) {
          const retry = news ? waitAgain(id, true, timeout, shownQuestion, toldBefore, heard, news.cursor(undefined, false, toldBefore === NEED_TOLD, cursor.silent)) : again;
          throw new CliError("network", "RightNow does not answer at the moment.", "network",
            "The run goes on. Repeat the wait in next.", { next: [retry] });
        }
        throw e;
      } finally {
        status.stop();
        time.stop();
        resume?.finish();
      }
      time.read(w.data);
      // Stopped with Ctrl-C. Preserve the wait and never report that it timed out.
      if (end === null && io.signal?.aborted) return interruptedWait(w);
      // A run that ended is read once more in full: its best fit, fit table and kits (the detail) go with the news.
      const ended = w.settled || endedStep(w.data) || w.data.state === "no_gain" || brokeOff(w.data);
      // Within what a --timeout leaves: once it is spent, the run read the wait ended on is the answer.
      const detailed = async (): Promise<Waited> => {
        // MCP needs one bounded read to distinguish a failed summary from a stop.
        // Never retry optional detail or spend beyond the caller's original wait.
        if (end !== null) {
          const ambiguous = w.data.state === "failed" && endedKind(w.data) === null;
          const stock = (w.data.state === "no_gain" || brokeOff(w.data)) && reportedResult(w.data)?.best;
          // The detail carries a no-gain baseline or the target for a confirmed result.
          // An offer has already had its mandatory read. Other final measurements
          // get at most one optional read inside the original wait.
          const remaining = Math.min(waitEnd, end) - mono();
          // A settled order can explain no gain even without an attempt.
          // A bare legacy status or conflicting end does not justify a probe.
          const noGain = runAccess.get(w.data)?.noGainOrder;
          const attempt = w.data.result?.end;
          const missingStock = w.data.state === "no_gain" && !stock && !kitOnHold(w.data) && noGain !== false &&
            (attempt === "no_kernel_gain" || attempt === "failed_ours" || (noGain && attempt == null));
          const gain = atResult(w.data) && (w.data.result?.end === "gain_confirmed" || w.data.result?.best?.confirmed);
          // A finished check describes an earlier verification. Read current
          // access within the same deadline even in a short agent wait.
          const needsResult = atResult(w.data) && (w.data.one_job?.target || deliveryLocked(w.data) ||
            previouslyVerified(w.data) || (gain && w.data.step?.code === "sale_not_open"));
          const measured = !w.data.under_review && (needsResult || (remaining > 1_000 && (missingStock || gain)));
          if ((!ambiguous && !stock && !measured) || io.signal?.aborted) return w;
          const ms = Math.min(1_000, remaining);
          if (ms <= 0) return w;
          const data = await within(signal => withDetail(session, w.data, signal, { timeoutMs: ms, retry: false }), ms, io.signal);
          return data === LATE ? w : { ...w, data };
        }
        if (budget === null) return { ...w, data: await withDetail(session, w.data, io.signal) };
        const rest = budget - mono();
        const d = rest > 0 ? await within((signal) => withDetail(session, w.data,
          io.signal ? AbortSignal.any([io.signal, signal]) : signal), rest) : LATE;
        return d === LATE ? w : { ...w, data: d };
      };
      // The run's page stays on stdout unless the same terminal already shows it, so stdout sent to a file keeps it.
      // A wait that ran out on a finished comparison read only its summary last. The run did not move since the first read,
      // so that read's checked comparison is still the run's own. It is never replaced by a claim that it is incomplete.
      const same = !ended && !w.changed && atResult(w.data) && runAccess.get(first)?.detailed && !runAccess.get(w.data)?.detailed &&
        progressKey(first) === progressKey(w.data);
      const read = ended ? await detailed() : same ? { ...w, data: first } : w;
      if (ended) await checkOwnStarts(session, read.data, io.signal, (budget ?? waitEnd) - mono());
      const atWork = ownLimit && !ended && !io.signal?.aborted && outcomeOf(read) === "timeout" ? await atWorkSay(session, read.data, io.signal) : undefined;
      const said = heard !== undefined && (read.news || atWork !== undefined) ? saidSince(read.data.agent_events, heard) : [];
      const final: Waited = { ...read, ...(atWork !== undefined && { atWork }), ...(said.length > 0 && { said }) };
      if (end === null && io.signal?.aborted) return interruptedWait(w);
      if (pendingKitDetail(first)) say(watchLine(final.data, m, true));
      const told = toldNow(w), saidTo = said.at(-1)?.n ?? heard;
      return waitedResult(final, until !== undefined, { viewed: saidHere(io), report: saidHere(io) ? report : undefined, timeout, here: io.servesKits !== false, fixed: session.fixed, told, cursor: news?.cursor(w.news, w.news !== undefined || atWork !== undefined, told === NEED_TOLD, w.silent), saidTo, newsWell });
    })),
  },
  kitPullCommand(),
];

// login --workspace: once signed in, the sign-in must be in that workspace, read back from RightNow (the pin). A pair
// this call's sign-in got is checked before it is saved (pinAdmit, in the keeper too); the sign-in saved before, or
// one another call saved, is checked here, right after. Only a pair this call issued (store.tracking) is ever ended
// here, and only while it is still the one saved: a sign-in another call saved meanwhile is reported, never ended.
{
  const login = REMOTE_COMMANDS.find((c) => c.words.length === 1 && c.words[0] === "login")!;
  const inner = login.run.bind(login);
  login.run = async (p, io) => {
    const pin = pinOf(p);
    const { value: r, issued } = await store.tracking(() => inner(p, io));
    const d = r.data as { state?: unknown; already?: unknown } | null;
    if (pin === null || d?.state !== "signed_in") return r;
    const session = await current();
    // The sign-in saved here now is the pair this call issued, not one that was here before or one saved since.
    const ours = d.already !== true && issued.some((c) => c.api === session.creds.api && c.refresh_token === session.creds.refresh_token);
    // The very token saved here was let in for this pin a moment ago (pinAdmit). A selected profile is always asked for.
    if (ours && !activeProfile() && letIn?.token === session.creds.access_token && letIn.pin === pin) return r;
    try {
      await checkPin(session, pin, activeProfile()?.workspaceId);
    } catch (e) {
      // A sign-in this call just made in another workspace is ended at once, on RightNow and here: commands that take
      // no pin (runs, kit pull, deploy) must never act in it. A session that was here before, or that another call saved
      // since, stays as it was. Never suggest replacing that sign-in.
      if (e instanceof CliError && e.code === "other_workspace" && ours) await endIssued(session);
      throw e;
    }
    return r;
  };
}

/**
 * Ends the sign-in a login call issued (`session`, read right after it): requested on RightNow, and
 * deleted here whatever it answers, only while the sign-in saved here is still that pair, under the settle lock, so a
 * sign-in another call saves meanwhile is never revoked or deleted. A sign-in still waiting in a browser or on a code
 * is not this call's, and stays. True once it is ended here.
 */
async function endIssued(session: Session): Promise<boolean> {
  if (session.fixed) return false;
  let unlock: () => void;
  try {
    unlock = await store.lockSettle(session.env, { strict: true });
  } catch {
    return false;
  }
  try {
    const now = await store.read(session.env).catch(() => null);
    if (now === null || now.api !== session.base || now.refresh_token !== session.creds.refresh_token ||
        now.access_token !== session.creds.access_token || now.workspace.id !== session.creds.workspace.id) return false;
    await endOnServer(session.env, now);
    await store.clearCredentials(session.env);
    return true;
  } finally {
    unlock();
  }
}

/**
 * `rightnow kit pull`. The CLI's own takes no deps: the pinned keys and the signed-in session. Tests make the same
 * command with their own key and session, as they pass them to pullKit (there is no setting that adds a key).
 */
export function kitPullCommand(d: { keys?: Readonly<Record<string, string>>; session?: () => Promise<Session>; existingOnly?: boolean } = {}): Command {
  return {
    words: ["kit", "pull"],
    summary: "Download and unpack a run's kit in its kit home. Check its signature and every file. Installs nothing. One checked copy can be reused. With data.local_only true, access and updates were not checked. Error codes stay local unless you add --post.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id, or its first 8 characters." },
      { name: "dir", type: "string", description: "Download into this folder (default: the current folder). Use data.kit_dir for this exact kit and data.home for updates when available." },
      { name: "gpu", type: "string", description: "The GPU type whose kit to pull, one kit per GPU type (default: the run's best fit)." },
      EXPECT_KIT_PARAM,
      { name: "refresh", type: "boolean", description: "Ask RightNow for the current kit even with a checked local copy. Workspace checks and keys for servers always ask. Kit downloads cannot use a local profile." },
      { name: "post", type: "boolean", description: "Send RightNow the error code for a refused kit. Incompatible with --no-send, --workspace and --workspace-id." },
      { name: "no-send", type: "boolean", description: "The default: an error code stays here. The kit can still download." },
      ...DOWNLOAD_WORKSPACE_PARAMS,
      SHARED_PARAM,
    ],
    booleans: ["post", "no-send", "refresh", SHARED_PARAM.name],
    readOnly: false,
    run: downloadCommand(async (p, io) => {
      only(p, ["dir", "gpu", "expect-kit", "refresh", "post", "no-send", "workspace", "workspace-id", SHARED_PARAM.name]);
      const typed = runId(p, 2, true);
      const post = bool(p, "post");
      if (post && bool(p, "no-send")) throw usage("--no-send and --post do not go together.", "Leave both out to keep an error code here. Use --post only with the person's yes to sending it.");
      const gpu = str(p, "gpu")?.toLowerCase();
      if (gpu !== undefined && !GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
      // Windows drops a dot or a space at the end of a folder's name, so the folder made would not be the one named,
      // and its access list could not be set: refused before anything is asked. A name that no folder can have is too:
      // RightNow would have counted a download that never lands.
      const dir = str(p, "dir") ?? ".";
      if (dir.trim() === "") throw usage("--dir is empty.", "Give the folder that keeps this run's kits, or leave --dir out for the current folder.");
      const last = dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
      if (process.platform === "win32" && last !== "." && last !== ".." && /[. ]$/.test(last)) {
        throw usage("--dir ends in a dot or a space, which Windows drops from a folder's name.", "Give the folder without the dot or the space at its end.");
      }
      if (process.platform === "win32" && WINDOWS_NEVER.test(dir.replace(/^[\\/]{2}[?.][\\/]/, "").replace(/^[A-Za-z]:/, ""))) {
        throw usage("--dir holds a character that Windows allows in no folder's name.", "Use a folder without any of these: < > : \" | ? *");
      }
      const refresh = bool(p, "refresh");
      const expectKit = str(p, "expect-kit");
      checkExpectedKit(expectKit);
      const id = await wholeRunId(typed, io, true);
      const session = await d.session?.();
      // A cancelled MCP call stops the download (the next pull resumes it), and its progress reaches the agent.
      try {
        return await pullCommand({ id, dir, io, session, expectKit, keys: d.keys, existingOnly: d.existingOnly, refresh, post, shared: bool(p, SHARED_PARAM.name), ...(gpu !== undefined ? { gpu } : {}) });
      } catch (e) {
        // A server's key may not read a run, so the run is named only for a sign-in that can.
        const by = personsScreen() ? session ?? await current().catch(() => undefined) : undefined;
        const said = pullInOwnFolder(e, id, p.flags, io);
        throw by === undefined || isKitKey(by) ? said : noKitYet(said, id);
      }
    }, 2),
  };
}
