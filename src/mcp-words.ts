/**
 * One way to say a command line as a tool call, for everything an agent reads over MCP: a tool's description, a refusal
 * and its hint, next_step and every other text of data, the guide, and the command of a human block. The texts are written
 * once, for a shell. Here a line for a shell becomes the call an MCP host can make:
 *
 *   rightnow run RUN_ID --workspace-id WORKSPACE_ID --wait --json
 *   rightnow_run {id:RUN_ID, "workspace-id":WORKSPACE_ID, wait:true}
 *
 * A line that no tool can do stays as it is: a command without a tool (setup, profile), a flag for a person's own terminal
 * (--watch, --start --yes), a template (<folder>, [OPTIONS]). The person types those.
 *
 * A host can list fewer tools than this server answers to (src/mcp.ts WAY_LIST). A line of a command that it does not list
 * stays a line too and ends with --json, and a sentence that names such a tool gets the line in its place (shellLines).
 */
export interface ToolArgument {
  /** Its name in a tool call. */
  name: string;
  type: "string" | "number" | "boolean";
}
export interface ToolForm {
  /** The command's own words, "kit verify". */
  words: string;
  /** null: a command for a person's own terminal, or one whose tool this host does not list, so its line stays. */
  tool: string | null;
  /** The tool that this host does not list. The agent runs the line in a shell, so the line asks for JSON. */
  unlisted?: string;
  /** By the flag's name, without its dashes. */
  flags: ReadonlyMap<string, ToolArgument>;
  /** The flags with a value of a command that has no tool: such a line stays whole. */
  valued?: ReadonlySet<string>;
  /** The argument that a shell takes without a flag. */
  positional?: string;
}

/** A name that a tool call can hold without quotes. */
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** A word that stands for a value the agent puts in: RUN_ID, ORG/NAME, N, data.sha256. */
const STANDS_FOR = /^(?:[A-Z][A-Z0-9_]*(?:\/[A-Z][A-Z0-9_]*)?|(?:data|error|human)\.[a-z0-9_.[\]]+)$/;
/** Where a word ends and the sentence goes on. */
const SENTENCE = /[.,;:!?)`]+$/;
/** The program: its name, or the path that it was started by, quoted when the path needs it. */
const PROGRAM = /(?<![\w@/.\\-])(?:& )?(?:'[^'\n]*[/\\]rightnow(?:\.exe)?'|"[^"\n]*[/\\]rightnow(?:\.exe)?"|(?:[A-Za-z]:|~)?[/\\](?:[^\s"'`]*[/\\])?rightnow(?:\.exe)?|rightnow(?:\.exe)?)(?= )/g;
/** A setting before the program (CUDA_VISIBLE_DEVICES=1 rightnow kit verify ...) is a shell's, and no tool call can hold it. */
const SHELL_SETTING = /(?:^|[\s`(])(?:\$env:)?[A-Z][A-Z0-9_]*=\S+ (?:& )?$/;
/** A line of another program. Its flags are its own. */
const OTHER_PROGRAM = /\b(?:docker|podman|kubectl|pip3?|npm|npx|hf|curl|python3?|vllm|llama-server|sglang|nvidia-smi|amd-smi|rocm-smi|git|sh|bash)\b[^\n.;]*? --[^\n;]*?(?=[.;](?:\s|$)|\n|$)/g;

/** What a hint says to do on another machine or in another terminal is for the shell there: no tool of this host reaches it. */
const ELSEWHERE = /\b(?:On the Linux machine|a separate terminal)\b[^]*?(?= From this machine|$)/;

/** What a shell takes as the value without a flag: a quoted word, a path, a name, an ID or a placeholder, never a word of a sentence. */
function isValue(word: string): boolean {
  return /^(["']).*\1$/.test(word) || (word.length > 1 && STANDS_FOR.test(word)) || /^[\w.~:@%+=,/\\-]*[0-9~/\\][\w.~:@%+=,/\\-]*$/.test(word) || /\.(?:jsonl?|csv)$/.test(word);
}

function valueOf(word: string, type: ToolArgument["type"]): string {
  const q = word[0];
  const quoted = word.length > 1 && (q === '"' || q === "'") && word.endsWith(q);
  const v = !quoted ? word : q === "'" ? word.slice(1, -1).replaceAll("'\\''", "'").replaceAll("''", "'") : word.slice(1, -1);
  if (type === "number" && /^[0-9]+(?:\.[0-9]+)?$/.test(v)) return v;
  return !quoted && STANDS_FOR.test(v) ? v : JSON.stringify(v);
}

type Argument = readonly [name: string, value?: string];

/** A tool call as an agent reads it in a sentence: rightnow_run {id:RUN_ID, wait:true}. */
function callText(tool: string, args: readonly Argument[]): string {
  const said = args.map(([k, v]) => (PLAIN_NAME.test(k) ? k : JSON.stringify(k)) + (v === undefined ? "" : ":" + v));
  return tool + (said.length ? ` {${said.join(", ")}}` : "");
}

/** The next word of a line and where it ends. A quoted word is one word, and a line that goes on below is one line. */
function wordAt(text: string, at: number): { word: string; end: number } | null {
  const gap = /^ (?:\\\n *)?/.exec(text.slice(at))?.[0].length;
  if (gap === undefined) return null;
  const m = /^(?:--[a-z][a-z0-9-]*=)?(?:"[^"\n]*"|'(?:[^'\n]|''|'\\'')*')[.,;:!?)`]*|^\S+/.exec(text.slice(at + gap));
  return m ? { word: m[0], end: at + gap + m[0].length } : null;
}

/**
 * The call for the line that starts at `at`, just after the program's name, and where the line ends. null: no tool does
 * it, so the line stays, up to `end`. `json`: it is an agent's line that does not ask for JSON yet.
 */
function lineAt(text: string, at: number, forms: readonly ToolForm[]): { call: string | null; end: number; json: boolean } {
  const rest = text.slice(at + 1);
  const form = forms.find((f) => rest.startsWith(f.words) && !/^[A-Za-z0-9_-]/.test(rest.slice(f.words.length)));
  let end = form ? at + 1 + form.words.length : at;
  let own = form !== undefined && (form.tool ?? form.unlisted) != null;
  let positional = false, asked = false;
  const args: Argument[] = [];
  for (let next = wordAt(text, end); next; next = wordAt(text, end)) {
    const stop = SENTENCE.exec(next.word)?.[0].length ?? 0;
    const word = next.word.slice(0, next.word.length - stop);
    const flag = /^--([a-z][a-z0-9-]*)(?:=(.+))?$/.exec(word);
    if (flag) {
      end = next.end - stop;
      const p = form?.flags.get(flag[1]!);
      if (p) {
        // A number's value is a number or its placeholder. What else follows is the sentence.
        const after = stop || p.type === "boolean" || flag[2] !== undefined ? null : wordAt(text, end);
        const cut = after ? SENTENCE.exec(after.word)?.[0].length ?? 0 : 0;
        const v = after?.word.slice(0, after.word.length - cut);
        const takes = v !== undefined && v !== "" && !v.startsWith("--") && (p.type !== "number" || /^[0-9]/.test(v) || STANDS_FOR.test(v));
        if (p.type === "boolean") args.push([p.name, flag[2] ?? "true"]);
        else if (flag[2] !== undefined) args.push([p.name, valueOf(flag[2], p.type)]);
        else if (takes) {
          if (/^[<[]/.test(v)) own = false;
          args.push([p.name, valueOf(v, p.type)]);
          end = after!.end - cut;
          if (cut) break;
        } else args.push([p.name]);
      } else if (flag[1] === "json") asked = true;
      else if (flag[1] === "news-exit" && / 0(?![^ `.,;:)])/.test(text.slice(end, end + 3))) end += 2; // A shell's exit code, and a tool call has none.
      else {
        own = false;
        // A flag of a command for the person's own shell: its value belongs to the line, and the flags behind it do too.
        const after = !stop && flag[2] === undefined && form?.valued?.has(flag[1]!) ? wordAt(text, end) : null;
        if (after && !after.word.startsWith("--")) {
          const cut = SENTENCE.exec(after.word)?.[0].length ?? 0;
          end = after.end - cut;
          if (cut) break;
        }
      }
    } else if (/^[<[$>|]/.test(word) || word === "&&") {
      own = false;
      end = next.end - stop;
    } else if (form?.positional && !positional && isValue(word)) {
      positional = true;
      args.unshift([form.positional, valueOf(word, "string")]);
      end = next.end - stop;
    } else break;
    if (stop) break;
  }
  return { call: own && form?.tool ? callText(form.tool, args) : null, end, json: own && form?.unlisted !== undefined && !asked };
}

/**
 * Every command line in a text as its tool call. `prose` then says the rest of the text, what stands between two lines: a
 * flag that a sentence names. The lines that stay, and another program's, are never touched.
 */
export function toolCalls(text: string, forms: readonly ToolForm[], prose: (text: string) => string = (t) => t): string {
  const there = ELSEWHERE.exec(text);
  if (there) return toolCalls(text.slice(0, there.index), forms, prose) + there[0] + toolCalls(text.slice(there.index + there[0].length), forms, prose);
  let out = "", from = 0;
  const between = (to: number): string => {
    const part = text.slice(from, to);
    let said = "", at = 0;
    for (const m of part.matchAll(OTHER_PROGRAM)) {
      said += prose(part.slice(at, m.index)) + m[0];
      at = m.index + m[0].length;
    }
    return said + prose(part.slice(at));
  };
  for (const m of text.matchAll(PROGRAM)) {
    const start = m.index;
    if (start < from) continue;
    const line = lineAt(text, start + m[0].length, forms);
    const call = SHELL_SETTING.test(text.slice(0, start)) ? null : line.call;
    // A line in backticks loses them with its shell form.
    const ticked = call !== null && start > from && text[start - 1] === "`" && text[line.end] === "`";
    out += between(ticked ? start - 1 : start) + (call ?? text.slice(start, line.end) + (line.json ? " --json" : ""));
    from = ticked ? line.end + 1 : line.end;
  }
  return out + between(text.length);
}

/** One argument of a call as a sentence writes it: dir, last:true, "workspace-id":WORKSPACE_ID. */
const ONE_ARGUMENT = /^\s*(?:"([a-z][a-z0-9_-]*)"|([A-Za-z_][A-Za-z0-9_-]*))(?:\s*:\s*("[A-Za-z0-9_.:/-]+"|[A-Za-z0-9_.:/[\]-]+))?\s*$/;

/** The words of a shell for a call's arguments, or null when a shell has no such flag or the text is no argument list. */
function shellWords(list: string, form: ToolForm): string | null {
  const flags = new Map([...form.flags].map(([flag, a]) => [a.name, { flag, type: a.type }]));
  let first = "", rest = "";
  for (const one of list.split(",")) {
    const m = ONE_ARGUMENT.exec(one), name = m?.[1] ?? m?.[2], a = name === undefined ? undefined : flags.get(name);
    if (!a) return null;
    const value = m![3]?.replace(/^"|"$/g, "");
    if (a.type === "boolean") {
      if (value === "false") continue;
      if (value !== undefined && value !== "true") return null;
      rest += ` --${a.flag}`;
    } else if (name === form.positional) first = ` ${value ?? name!.toUpperCase()}`;
    else rest += ` --${a.flag} ${value ?? name!.toUpperCase().replaceAll("-", "_")}`;
  }
  return first + rest;
}

/**
 * Every tool that this host does not list as the line that does the same in a shell:
 *
 *   rightnow_kit_status {dir:KIT_HOME, process:true}
 *   `rightnow kit status KIT_HOME --process --json`
 *
 * Only our own sentences name a tool so, and what they put in for a value is a placeholder, a word or a number. A name
 * inside a path, an address or a longer word is somebody's own and stays.
 */
export function shellLines(text: string, forms: readonly ToolForm[]): string {
  const by = new Map(forms.flatMap((f) => f.unlisted === undefined ? [] : [[f.unlisted, f] as const]));
  if (!by.size || !text.includes("rightnow_")) return text;
  // A file that a program imports can have the name of a tool, and that line is code.
  return text.replace(/(?<![\w./\\:@-]|\bimport )(`?)(rightnow_[a-z0-9_]+)(?![\w/\\:@-]|\.\w)(?: \{([^{}]*)\})?(`?)/g, (m, open: string, name: string, list: string | undefined, close: string) => {
    const form = by.get(name);
    if (!form) return m;
    const said = list === undefined ? "" : shellWords(list, form);
    // A call that no shell line can say: the command's own help has the rest.
    const line = `rightnow ${form.words}${said ?? " --help"} --json`;
    return open || close ? open + line + close : `\`${line}\``;
  });
}
