import { completionEvents } from "../core/sse.ts";
import { completionFailure } from "../core/completion.ts";

/** Token counts as the engine tells them: of the answer so far, of the prompt, and of the prompt's part that it still had from before. */
export interface Told { output: number | null; input: number | null; cached: number | null }

/**
 * Completions SSE for one choice. A finished stream establishes transport completion only.
 * Count reported tokens, never packets, characters or text events. Keep no answer after its event.
 * `onText` hears when a part with text arrived, and nothing of the text. `onUsage` hears the token counts that the engine
 * tells, at its end or with each part.
 */
export function completionReader(maxTokens: number, onText?: (received: number) => void, onUsage?: (told: Told, received: number) => void) {
  let last = 0;
  let finish = false;
  let mixedUsage = false;
  let bundledFirst = false;
  let first: number | null = null;
  let count: number | null = null;
  let previousCount = 0;
  let countDecreased = false;

  const whole = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;

  const events = completionEvents((frame, received) => {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) return false;
    const object = frame as Record<string, unknown>;
    const failure = completionFailure(object);
    if (failure) return failure === "content_filter" ? failure : false;
    const choices = object.choices === undefined && object.usage != null ? [] : object.choices;
    if (!Array.isArray(choices) || choices.length > 1) return false;
    if (choices.length) {
      const choice = choices[0];
      if (!choice || typeof choice !== "object" || Array.isArray(choice) || finish) return false;
      if (choice.index !== undefined && choice.index !== 0) return false;
      if (choice.text != null && typeof choice.text !== "string") return false;
      // A separate reasoning field may precede the text even when usage omits its breakdown.
      // Remember only its presence. An earlier count cannot cover later output.
      if ([choice.reasoning, choice.reasoning_content].some(v => v != null && v !== "")) {
        mixedUsage = true;
        count = null;
      }
      if (choice.text?.length) {
        first ??= received;
        last = received;
        onText?.(received);
        count = null; // A usage update from before the latest text is no final count.
      }
      if (choice.finish_reason != null) {
        if (!["stop", "length"].includes(choice.finish_reason)) return false;
        finish = true;
      } else if (choice.text == null) return false;
    }
    if (object.usage != null) {
      const { completion_tokens: tokens, completion_tokens_details: details } = object.usage as Record<string, unknown>;
      // A cumulative total can include work with no corresponding text delivery.
      if (details != null) {
        mixedUsage ||= typeof details !== "object" || Array.isArray(details) ||
          ["reasoning_tokens", "audio_tokens", "rejected_prediction_tokens"].some(key => {
            const value = (details as Record<string, unknown>)[key];
            return value !== undefined && value !== 0;
          });
      }
      // Counts are cumulative. A decrease makes the stream ambiguous even if a later
      // update catches up. Never infer a total by adding the individual updates.
      count = null;
      if (typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens >= 0) {
        countDecreased ||= tokens < previousCount;
        previousCount = tokens;
        if (!countDecreased && tokens > 0 && tokens <= maxTokens) count = tokens;
      }
      // Before a second visible delivery, extra tokens already counted cannot
      // be timed from the first text. Usage can arrive in a separate frame.
      if (count !== null && (first === null || (last === first && count > 1))) bundledFirst = true;
      if (onUsage) {
        const { prompt_tokens: input, prompt_tokens_details: of } = object.usage as Record<string, unknown>;
        onUsage({ output: count, input: whole(input), cached: of && typeof of === "object" ? whole((of as Record<string, unknown>).cached_tokens) : null }, received);
      }
    }
    return true;
  });

  function result() {
    const end = events.end();
    if (end !== "done" && !(end === "eof" && finish)) return null;
    if (first === null) return null;
    return { first, last, count, ...(mixedUsage || (bundledFirst && last > first) ? { mixedUsage: true } : {}) };
  }
  return { push: events.push, result };
}
