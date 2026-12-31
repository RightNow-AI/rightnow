import { bool, type Parsed } from "./args.ts";
import { event, lastTold, openWith, type Io } from "./output.ts";

/** An agent's wait is never silent for longer. Some agents end a command after five minutes without a word. */
export const AGENT_SAYS_MS = 240_000;
/** How long `run --wait` waits for one move under --json, where nobody typed another time. */
export const ONE_MOVE_S = 90;
/** The commands that wait for hours, each with the flags that make it one. */
const WAITS: Readonly<Record<string, readonly string[]>> = { run: ["wait", "watch"], optimize: ["wait"] };

/**
 * Run a command. Where it is the wait of an agent in a shell, stderr says at once that it waits, before any other event of
 * it, and again whenever AGENT_SAYS_MS passed without one. A refusal of the line itself comes before the first word, and what the
 * wait ends with is untouched: this adds lines on the way and nothing else. A person has a line that moves, and a tool call
 * its own notes.
 */
export async function saysWhileWaiting<T>(name: string, p: Parsed, io: Io, work: () => Promise<T>, everyMs = AGENT_SAYS_MS): Promise<T> {
  const flags = Object.hasOwn(WAITS, name) ? WAITS[name]! : [];
  if (!io.json || io.entry === "mcp" || io.onEvent || !flags.some(f => bool(p, f))) return work();
  // One move is waited for inside one command of an agent's shell. Its end comes before the first line of a longer wait would.
  const typed = Number(p.flags.get("timeout") ?? ONE_MOVE_S), most = name === "run" && bool(p, "wait") && !p.flags.has("until") && typed * 1_000 <= everyMs ? typed : null;
  const began = performance.now();
  let timer: ReturnType<typeof setTimeout>;
  const later = (ms: number, says: () => void): void => { timer = setTimeout(says, ms); timer.unref?.(); };
  const again = (): void => {
    const left = (lastTold(io) ?? began) + everyMs - performance.now();
    if (left <= 0) event(io, { event: "still_waiting", waited_s: Math.round((performance.now() - began) / 1_000), say: "Still waiting." });
    later(left <= 0 ? everyMs : left, again);
  };
  // A quick answer can come before the timer. Its event then brings this one out first.
  const opens = (): void => {
    clearTimeout(timer);
    openWith(io, undefined);
    event(io, { event: "waiting", line_every_s: Math.round(everyMs / 1_000), say: most !== null ? `This command waits up to ${most} seconds. The run goes on without it.`
      : `This command waits. It says a line at least every ${Math.round(everyMs / 60_000)} minutes.` });
    later(everyMs, again);
  };
  openWith(io, opens);
  later(0, opens);
  try { return await work(); } finally { clearTimeout(timer!); openWith(io, undefined); }
}
