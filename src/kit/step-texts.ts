import { usage } from "../core/errors.ts";
import type { StepServe } from "./step.ts";
import { portIn, portOf, STEP_PORT } from "./step-serve.ts";
import { SERVED, TAKES_AT as PATHS } from "./step-way.ts";

/**
 * A kit's server that takes plain texts, chats or both beside the numbers that it was judged with (`serve.takes` of the kit's
 * manifest.json). An application asks such a server as it asks any other one with this API. The kit says only which of the two
 * it takes. Every sentence and every line here is this CLI's own, so no word of a kit reaches a screen or a shell.
 */
type Served = Pick<StepServe, "takes" | "host">;

/** A name as a model's own has it, so it is one word in every shell and one text in every request. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}(?:\/[A-Za-z0-9][A-Za-z0-9._-]{0,95})?$/;
const PAGE = /^https:\/\/[a-z0-9.-]{1,253}(?::[1-9]\d{0,4})?$/;
/** The address of a web page as its browser says it, and only that: small letters, no port that goes without saying, nothing behind it. */
const isPage = (v: string): boolean => { try { return PAGE.test(v) && new URL(v).origin === v; } catch { return false; } };
/** So many names, and so many pages. */
const MOST = 8;
const FLAGS = { "--best-word": null, "--name": { fits: (v: string) => NAME.test(v), form: "NAME is written as a model's name: letters, digits, dots, dashes and underscores, with one slash at most." },
  "--page": { fits: isPage, form: "The page is its address alone, as a browser says it: https://a.site, in small letters, with nothing behind it." } } as const;
const isFlag = (w: string): w is keyof typeof FLAGS => Object.hasOwn(FLAGS, w);

export interface StartWords {
  port: number;
  /** What goes behind the server's own words, each held to its form. */
  more: string[];
  /** The name an application sends, the first one that the person gave. */
  name: string;
}
/** What a person may choose about a kit's server, behind `--`. The port goes for every kit, the rest only where it takes texts or chats. */
export function startWords(s: Served, extra: readonly string[] | undefined): StartWords {
  const words = extra ?? [];
  if (s.takes.length === 0) {
    const other = words.find(isFlag);
    if (other) throw usage(`This kit's server does not take ${other}: that is for one that takes texts or chats.`, "Nothing was started. It takes only -- --port N, with N from 1024 to 65535.");
    return { port: portOf(extra), more: [], name: SERVED };
  }
  const no = (why: string) => usage("This kit's server takes only --port N, --best-word, --name NAME and --page https://a.site behind the double dash.", `Nothing was started. ${why}`);
  let port: number | null = null;
  const more: string[] = [], given: Record<string, string[]> = { "--best-word": [], "--name": [], "--page": [] };
  for (let at = 0; at < words.length; at++) {
    const flag = words[at]!;
    if (flag === "--port") {
      if (port !== null) throw no("Give --port once.");
      port = portIn(words[++at]);
      if (port === null) throw no("N is a port from 1024 to 65535.");
      continue;
    }
    if (!isFlag(flag)) throw no("Its other settings are part of what was measured. Leave them out.");
    const form = FLAGS[flag], value = form ? words[++at] ?? "" : "", had = given[flag]!;
    if (form && !form.fits(value)) throw no(form.form);
    if (had.includes(value) || had.length >= MOST) throw no(form ? `Give each ${flag} once, and ${MOST} at most.` : `Give ${flag} once.`);
    had.push(value);
    more.push(flag, ...(form ? [value] : []));
  }
  return { port: port ?? STEP_PORT, more, name: given["--name"]![0] ?? SERVED };
}
/** The same words again, for a line that starts it. */
export const startTail = (w: StartWords): string => { const all = [...(w.port === STEP_PORT ? [] : ["--port", String(w.port)]), ...w.more]; return all.length === 0 ? "" : ` -- ${all.join(" ")}`; };

const pagesOf = (w: Pick<StartWords, "more">): string[] => w.more.filter((_, n) => w.more[n - 1] === "--page");
/** Who else asks it, where the person named a web page. A line for each, for a page's address can be long. */
export const pageWords = (w: Pick<StartWords, "more">): string[] => pagesOf(w).map(p => `The page ${p} can ask it from your browser.`);

/** Where an application asks it first: a chat where it takes one. */
const firstOf = (s: Served) => (s.takes.includes("chat") ? "chat" : "text");
/** Behind http://127.0.0.1:PORT: where a request goes first, by what the kit says that its server takes. */
export const firstPath = (s: Served & Pick<StepServe, "path">): string => (s.takes.length === 0 ? s.path : PATHS[firstOf(s)]);
/** Three lines to paste into another shell. Between the quotes stand a name of the form above and nothing else that is not ours. */
const tryLines = (s: Served, w: StartWords): string[] => [
  `curl http://${s.host}:${w.port}${PATHS[firstOf(s)]} \\`,
  "  -H 'Content-Type: application/json' \\",
  `  -d '{"model": "${w.name}", ${firstOf(s) === "chat" ? '"messages": [{"role": "user", "content": "Hello"}]' : '"prompt": "Hello"'}, "temperature": 0, "repetition_penalty": 1}'`,
];
/** What a person reads once it is ready: how their application asks it. */
export function askWords(s: Served, w: StartWords): string[] {
  if (s.takes.length === 0) return [];
  const chat = firstOf(s) === "chat";
  return [
    `An application asks it as it asks any server with the ${chat ? "chat completions" : "completions"} API.`,
    `Address: http://${s.host}:${w.port}/v1`, `Model:   ${w.name}`, "Key:     any key will do", ...pageWords(w),
    "To try it, paste these three lines into another shell:", ...tryLines(s, w).map(l => `  ${l}`),
    `With "stream": true in it the words come as they are written.`,
    ...(chat && s.takes.includes("text") ? [`A plain text goes to ${PATHS.text}, as prompt.`] : []),
    "It was judged with the most likely token each time.",
    w.more.includes("--best-word") ? "It gives that one to a request that says no temperature, as --best-word says." : "So each request says temperature 0, or it is started with -- --best-word.",
    "What this server does not do, such as tools or a forced JSON form, it refuses", "in one sentence that names it.",
  ];
}
/** The same for a program. */
export const askData = (s: Served, w: StartWords) => (s.takes.length === 0 ? {} : { takes: s.takes, base_url: `http://${s.host}:${w.port}/v1`, model_name: w.name, ...(pagesOf(w).length > 0 && { pages: pagesOf(w) }), try: tryLines(s, w).join("\n") });

/** What such a server does not do, in the server's own sentences, for whoever reads the kit before it runs. */
export const NOT_DONE = ["This server does not call tools.", "This server does not force an answer into JSON, a schema or another form.", "This server reads and writes text only."] as const;
export const takesWords = (s: Served): string[] => (s.takes.length === 0 ? [] : [...s.takes.map(t => `it takes ${t === "chat" ? "chats" : "plain texts"} too, with POST ${PATHS[t]}`), ...NOT_DONE]);
