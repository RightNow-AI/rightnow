/**
 * A small engine of our own on 127.0.0.1 that thinks for no time at all: what a load reaches against it is what this
 * CLI itself can ask and read. It runs in a thread of its own, so it takes no time from the asker, and it takes its next
 * step (one part for every open request, as an engine decodes) as soon as the asker has read the last one. So each part
 * arrives alone, as an engine's do, and never several in one read. It keeps nothing of a request but how long an answer
 * it asks for, and it is gone when `stop` returns.
 */
const ENGINE = `
let seen, sent = 0, going = false;
const open = new Set(), turn = () => new Promise(r => setImmediate(r));
const PART = 'data: {"choices":[{"text":" word"}]}\\n\\n';
async function steps() {
  if (going) return;
  going = true;
  while (open.size) {
    for (const s of open) try {
      if (s.left-- > 0) { s.to.write(PART); s.to.flush(); sent++; continue; }
      s.to.write('data: {"choices":[],"usage":{"completion_tokens":' + s.of + '}}\\n\\ndata: [DONE]\\n\\n');
      s.end();
    } catch { s.end(); }
    // A request that was given up reads nothing more, so a step is waited for only so long.
    for (const until = performance.now() + 20; ;) { await turn(); if (Atomics.load(seen, 0) >= sent || performance.now() > until) break; }
    sent = Atomics.load(seen, 0);
  }
  going = false;
}
let bytes;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(req) {
  if (bytes !== undefined) {
    if (req.body) for await (const _ of req.body) {}
    let left = bytes;
    return new Response(new ReadableStream({ pull(to) {
      if (!left) return to.close();
      const size = Math.min(left, 65536);
      to.enqueue(new Uint8Array(size));
      left -= size;
    } }));
  }
  const { max_tokens: of } = await req.json();
  return new Response(new ReadableStream({ type: "direct", pull(to) {
    return new Promise(done => {
      const s = { to, of, left: of, end() { if (open.delete(s)) { try { to.close(); } catch {} done(); } } };
      req.signal.addEventListener("abort", s.end);
      open.add(s);
      void steps();
    });
  } }), { headers: { "content-type": "text/event-stream" } });
} });
onmessage = e => { seen = e.data.seen; bytes = e.data.bytes; postMessage(server.port); };
`;

export interface Echo {
  base: string;
  /** The asker calls it for each part it read. */
  read(): void;
  stop(): void;
}

/** Null where this machine gives no thread or no port: the asker's limit is then unknown, and nothing else changes. */
export async function startEcho(bytes?: number): Promise<Echo | null> {
  const url = URL.createObjectURL(new Blob([ENGINE], { type: "application/javascript" }));
  let thread: Worker | undefined;
  try {
    const seen = new Int32Array(new SharedArrayBuffer(4)), own = thread = new Worker(url);
    const port = await new Promise<number>((done, fail) => {
      const late = setTimeout(() => fail(new Error("late")), 5_000);
      own.onmessage = (e: MessageEvent<number>) => { clearTimeout(late); done(e.data); };
      own.onerror = () => { clearTimeout(late); fail(new Error("no echo")); };
      own.postMessage({ seen, bytes });
    });
    return { base: `http://127.0.0.1:${port}`, read: () => void Atomics.add(seen, 0, 1), stop: () => own.terminate() };
  } catch {
    thread?.terminate();
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
