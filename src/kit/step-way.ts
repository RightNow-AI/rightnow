import { newer, WORD_FORM, type StepList } from "./manifest.ts";
import { SILENCE, type ServerAsk } from "./step-asks.ts";
import { json } from "./step-engine-form.ts";
import { bad, list, NAME, obj, text } from "./step.ts";

/**
 * How a kit's server is asked, and what it has to refuse: both are data of the kit. A way is the name of one file of
 * RightNow's in the kit (`recipe/NAME.json`), which says what stands in a request and where the answer stands, and the
 * address that this file and the kit's own manifest.json both name. No list of ways is kept here, so a new one needs no new
 * release. A kit from before they were said has one of two names, and each of those has its address below.
 */
type Files = StepList["files"];
const BEFORE: Readonly<Record<string, string>> = { completions: "/v1/completions", pooling: "/pooling" };
/** Plain names behind the server's own port: no other machine, no way up, no query and nothing behind a #. */
const PATH = /^\/[A-Za-z0-9_-]{1,64}(?:\/[A-Za-z0-9_-]{1,64}){0,4}$/;
const LIST = "run/asks.json", LIST_MOST = 256, KB = 1024;

/** Where a chat and a plain text go. A kit names what its server takes in this order, each once. */
export const TAKES_AT = { chat: "/v1/chat/completions", text: "/v1/completions" } as const;
export type StepTakes = keyof typeof TAKES_AT;
const TAKES = Object.keys(TAKES_AT) as StepTakes[];
/** The name that every such server answers to, whatever other names the person gives it. */
export const SERVED = "served";
function takesOf(serve: Record<string, unknown>): readonly StepTakes[] {
  if (!Object.hasOwn(serve, "takes")) return [];
  const said = list(serve.takes, "serve.takes", 0, 16), all = TAKES.filter(t => said.includes(t));
  if (said.every(t => typeof t === "string" && WORD_FORM.test(t)) && said.some(t => !(TAKES as unknown[]).includes(t)) && new Set(said).size === said.length) throw newer("serve.takes");
  if (said.length !== all.length || !said.every((t, n) => t === all[n])) throw bad("serve.takes");
  return all;
}

/**
 * What every server that takes texts has to refuse, whatever its kit says. A page that the person has open can reach this
 * machine's own ports from their browser. The browser says whose page it is, and it sends a plain text without asking the
 * server first, but nothing in JSON. So a page that nobody named gets no answer, and a body that does not say it is JSON is
 * not read. Both ask for one word, and are valid but for the one thing: whoever answers one of them would do it for a page.
 */
const FOREIGN = "https://a-foreign-page.invalid";
/** A request for one word of the kind that the server takes at this address, which it answers. */
const oneWord = (t: StepTakes): Record<string, unknown> => ({ model: SERVED, ...(t === "chat" ? { messages: [{ role: "user", content: "Hello" }] } : { prompt: "Hello" }), temperature: 0, repetition_penalty: 1, max_tokens: 1 });
const webAsks = (takes: readonly StepTakes[]): ServerAsk[] => takes.flatMap((t): ServerAsk[] => {
  const ask = { method: "POST", path: TAKES_AT[t], send: oneWord(t), member: null, same_answer: null };
  return [{ ...ask, name: `a foreign web page's request to ${ask.path}`, says: { origin: FOREIGN }, refused: [401, 403] },
    { ...ask, name: `a body that is not JSON to ${ask.path}`, says: { "content-type": "text/plain" }, refused: [415, 400, 422] }];
});

export interface StepWay {
  asks: string;
  /** Behind http://127.0.0.1:PORT. */
  path: string;
  /** RightNow's file in the kit that says what stands in a request, or null for a kit from before it was named. */
  recipe: string | null;
  /** It is asked with the numbers of the model's words alone, and refuses a text. */
  numbers: boolean;
  /** What it takes beside the way in which it was judged (kit/step-texts.ts). Empty for a kit from before this was said. */
  takes: readonly StepTakes[];
  /** What the kit says that its server refuses, and what each one that takes texts has to. Asked at each start (kit/step-asks.ts). */
  refuses: readonly ServerAsk[];
}

/** `serve`: the member of the kit's manifest.json, whose other members are held where it is read. */
export function wayOf(serve: Record<string, unknown>, runtime: string, dir: string, files: Files): StepWay {
  const asks = text(serve.asks, "serve.asks", NAME), takes = takesOf(serve);
  if (!Object.hasOwn(serve, "path")) {
    if (!Object.hasOwn(BEFORE, asks)) throw bad("serve.asks");
    return { asks, path: BEFORE[asks]!, recipe: null, numbers: false, takes, refuses: [...webAsks(takes), ...before(runtime, asks, dir, files)] };
  }
  const path = text(serve.path, "serve.path", PATH), recipe = `recipe/${asks}.json`;
  if (!files.some(f => f.path === recipe)) throw bad("serve.asks, which names no file of the kit");
  const file = json(dir, files, recipe, 64 * KB);
  // Two addresses would be one that is said and another one that was measured.
  if (file.path !== path) throw bad("serve.path, which is not its recipe's");
  const form = sendOf(file, "the recipe of serve.asks");
  // The first tensor of a request is the words' numbers. Where its place says nothing of a text, the numbers themselves stand there.
  const asked = plain(file.body) ? Object.values(file.body) : [], first = asked.filter(v => plain(v) && v.$tensor === 0) as Record<string, unknown>[];
  const own = takes.find(t => TAKES_AT[t] === path), rows = rowsOf(obj(json(dir, files, LIST, KB * KB), LIST, ["every"]).every);
  const mine = own ? { send: oneWord(own), form: false } : exampleOf(file.body, form);
  return { asks, path, recipe, numbers: takes.length === 0 && first.length > 0 && first.every(v => !Object.hasOwn(v, "as")), takes, refuses: [...webAsks(takes), ...(mine ? rows.map(a => ownAt(a, path, mine)) : rows)] };
}

/**
 * At the kit's own address, and where no server has anything, an ask of a page or of a type goes with a request that the
 * server answers, as at the kit's check: one that reads little would say no to the list's own body, and nobody would see
 * that it never looked at who asks or at what the body says it is. Where the kit takes texts or chats at its own address
 * that is this CLI's one word, else its recipe's own request (exampleOf). Elsewhere the list's own body goes.
 */
const ownAt = (a: ServerAsk, path: string, mine: { send: Record<string, unknown>; form: boolean }): ServerAsk =>
  a.send !== null && (a.says !== undefined || a.type !== undefined) && (a.path === path || a.path === NOWHERE) ? { ...a, ...mine } : a;

/** What stands in the place of a text, and of the bytes of a file in base64: what the kit's check puts there is the order's own. */
const HELLO = "Hello", SILENT = Buffer.from(SILENCE).toString("base64");
const NONE = new Error("no stand-in");
/**
 * The recipe's own request with each of its tensors filled in by something harmless that the server answers, as the kit's
 * check fills it with the order's own example: a text says one word, a file and the bytes of one in base64 are a tenth of a
 * second of silence. A tensor that goes as the numbers themselves has no stand-in here, as only the order's example knows
 * their form, and nor does a file that is not a field of a form, nor a request deeper than any is: then none, and the list's
 * own bodies go.
 */
function exampleOf(body: unknown, form: boolean): { send: Record<string, unknown>; form: boolean } | null {
  const fill = (v: unknown, deep: number, top: boolean): unknown => {
    if (deep === 0) throw NONE;
    if (plain(v) && Object.hasOwn(v, "$tensor")) {
      if (v.as === "text") return HELLO;
      if (v.as === "base64") return SILENT;
      // The asker lays a file of silence in its place, under the name and the type that stand here.
      if (v.as === "file" && form && top && [v.name, v.type].every(x => typeof x === "string" && FIELD.test(x))) return { $tensor: 0, as: "file", name: v.name, type: v.type };
      throw NONE;
    }
    if (Array.isArray(v)) return v.map(x => fill(x, deep - 1, false));
    return plain(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, deep - 1, false)])) : v;
  };
  if (!plain(body)) return null;
  try {
    return { send: Object.fromEntries(Object.entries(body).map(([k, x]) => [k, fill(x, 16, true)])), form };
  } catch (e) {
    if (e === NONE) return null;
    throw e;
  }
}

const sendOf = (o: Record<string, unknown>, at: string): boolean => {
  if (Object.hasOwn(o, "send") && o.send !== "form") throw bad(at);
  return o.send === "form";
};

/**
 * A kit from before may hold one list for each engine, by its name, or none. This CLI did not read them then, so a list in
 * another form takes nothing from such a kit: its server is asked what this CLI itself has for its engine, as ever.
 */
function before(runtime: string, asks: string, dir: string, files: Files): readonly ServerAsk[] {
  if (!files.some(f => f.path === LIST)) return [];
  try {
    const all = json(dir, files, LIST, KB * KB), own = ["every", `${runtime}:${asks}`, runtime].find(k => Object.hasOwn(all, k));
    // A program of a kit may start any engine from inside, so one without a list of its own has to refuse what each of them does.
    return own !== undefined ? rowsOf(all[own]) : rowsOf(Object.values(all).flat());
  } catch { return []; }
}

/** Every answer that can be a refusal. The first two always are, but at NOWHERE: what is not there cannot be asked. */
const NOT_THERE = [404, 405], WHO = [401, 403], REFUSALS = [...NOT_THERE, ...WHO, 400, 422], OF_A_BODY = [400, 422, 415];
/**
 * An address that no server has. There who asks is looked at before where, so only 401 and 403 are a refusal: a server that
 * answers by where it is asked before it looks at who asks is told there.
 */
const NOWHERE = "/no-such-address";
/** What a page of a browser says beside its body. To such an ask a 400 is no refusal: it speaks of the body, not of who asks. */
const HEADERS = ["Origin", "Access-Control-Request-Method", "Access-Control-Request-Headers", "Host"], OF_A_PAGE = [...NOT_THERE, ...WHO];
/** What an ask of a type, or of a text that is no JSON, may count: it is refused by its type as well, and where it asks something by what it asks. */
const OF_A_TYPE = [...NOT_THERE, ...WHO, 400, 415], OF_A_TYPE_THAT_ASKS = [...OF_A_TYPE, 422];
const ASCII = /^[\x20-\x7E]{1,200}$/, TYPE = /^[\x20-\x7E]{0,120}$/, TEXT = /^[\t\n\r\x20-\x7E]{1,4096}$/, HEADER = /^[A-Za-z0-9-]{1,64}$/;
function headersOf(v: unknown): Record<string, string> {
  if (!plain(v) || Object.keys(v).length === 0 || Object.keys(v).length > HEADERS.length) throw bad(LIST);
  for (const [k, x] of Object.entries(v)) {
    if (!HEADERS.includes(k)) throw HEADER.test(k) ? newer(LIST) : bad(LIST);
    text(x, LIST, ASCII);
  }
  return v as Record<string, string>;
}
const FIELD = /^[\w.+/-]{1,80}$/;
const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Whether something stands in it that is to be filled in, or it goes deeper than any request does. */
const stands = (v: unknown, deep = 16): boolean => typeof v === "object" && v !== null && (deep === 0 || Object.hasOwn(v, "$tensor") || Object.values(v).some(x => stands(x, deep - 1)));
/** A file in a form: a tenth of a second of silence, under the name and the type that stand here (kit/step-asks.ts). */
const isFile = (v: unknown): boolean => plain(v) && Object.keys(v).length === 4 && v.$tensor === 0 && v.as === "file" && [v.name, v.type].every(x => typeof x === "string" && FIELD.test(x));

const rowsOf = (v: unknown): ServerAsk[] => list(v, LIST, 1, LIST_MOST).map((row, n) => {
  const o = obj(row, LIST, ["about", "method", "path", "refused"], ["body", "send", "unless", "headers", "type", "text"]), form = sendOf(o, LIST), body = Object.hasOwn(o, "body") ? o.body : null;
  // What it is about is for whoever reads the file. A person here is told its number: a sentence of a kit is never handed on.
  text(o.about, LIST, /^\P{C}{1,200}$/u);
  const method = text(o.method, LIST, /^(?:GET|POST|PUT|PATCH|DELETE|OPTIONS)$/), path = text(o.path, LIST, PATH), refused = list(o.refused, LIST, 1, REFUSALS.length + 1) as number[];
  const says = Object.hasOwn(o, "headers") ? headersOf(o.headers) : undefined, type = Object.hasOwn(o, "type") ? text(o.type, LIST, TYPE) : undefined, raw = Object.hasOwn(o, "text") ? text(o.text, LIST, TEXT) : undefined;
  // A text stands alone in the place of a body, and a type is said of a body in JSON or of a text, as at the kit's seal: a form says its own.
  if (raw !== undefined && (Object.hasOwn(o, "body") || form) || type !== undefined && (body === null && raw === undefined || form)) throw bad(LIST);
  // Off NOWHERE a refusal holds 404 and 405 anyway; there one of 401 and 403 alone is enough, as at the kit's seal.
  const asksSomething = raw !== undefined || (plain(body) && Object.keys(body).length > 0);
  const may = path === NOWHERE ? WHO : says ? OF_A_PAGE : type !== undefined || raw !== undefined ? (asksSomething ? OF_A_TYPE_THAT_ASKS : OF_A_TYPE) : REFUSALS, bodied = body !== null || raw !== undefined;
  if (new Set(refused).size !== refused.length || !refused.every(c => may.includes(c)) || path !== NOWHERE && !NOT_THERE.every(c => refused.includes(c)) || (!bodied && refused.some(c => OF_A_BODY.includes(c)))) throw bad(LIST);
  if (body === null ? form || Object.hasOwn(o, "body") : !plain(body)) throw bad(LIST);
  if (bodied && (method === "GET" || method === "OPTIONS")) throw bad(LIST);
  const send = body as Record<string, unknown> | null;
  if (send && (!Object.entries(send).every(([k, x]) => form ? FIELD.test(k) && (isFile(x) || !stands(x)) : k !== "$tensor" && !stands(x)) || JSON.stringify(send).length > 64 * KB)) throw bad(LIST);
  return { name: `ask ${n + 1} of ${LIST}`, method, path, send, member: null, refused, same_answer: null, form,
    unless: Object.hasOwn(o, "unless") ? list(o.unless, LIST, 1, 16).map(w => text(w, LIST, /^\P{C}{1,100}$/u)) : [],
    ...(says && { says }), ...(type !== undefined && { type }), ...(raw !== undefined && { text: raw }) };
});
