import { AsyncLocalStorage } from "node:async_hooks";
import { call, type Answer, type Call } from "./client.ts";

interface Left { base: string; c: Call; answer: Promise<Answer<unknown>>; came?: number; again?: true }

/**
 * A read that leaves beside the question it used to wait for, so a command waits for RightNow once and not twice. It is the
 * same request as before, only sooner: its caller still asks in the old place and with the old rules (authed), and gets this
 * answer there, a refusal too. A read that nobody comes for is taken back without a word.
 *
 * It carries the sign-in that the question before it carries, and never renews one: that stays with its caller's rules.
 */
export class Early {
  private left: Left | undefined;
  private over = false;
  private readonly stop = new AbortController();
  private readonly again = Promise.withResolvers<null>();
  /** Where the command itself stands, so the line about a slow answer counts this read as one of the command's own. */
  private readonly here = AsyncLocalStorage.snapshot();

  /** `goodMs`: how long after it came the answer still says how things stand. */
  constructor(private readonly goodMs: number) {}

  /**
   * Called in the very turn in which the question before it goes out. Where that one has to go out again, this read could be
   * older than its answer: it is taken back, and the caller asks in the old place.
   */
  leave(base: string, c: Call): void {
    if (this.over) return;
    if (this.left) return this.drop();
    const sent: Call = { ...c, takenBack: this.stop.signal, goesAgain: () => { left.again = true; this.again.resolve(null); } };
    // One turn later, so the question that it goes beside is the first on the line.
    const left: Left = this.left = { base, c, answer: Promise.resolve().then(() => this.here(() => call<unknown>(base, sent))) };
    const came = (): void => { left.came = performance.now(); };
    left.answer.then(came, came);
  }

  /** The answer for the caller that now asks the very same thing, once. Null: it asks by itself. */
  take(base: string, c: Call): Promise<Answer<unknown> | null> | null {
    const left = this.left;
    if (!left) return null;
    // A caller that asks once only gets what the first try brought.
    const once = c.retry === false && left.c.retry !== false;
    const same = left.base === base && left.c.method === c.method && left.c.path === c.path && left.c.token === c.token &&
      left.c.signal === c.signal && left.c.timeoutMs === c.timeoutMs && (once ? !left.again : left.c.retry === c.retry);
    if (this.over || !same || (left.came !== undefined && performance.now() - left.came > this.goodMs)) {
      this.drop();
      return null;
    }
    this.over = true;
    return once ? Promise.race([left.answer, this.again.promise]).then(a => a ?? (this.drop(), null)) : left.answer;
  }

  /** Nobody comes for it any more. */
  drop(): void {
    this.over = true;
    this.stop.abort();
  }
}
