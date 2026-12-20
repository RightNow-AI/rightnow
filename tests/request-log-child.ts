/**
 * For tests/request-log.test.ts only, run with Bun's request log on (BUN_CONFIG_VERBOSE_FETCH): two of rightnow's own
 * requests that no command reaches in a test, each against a stand-in in this process. A kit pull downloads from the
 * signed link its kit read names (the link's signature is a secret), and the trace recorder passes a client's request
 * on to the engine (the client's key and its prompt). This process sends nothing else with fetch that Bun could log, so
 * any request on its stderr is one of rightnow's. Not a test file: prints what it used as one JSON line.
 */
import { join } from "node:path";
import type { Session } from "../src/auth/session.ts";
import { pullKit } from "../src/kit/pull.ts";
import { startRecorder } from "../src/trace/record.ts";
import { fakeApi, makeKit, stdFiles, testKeys } from "./fake-api.ts";

const dir = process.argv[2] ?? "";
const random = () => crypto.randomUUID().replaceAll("-", "");

const api = fakeApi();
const token = "at_" + random() + random();
api.tokens.add(token);
const signature = "sig" + random();
const id = "run_logs01";
api.kits.set(id, { ...makeKit(id, stdFiles()), url: `${api.url}/archive/${id}?X-Goog-Signature=${signature}` });
// A sign-in as RIGHTNOW_TOKEN gives one: used as it is, never refreshed, so no other request is sent for it.
const session: Session = {
  base: api.url,
  env: { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off" },
  fixed: true,
  creds: { api: api.url, access_token: token, refresh_token: "", expires_utc: "9999-12-31T00:00:00Z", workspace: { id: "", name: "" } },
};
const pulled = await pullKit({ session, id, dir: join(dir, "kits"), keys: testKeys.keys });

const key = "ek_" + random();
const prompt = "prompt-" + random();
let keyReached = false;
let promptReached = false;
const engine = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    keyReached = req.headers.get("authorization") === `Bearer ${key}`;
    promptReached = (await req.text()).includes(prompt);
    return Response.json({ choices: [{ text: "ok" }], usage: { prompt_tokens: 5, completion_tokens: 1 } });
  },
});
const recorder = startRecorder({ upstream: `http://127.0.0.1:${engine.port}`, host: "127.0.0.1", port: 0 });
// The client's own request is kept out of the log: what the log could show is the request the recorder passes on.
const res = await fetch(`http://127.0.0.1:${recorder.port}/v1/completions`, {
  method: "POST",
  headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
  body: JSON.stringify({ model: "m", prompt, stream: false }),
  verbose: false,
});
await res.text();
await recorder.stop();
engine.stop(true);
api.stop();

console.log(JSON.stringify({ secrets: [token, signature, key, prompt], files: pulled.files, archive_hits: api.archiveHits, key_reached: keyReached, prompt_reached: promptReached }));
