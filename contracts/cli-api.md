# The CLI's API

The `rightnow` CLI talks to one base address only: `https://www.rightnowai.co/api/cli/v1` (the console's own host, with its sign-in rules and edge protections). A self-test can point it elsewhere with `RIGHTNOW_API_URL`, which must be HTTPS or a loopback address. Every path below sits under that base.

The edge must let the CLI through: it sends `User-Agent: rightnow-cli/<version> (<os>; <arch>)`, no cookies, and `Authorization: Bearer` on every route except the two device routes. A bot challenge on `/api/cli/v1/*` would break every command.

## Rules for every route

- **Errors** are JSON: `{"error": {"code": "<snake_case>", "message": "<one plain sentence>"}}`. A 429 or 503 carries `Retry-After` in seconds. The CLI reads only the code and prints its own fixed sentence: no sentence the server writes reaches a terminal or an agent. A code outside the CLI's closed list (`src/core/codes.ts`, published in `docs/commands.json` as `errors`) prints as `refused`.
- **The verification page** the device route names must be an `https://*.rightnowai.co` address, or the CLI refuses to show it.
- **Authentication:** every route except the two device routes takes `Authorization: Bearer <access token>`.
  - An expired token answers 401 with code `token_expired`.
  - A token without the scope answers 403 with code `insufficient_scope`.
- **Scope:** one scope, `optimizations`. It allows only these things, and only on the signed-in workspace's own runs:
  - read the runs;
  - upload a trace;
  - download a kit that has been paid for;
  - post a verify.
- **What tokens cannot do:** no key, billing change, account change or other workspace is reachable.
- **Token lifetimes:**
  - access tokens live 1 hour;
  - refresh tokens live 30 days and rotate on every use;
  - the console lists the CLI's sessions, and any of them can be revoked there.
- **Not open:** every route answers 410 with code `not_open` while Optimizations are not open. That holds for every workspace alike. The CLI prints `not_open` (exit 3) and says to stop and tell the person: retrying or reinstalling will not help. A CLI version the API no longer serves gets 410 with code `cli_outdated`, which the CLI prints as `cli_outdated` (exit 3) with the installer line for that machine. The CLI never retries a 410.
- **Retries:** the CLI retries a GET or PUT on 429, 502, 503 and 504, and a POST only on 429 and 503 (the server did not take it), at most 3 times. It waits as `Retry-After` says, and retries only while its waits add up to 15 s or less. Past that it stops at once: `rate_limited` (429) or `server` (503), exit 7, with `error.data.retry_after_s` set to the wait asked for and nothing done. So a verify is never posted twice, and an agent is never left waiting in silence.
- **Logging:** no request or response body is logged. A trace or verify body is stored only as the record of that run.

## Sign-in (OAuth 2.0 Device Authorization Grant, RFC 8628)

```
POST /device/code
  {"client_id": "rightnow-cli", "scope": "optimizations", "device_label": "<the machine's own label, optional, max 64 chars, [A-Za-z0-9 ._-]>"}
200 {"device_code": "...", "user_code": "BCDF-GHJK", "verification_uri": "https://www.rightnowai.co/cli/device",
     "expires_in": 600, "interval": 5}

POST /device/token
  {"grant_type": "urn:ietf:params:oauth:grant-type:device_code", "device_code": "...", "client_id": "rightnow-cli"}
200 {"access_token": "...", "token_type": "Bearer", "expires_in": 3600, "refresh_token": "...", "scope": "optimizations",
     "workspace": {"id": "...", "name": "..."}}
400 {"error": "authorization_pending" | "slow_down" | "access_denied" | "expired_token"}   (RFC 8628 section 3.5 shape)

POST /token/refresh   {"refresh_token": "...", "client_id": "rightnow-cli"}  -> 200 as /device/token
POST /token/revoke    {"token": "..."}                                       -> 200 {}
```

- **The approval page** asks the person to type the user code shown in their terminal, then shows the device label and asks them to approve. `verification_uri_complete` is optional: the person types the code either way.
- **Approval** is the workspace owner's: a console session of the owner, signed in within the last 15 minutes.
- **The CLI** with `--json` or without a terminal returns the code at once (`state: pending`, `next` names `rightnow login --json --wait 90`). Each later call picks up the same code until it is approved or expires. Already signed in, it calls `GET /me` and asks for no code unless `--new`. While a code from `--new` waits, every `login` picks up that code, never the old session, and the `next` of a `--new` call keeps `--new`.
- **Rate limits:** `slow_down` adds 5 s to the poll interval, as the RFC says.

## Who is signed in

```
GET /me -> 200 {"workspace": {"id": "...", "name": "..."}, "scope": "optimizations", "expires_utc": "..."}
```

## Runs

```
GET /optimizations
200 {"items": [{"id": "...", "model": "org/name", "gpu_name": "NVIDIA B200", "gpu_count": 1, "engine": "vllm",
                "engine_version": "0.11.0", "state": "waiting|measuring|provisional|confirmed|verified|no_gain|failed",
                "kit_state": "locked|payment_pending|ready", "created_utc": "..."}]}

GET /optimizations/{id}
200 {"id": "...", "order": {gpu_vendor, gpu_name, gpu_count, engine, engine_version}, "state": "...", "kit_state": "...",
     "result": <the run's latest uk-run-event.v1 summary or null>,
     "trace": {"accepted": true, "rows": 1234, "sha256": "..."} | null,
     "kit": {"kit_id": "...", "state": "locked|payment_pending|ready", "reason": "first|model_revision|engine_version|gpu|kernels",
             "created_utc": "...", "gain": 1.12} | null}
```

A private model's name is shown only to its own workspace.

`result` is the newest event of the run's latest attempt that carries `headline`, `rows` or `end`, with only the typed members of `uk-run-event.v1` (as the console reads them). On a run that has ended it is the end line, which may carry `end` alone.

`rightnow run` passes on only these members of `result`, and reads every other one as absent:

- `grade.word` as `grade`: `exact` or `tiny`.
- `headline`, and `rows` (at most 64), each row as `metric` (`tokens_per_second_per_user` or `first_token_ms`), `percentile`, `concurrency`, `stock` and `ours` (numbers or null) and `state` (`provisional` or `confirmed`). A row of any other metric is dropped.
- `end.result` as `end`: `gain_confirmed`, `no_kernel_gain`, `failed_ours` or `cancelled`.

A member that is absent or null reads as null, and a word not listed here reads as `unknown`. A run whose `kit_state` reads `ready` or `payment_pending` names `rightnow kit pull <id> --dir ~/rightnow/<id>` as its next step (2.0.0): the pull itself delivers a paid kit once its payment clears, and answers 402 `payment_not_cleared` until then, with `error.data.opens_utc` (`YYYY-MM-DDTHH:MM[:SS]Z`) when the API knows when it clears. `verified` (2.0.0) is a run whose kit passed its own verify on the customer's machine; the API sends it only once 2.0.0 is the oldest release it answers.

`kit` is the run's newest kit, the one `GET /optimizations/{id}/kit` would send (its `kit_id` is that manifest's). `rightnow update` reads it to decide whether there is anything to take. `reason` says why it was built (`kernels`: faster kernels for the same model and engine; `model_revision`, `engine_version`, `gpu`: made for a new model revision, engine version or GPU type; `first`: the run's first kit). `gain` is its measured gain over stock at the run's headline load, as a ratio, or absent. A run with no kit yet answers `null`. An unknown `state` or `reason` reads as unknown and is never taken.

## Ordering an optimization (a proposal, not built)

A customer starts from the console and can connect their own coding agent to start the optimization. The agent asks; a person pays. Nothing here pays, accepts terms or connects Hugging Face: each of those is a console page a person opens.

```
GET /catalog
200 {"gpus": [{"kind": "b200", "name": "NVIDIA B200", "vendor": "nvidia", "counts": [1, 2, 4, 8]}, ...],
     "engines": [{"engine": "vllm", "versions": ["0.11.0", ...]}, {"engine": "sglang", "versions": [...]}],
     "preferences": ["<the closed list of OPTIMIZATION_PREFERENCES>"]}

POST /optimizations     (scope optimizations:request)
  {"hf_repo": "org/name", "gpu_kind": "b200", "gpu_count": 1, "engine": "vllm", "engine_version": "0.11.0",
   "preference": "<one of preferences>"}
  -- exactly the console's own order fields and strict schema; engine_version only with engine.
201 {"id": "...", "state": "waiting", "quote": {"amount_cents": 123400, "currency": "usd", "covers": "run|kit|run_and_kit"} | null,
     "pay_url": "https://www.rightnowai.co/dashboard/<workspace>/optimizations/<id>"}
409 {"error": {"code": "hf_not_connected"}}       -- a private or gated model the workspace has not connected; data.connect_url
422 {"error": {"code": "gpu_not_offered" | "engine_not_offered" | "model_not_supported" | "request_invalid"}}
429 {"error": {"code": "requests_open_limit"}}     -- the workspace already holds the most open, unpaid orders (proposal: 5)
```

- **The same rules as the console's act:** the intake verdict, the model checks and the rate limits. The person who approved the device must still hold a role that allows `optimization.request` on the workspace; a token whose approver lost it answers 403 `insufficient_scope`.
- **A second scope, `optimizations:request`**, asked for only by `rightnow login --request` and named on the console's approval page ("this machine may ask for optimizations"). A machine that only deploys never holds it.
- **`quote` is the API's own figure;** the CLI never computes a price. It prints `pay_url` and the amount, and its `next` is `rightnow run <id> --wait`.
- **`pay_url`** must be an `https://*.rightnowai.co` page, or the CLI refuses to show it, as with the device page.
- **Abuse:** at most 5 open unpaid orders a workspace, and the console's own request limit. An order nobody pays is withdrawn by the console's existing sweep.

On the CLI (2.1.0, once the API route exists): `rightnow optimize <org/name> --gpu <kind|here> [--count N] [--engine vllm|sglang] [--engine-version V] [--preference P]`, and the same as an MCP tool that is not read-only (the agent's host asks the person first). `--gpu here` maps this machine's GPU (`doctor`) to a `gpu_kind` from `/catalog`. `rightnow run <id> --wait` follows the order to a kit, printing states only.

## Trace

```
PUT /optimizations/{id}/trace
  Content-Type: application/json, Content-Encoding: gzip, body: rightnow-trace.v1, at most 4.5 MB packed and 64 MB unpacked
200 {"accepted": true, "rows": 1234, "sha256": "<of the body as received, unpacked>"}
422 {"error": {"code": "trace_invalid", "message": "..."}}   -- the server checks the same schema and refuses, never repairs
409 {"error": {"code": "run_started", ...}}                  -- a trace is taken only before the run starts
413                                                           -- larger than 4.5 MB packed (the site's forward limit)
```

The CLI refuses a trace larger than 4.5 MB packed before it sends a byte (`trace_too_big`, exit 3), and `--dry-run` prints `gzip_bytes` and `too_big`. A 413 reads as `trace_too_big` too.

## Kit

```
GET /optimizations/{id}/kit
402 {"error": {"code": "payment_not_cleared", ...}}          -- until the kit payment has fully cleared
409 {"error": {"code": "kit_not_ready", ...}}                -- the run has not finished, or its delivered kit is not in place yet
409 {"error": {"code": "no_kit", ...}}                       -- the run made no kit (no gain, or failed)
200 {"manifest": "<rightnow-kit-manifest.v1 as a JSON string, the exact bytes that were signed>",
     "signature": "<base64 Ed25519 signature over those bytes>", "key_id": "kit-2026-12-a",
     "url": "<short-lived HTTPS URL of the tar archive>", "url_expires_utc": "..."}
```

- **The archive** is the kit packer's output as it is (one ustar file, manifest.json first, every file under
  one folder `kit/`, the same bytes from any copy). The signed list names each file without the `kit/` folder, plus
  manifest.json; `archive.sha256` and `archive.bytes` are the archive's own. The CLI takes `kit/` off each name when the
  first file is `kit/manifest.json`, and refuses a member outside it.

- **The signed bytes** are the `manifest` string encoded as UTF-8, exactly as sent. The CLI checks the signature before it parses the manifest or downloads anything.
- **The archive URL** answers `Range` requests, so a broken download resumes. It must be HTTPS on `storage.googleapis.com` (the default port, no user in it). The CLI refuses any other address before it reads a byte (`kit_url_refused`). A 400, 403 or 410 from storage means the link expired (`kit_url_expired`): the same `kit pull` asks for a new link and resumes.
- **A kit home:** the first `kit pull` into `--dir` writes `rightnow-kit.json` there naming the kit, so `kit serve <dir>` and `rightnow update` work on that folder. A later pull of the same run leaves the home's `current` as it is and says so (`home_current`). A kit folder that no longer matches its signed list is moved aside (`kit-<id>.changed-<UTC time>`) and downloaded again.
- **The signing key** is RightNow's and never leaves its secrets vault. The CLI pins two public keys (current and next), so a key can be rotated without a release.

## Kit programs (on the customer's machine, no route)

The kit is what the optimization run delivers. Its own `manifest.json` (uk-kit-manifest.v1) must be one of the signed files; the CLI reads from it only whether the kit is optimized, its fit (GPU type and engine build), its serve port and ready time, whether it has a warm step, the grade sold and the figures per load. The CLI runs only these programs of the kit, never another file:

| Command | Runs | How |
|---|---|---|
| `kit warm` | `python3 -B nvcache-warm.py <kit folder>` | once before traffic, under 1 hour (only a kit with a warm step) |
| `kit serve` | `sh serve.sh [words after --]` | the engine with the kit, in the foreground until stopped |
| `kit verify` | `python3 -B verify/verify.py` | stock, then the kit, on this GPU; under `2 x ready_s + 1 h` (at most 6 h) |
| `kit rollback` | `sh serve-stock.sh [words after --]` | the engine without the kit, in the foreground until stopped |

- **Before any program**, the kit folder is checked again as if just downloaded: the signature over `.rightnow-manifest.json` against a pinned key, then every listed file's size, sha256 and (for a file listed as runnable) run permission, with no file reached through a link, then the kit's own manifest.json. A kit that changed runs nothing (`kit_changed`, `kit_manifest_invalid`). On Linux and macOS, a kit folder, a folder or file in it, or a kit home's `rightnow-kit.json` that another user owns or that the group or others can write runs nothing either (`kit_folder_unsafe`), and neither does a kit folder another account could rename: every folder above it must be this user's or root's and, unless it is sticky like /tmp, writable by no other user and by no group but the user's own.
- **MODEL:** every program gets `MODEL`, the model's folder, from `--model <folder>` or the environment. The folder must exist; it is read on the machine only and never sent.
- **Environment:** only `PATH HOME USER LOGNAME SHELL LANG LC_ALL LC_CTYPE TERM TZ TMPDIR CUDA_VISIBLE_DEVICES NVIDIA_VISIBLE_DEVICES CUDA_HOME HIP_VISIBLE_DEVICES ROCR_VISIBLE_DEVICES ROCM_PATH LD_LIBRARY_PATH HF_HOME HF_HUB_CACHE HF_HUB_OFFLINE XDG_CACHE_HOME XDG_RUNTIME_DIR` from the machine, plus `MODEL`, `RIGHTNOW_KIT_DIR`, `RIGHTNOW_RUN_ID`, `RIGHTNOW_KIT_ID` and `RIGHTNOW_STEP`; verify also gets `VERIFY_SECONDS` and `VERIFY_READY_S` when they are plain numbers. No token, key or other secret reaches a program (not `HF_TOKEN` either: the model is a local folder). A program that needs another name asks performance to add it here.
- **Each runs in its own process group**, with no stdin. verify and warm are stopped with everything they started at their limit (`kit_step_timeout`). serve and rollback have no limit. Ctrl-C, SIGTERM or SIGHUP to the CLI is passed to the program's whole group (SIGTERM, then SIGKILL after 30 s for serve and rollback, 10 s for verify and warm); a stopped verify or warm ends with `kit_step_stopped` and its results are never read or posted.
- **Under `--json` and over MCP, serve and rollback run nothing:** they answer the exact line (`argv`, the kit folder as `cwd`, `MODEL`) for the person's own process manager, since a tool call that never returns would hang the agent.
- **One program at a time per kit:** `.rightnow-lock` in the kit folder, and for verify a second one in its work folder (two folders that hold the same kit share it); a second one is refused (`kit_busy`).
- **Output** goes to `.rightnow-<name>.log` in the kit folder (0600), and to stderr in a terminal.
- **verify** runs with `VERIFY_WORK` set to `rightnow/verify/<kit id>` in the user's cache folder (`$XDG_CACHE_HOME`, else `~/.cache`; `%LOCALAPPDATA%` on Windows), never in or beside the kit. The CLI makes that folder and its parents with mode 0700 before the start; one already there that is a link, another user's, or writable by the group or others is refused and nothing runs (`kit_work_unsafe`), as is a cache folder that, or a folder above it, fails the rule for the folders above a kit. The engines' compile caches and the driver's cache live there too and stay after the run and after the kit is removed: on the home disk, unless `XDG_CACHE_HOME` names a folder on a larger one. The program writes `uk-verify-out.v1` there (a kit made before 2026-12-04 writes it in the kit folder, which the CLI reads second). The CLI reads the file only when it is a plain file of this user's in a folder only this user can change; in the kit folder, neither the group nor others may write the file either. A result an earlier run left is deleted before a run. The CLI reads only: `schema`, `verdict`, `kit.manifest_sha256` (must be the signed manifest.json's), `started_epoch`, `seconds`, `machine.gpu_type`, the count of `files`, `weights {state, files}` and the count of `weights.differs`, `stock` and `ours` (`up`, `engine`, `parity {grade, prompts, same}`, `loads {n: {tok_s_per_user, requests, errors}}`), `engaged {state, ops[].calls_in_compiled_code or, for a generated kernel, ops[].calls_served}` and whether its `why` starts with "this " (the loader's own no), `loads[] {load, gain, measured {stock, ours, gain}}`, `driver_cache {state, gain_comparable}` and `parity.sold`. It shows `why` on the machine. It builds `rightnow-verify.v1` from those checked values, the machine read by `doctor`, the kit's archive and manifest sha256, and verify.py's sha256. Any other field is ignored and never leaves. A program that broke writes only `schema`, `verdict: failed` and `why`; that posts as failed with nothing measured.
- **Nothing is posted without `--post`.** `--last` reads the result already on this machine without measuring again.
- **Use a GPU that is not serving:** verify starts the engine twice on this machine's GPU.

## Kit home and `rightnow update` (on the customer's machine, no route of its own)

A kit home is the folder that holds a run's kit folders (`kit-<kit id>`, as `kit pull` names them) and one file, `rightnow-kit.json`:

```
{"schema": "rightnow-kit-home.v1", "run_id": "...", "current": "kit-<id>", "previous": "kit-<id>" | null, "switched_utc": "..."}
```

- **Every kit command takes the home** in place of a kit folder and runs the kit `current` names, so a process manager set up once with `rightnow kit serve <home>` takes each update at its next restart.
- **The file is not signed and needs no signature:** it can only name a sibling folder (`kit-<id>`, never a path or a link), and that folder is checked against its own signed list before anything runs. Anything else in it is refused (`kit_home_invalid`).
- **`rightnow update <kit folder or home>`:** reads `kit` from `GET /optimizations/{run}`. The newest kit already in use: nothing to do (the home file is written once). Newer and `ready`: download it beside the kit in use, check it, refuse it if it does not fit this machine (`kit_does_not_fit`, exit 8), warm it, run its verify on this machine, and only on `verified` write the home file with `current` the new kit and `previous` the old one. Not `ready`: exit 6 (`kit_not_paid`), nothing changed. `--check` downloads and changes nothing. `--no-verify` switches without the verify. `--post` sends the verify's numbers.
- **`rightnow update <home> --back`** swaps `current` and `previous` (no request to the server). Nothing is ever deleted: old kit folders stay until the person removes them.
- **The CLI never stops or starts the engine for an update.** The switch takes effect at the engine's next start.

## Verify

```
POST /optimizations/{id}/verify    body: rightnow-verify.v1 (judged by src/verify/verdict.ts against what was delivered)
200 {"verdict": "verified" | "below_our_measure" | "not_comparable" | "failed", "reason": "<a reason of verdict.ts>", "words": "<one fixed sentence>",
     "record_id": "..."}
422 {"error": {"code": "verify_invalid", ...}}
```

- The verdict rules are in `src/verify/verdict.ts`.
- A `below_our_measure`, or a `failed` whose reason is ours (kit_did_not_serve, ops_unused, answers_changed), opens an issue for our team, with ids and figures only.
- A verify is stored as reported. It never changes a price or our own rows.
