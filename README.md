# rightnow

The `rightnow` command, for RightNow optimizations.

- A customer's coding agent runs it from the prompt it copies in the console, or adds it as an MCP server with `rightnow mcp`.
- It records the shape of their traffic as a trace: numbers and a few fixed words (timings, token counts, the kind of serving engine), never a prompt or an output.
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

npm serves this CLI from 2.6.16 on: `npm i -g rightnow-cli` (the same as `@rightnowai/cli`). A version can reach npm a
little after the installers. PyPI does not serve it yet. The npm packages (`scripts/npm-pack.ts`) carry the same binaries, and their launcher
makes the same check before every start (`scripts/npm/launcher.cjs`): the platform package carries the release's
SHA256SUMS and its signature, the launcher's package carries the pinned key, and a binary whose sha256 is not the
signed one never runs. `NPM_LIVE_FROM` in `src/core/packages.ts` names the
first version npm serves, and the install lines the CLI prints name npm from it on.

## Start here

1. Install with one of the two lines above.
2. `rightnow login --request`: sign in so this terminal may ask for runs. The workspace owner authorizes it. A machine that only pulls and verifies kits signs in with plain `rightnow login`.
3. `rightnow check ORG/NAME --gpu KIND --count N`: the check. It shows how the model fits, At most (the most the run can cost) and any reason a run does not start. It asks nothing and stores nothing.
4. `rightnow optimize ORG/NAME --gpu KIND --count N`: asks for the run. The owner pays or presses Start on the run's page, and the run starts then.
5. `rightnow run <run id> --watch`: follow the run until it ends.
6. `rightnow deploy <run id>`: on the Linux machine with the GPUs.

Every command, flag, error code and exit code: `docs/commands.md` (generated from the CLI).

Every command takes `--json`, which prints exactly one JSON document on stdout. A failure carries `error.code`, `error.hint` and, when there is one, `next`: the exact command to run next. `docs/commands.json` lists every error code with its exit and next step.

**Where the sign-in is kept:**
- The tokens go to the OS keychain (macOS Keychain, Windows Credential Manager, libsecret).
- Where there is none (a headless GPU box), or `RIGHTNOW_KEYCHAIN=off`, they go to `~/.config/rightnow/credentials.json` (Windows: `%LOCALAPPDATA%\rightnow-cli`), readable by your user only. On Windows a sign-in an older version saved in `%APPDATA%\rightnow` moves there on first use; nothing else in that folder is touched.
- A sign-in is bound to the address it came from and is never sent to another one.
- `RIGHTNOW_TOKEN`, when set, is used as given: an access token that lives 1 hour and is never refreshed or saved. `rightnow logout` does not clear it: unset it.
- One machine holds one sign-in per folder. To keep a sign-in for each of two workspaces, give each its own folder with `RIGHTNOW_CONFIG_DIR` (a full path, one folder per workspace), set in the shell that works in that workspace. Each folder keeps its own keychain entry, and a logout in one leaves the other signed in.

**In a coding agent's shell** (`CLAUDECODE=1` or `AI_AGENT` set) every command answers as JSON, and `--human` prints text for a person. `NO_COLOR=1` turns colour off. `RIGHTNOW_NO_BROWSER=1` shows the sign-in link instead of opening a browser.

**What it sends:** `trace upload --dry-run` prints the exact body and sends nothing. No sentence the server writes is printed or handed to an agent; errors are the CLI's own words.

**Kit keys:** `src/kit/keys.ts` pins the public keys a kit may be signed with: `kit-2026-12-a` and, for its rotation, `kit-2026-12-b`. `kit pull` refuses a kit signed by any other key with `kit_key_unknown`.

The API the CLI uses is described in `contracts/cli-api.md`. Its base is `https://www.rightnowai.co/api/cli/v1`.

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
| `contracts/rightnow-kit-report.v1.schema.json` | The one closed code a kit pull sends when it refuses a kit, or a verify when the kit's verify step crashed |
| `contracts/cli-api.md` | The API |

## Develop

```
bun install
bun test
bun run typecheck
bun run scripts/build.ts linux-x64   # dist/rightnow-linux-x64 and dist/SHA256SUMS
```
