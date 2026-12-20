/**
 * Incremental SSE framing for a JSON completion stream. A reader retains at most one event
 * between reads. The recorder may still forward every byte after counting becomes impossible.
 */
type State = "more" | "done" | "cut" | "content_filter";

export function completionEvents(visit: (value: unknown, received: number) => boolean | "content_filter") {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let state: State = "more";
  let size = 0;
  let pending = "";
  let skipLF = false;
  let data = "";

  function dispatch(received: number): State {
    const payload = data.trim();
    data = "";
    if (payload === "[DONE]") return "done";
    const result = visit(JSON.parse(payload), received);
    if (result === "content_filter") return result;
    return result ? "more" : "cut";
  }

  function push(bytes: Uint8Array): State {
    if (state !== "more") return state;
    // Parsing time between events in one delivery is not an observed token interval.
    const received = performance.now();
    try {
      let begin = 0;
      for (let i = 0; i < bytes.length; ++i) {
        const b = bytes[i]!;
        if (skipLF) {
          skipLF = false;
          if (b === 10) { begin = i + 1; continue; }
        }
        if (++size > 256 * 1024) return state = "cut";
        if (b !== 10 && b !== 13) continue;
        skipLF = b === 13;
        const line = pending + decoder.decode(bytes.subarray(begin, i + 1), { stream: true }).slice(0, -1);
        pending = "";
        begin = i + 1;
        if (line === "") {
          size = 0;
          if (data) state = dispatch(received);
          if (state !== "more") return state;
        } else if (line.startsWith("data:") || line === "data") {
          data += line.slice(5) + "\n";
        } else if (line.startsWith("event:") && line.slice(6).trim() === "error") {
          return state = "cut";
        }
      }
      if (begin < bytes.length) pending += decoder.decode(bytes.subarray(begin), { stream: true });
    } catch {
      state = "cut";
    }
    return state;
  }

  /** Clean EOF is separate from an explicit [DONE]. The caller decides what constitutes completion. */
  function end(): "eof" | Exclude<State, "more"> {
    if (state !== "more") return state;
    try { decoder.decode(); } catch { return "cut"; }
    return pending || data ? "cut" : "eof";
  }
  return { push, end };
}
