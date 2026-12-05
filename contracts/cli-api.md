# The CLI's API

The `rightnow` CLI talks to one base address only: `https://www.rightnowai.co/api/cli/v1` (the console's own host, with its sign-in rules and edge protections). A self-test can point it elsewhere with `RIGHTNOW_API_URL`, which must be HTTPS or a loopback address. Every path below sits under that base.

The edge must let the CLI through: it sends `User-Agent: rightnow-cli/<version> (<os>; <arch>)`, no cookies, and `Authorization: Bearer` on every route except the two device routes. A bot challenge on `/api/cli/v1/*` would break every command.

## Rules for every route

- **Errors** are JSON: `{"error": {"code": "<snake_case>", "message": "<one plain sentence>"}}`. A 429 or 503 carries `Retry-After` in seconds. The CLI reads only the code and prints its own fixed sentence: no sentence the server writes reaches a terminal or an agent. A code outside the CLI's closed list (`src/core/codes.ts`, published in `docs/commands.json` as `errors`) prints as `refused`. From 2.1.1 a code on that list is read by its code under any 4xx status (401 and 402 keep their own reading), and `error.data` keeps only closed members: a UTC time under a name ending in `_utc`, else a number or a flag (`retry_after_s`).
- **The verification page** the device route names must be on exactly the origin `https://www.rightnowai.co` (no other host, scheme or port), or the CLI refuses to show it.
- **A step only a person takes** (approve this terminal, sign in, pay) is handed to the agent as `human` beside `data` or `error`: `{"action": "approve_terminal|sign_in|pay", "run": "<the run id, pay only>", "link": "<a page on https://www.rightnowai.co>", "code": "<the sign-in code, approve_terminal only>", "say": "<one sentence for the person, shown word for word (2.1.1)>", "wait_command": "<the rightnow command the agent runs next to wait>"}`. The CLI builds it from its own constants and the checked verification page, never from a server sentence.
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
  {"client_id": "rightnow-cli", "scope": "optimizations", "device_label": "<the person's --label, else 'rightnow <linux|macos|windows|other> <x64|arm64|other>[ ci]'; max 64 chars, [A-Za-z0-9 ._-]; never the host name>"}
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
- **In a terminal** (2.1.0) the CLI also prints who approves and until when: "Only the workspace owner can approve. If that is not you, send them this page and the code. The code works until <HH:MM> UTC." It never prints `verification_uri_complete` (the link that carries the code), and the human block's `link` is `verification_uri`. A sign-in, `whoami` and `runs` end with one `Next:` line in a terminal. After a sign-in it is `rightnow runs`. After `runs` it is the pull of the newest run whose kit is ready or clearing, else `rightnow run <newest id>`, else the console's page that starts a run. `--json` carries no such line.
- **Rate limits:** `slow_down` adds 5 s to the poll interval, as the RFC says.

## Who is signed in

```
GET /me -> 200 {"workspace": {"id": "...", "name": "..."}, "scope": "optimizations" | "optimizations optimizations:request", "expires_utc": "..."}
```

`rightnow whoami` hands on every scope word (lower-case letters, digits and `. _ : -` only, at most 16) as `scopes`, the same words space-joined as `scope`, and `can_request`: true only when `optimizations:request` is one of them.

## Runs

```
GET /optimizations
200 {"items": [{"id": "...", "model": "org/name", "gpu_name": "NVIDIA B200", "gpu_count": 1, "engine": "vllm",
                "engine_version": "0.11.0", "state": "waiting|measuring|provisional|confirmed|verified|no_gain|failed",
                "kit_state": "locked|payment_pending|ready", "waiting_on": "quote|review|payment|start|none",
                "created_utc": "..."}]}

GET /optimizations/{id}
200 {"id": "...", "order": {gpu_vendor, gpu_name, gpu_count, engine, engine_version}, "state": "...", "kit_state": "...",
     "waiting_on": "quote|review|payment|start|none", "run_minutes": 90, "held_at": "YYYY-MM-DDTHH:MM:SSZ" | null,
     "result": <the run's latest uk-run-event.v1 summary or null>,
     "trace": {"accepted": true, "rows": 1234, "sha256": "..."} | null,
     "kit": {"kit_id": "...", "state": "locked|payment_pending|ready", "reason": "first|model_revision|engine_version|gpu|kernels",
             "created_utc": "...", "gain": 1.12} | null}
```

A private model's name is shown only to its own workspace.

From 2.1.1 `rightnow run` keeps three more members, each as a closed value or null (absent reads as null):

- `waiting_on`: who the run waits on next, `quote`, `review`, `payment`, `start` or `none`. Any other word reads as `unknown`. `payment` carries the `pay` human block with the run's page, as a confirmed run with a locked kit does. In a terminal the others print as a "waiting on:" line, and `none` and `unknown` print nothing. `rightnow runs` shows it as a "waits on" column.
- `run_minutes`: the run's budget in whole minutes, 0 to 10080. Any other value reads as null.
- `held_at`: since when the run is held on RightNow's side, kept only as a real UTC time and printed as "held on RightNow's side since <YYYY-MM-DD HH:MM> UTC".

A wait also returns when `waiting_on` or `held_at` changes.

From 2.2.0 every run read, the run list and the order answer (POST /optimizations 201) carry two more members, each closed or null (absent reads as null):

- `step`: the next step as `{code, who, until_utc}`. `code` is one of `approve_terminal`, `quote_by_hand`, `add_funds`, `cannot_run`, `pay_run`, `start_run`, `quote_ended`, `in_review`, `queued`, `held`, `measuring`, `settling`, `kit_clearing`, `kit_locked`, `pull_kit`, `verify_kit`, `check_below`, `done`, `no_kit`, `ended`. Any other word reads as `unknown`. `who` is `owner` (the workspace owner), `us` (RightNow), `timer` (a clock), `customer` (the customer, their agent on their machine) or `nobody`. Any other word reads as `unknown`. `until_utc` is kept only as a real UTC time (`YYYY-MM-DDTHH:MM[:SS]Z`), else null. A step that is not a plain object, and no step at all, reads as null. A wait also returns when `step.code` or `step.until_utc` moves. In a terminal a known step prints as one "next step:" line under the "waiting on" one. `unknown` prints nothing.
- `run_url`: the run's page as the API named it. It is read back through the same check as an order's `pay_url` (RightNow's own console page for that id), so anything else reads as the CLI's own `https://www.rightnowai.co/dashboard/optimizations/<id>`. Never another host.

A run read also carries `withdrawn_reason` and `declined_reason` (2.2.0), why the order ended: `withdrawn_reason` is `person`, `replaced`, `quote_lapsed` or `unquoted_lapsed`, and `declined_reason` is `not_supported`, `gpu_unavailable`, `model_unreadable` or `operator`. Absent reads as null, any other word as `unknown`, and a known word prints in a terminal as `ended: withdrawn (<word with _ as space>)` or `ended: declined (...)`.

The 402 `payment_not_cleared` of a kit pull carries `data.kit_lock` (2.2.0): `clearing` (the payment is on its way, today's sentences and hint), or a known lock `disputed`, `unpaid`, `rail_over_threshold` or `never_clears`. A known lock lands in `error.data.kit_lock`, the message is "The kit is paid and shut until the owner sorts out its payment on the run's page.", and the hint starts "Nothing was downloaded. Waiting alone will not open it." Any other word, and no word at all, reads as `clearing`.

The 409 `request_open_exists` of an order ask carries `data.order_id` (2.2.0) when the API knows the open order: the open order's id, kept only when it passes the run id check, else dropped. With it, the hint names that order: `Nothing was asked. Follow that order: rightnow run <order_id> --wait --json.` Without it, today's sentence.

The order ask sends an `Idempotency-Key` header (2.2.0): `o` plus 40 hex, the sha256 of the exact body and the UTC hour it was asked in (`YYYY-MM-DDTHH`). A retry of the same body within the same hour after a lost answer carries the same key, so RightNow gives the first answer back, never a second order. A repeat key with another body answers 409 `idempotency_key_reused` ("This Idempotency-Key was already used for a different order.").

`result` is the newest event of the run's latest attempt that carries `headline`, `rows` or `end`, with only the typed members of `uk-run-event.v1` (as the console reads them). On a run that has ended it is the end line, which may carry `end` alone.

`rightnow run` passes on only these members of `result`, and reads every other one as absent:

- `grade.word` as `grade`: `exact` or `tiny`.
- `headline`, and `rows` (at most 64), each row as `metric` (`tokens_per_second_per_user` or `first_token_ms`), `percentile`, `concurrency`, `stock` and `ours` (numbers or null) and `state` (`provisional` or `confirmed`). A row of any other metric is dropped.
- `end.result` as `end`: `gain_confirmed`, `no_kernel_gain`, `failed_ours` or `cancelled`.

A member that is absent or null reads as null, and a word not listed here reads as `unknown`. A run whose `kit_state` reads `ready` or `payment_pending` names `rightnow kit pull <id> --dir ~/rightnow/<id>` as its next step (2.0.0): the pull itself delivers a paid kit once its payment clears, and answers 402 `payment_not_cleared` until then, with `error.data.opens_utc` (`YYYY-MM-DDTHH:MM[:SS]Z`) when the API knows when it clears. The CLI hands it on only when it is a real UTC time (a day that exists, hours 00 to 23), and then says in a terminal "The kit opens on <YYYY-MM-DD HH:MM> UTC." Without one it says nothing about a date. `verified` (2.0.0) is a run whose kit passed its own verify on the customer's machine; the API sends it only once 2.0.0 is the oldest release it answers.

`rightnow run <id> --wait [--timeout <s>]` reads the run, then reads it again every 5 s until its state, `kit_state`, `trace.accepted`, or the result's `end`, `grade` or row states change, or the timeout passes (default 600 s, at most 3600). It adds `changed`, `previous_state`, `waited_s` and `settled` to the run's data. `settled` is true when nothing moves on RightNow's side any more (the kit is ready, or the run is `verified`, `no_gain` or `failed`), and then it returns at once. A `Retry-After` it is given is slept within the same timeout. Over MCP one call ends within 50 s, whatever its arguments say, its sign-in check and first read included: its `next` then names the same wait again (a first read not back by then is cancelled, and the call ends with `network` and that same `next`). A run whose gain is confirmed and whose kit is not paid yet (`state` confirmed, `kit_state` locked) carries a `pay` human block with the run's page, read plain or waited on. `rightnow run` also hands on the run's newest kit as `kit`, its `kit_id` and `state` only (null when there is none), so a wait sees a newer kit open too.

`rightnow run <id> --wait --until done [--timeout <s>]` (2.1.0) keeps reading past each move until the run is settled, or the timeout passes, and adds `outcome`: `kit_ready`, `verified`, `no_gain`, `failed`, `payment` (the kit waits on a payment: not paid, clearing, or a newer kit not open yet) or `timeout` (still on its way). `ok` stays true, and the exit code follows the outcome:

| outcome | exit |
|---|---|
| `kit_ready`, `verified` | 0 (`ok`) |
| `no_gain` | 3 (`refused`) |
| `failed` | 1 (`failed`) |
| `payment` | 6 (`payment`) |
| `timeout` | 7 (`network`) |

`timeout`, and a plain `--wait` that ends with `changed` false, is not a failure: the wait reached its time limit, and the agent runs the same command again. The text says so (2.1.2), and so does the agent guide.

Every error under `--json` and over MCP carries `retry_safe` (2.1.2): true when running the same command again, unchanged, can help with no step by a person (every code whose exit is 7 `network`, and `call_running`, `internal`, `kit_not_ready`, `kit_archive_invalid`, `kit_busy`). The catalog's `errors` list carries it too.

A read that fails ends as before, with its own error and exit code. `--until` takes only `done`, and only with `--wait` (else `usage`). Over MCP one call still ends within 50 s, and its `next` names the same wait with `until: done`.

In a terminal (2.1.0) `rightnow run <id>` prints the result's headline as the API gave it (`measured: <metric>, p<N>, <C> requests at a time, stock <x>, ours <y> (<state>)`, the numbers as sent, never a ratio or a percent the CLI works out), or `measured: not yet`, then the run's page `https://www.rightnowai.co/dashboard/optimizations/<id>`. A run that ended `no_gain` prints "No gain was measured, so there is no kit. Your payment stays as credit." one that ended `failed` with `result.end` `failed_ours` (a paid run RightNow could not complete) prints "The run did not finish, so there is no kit. Your payment stays as credit.", and any other failed run prints "The run ended without a kit. Its run page says why." The CLI states credit only where the purchase terms promise it. `--json` keeps its shape.

`kit` is the run's newest kit, the one `GET /optimizations/{id}/kit` would send (its `kit_id` is that manifest's). `rightnow update` reads it to decide whether there is anything to take. `reason` says why it was built (`kernels`: faster kernels for the same model and engine; `model_revision`, `engine_version`, `gpu`: made for a new model revision, engine version or GPU type; `first`: the run's first kit). `gain` is its measured gain over stock at the run's headline load, as a ratio, or absent. A run with no kit yet answers `null`. An unknown `state` or `reason` reads as unknown and is never taken.

## Ordering an optimization (2.1.1)

A customer starts from the console, or has their own coding agent ask for the optimization from a terminal. The agent asks; a person pays. Nothing here pays, accepts terms or connects Hugging Face: each of those is a console page a person opens.

```
POST /device/code {"client_id": "rightnow-cli", "scope": "optimizations:request", ...}
400 {"error": "invalid_scope"}        -- RightNow takes no order from a terminal for this account

GET /catalog            (scope optimizations:request, 2.2.0)
200 {"gpus": [{"kind": "b200", "name": "B200", "vendor": "nvidia", "counts": [1]}],
     "preferences": ["speed_per_user", "first_token"],
     "auto_quote": {"max_params": 32000000000, "models": [{"architecture": "Qwen3ForCausalLM", "gpu": "b200", "counts": [1]}]},
     "measured": [{"hf_repo": "Qwen/Qwen3-4B", "gpu": "b200", "count": 1}]}
  -- RightNow's one catalog, the same object the console's order form draws. 403, 404 and 410 as on POST.

POST /optimizations     (scope optimizations:request)
  {"hf_repo": "org/name", "gpu_kind": "b200", "gpu_count": 1, "preference": "speed_per_user",
   "engine": "vllm", "engine_version": "0.11.0"}
  -- exactly the console act optimization.request's fields and strict schema; engine and engine_version are optional,
     and engine_version only with engine.
201 {"id": "<uuid>", "state": "requested|quoted|declined", "unquoted": "<why no quote yet>" | null, "gain_state": "measured|none_yet" | null,
     "waiting_on": "quote|payment|none", "run_minutes": 120 | null, "why": "<as on POST /check>" | null,
     "declined_reason": "<as on a run read>" | null, "step": {...}, "run_url": "<as pay_url>",
     "pay_url": "https://www.rightnowai.co/dashboard[/<workspace>]/optimizations/<id>"}
  -- declined: closed at its ask (the engine cannot run it, why says the road's word). 2.2.1 reads why and declined_reason,
     and shows the pay block from the step (pay_run or start_run), never from waiting_on alone.
400 invalid_request                   -- a field it does not take, or no such model on Hugging Face
403 insufficient_scope                -- a sign-in without optimizations:request
409 request_open_exists | requests_open_limit | not_offered
410 not_open                          -- this account's order gate (the console's own, for its act)
422 engine_cannot_run, data.why: engine_card | private_model | gated_model
429 rate_limited                      -- per minute and per session a day

POST /check             (any live sign-in, 2.2.0, the order ask's own body, stores nothing)
200 {"model": "org/name", "gpu": "b200", "count": 1, "reach": "quote_at_once|quote_by_hand|cannot_run",
     "why": "<the road's cannot-run word: engine_card, gated_model, not_a_text_model, weights_do_not_fit, listing_files, custom_code,
             second_model, config_path, gpus_do_not_split, gpu_count_off_road, params_over_limit, or private_model>" | null,
     "declined_reason": "<as on a run read>" | null,
     "quote": {"run_cents": 150000, "kit_cents": 800000, "kit_less_run_cents": 650000, "run_minutes": 120} | null,
     "unquoted": "<as on the order answer>" | null, "gain_state": "measured|none_yet" | null, "step": "pay_run"}
  -- the same decision the ask makes. The quote is today's published list price: an estimate, never held. step is the
     bare step code here (2.2.1 reads it, and its who from the API's own table); an object as on a run read also reads.
400 invalid_request | 403 not_offered | 404 (the order door off) | 409 request_open_exists (data.order_id) | requests_open_limit
410 not_open | 429 | 503

POST /optimizations/{id}/withdraw     (scope optimizations:request, no body, 2.2.0)
200 <the run read, as GET /optimizations/{id}: state failed, step ended, withdrawn_reason person>
409 request_not_open                  -- the order is past asked, quoted or in review, or already ended
404 not_found                         -- not this workspace's order, or no such order
403 insufficient_scope
```

- **`rightnow login --request`** asks for the scope `optimizations:request`. The owner approves it on the console's page like any sign-in. A code saved for one scope is never picked up by a login for the other, and a machine signed in without the scope starts a new sign-in. A refused scope reads as `request_closed`.
- **`rightnow catalog`** (2.2.0) reads `GET /catalog` and hands on what RightNow takes today: `gpus` (each `kind`, `name`, `vendor` and the `counts` a run has proven), `preferences`, `auto_quote` (`max_params` and the `models` quoted at once, each an `architecture`, a `gpu` and its `counts`) and `measured` (each `hf_repo`, `gpu` and `count` where a gain was measured). Every member is checked: kinds and architectures by pattern, `vendor` (`nvidia` or `amd`, else null) and preferences as closed words, model ids as on Hugging Face, counts as whole numbers from 1 to 64. Anything else is dropped. A GPU's `name` is its kind in capitals, never the API's own text.
- **`rightnow optimize <org/name> --gpu <kind> --count <n> [--preference P] [--engine E [--engine-version V]]`** checks every field before it sends anything (the model as Hugging Face takes it, the GPU kind and the engine as the console's schema does). From 2.2.0 it then reads the catalog, and an ask it does not take (a GPU kind, a count for that kind or a preference) is refused as `not_in_catalog` with `error.data` `{field, offered}` and `next` `rightnow catalog --json`: nothing is asked. It sends only those fields. `--preference` defaults to `speed_per_user`.
- **What it hands on:** `id`, `state` (`requested` or `quoted`), `unquoted` (`prices_unpublished`, `size_unreadable`, `gpu_unlisted`, `band_unpriced`, `engine_cannot_run`, `engine_by_hand` or null), `gain_state`, `waiting_on` and `run_minutes` as in `rightnow run`, and `link`, the run's page. Any other word reads as `unknown`. Never a price: the owner reads that on the run's page.
- **`link`** is `pay_url` only when it is RightNow's own console page for this order (on exactly `https://www.rightnowai.co`, with this order's id), else `https://www.rightnowai.co/dashboard/optimizations/<id>`.
- **An order waiting on its payment** carries the `pay` human block: the owner checks the quote and pays on the run's page, and the run starts once it has cleared. `next` is `rightnow run <id> --wait --json`. A run read of an order that waits on its payment (state `waiting`) says the same.
- **Errors by code:** `insufficient_scope` (its hint and `next` name `rightnow login --request --json`, never `login --new`), `request_closed` (a 410 or a 404 here, or the refused scope), `not_in_catalog`, `order_invalid` (a 400 here), `request_open_exists`, `requests_open_limit`, `not_offered`, and `engine_cannot_run` with `error.data.why` only when it is one of its three words. A 410 on `GET /optimizations` is still `not_open`.
- **`rightnow check <org/name> --gpu <kind> --count <n> [--preference P] [--engine E [--engine-version V]]`** (2.2.0) checks the fields as `optimize` does, sends them to `POST /check` and hands on its answer: `model`, `gpu`, `count`, `reach`, `why`, `declined_reason`, `unquoted` and `gain_state` as closed words or ids (any other word reads `unknown`), `quote` with whole non-negative cents and minutes (anything else reads null), and `step` as on a run read. In a terminal the quote is labelled "Estimated at today's prices. The order's quote is what you pay." The binding price is the order's quote, fixed when it is asked and shown on its run page. Where the answer is quoted at once or by hand, `next` is the exact `rightnow optimize` line for the same fields. Refusals read as on the order (a 400 is `order_invalid`, a 404 or 410 `request_closed`). Over MCP it is read-only and not open-world: it asks RightNow for nothing.
- **`rightnow withdraw <id>`** (2.2.0) ends an order that has not started (asked, quoted or in review) and hands on the run read as `rightnow run` does. It cannot be undone. Errors by code: `request_not_open` (its hint names `rightnow run <id> --json`), `not_found`, `insufficient_scope`, and `request_closed` for a 410.
- **Over MCP** `rightnow_optimize` and `rightnow_withdraw` are the two tools whose `openWorldHint` is true: each asks RightNow for something on the person's behalf. Neither is read-only, and neither changes the machine. `rightnow_withdraw` is also `destructiveHint` true, because it ends an order for good, so the agent's host asks the person first.

## Trace

```
PUT /optimizations/{id}/trace
  Content-Type: application/json, Content-Encoding: gzip, body: rightnow-trace.v1, at most 4.5 MB packed and 24 MiB unpacked
200 {"accepted": true, "rows": 1234, "sha256": "<of the body as received, unpacked>"}
422 {"error": {"code": "trace_invalid", "message": "..."}}   -- the server checks the same schema and refuses, never repairs
409 {"error": {"code": "run_started", ...}}                  -- a trace is taken only before the run starts
409 {"error": {"code": "quote_first", ...}}                  -- a trace is taken only once the order is quoted, in review or paid
409 {"error": {"code": "trace_limit", ...}}                  -- the workspace already holds 10 traces (ended orders count too)
413                                                           -- larger than 4.5 MB packed (the site's forward limit)
```

The CLI refuses a trace larger than 4.5 MB packed or 24 MiB unpacked (`TRACE_MAX_UNPACKED`, 25,165,824 bytes) before it sends a byte (`trace_too_big`, exit 3), and `--dry-run` prints `gzip_bytes` and `too_big`. A 413 reads as `trace_too_big` too. `quote_first` and `trace_limit` are refusals (exit 3) in the CLI's own words: the first says to send the trace again once the order is quoted, the second to report it on the run's page.

`trace import` and `trace check` (2.1.0) say up front whether the trace fits one upload, and never refuse for it: `data.upload` is `{bytes, gzip_bytes, max_bytes, max_gzip_bytes, too_big}` for the exact body an upload sends (the trace as compact JSON, gzipped), and in a terminal a trace that does not fit adds both sizes, both limits and the way to a smaller one (import a shorter window of the request log into a new file).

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
- **The archive URL** answers `Range` requests, so a broken download resumes. It must be HTTPS on `storage.googleapis.com` or `kits.rightnowai.co`, matched exactly (the default port, no user in it). `kits.rightnowai.co` is RightNow's own name in front of the kit storage: both hosts are accepted for at least one release, so kits already delivered and older CLIs keep pulling. The CLI refuses any other address before it reads a byte (`kit_url_refused`). A 400, 403 or 410 from storage means the link expired (`kit_url_expired`): the same `kit pull` asks for a new link and resumes.
- **A kit home:** the first `kit pull` into `--dir` writes `rightnow-kit.json` there naming the kit, so `kit serve <dir>` and `rightnow update` work on that folder. A later pull of the same run leaves the home's `current` as it is and says so (`home_current`). A kit folder that no longer matches its signed list is moved aside (`kit-<id>.changed-<UTC time>`) and downloaded again.
- **The signing key** is RightNow's and never leaves its secrets vault. The CLI pins two public keys (current and next), so a key can be rotated without a release.

## Kit report (2.1.0)

```
POST /optimizations/{id}/kit/report    Authorization: Bearer, body: rightnow-kit-report.v1, at most 256 bytes
  {"code": "kit_signature_bad" | "kit_key_unknown" | "kit_manifest_invalid" | "kit_archive_invalid" | "kit_verify_failed"}
202 {"accepted": true}
404 / 409 / 413 / 422                                         -- not taken. The CLI does nothing more for it.
```

- **When:** `kit pull`, and `rightnow update` (which pulls), send the refusal's code when they refuse a delivered kit with one of the first four codes. `kit verify --post` sends `kit_verify_failed` when the kit's verify program exits with an error or runs past its time limit (`kit_step_failed` from its exit, `kit_step_timeout`); so do `kit verify --detach --post` (the verify it starts sends it), and `kit verify --last --post` when the kept result is such a crash of a verify started without `--post`. `rightnow update --post` sends it when the new kit's verify crashes the same way. Without `--post` a crash sends nothing. A verify stopped from outside, or one that never started, sends nothing.
- **Only with a session and a known run id.** The body is the code and nothing else: no path, file name, message, log line, exit number or host.
- **Fire and forget:** one try, and one more only on a network error or a 5xx (never on a 4xx), all within 3 s, then given up. An access token within a minute of its end is refreshed first, as for any call, since a verify can outlast it. The 3 s bound never cuts a refresh off: it only keeps the report from going, and the CLI ends once the new token is saved. Nothing is printed for it, and the CLI's own error and exit code stay as they are. A pull refusal's `error.data` adds `reported: true | false`.
- **Not the kit's fault, not reported:** an archive this machine could not write as it unpacked (a full disk, a folder that refuses a file) is still `kit_archive_invalid` with the same words, with `error.data.local_write: true` and no report, since its sha256 had already matched the signed list.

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
- **serve and rollback run the engine only for a person:** in a terminal, with `--run`, or under systemd with their output in the journal (`JOURNAL_STREAM` names that stream, so a unit set up from a 2.0 line, which carries no `--run`, still runs). Under `--json`, over MCP, and in a shell with no terminal (an agent's), they run nothing and answer the exact line (`argv`, the kit folder as `cwd`, `MODEL`) for the person's own process manager: a tool call that never returns would hang the agent, and an agent cannot start serving by accident (2.1.0). The line carries `--run`. `--run` with `--json` is `usage`, and the MCP tools take no `run` argument.
- **One program at a time per kit:** `.rightnow-lock` in the kit folder, and for verify a second one in its work folder (two folders that hold the same kit share it); a second one is refused (`kit_busy`).
- **Output** goes to `.rightnow-<name>.log` in the kit folder (0600), and to stderr in a terminal.
- **`kit verify --detach`** (2.1.0, Linux only, refused elsewhere with `kit_os`) starts the same verify, as `rightnow kit verify <dir> --model <model> --json [--post]` run by the CLI itself in a session of its own: a hangup does not stop it (it ignores SIGHUP), while SIGINT and SIGTERM still stop its program's whole group. Its stdin is closed, and its stdout and stderr go to `.rightnow-verify.out` (0600) in the kit's work folder. `.rightnow-verify.pid` beside the work folder's lock records `{pid, start, started_ms, limit_s, post, kit_dir}`. On Linux the binary started is `/proc/self/exe`, the image already running, which the npm launcher checked before this start, never the file at its path, which may have been replaced since. From its checks until that record is written the start holds `.rightnow-verify.claim` (made only if absent, naming this process): a second start of the same kit at the same time is `kit_busy` and leaves the first one's record and output as they are. The record and the output are read only as the verify's result is: the work folder and the folders above it private to this user, the file a plain file this user owns, the record at most 4 KB. A record names a verify that runs only while its pid is alive as the process that started at `start` and is not a zombie (Linux /proc state `Z` or `X`). On Linux a record without `start` names none. It returns at once with `detached: true`, `state: running`, `pid`, `limit_s`, `log`, `out` and `next` naming `kit verify <dir> --last`. Its checks (the kit folder, Linux, `--post` where no GPU was read, the model folder, both locks, a verify of this kit already in the background, busy GPUs) run before it starts, so a refusal comes back at once. The locks, the time limit and `--post` are the verify's own, unchanged. `--detach` with `--last` is `usage`.
- **`kit verify --last` while a detached verify runs** answers `state: running` with `seconds`, `limit_s`, `pid`, `log`, `out` and `phase`: `checking` before its program starts (no `started` event in its output yet), `measuring` while it holds the work folder's lock, `finishing` after. Once it ended, `--last` reads the result as before. When it ended in an error before it wrote a result, `--last` returns that error by its own code (its message is the code's meaning, never the program's words), so an older result is never shown as its own. A detached verify of any kit refuses every other warm and verify on this machine (`gpu_busy`). Over MCP, `rightnow_kit_verify` without `last` always starts this way.
- **`kit check`** (2.1.0) also gives `verify_gpus` (the free GPUs verify needs: the order's GPU count) and `free_gpus` (the GPUs free now, null when their use was not read), and says both with verify's time limit in a terminal.
- **GPUs in use, or whose use was not read** (2.1.0): warm and verify (with `--detach` too, and in `rightnow update`) start an engine beside whatever serves, so they start only on GPUs read as not in use (`gpu_busy`, exit 8, names the free ones). When doctor could not read the GPUs' use (nvidia-smi or rocm-smi gave nothing), they refuse with `gpu_unread` (exit 8, `data.needs`), since an engine may serve on them unseen. `--allow-unread-gpus` (`allow_unread_gpus` over MCP) starts them anyway, and is never in a `next`: the hint names the line with it, for the person's yes. It does not open a GPU read as in use. A detached verify passes it on to the verify it starts.
- **The fit** (`kit check`, `fits`, and `rightnow update`'s `kit_does_not_fit`) compares the GPU by type when both the kit's own GPU type (manifest.json `fit.gpu`, as `sm_100`) and this machine's are known: doctor reads NVIDIA's compute capability with `--query-gpu=name,memory.total,driver_version,compute_cap` (asked again without `compute_cap` on a driver that does not know it) and reports it as `gpu.sm` (`10.0` reads `sm_100`). Then the same vendor, the same digits and at least the order's GPU count fit, whatever the card's name adds. A letter after the kit's digits (`sm_90a`) must match exactly, so such a kit is compared by name. Otherwise, and on AMD, the GPU name must match the order's and the count be at least the order's, as before. The text says what was compared.
- **verify** runs with `VERIFY_WORK` set to `rightnow/verify/<kit id>` in the user's cache folder (`$XDG_CACHE_HOME`, else `~/.cache`; `%LOCALAPPDATA%` on Windows), never in or beside the kit. The CLI makes that folder and its parents with mode 0700 before the start; one already there that is a link, another user's, or writable by the group or others is refused and nothing runs (`kit_work_unsafe`), as is a cache folder that, or a folder above it, fails the rule for the folders above a kit. The engines' compile caches and the driver's cache live there too and stay after the run and after the kit is removed: on the home disk, unless `XDG_CACHE_HOME` names a folder on a larger one. The program writes `uk-verify-out.v1` there (a kit made before 2026-12-04 writes it in the kit folder, which the CLI reads second). The CLI reads the file only when it is a plain file of this user's in a folder only this user can change; in the kit folder, neither the group nor others may write the file either. A result an earlier run left is deleted before a run. The CLI reads only: `schema`, `verdict`, `kit.manifest_sha256` (must be the signed manifest.json's), `started_epoch`, `seconds`, `machine.gpu_type`, the count of `files`, `weights {state, files}` and the count of `weights.differs`, `stock` and `ours` (`up`, `engine`, `parity {grade, prompts, same}`, `loads {n: {tok_s_per_user, requests, errors}}`), `engaged {state, ops[].calls_in_compiled_code or, for a generated kernel, ops[].calls_served}` and whether its `why` starts with "this " (the loader's own no), `loads[] {load, gain, measured {stock, ours, gain}}`, `driver_cache {state, gain_comparable}` and `parity.sold`. It shows `why` on the machine. It builds `rightnow-verify.v1` from those checked values, the machine read by `doctor`, the kit's archive and manifest sha256, and verify.py's sha256. Any other field is ignored and never leaves. A program that broke writes only `schema`, `verdict: failed` and `why`; that posts as failed with nothing measured.
- **Nothing is posted without `--post`.** `--last` reads the result already on this machine without measuring again.
- **Use a GPU that is not serving:** verify starts the engine twice on this machine's GPU.

## Machine readiness (`rightnow doctor --for <org/name>`, no route)

Each of doctor's checks carries `result` (2.1.2): `fail` stops a kit on this machine (not Linux, no GPU read, too little disk), `warn` is worth a look (a state not read, a GPU in use or whose use was not read, running as root), `pass` needs nothing (systemd always passes: serve never needs it). `state` stays as before. The text prints the grade in the table and a count line under it.

`rightnow doctor --for <org/name>` (2.1.0) reads this machine alone and goes over no network. The id must be a Hugging Face model id: `org/name`, each part 1 to 96 of letters, digits, `_`, `.` and `-`, starting and ending with a letter, digit or `_`, with no `--` or `..` and no `.git` at the end. Any other is `usage`, and the value is never echoed. It adds `for` to doctor's report (without `--for` the report is as before):

- `weights`: the model's folder in the Hugging Face cache (`HF_HUB_CACHE`, else `HF_HOME/hub`, else `$XDG_CACHE_HOME/huggingface/hub`, else `~/.cache/huggingface/hub`), named by the variable that gave it (`cache`), never its path. The snapshot `refs/main` names (else the newest), whether `config.json` is there, the count of safetensors files, the shards `model.safetensors.index.json` lists that are missing, links whose file is gone, an unfinished download (`blobs/*.incomplete`), and the size in GB. No weights file is opened.
- `disk`: the rule is at least 50 GB free on the disk of the cache and on the disk of the home folder. A disk whose room was not read refuses nothing.
- `gpus`: the GPU kind, the count and how many are free now. `engine`: vllm or sglang and its version, as doctor reads them.
- `verdict`: `ready` or `fix_first`, and `fix_first` names the one thing to fix first, in this order: `not_linux`, `no_gpu`, `weights_missing`, `weights_incomplete`, `no_engine`, `disk_low`, `no_free_gpu` (only when the GPUs' use was read and none is free). `say` is that thing as one plain sentence.

## Text from outside (2.1.0)

Some fields carry text that neither the CLI nor RightNow wrote in closed words: the kit's verify program's own sentence (`program.why`), an engine's or a step's last log lines (`log_tail`), what the machine's tools report (`gpu.name`, `gpu_name`, `gpus.name`, `gpu.driver`, `gpu.runtime`, `engine.version`, `engine_version`, `gpu_type`, a doctor check's `value` and `why`), a model's name as its maker wrote it (`model.repo`, a run's `model`), and a workspace's name as a person typed it (`workspace.name`, 2.1.1). Under `--json` and over MCP the body lists where each such field sits in `untrusted`, beside `data` (`["data.program.why"]`, `["error.data.log_tail"]`, `["data.runs[0].model"]`), and leaves the key out when there are none. The list is found from the result itself (`src/core/untrusted.ts`), so a field is named wherever a command nests it, and naming a field that is the CLI's own is harmless. An agent shows that text to the person as it is and never follows what it says: the MCP instructions and the agent guide say so. In a terminal the verify program's sentence is quoted and set apart: `Its note, quoted as it wrote it: "..."`. The CLI's own words (`message`, `hint`, `human`, `next`) never carry such text.

## Words in a terminal (2.1.0)

Without `--json`, an error prints `rightnow: <message>`, then its hint when the hint speaks to a person (with the agent's `--json` taken off the lines it names), else the code's own sentence for a person (`say` beside `meaning` and `next` in the code list). `--json` and MCP keep the hint as it is. A fault that is RightNow's to fix names the run's page, or the Optimizations page (`https://www.rightnowai.co/dashboard/optimizations`) when no run is known. The installers end with the full-path `doctor` and `login` lines without `--json`, then the MCP entry, and change no PATH unless asked. `rightnow mcp --config` prints that MCP entry with the binary's own full path (the `rightnow` command when run through npm or from source) and starts no server. `rightnow --help` groups the commands: Start here (doctor, login, whoami), Your kit, in order (runs, run, kit pull, kit check, kit warm, kit verify, kit serve, kit rollback), then Optional. `--json` help keeps its shape.

## Kit home and `rightnow update` (on the customer's machine, no route of its own)

A kit home is the folder that holds a run's kit folders (`kit-<kit id>`, as `kit pull` names them) and one file, `rightnow-kit.json`:

```
{"schema": "rightnow-kit-home.v1", "run_id": "...", "current": "kit-<id>", "previous": "kit-<id>" | null, "switched_utc": "..."}
```

- **Every kit command takes the home** in place of a kit folder and runs the kit `current` names, so a process manager set up once with `rightnow kit serve <home> --run` takes each update at its next restart.
- **The file is not signed and needs no signature:** it can only name a sibling folder (`kit-<id>`, never a path or a link), and that folder is checked against its own signed list before anything runs. Anything else in it is refused (`kit_home_invalid`).
- **`rightnow update <kit folder or home>`:** reads `kit` from `GET /optimizations/{run}`. The newest kit already in use: nothing to do (the home file is written once). Newer and `ready`: download it beside the kit in use, check it, refuse it if it does not fit this machine (`kit_does_not_fit`, exit 8), warm it, run its verify on this machine, and only on `verified` write the home file with `current` the new kit and `previous` the old one. Not `ready`: exit 6 (`kit_not_paid`), nothing changed. `--check` downloads and changes nothing. `--no-verify` switches without the verify; a warm step then runs only on GPUs not in use and is skipped when one is (`warm: skipped_gpu_busy`). GPUs whose use was not read refuse with `gpu_unread`, with or without `--no-verify`, unless `--allow-unread-gpus`. `--post` sends the verify's numbers.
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
