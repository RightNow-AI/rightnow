# rightnow

The `rightnow` command, for RightNow optimizations.

- A customer's coding agent runs it from the prompt it copies in the console, or adds it as an MCP server with `rightnow mcp`.
- It records the shape of their traffic as a trace (numbers only).
- Once a kit has been paid for, it pulls the kit, serves it on their own GPUs, verifies it, and posts the numbers back, so the console can say "Verified on your GPUs".

The binaries are signed, on releases.rightnowai.co.

## Install

```
# Linux, macOS, and Windows in Git Bash
curl -fsSL https://www.rightnowai.co/cli/install.sh | sh

# Windows PowerShell 5.1 or PowerShell 7, no Git Bash
irm https://www.rightnowai.co/cli/install.ps1 | iex
```

Both installers check SHA256SUMS against the same pinned Ed25519 release key before anything is written
(`scripts/install.sh`, `scripts/install.ps1`; the PowerShell one carries its own RFC 8032 check, since Windows has none
built in). The website serves the same files at `https://www.rightnowai.co/cli/`.

npm serves no release of this CLI: `rightnow-cli` and `@rightnowai/cli` there hold packages from before 2.0.0, so
install with the two lines above. The npm packages (`scripts/npm-pack.ts`) carry the same binaries, and their launcher
makes the same check before every start (`scripts/npm/launcher.cjs`): the platform package carries the release's
SHA256SUMS and its signature, the launcher's package carries the pinned key, and a binary whose sha256 is not the
signed one never runs. Once npm serves a release, `NPM_LIVE_FROM` in `src/core/packages.ts` names it and the install
lines the CLI prints name npm too.

## Commands

| Command | What it does | Sends anything |
|---|---|---|
| `rightnow doctor` | Reads the GPU, driver, engine, systemd, disk and user | No |
| `rightnow trace import <log> --out t.json` | A trace from your own request log (JSONL or CSV) | No |
| `rightnow trace metrics --url http://127.0.0.1:8000/metrics --out t.json` | A trace from the engine's `/metrics`, with no change to serving | No |
| `rightnow trace record --upstream http://127.0.0.1:8000 --out t.json` | A trace with measured arrivals: point the client at 127.0.0.1:8001 for a while; every request passes through unchanged, only arrival times and token counts are kept (adds about 0.2 ms to the first byte, 2 ms at 32 in flight) | No |
| `rightnow trace check <t.json>` | Checks a trace against `contracts/rightnow-trace.v1.schema.json` | No |
| `rightnow trace show <t.json>` | Everything the trace would send: its fields and its rows | No |
| `rightnow login [--label NAME] [--new] [--wait S]` | Sign in: on a computer with a browser, a RightNow page opens there and the workspace owner presses Allow (RFC 8252 with PKCE, RFC 9126). On a machine with no browser a code is shown for the owner to approve (RFC 8628). With `--json` or without a terminal it returns the sign-in at once. Run `rightnow login --json --wait 90` to finish: it keeps the same sign-in. Signed in already, it says so and starts nothing unless `--new`. `--device` always takes the code flow | The code request only |
| `rightnow logout` | Ends the session on the server, then deletes the saved sign-in | The token to revoke |
| `rightnow whoami` | The signed-in workspace | No body |
| `rightnow runs`, `rightnow run <id>` | Your runs, and one run's order, state, result and kit | No body |
| `rightnow trace upload <t.json> --run <id> [--dry-run]` | Sends exactly the checked trace, gzipped, and checks the server's sha256. `--dry-run` prints the body and sends nothing | The trace |
| `rightnow kit pull <id> [--dir D]` | Checks the signed list against a pinned key before any download, resumes a broken download, checks every file, unpacks into `kit-<kit id>`. The first pull into D makes D the kit home (`rightnow-kit.json`), so the serve line names D and a later `rightnow update` takes effect. Installs nothing | No body |
| `rightnow kit check <kit folder>` | Checks the folder against its signed list (signature, every file) and whether it fits this machine. Runs nothing | No |
| `rightnow kit warm <kit folder> --model <folder>` | Runs the kit's warm step once before traffic (only a kit that has one) | No |
| `rightnow kit serve <kit folder> --model <folder> [-- engine words]` | Checks the folder again, then runs the engine with the kit (`serve.sh`) in the foreground until Ctrl-C. With `--json` it runs nothing and returns line, engine_line, cwd, argv and health_url | No |
| `rightnow kit verify <kit folder> --model <folder> [--post] [--last]` | Runs the kit's own verify program (the engine without the kit, then with it, on this GPU), shows parity first, then each load. `--post` sends the numbers; `--last` reuses the last result | With `--post`: numbers, counts and closed words |
| `rightnow kit rollback <kit folder> --model <folder> [-- engine words]` | Runs the engine without the kit (`serve-stock.sh`) in the foreground. Deletes none of your files | No |
| `rightnow update <kit folder or home> --model <folder> [--check] [--back] [--no-verify] [--post]` | Takes the run's newest kit: downloads it beside the one in use, checks, warms and verifies it, then switches the kit home. `--back` undoes one switch | With `--post`: numbers, counts and closed words |
| `rightnow mcp` | The same commands as MCP tools, over stdio | No |
| `rightnow version` | The version | No |

Every command takes `--json`, which prints exactly one JSON document on stdout. A failure carries `error.code`, `error.hint` and, when there is one, `next`: the exact command to run next. `docs/commands.json` lists every error code with its exit and next step.

**Exit codes:**

| Code | Meaning |
|---|---|
| 0 | ok |
| 1 | failed |
| 2 | usage |
| 3 | refused (RightNow or the kit said no, and the same call will not pass by retrying) |
| 4 | sign-in |
| 5 | not found |
| 6 | payment not cleared |
| 7 | network, or RightNow did not take the call (error.code says which) |
| 8 | machine not ready |
| 130 | stopped (the person stopped a wait or a watch with Ctrl-C; the run itself keeps going) |

**Where the sign-in is kept:**
- The tokens go to the OS keychain (macOS Keychain, Windows Credential Manager, libsecret).
- Where there is none (a headless GPU box), or `RIGHTNOW_KEYCHAIN=off`, they go to `~/.config/rightnow/credentials.json` (Windows: `%APPDATA%\rightnow`), readable by your user only.
- A sign-in is bound to the address it came from and is never sent to another one.

**What it sends:** `trace upload --dry-run` prints the exact body and sends nothing. No sentence the server writes is printed or handed to an agent; errors are the CLI's own words.

**Kit keys:** `src/kit/keys.ts` pins the public keys a kit may be signed with: `kit-2026-12-a` and, for its rotation, `kit-2026-12-b`. `kit pull` refuses a kit signed by any other key with `kit_key_unknown`.

**While Optimizations are not open,** the API answers 410 to every command that needs it, and the CLI says `not_open` (exit 3) with the same words for everyone. Retrying or reinstalling does not change it. A 410 that says this CLI version is too old is `cli_outdated` (exit 3), and its hint names the installer line for this machine. The commands that run on this machine alone work now: `doctor`, every `trace` command but `upload`, and every `kit` command but `pull` on a kit you have (`verify` without `--post`).

The API they use is described in `contracts/cli-api.md`. Its base is `https://www.rightnowai.co/api/cli/v1`.

## What it never does

- **Sends telemetry.**
- **Reads, keeps or sends prompts or answers.** A trace holds whole numbers and closed words only. The CLI refuses any other field, and so does the server.
- **Sends a hostname, an IP address, a GPU serial or an environment value.**
- **Runs code from a trace.** A trace is data.
- **Carries the optimizer.** Measuring is done by the kit's own verify step; the CLI runs it, checks what it wrote, and posts that.
- **Updates itself silently.**

## Contracts

| File | What it holds |
|---|---|
| `contracts/rightnow-trace.v1.schema.json` | The traffic shape |
| `contracts/rightnow-verify.v1.schema.json` | What a verify posts |
| `contracts/rightnow-kit-manifest.v1.schema.json` | The signed list of a kit's files and steps |
| `contracts/cli-api.md` | The API |

## Develop

```
bun install
bun test
bun run typecheck
bun run scripts/build.ts linux-x64   # dist/rightnow-linux-x64 and dist/SHA256SUMS
```
