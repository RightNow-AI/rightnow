import { emit, ownLine, type Io, type Next, type Result } from "./core/output.ts";

/**
 * After a run that a person followed to its end: its kit, in the same window. The result stands on the screen before anything
 * is asked, so a window that closes now loses nothing. Then three steps, each by a yes of its own: the download, the look that
 * holds the GPU (kit/deploy.ts asks for it), and the start of a server. None of them sends anything.
 */

/** Every sentence of it, besides those of the commands that it runs. */
export const KIT_SAYS = {
  goes: (id: string): string => `  Your kit can go into ~/rightnow/${id} now.\n  It is checked here, and nothing is sent.`,
  get: "Get it now? [y/N] ",
  later: "Nothing was downloaded. The line above gets the kit at any time.",
  serve: "Start its server in this window now? It runs until Ctrl-C. [y/N] ",
  notStarted: "Nothing was started. The line above starts it at any time.",
  ctrlC: "Ctrl-C stops it",
  stopped: "Stopped. The run is over and the kit stays yours. This goes on with it:",
} as const;

/** The step that gets the kit of a run which ended well, where its answer names one for this very computer. Null: nothing to offer. */
export function kitStep(r: Result): string | null {
  const x = r.data as { kit_state?: string; review_required?: boolean; under_review?: boolean; question?: unknown } | null, first = r.next?.[0], id = first?.arguments.id;
  return first?.tool === "rightnow_kit_pull" && typeof id === "string" && (r.exit === undefined || r.exit === "ok") && x?.kit_state === "ready" && !x.review_required && !x.under_review && !x.question ? id : null;
}

type Ask = (question: string, signal?: AbortSignal) => Promise<boolean | null>;
/**
 * `shown`: the result as the person reads it. `sure`: only y or yes, for what writes to the disk or takes the GPU. `free`: the
 * keys are the server's own from there on.
 */
export async function kitAfter(r: Result, shown: Result, o: { io: Io; say(line: string): void; /** Where Enter is a yes too. No step of a kit is such a question, so nothing here asks with it. */ ask?: Ask; sure: Ask; free(): void; /** Whether this computer has the GPU that the kit is for. */ fits(): Promise<boolean>; run(argv: readonly string[], io: Io): Promise<Result> }): Promise<Result> {
  const { io } = o, id = kitStep(r);
  if (id === null || io.signal?.aborted || !await o.fits()) return shown;
  const none = (text: string): Result => ({ command: "optimize", data: { run_id: id }, text });
  emit(io, shown);
  io.err("");
  o.say(KIT_SAYS.goes(id));
  if (!await o.sure(KIT_SAYS.get, io.signal)) return none(KIT_SAYS.later);
  // Its check starts programs of the kit here: they are ended in their own way, and no press exits under them.
  io.holds = KIT_SAYS.ctrlC;
  try {
    const got = await o.run(["deploy", id], io);
    if (got.starts === undefined || (got.exit !== undefined && got.exit !== "ok") || io.signal?.aborted) return got;
    emit(io, got);
    if (!await o.sure(KIT_SAYS.serve, io.signal)) return none(KIT_SAYS.notStarted);
    o.free();
    return await o.run(line(got.starts), io);
  } catch (e) {
    // Their own press is no fault of the kit, and it takes nothing of the run back.
    if (io.signal?.aborted) return { ...none(`${KIT_SAYS.stopped}\n\n  ${ownLine("deploy", id)}`), exit: "stopped" };
    throw e;
  } finally { io.holds = undefined; }
}
/** A step of ours as this program runs it: without its own name and without the form that only an agent reads. */
const line = (n: Next): string[] => n.argv.slice(1).filter(w => w !== "--json");
