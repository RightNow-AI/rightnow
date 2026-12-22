/**
 * What a good server refuses, asked of the kit's own server at every start, before anybody is told that it is ready. Words
 * cannot say what a loader or a compiled file does inside an engine, and the engine on this machine can be another one than
 * at the kit's check. A server that answers shows it. The asks are data (step-servers.json), each with a harmless payload.
 */
export interface ServerAsk {
  name: string;
  method: string;
  path: string;
  send: Readonly<Record<string, unknown>> | null;
  /** Null: a door that must not be there. Else the one member of `send` that may not be taken. */
  member: string | null;
  /** The answers that are a refusal. A door that is open answers a payload that names nothing real with a 400 or a 500: that is none. */
  refused: readonly number[];
  /** An engine may leave out a member it does not know and answer 200. Then the text at this place, the same as without the member, is the refusal. */
  same_answer: readonly (string | number)[] | null;
}
const ANSWER_MAX = 1024 * 1024;

const at = (v: unknown, way: readonly (string | number)[]): unknown => way.reduce<unknown>((o, k) => (typeof o === "object" && o !== null && Object.hasOwn(o, k) ? (o as Record<string | number, unknown>)[k] : undefined), v);

/** `took`: it did what it has to refuse. `silent`: no answer, and that is never a refusal. */
async function one(base: string, ask: ServerAsk, signal: AbortSignal | undefined, timeoutMs: number): Promise<"refused" | "took" | "silent"> {
  const send = (body: ServerAsk["send"]) => fetch(base + ask.path, { method: ask.method, redirect: "manual", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
    ...(body !== null && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
  const text = async (r: Response): Promise<unknown> => {
    const b = await r.arrayBuffer();
    return r.status === 200 && b.byteLength <= ANSWER_MAX ? at(JSON.parse(Buffer.from(b).toString("utf8")), ask.same_answer!) : undefined;
  };
  try {
    const got = await send(ask.send);
    if (ask.refused.includes(got.status) || ask.same_answer === null || ask.member === null || got.status !== 200) {
      await got.body?.cancel();
      return ask.refused.includes(got.status) ? "refused" : "took";
    }
    const { [ask.member]: _, ...plain } = ask.send ?? {}, said = await text(got);
    return typeof said === "string" && said === await text(await send(plain)) ? "refused" : "took";
  } catch {
    return "silent";
  }
}

/** The names of the asks that this server did not refuse. Both empty: a good server. */
export async function notRefused(base: string, asks: readonly ServerAsk[], signal?: AbortSignal, timeoutMs = 30_000): Promise<{ took: string[]; silent: string[] }> {
  const out = { took: [] as string[], silent: [] as string[] };
  // One after the other: an ask that is taken can hold the server.
  for (const ask of asks) {
    const said = await one(base, ask, signal, timeoutMs);
    if (said !== "refused") out[said].push(ask.name);
  }
  return out;
}
