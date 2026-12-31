import { write as writeFd } from "node:fs";
import { EXIT } from "./errors.ts";

type Delivery = "written" | "closed" | "failed";

// On a POSIX pipe, keep each write's byte count visible and the event loop free for interrupts.
function writeStdout(bytes: Uint8Array): Promise<number> {
  if (process.platform === "win32") return Bun.write(Bun.stdout, bytes);
  return new Promise((resolve, reject) => {
    writeFd(1, bytes, (error, written) => error ? reject(error) : resolve(written));
  });
}

/** One complete answer or line sent to redirected stdout. */
export async function writeDocument(line: string, write = writeStdout): Promise<Delivery> {
  const data = Buffer.from(line.endsWith("\n") ? line : line + "\n");
  for (let offset = 0; offset < data.length;) {
    try {
      const written = await write(data.subarray(offset));
      if (!Number.isSafeInteger(written) || written <= 0 || written > data.length - offset) return "failed";
      offset += written;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException | null)?.code;
      if (code === "EAGAIN" || code === "EWOULDBLOCK") await Bun.sleep(5);
      else if (code !== "EINTR") return code === "EPIPE" ? "closed" : "failed";
    }
  }
  return "written";
}

/** A log read or watch can print lines before its final answer. Keep the first delivery failure. */
export function appendDocument(previous: Promise<Delivery> | undefined, line: string,
  send: (s: string) => Promise<Delivery> = writeDocument): Promise<Delivery> {
  return previous ? previous.then(status => status === "written" ? send(line) : status) : send(line);
}

/** Wait for this page before fetching the next one. A full pipe can stay full
 * indefinitely. Ctrl-C must release the CLI without queueing a second write. */
export async function writeLogPage(text: string, signal?: AbortSignal, send = writeDocument): Promise<Delivery | "stopped"> {
  if (signal?.aborted) return "stopped";
  return waitForOutput(send(text), signal);
}

export async function waitForOutput(pending: Promise<Delivery>, signal?: AbortSignal): Promise<Delivery | "stopped"> {
  if (!signal) return pending;
  if (signal.aborted) return "stopped";
  const stopped = Promise.withResolvers<"stopped">();
  const stop = () => stopped.resolve("stopped");
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([pending, stopped.promise]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** Said on stderr where an answer did not get out whole: an exit code alone names no reason. */
export const NOT_WRITTEN = "The answer could not be written whole. The disk may be full, or nothing reads it.";
const STOP_GRACE_MS = 1_000;

/** Allow a slow reader to drain a large report. A late interrupt can shorten
 * the deadline, never restart it or replace the document already in flight. */
export async function afterDocument(code: number, pending: Promise<Delivery>,
  limitMs = code === EXIT.stopped ? STOP_GRACE_MS : 30_000, interrupt?: AbortSignal, keepDelivered = false, say: (line: string) => void = line => void process.stderr.write(`${line}\n`)): Promise<number> {
  const timeout = Promise.withResolvers<Delivery>();
  const expire = () => timeout.resolve("failed");
  const timer = setTimeout(expire, limitMs);
  let grace: ReturnType<typeof setTimeout> | undefined;
  const shorten = () => { if (limitMs > STOP_GRACE_MS) grace = setTimeout(expire, STOP_GRACE_MS); };
  if (interrupt?.aborted) shorten();
  else interrupt?.addEventListener("abort", shorten, { once: true });
  try {
    const status = await Promise.race([pending, timeout.promise]);
    // A delivered kit selection or verification is conclusive. An interrupted pipe
    // that never received it must not let a chained command continue.
    if (interrupt?.aborted && !(keepDelivered && status === "written")) return EXIT.stopped;
    if (status === "failed") say(NOT_WRITTEN);
    // A reader closing early never turns a refusal or interruption into success.
    return status === "failed" && code === EXIT.ok ? EXIT.failed : code;
  } finally {
    interrupt?.removeEventListener("abort", shorten);
    clearTimeout(grace);
    clearTimeout(timer);
  }
}
