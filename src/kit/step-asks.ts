import PAGE_DATA from "./step-page.json" with { type: "json" };

/**
 * What a good server refuses, asked of the kit's own server at every start, before anybody is told that it is ready. Words
 * cannot say what a loader or a compiled file does inside an engine, and the engine on this machine can be another one than
 * at the kit's check. A server that answers shows it. The asks are data, each with a harmless payload: this CLI's own for
 * the engine (step-servers.json), which no kit can take away, and the kit's own list (kit/step-way.ts).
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
  /** The body goes as a form, one field for each member, and not as JSON. */
  form?: boolean;
  /** Words by which an open door gives itself away where it answers with the status of a refusal. */
  unless?: readonly string[];
  /**
   * What the request says of itself beside its body: this CLI's own asks, and a kit's list (its `headers`). `{port}` in one
   * is the port that is asked, filled in here, as a page that reaches the server there would say it.
   */
  says?: Readonly<Record<string, string>>;
  /** What the body says it is, in the place of what it is. An empty one says nothing: then no type goes out at all. */
  type?: string;
  /** In the place of `send`: a body that goes out as it stands, and is no JSON although it says so. */
  text?: string;
}
const PORT = "{port}";
/**
 * What every browser sends beside a page's own site (its Origin), so that a server cannot tell an ask of the list from a real
 * page by what is missing: data, the same that RightNow's own check sends. Where the page's site is the one that is asked
 * (its Host) the site says "same-origin", else "cross-site". An ask that names one of these itself keeps its own.
 */
export const PAGE = PAGE_DATA as { headers: Readonly<Record<string, string>>; site: { header: string; same: string; other: string } };
/** How each header begins by which a page of another site gets to read an answer, a refusal too. */
const LETS_READ = "access-control-";
const ANSWER_MAX = 1024 * 1024, HEARD = 4096;
/** So many names are told, and then no more is asked: a server that takes this much is none to go on with. */
const TOLD = 8;

/** A tenth of a second of silence, as a WAV file of 16 bits at 16,000 numbers a second. It stands for any file that an ask sends. */
export const SILENCE = ((): Uint8Array<ArrayBuffer> => {
  const b = new Uint8Array(44 + 3200), v = new DataView(b.buffer), word = (at: number, w: string) => b.set(new TextEncoder().encode(w), at);
  for (const [at, w] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]] as const) word(at, w);
  for (const [at, n] of [[4, 36 + 3200], [16, 16], [24, 16_000], [28, 32_000], [40, 3200]] as const) v.setUint32(at, n, true);
  for (const [at, n] of [[20, 1], [22, 1], [32, 2], [34, 16]] as const) v.setUint16(at, n, true);
  return b;
})();
/**
 * A form laid out as bytes here, with the type that says where its parts end. Not by the system's own form: that one says
 * its type only as it goes, and an ask's own type has to stand in its place. A file is a tenth of a second of silence.
 */
function formOf(body: Readonly<Record<string, unknown>>): { bytes: Uint8Array<ArrayBuffer>; type: string } {
  const edge = `rightnow-${crypto.randomUUID()}`, enc = (t: string) => new TextEncoder().encode(t), parts: Uint8Array[] = [];
  // As a browser writes a name: no quote and no line of its own.
  const named = (t: string) => t.replace(/["\r\n]/g, c => encodeURIComponent(c));
  for (const [name, v] of Object.entries(body)) {
    const file = typeof v === "object" && v !== null && Object.hasOwn(v, "$tensor") ? v as { name?: unknown; type?: unknown } : null, said = (w: unknown, none: string) => (typeof w === "string" && w) || none;
    parts.push(enc(`--${edge}\r\nContent-Disposition: form-data; name="${named(name)}"${file ? `; filename="${named(said(file.name, "blob"))}"\r\nContent-Type: ${said(file.type, "application/octet-stream").replace(/[\r\n]/g, "")}` : ""}\r\n\r\n`),
      file ? SILENCE : enc(typeof v === "string" ? v : JSON.stringify(v)), enc("\r\n"));
  }
  parts.push(enc(`--${edge}--\r\n`));
  return { bytes: new Uint8Array(Buffer.concat(parts)), type: `multipart/form-data; boundary=${edge}` };
}
/** The first letters of an answer. No more of it is waited for. */
async function heard(r: Response): Promise<string> {
  const parts: Uint8Array[] = [], from = r.body?.getReader();
  for (let have = 0; from && have < HEARD;) {
    const { done, value } = await from.read();
    if (done) break;
    parts.push(value);
    have += value.length;
  }
  await from?.cancel();
  return Buffer.concat(parts).subarray(0, HEARD).toString("utf8");
}

const at = (v: unknown, way: readonly (string | number)[]): unknown => way.reduce<unknown>((o, k) => (typeof o === "object" && o !== null && Object.hasOwn(o, k) ? (o as Record<string | number, unknown>)[k] : undefined), v);

/** `took`: it did what it has to refuse. `silent`: no answer, and that is never a refusal. */
async function one(base: string, ask: ServerAsk, signal: AbortSignal | undefined, timeoutMs: number): Promise<"refused" | "took" | "silent"> {
  // A door at the scheme's own port has none written in its address, and a page there says that port all the same.
  const url = new URL(base), port = url.port || (url.protocol === "https:" ? "443" : "80"), says = Object.entries(ask.says ?? {}), page = says.some(([k]) => k.toLowerCase() === "origin");
  const send = (body: ServerAsk["send"]) => {
    // Bytes and not a string or a form: either would say a type by itself, and an empty type is no type at all. A form is
    // laid out here (formOf), so that what an ask says the body is stands in the place of its own type, as at the kit's check.
    const enc = (t: string) => new TextEncoder().encode(t), laid = body !== null && ask.text === undefined && ask.form ? formOf(body) : null;
    const raw = ask.text !== undefined ? enc(ask.text) : body === null ? null : laid ? laid.bytes : enc(JSON.stringify(body));
    const kind = ask.type !== undefined ? ask.type : raw === null ? "" : laid?.type ?? "application/json", head = new Headers();
    if (kind !== "") head.set("content-type", kind);
    for (const [k, v] of says) head.set(k, v.replaceAll(PORT, port));
    if (page) {
      const site = (head.get("origin") ?? "").split("://")[1]?.split("/")[0]?.toLowerCase(), asked = (head.get("host") ?? `${url.hostname}:${port}`).toLowerCase();
      for (const [k, v] of [...Object.entries(PAGE.headers), [PAGE.site.header, site === asked ? PAGE.site.same : PAGE.site.other] as const]) if (!head.has(k)) head.set(k, v);
    }
    return fetch(base + ask.path, { method: ask.method, redirect: "manual", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs), ...(raw !== null && { body: raw }), headers: head });
  };
  const text = async (r: Response): Promise<unknown> => {
    const b = await r.arrayBuffer();
    return r.status === 200 && b.byteLength <= ANSWER_MAX ? at(JSON.parse(Buffer.from(b).toString("utf8")), ask.same_answer!) : undefined;
  };
  try {
    const got = await send(ask.send);
    // With such a word in it a browser hands the answer to the page, a refusal too.
    if (page && [...got.headers.keys()].some(k => k.toLowerCase().startsWith(LETS_READ))) { await got.body?.cancel(); return "took"; }
    if (ask.unless?.length && ask.refused.includes(got.status)) {
      const said = await heard(got);
      return ask.unless.some(w => said.includes(w)) ? "took" : "refused";
    }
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

/**
 * The same at another door where the server's own programs listen on this machine. The first few asks go out together, as
 * at the kit's check: a door that gives no answer of HTTP to any of them speaks something else, as a library does by which
 * the server's processes meet, and is let be. One that answers once is held to all of it, as the server's own door is.
 */
export async function notRefusedBeside(base: string, asks: readonly ServerAsk[], signal?: AbortSignal, timeoutMs = 30_000): Promise<{ took: string[]; silent: string[] }> {
  // A door that speaks something else holds no start longer than an ask may take, whatever it sends back.
  const within = (ask: ServerAsk) => new Promise<Awaited<ReturnType<typeof one>>>(done => {
    const late = setTimeout(() => done("silent"), timeoutMs + 1_000);
    void one(base, ask, signal, timeoutMs).then(s => { clearTimeout(late); done(s); });
  });
  const first = asks.slice(0, TOLD), said = await Promise.all(first.map(within));
  if (said.every(s => s === "silent")) return { took: [], silent: [] };
  // An answer that is late on a busy machine is none: an ask that got none is asked once more, alone, as at the kit's check.
  for (const [n, s] of said.entries()) if (s === "silent") said[n] = await within(first[n]!);
  const out = { took: [] as string[], silent: [] as string[] };
  said.forEach((s, n) => { if (s !== "refused") out[s].push(first[n]!.name); });
  if (out.took.length + out.silent.length >= TOLD) return out;
  // The rest one after the other, as at the server's own door. There too an ask that got no answer is asked once more, alone,
  // and only then counts: so the asks end early only where the door is told, and never pass over one that stands after it.
  for (const ask of asks.slice(TOLD)) {
    let s = await one(base, ask, signal, timeoutMs);
    if (s === "silent") s = await one(base, ask, signal, timeoutMs);
    if (s !== "refused") out[s].push(ask.name);
    if (out.took.length + out.silent.length >= TOLD) break;
  }
  return out;
}

/** The names of the asks that this server did not refuse, the first few of them. Both empty: a good server. */
export async function notRefused(base: string, asks: readonly ServerAsk[], signal?: AbortSignal, timeoutMs = 30_000): Promise<{ took: string[]; silent: string[] }> {
  const out = { took: [] as string[], silent: [] as string[] };
  // One after the other: an ask that is taken can hold the server.
  for (const ask of asks) {
    const said = await one(base, ask, signal, timeoutMs);
    if (said !== "refused") out[said].push(ask.name);
    if (out.took.length + out.silent.length >= TOLD) break;
  }
  return out;
}
