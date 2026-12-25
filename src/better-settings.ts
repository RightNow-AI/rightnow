/**
 * The settings that made a run faster: the member `settings` of `agent_work`, for the person to put behind their own start
 * command. It is read whole or not at all, because half of them would promise a gain that they do not bring.
 *
 * RightNow sends names and values of a closed list for each engine. This reader is a second wall in front of the person's
 * server, whatever was sent: a flag that opens, loads or names something there is refused, and the whole member with it.
 * One thing it cannot see is a name cut at a dash, which some engines complete by themselves: the closed list holds that.
 *
 * A library that runs a model inside the person's own program has no start command. Its settings are names with dots, for the
 * three places in that program where such a thing is set (PLACES). They are told as that, and never as flags.
 */
export interface BetterSettings {
  engine: string;
  version: string;
  /** So many times as fast beside the engine as it comes, by the judge alone. Absent where only our own bench saw it. */
  times?: number;
  /** A flag, or a flag and its one value. For a library a name of PLACES and its value. All of one kind. */
  args: ([string] | [string, string])[];
  /** The engine's own makers call a part of this an experiment. */
  experimental?: true;
  /** The same settings as one block that is pasted as it stands (readPaste). Absent: they make none, and `args` stands alone. */
  paste?: { language: "python" | "shell"; text: string };
}

const FLAG = /^--(?=.{1,80}$)[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/, WORD = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/, NUMBER = /^-?[0-9]{1,15}(?:\.[0-9]{1,15})?$/;
const ENGINE = /^[a-z][a-z0-9_-]{1,31}$/, VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}(?: \(build [0-9]{1,9}, commit [0-9a-f]{7,40}\))?$/;
/** What opens a server, loads a program, names a place or carries a secret. By the parts of a name, so _ and . are no way around it. */
const OPENS = ["trust", "remote", "host", "port", "addr", "address", "url", "uri", "endpoint", "socket", "uds", "bind", "listen", "path", "dir", "folder", "file", "download", "root", "traces",
  "key", "token", "secret", "password", "auth", "credential", "cert", "ssl", "tls", "origin", "cors", "allow", "plugin", "middleware", "hook", "module", "cls", "class", "code", "script", "template",
  "command", "exec", "env", "rpc", "proxy", "tools", "lora", "adapter", "name", "revision"];
// Many tokens are a size. One is a secret.
const OPEN_PART = new RegExp(`^(?:(?:${OPENS.filter(w => w !== "token").join("|")})s?|(?:trust|remote|host|addr|auth|cred|ssl|tls|allow|download).*|.*(?:key|path|dir|file|url)s?|.*token)$`);
/** Where a library's setting goes, by the first part of its name, as a person's own program says it. */
const PLACES = { load: "Names with load go where your program loads the model.", compile: "Names with compile go into torch.compile.", backends: "Names with backends are set under torch.backends." } as const;
type PlaceOf = keyof typeof PLACES;
/** The call that loads a model does not take this one. */
const ON_THE_MODEL = "load.memory_format", ON_THE_MODEL_SAY = "load.memory_format goes on the loaded model, by its to() call.";
/** One name behind load and compile. Only the framework's switches stand deeper. Shorter than a sentence, the value too. */
const NAME = /^(?=[a-z]+\..{1,64}$)(?:(?:load|compile)|backends(?:\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2})\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, NAMED_WORD = /^[A-Za-z0-9][A-Za-z0-9_-]{0,27}$/;
const placeOf = (name: string): PlaceOf => name.slice(0, name.indexOf(".")) as PlaceOf;
/** The model is the person's own. */
const MODEL = ["model", "models", "tokenizer"];
const parts = (name: string): string[] => name.toLowerCase().split(/[-_.]/);
const opens = (name: string): boolean => parts(name).some(p => OPEN_PART.test(p));
/** An engine can take the beginning of a name for the name, so a last part that begins one of these is refused too. */
function flagOpens(flag: string): boolean {
  const all = parts(flag.slice(2)), last = all.at(-1)!;
  return opens(flag.slice(2)) || OPENS.some(w => w.startsWith(last)) || MODEL.includes(last) || (all.length === 1 && MODEL.some(w => w.startsWith(last)));
}

/**
 * More that no setting of a library may name, by the parts of its name. The first ones keep a file of weights plain data
 * (use_safetensors, weights_only) or bring in code, the others name another file, another place or a way there.
 */
const LIBRARY_OPENS = ["weights", "safetensors", "pickle", "kernel", "kernels", "custom", "pipeline", "pipelines", "config", "subfolder", "variant", "proxies", "mirror", "provider", "library", "repo", "hf",
  "unsafe", "insecure", "options", "backend", "processor", "computed", ...MODEL];
/** A switch of the framework for one kind of number begins its name with "allow" (allow_tf32), and there it opens nothing. Anywhere else that word is refused as in a flag. */
const libraryOpens = (name: string): boolean => opens(placeOf(name) === "backends" ? name.replace(/\.allow_(?=(?:tf32|fp16|bf16)(?:_[a-z0-9_]+)?$)/, ".") : name) || parts(name).some(p => LIBRARY_OPENS.includes(p));
/** A library's setting always has a value: without one nobody knows what to set. */
function readNamed(name: string, value: unknown): [string, string] | null {
  if (libraryOpens(name)) return null;
  if (typeof value === "number") return Number.isFinite(value) && NUMBER.test(String(value)) ? [name, String(value)] : null;
  return typeof value === "string" && (NUMBER.test(value) || (NAMED_WORD.test(value) && !opens(value) && !/localhost/i.test(value))) ? [name, value] : null;
}

/**
 * Whole flags of an engine whose last part is one letter, so that flagOpens takes them for the beginning of another one. Each
 * is compared as it stands and is the beginning of nothing here. Its value is a whole number between two bounds.
 */
const WHOLE: Readonly<Record<string, readonly [number, number]>> = { "--spec-ngram-simple-size-n": [1, 1024], "--spec-ngram-simple-size-m": [1, 1024] };
const inBounds = (value: unknown, [least, most]: readonly [number, number]): boolean => /^[1-9][0-9]{0,5}$/.test(String(value)) && Number(value) >= least && Number(value) <= most;

function readArg(v: unknown): BetterSettings["args"][number] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 2) return null;
  const [flag, value] = v as unknown[];
  if (typeof flag === "string" && NAME.test(flag)) return readNamed(flag, value);
  if (typeof flag === "string" && Object.hasOwn(WHOLE, flag)) return v.length === 2 && (typeof value === "string" || typeof value === "number") && inBounds(value, WHOLE[flag]!) ? [flag, String(value)] : null;
  if (typeof flag !== "string" || !FLAG.test(flag) || flagOpens(flag)) return null;
  if (v.length === 1) return [flag];
  if (typeof value === "number") return Number.isFinite(value) && NUMBER.test(String(value)) ? [flag, String(value)] : null;
  return typeof value === "string" && (NUMBER.test(value) || (WORD.test(value) && !opens(value) && !/localhost/i.test(value))) ? [flag, value] : null;
}

const named = (name: string): boolean => !name.startsWith("--");
/** Settings of a library, for the person's own program, and none for a start command. */
export const ofLibrary = (s: BetterSettings): boolean => named(s.args[0]![0]);

/** Longer than any block of 24 settings. */
const PASTE_MOST = 4_000;
/** The lines of a program that set nothing by themselves. A comment is one of the three that RightNow writes, whole: any other could tell whoever pastes it anything. */
const PLAIN = ["", "# Load your model with load_model: its class first, then what you give from_pretrained today.", "# Put these lines above the one that loads your model.", "import torch", "def load_model(model_class, *args, **kwargs):", "    model = model_class.from_pretrained(*args, **kwargs)", "    return model"];
/** A value as a program writes it. */
const inProgram = (value: string): string => (value === "true" ? "True" : value === "false" ? "False" : NUMBER.test(value) ? value : `"${value}"`);
/** What a program sets, as `name=value`, or null where one of its lines is no line of ours. `head`: the comment that names the engine they were measured with. */
function setBy(program: string, head: string): string[] | null {
  const said: string[] = [];
  for (const line of program.split("\n")) {
    if (PLAIN.includes(line) || line === head) continue;
    const at = /^torch\.(backends\.\S+) = (\S+)$/.exec(line), layout = /^ {4}model = model\.to\(memory_format=torch\.([a-z][a-z0-9_]*)\)$/.exec(line),
      load = /^ {4}model = model_class\.from_pretrained\(\*args, \*\*\{\*\*kwargs, (.+)\}\)$/.exec(line), compile = /^ {4}return torch\.compile\(model, (.+)\)$/.exec(line);
    if (at) said.push(`${at[1]}=${at[2]}`);
    else if (layout) said.push(`load.memory_format="${layout[1]}"`);
    else if (load) said.push(...load[1]!.split(", ").map(pair => pair.replace(/^"([a-z0-9_]+)": /, "load.$1=")));
    else if (compile) said.push(...compile[1]!.split(", ").map(pair => `compile.${pair}`));
    else return null;
  }
  return said;
}
/**
 * The block that a person pastes as it stands: a line of flags, or some lines of a program. Whoever pastes it runs it, so it is
 * held against the settings that were read above: it has to set each of them, to its value, and nothing else. A letter that
 * moves a cursor, another language, a longer text or a line of another form, and there is no block: the settings stand alone.
 */
function readPaste(v: unknown, args: BetterSettings["args"], measured: string): BetterSettings["paste"] | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { language, text } = v as Record<string, unknown>;
  if (typeof text !== "string" || text.length > PASTE_MOST || !/^[!-~](?:[ -~\n]*[!-~])?$/.test(text)) return null;
  if (language === "shell") return !named(args[0]![0]) && text === args.map(pair => pair.join(" ")).join(" ") ? { language, text } : null;
  if (language !== "python" || !named(args[0]![0])) return null;
  const said = setBy(text, `# The settings of your run, measured with ${measured}.`), want = args.map(([name, value]) => `${name}=${inProgram(value!)}`);
  return said !== null && said.sort().join("\n") === want.sort().join("\n") ? { language, text } : null;
}

export function readBetterSettings(v: unknown): BetterSettings | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { engine, version, times, args, experimental, paste } = v as Record<string, unknown>;
  if (typeof engine !== "string" || !ENGINE.test(engine) || typeof version !== "string" || !VERSION.test(version)) return null;
  if (times !== undefined && times !== null && !(typeof times === "number" && times >= 1 && times <= 1e4)) return null;
  if (!Array.isArray(args) || args.length < 1 || args.length > 24) return null;
  const read = args.map(readArg).filter(x => x !== null);
  // Flags and a library's names never stand together: nobody could say where to put them.
  if (read.length !== args.length || read.some(([name]) => named(name) !== named(read[0]![0]))) return null;
  // One flag twice has no one meaning.
  if (new Set(read.map(([flag]) => parts(flag).join("-"))).size !== read.length) return null;
  const block = readPaste(paste, read, `${engine} ${version}`);
  return { engine, version, ...(typeof times === "number" && { times }), args: read, ...(experimental === true && { experimental: true as const }), ...(block && { paste: block }) };
}

const WITHHELD = "The gain came from settings that we cannot hand over in full.";
/** The line for a start command, or a library's names each with its value. No quotes: readArg lets no letter through that a shell or a file of settings reads as more than itself, and there a quote would be a part of the value. */
export const settingsLine = (s: BetterSettings): string => ofLibrary(s) ? s.args.map(pair => pair.join("=")).join(", ") : s.args.map(pair => pair.join(" ")).join(" ");
/** What a person copies: the block as it stands, or else the line. */
export const settingsCopy = (s: BetterSettings): string => s.paste?.text ?? settingsLine(s);
/** `told`: a sentence before it names the settings already. */
const measured = (told: boolean): string[] => told ? ["They were measured with the load of this run. Another load can need others."]
  : ["These settings were measured with the load of this run.", "Another load can need others."];
const EXPERIMENTAL = "The engine's own makers call one of these settings experimental.";
/** What else changes with a library's setting, in the words of the run's page. */
const alsoOf = (s: BetterSettings): string[] => [
  ...(s.args.some(([name]) => name === "load.dtype") ? ["The model then computes in another kind of number than it comes in.", "Its answers are not the same to the last digit."] : []),
  ...(s.args.some(([name]) => placeOf(name) === "compile") ? ["The first requests take longer: the model is compiled while they wait."] : []),
  ...(s.args.some(([name, value]) => /\.allow_[^.]+$/.test(name) && !/^(?:false|0)$/i.test(value ?? "")) ? ["The card then works out some products less exactly."] : [])];

/**
 * What a person reads of them, what they copy last. A block that is a program has each setting in its place already, so
 * no sentence says where one goes. `of`: they are the run's result, a fact beside its kit, or a fact
 * beside another end. A figure is cut and never rounded up.
 */
export function settingsSay(w: { settings?: BetterSettings; settings_withheld?: true }, of: "result" | "kit" | "other"): string[] {
  const kit = of === "kit";
  if (w.settings_withheld) return of === "result" ? [WITHHELD] : [];
  if (!w.settings) return [];
  const { engine, version, times, experimental } = w.settings, cut = times === undefined ? 1 : Math.floor(times * 100 + 1e-6) / 100;
  return [...(cut > 1 ? [`${kit ? "Without a kit: " : ""}${cut.toLocaleString("en-US", { maximumFractionDigits: 2 })} times as fast with other settings, measured by our judge.`] : []),
    ...measured(cut > 1), ...(experimental ? [EXPERIMENTAL] : []),
    ...(ofLibrary(w.settings) ? [...(w.settings.paste ? [] : new Set(w.settings.args.map(([name]) => name === ON_THE_MODEL ? ON_THE_MODEL_SAY : PLACES[placeOf(name)]))), ...alsoOf(w.settings), `${kit ? "Not in the kit: settings" : "Settings"} of ${engine} ${version}, for your own program:`]
      : [`${kit ? "Not in the kit: settings" : "Settings"} for ${engine} ${version}, ${kit ? "for" : "to put behind"} your own start command:`]), settingsCopy(w.settings)];
}
