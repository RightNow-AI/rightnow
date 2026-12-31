import { emit, ownLine, runnable, type Io, type Next, type Result } from "./core/output.ts";
import { ID } from "./kit/manifest.ts";

/**
 * After a run that a person followed to its end: its kit, in the same window. The result stands on the screen before anything
 * is asked, so a window that closes now loses nothing. Then three steps, each by a yes of its own: the download, the look that
 * holds the GPU (kit/deploy.ts asks for it), and the start of a server. None of them sends anything.
 */

/** Every sentence of it, besides those of the commands that it runs. */
export const KIT_SAYS = {
  goes: (deploy: boolean): string => deploy ? "  Download and check your kit here. No report is sent." : "  Download your kit here. Nothing starts and no report is sent.",
  get: "Get it now? [y/N] ",
  later: "Nothing was downloaded. The line above gets the kit at any time.",
  serve: "Start its server in this window now? It runs until Ctrl-C. [y/N] ",
  notStarted: "Nothing was started. The line above starts it at any time.",
  ctrlC: "Ctrl-C stops it",
  stopped: "Stopped. The run is over and the kit stays yours. This goes on with it:",
} as const;

/** The command and its tool arguments must agree before offering a download here or on the GPU machine. */
export function sameDownload(n: Next, id: string, kit: string): boolean {
  const { argv, tool } = n, at = argv.indexOf("--expect-kit");
  if (!ID.test(id) || kit === "KIT_ID" || !ID.test(kit) || !runnable(n) || n.arguments.id !== id || n.arguments["expect-kit"] !== kit ||
      at < 0 || argv[at + 1] !== kit || at !== argv.lastIndexOf("--expect-kit") ||
      argv.some(w => /^--(?:post|start|stop|yes|resume-kit)(?:$|=)|^--expect-kit=/.test(w))) return false;
  return tool === "rightnow_deploy" && argv[1] === "deploy" && argv[2] === id ||
    tool === "rightnow_kit_pull" && argv[1] === "kit" && argv[2] === "pull" && argv[3] === id;
}

/** Only a local download of this run's ready kit. */
function download(r: Result): { id: string; step: Next } | undefined {
  const x = r.data as { id?: string; kit?: { kit_id?: string }; kit_state?: string; review_required?: boolean; under_review?: boolean; question?: unknown } | null;
  const id = x?.id, kit = x?.kit?.kit_id;
  if ((r.exit !== undefined && r.exit !== "ok") || r.human || x?.kit_state !== "ready" || x.review_required || x.under_review || x.question ||
      typeof id !== "string" || typeof kit !== "string") return;
  const step = r.next?.find(n => !n.run_on && sameDownload(n, id, kit));
  if (step) return { id, step };
}

export function kitStep(r: Result): string | null {
  return download(r)?.id ?? null;
}

type Ask = (question: string, signal?: AbortSignal) => Promise<boolean | null>;
/**
 * `shown`: the result as the person reads it. `sure`: only y or yes, for what writes to the disk or takes the GPU. `free`: the
 * keys are the server's own from there on.
 */
export async function kitAfter(r: Result, shown: Result, o: { io: Io; say(line: string): void; /** Where Enter is a yes too. No step of a kit is such a question, so nothing here asks with it. */ ask?: Ask; sure: Ask; free(): void; /** Whether this computer has the GPU that the kit is for. */ fits(): Promise<boolean>; run(argv: readonly string[], io: Io): Promise<Result> }): Promise<Result> {
  const { io } = o, offer = download(r);
  if (!offer || io.signal?.aborted || !await o.fits() || io.signal?.aborted) return shown;
  const { id, step } = offer, argv = line(step), command = ownLine(...argv);
  const none = (text: string): Result => ({ command: "optimize", data: { run_id: id }, text });
  emit(io, shown);
  io.err("");
  o.say(`${KIT_SAYS.goes(step.tool === "rightnow_deploy")}\n  ${command}`);
  if (!await o.sure(KIT_SAYS.get, io.signal) || io.signal?.aborted) return none(KIT_SAYS.later);
  // Its check starts programs of the kit here: they are ended in their own way, and no press exits under them.
  io.holds = KIT_SAYS.ctrlC;
  try {
    const got = await o.run(argv, io);
    if (step.tool !== "rightnow_deploy" || got.starts === undefined || (got.exit !== undefined && got.exit !== "ok") || io.signal?.aborted) return got;
    emit(io, got);
    if (!await o.sure(KIT_SAYS.serve, io.signal)) return none(KIT_SAYS.notStarted);
    o.free();
    return await o.run(line(got.starts), io);
  } catch (e) {
    // Their own press is no fault of the kit, and it takes nothing of the run back.
    if (io.signal?.aborted) return { ...none(`${KIT_SAYS.stopped}\n\n  ${command}`), exit: "stopped" };
    throw e;
  } finally { io.holds = undefined; }
}
/** A step of ours as this program runs it: without its own name and without the form that only an agent reads. */
const line = (n: Next): string[] => n.argv.slice(1, n.argv.at(-1) === "--json" ? -1 : undefined);
