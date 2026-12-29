# rightnow

Optimize any AI model on any chip, down to the GPU kernel, from your coding agent: the RightNow command line and MCP server. The command orders kernels generated for your model, pulls them and checks every file. What wins is yours to keep.

This is RightNow AI's own command line, `rightnow`. Install it with one line. On Linux, macOS or Git Bash: `curl -fsSL https://www.rightnowai.co/cli/install.sh | sh`. On Windows, in PowerShell: `irm https://www.rightnowai.co/cli/install.ps1 | iex`. The installer checks RightNow's signature on the release before it puts a file in place. Another program on the computer can also be named `rightnow`. The installer never overwrites it, says so and prints the full path of this one. Then sign in with `rightnow login`.

- Work in a terminal or give your coding agent the dashboard prompt. For MCP setup, see [Start here](#start-here).
- Record timings, token counts and engine details without saving prompts or answers.
- Verify the kit on your GPUs. Start the service separately.

The binaries are signed, on releases.rightnowai.co.

## Install

Choose one method. Update with the same installer or package manager and package name.
Update an install in a project or virtual environment there, never globally.

**Linux, macOS or Git Bash on Windows**

```sh
curl -fsSL https://www.rightnowai.co/cli/install.sh | sh
```

**Windows, in PowerShell**

```powershell
irm https://www.rightnowai.co/cli/install.ps1 | iex
```

**With npm (Node 18 or newer)**

```sh
npm install -g rightnow-cli
```

In PowerShell, type `npm.cmd` in place of `npm` if it lets no script run.

In Linux inside Windows (WSL), use the Linux line above. The `npm` there can be Windows' own: it installs for Windows, and `rightnow` then says `node: not found`.

Both scripts verify SHA256SUMS with the same pinned Ed25519 key before installing.
PowerShell includes its own RFC 8032 check.
The website serves the same files at `https://www.rightnowai.co/cli/`.

Since 2.6.16, npm offers the same binaries as `rightnow-cli` and `@rightnowai/cli`.
npm may follow the installers. `scripts/npm-pack.ts` builds the packages.
Before each start, `scripts/npm/launcher.cjs` checks the platform package's signed SHA256SUMS.
It uses the launcher's pinned key and refuses a mismatched binary.
`NPM_LIVE_FROM` in `src/core/packages.ts` sets when CLI install instructions include npm.

Before first use, see [Verify an npm installation](docs/check-npm-install.md).
Check the wrapper, launcher, platform package and native binary's signed checksum.
Check the exact copy you will run. A project check cannot verify a global install.

PyPI offers `rightnow-cli` from 2.6.18. Use `uv tool install rightnow-cli`
or `pipx install rightnow-cli`. Python installs do not check the RightNow release signature.
Each wheel has a [publisher attestation](https://pypi.org/project/rightnow-cli/#files).
To check it, use the exact wheel filename and the repository in the package README for your release.

### Company networks

For the standalone installer and default service, allow outbound HTTPS on port 443
where needed.

| Host | What it is for |
| --- | --- |
| `www.rightnowai.co` | The installer, your sign-in, checks and runs |
| `releases.rightnowai.co` | The program and its signed release files, also for rightnow kit pack |
| `kits.rightnowai.co` | A finished kit |
| `storage.googleapis.com` | The versions that a run tests on your GPU, and a kit's second address |
| `huggingface.co` | The model's files, by Hugging Face's own tool |
| `status.rightnowai.co` | Whether RightNow has a fault, read only when something did not answer |
| `github.com` | RightNow's own Python for a run on your GPU, only after your yes to it |
| `release-assets.githubusercontent.com` | RightNow's own Python for a run on your GPU, only after your yes to it |
| `objects.githubusercontent.com` | RightNow's own Python for a run on your GPU, only after your yes to it |
| `download.pytorch.org` | RightNow's own Python for a run on your GPU, only after your yes to it |
| `download-r2.pytorch.org` | RightNow's own Python for a run on your GPU, only after your yes to it |
| `files.pythonhosted.org` | RightNow's own Python for a run on your GPU, only after your yes to it |
| `stable.repo.amd.com` | RightNow's own Python for a run on your GPU, only after your yes to it |

`rightnow doctor --network` checks the first six hosts and lists blocked ones.
Offline kits need no download access. Keep signed links private.
For a company mirror, use the exact host your administrator supplies. Mirror signed files.
Specify the exact version to replace a different installed copy.
Package managers use their own registries.

Set proxies where the CLI runs. Browser proxy settings do not apply.

| Variable | What it does |
| --- | --- |
| `HTTPS_PROXY` | The proxy for outbound HTTPS, as `http://host:port` |
| `NO_PROXY` | Hosts that skip the proxy. This machine's own addresses always do |
| `NODE_EXTRA_CA_CERTS` | A file with your company's certificate, for a proxy that inspects HTTPS |

### Remove the CLI

Run this in your own terminal:

```sh
rightnow uninstall
```

It shows what rightnow put on this computer, with its size, and what stays. Then it asks once.
After your yes it ends an unused offer of this computer, takes rightnow out of your coding agents,
signs you out, and deletes its settings, notes and engine files, and the program last.

- It never ends a paid run. While one holds this computer, nothing goes.
- Kits stay, so what uses them keeps working. `rightnow uninstall --kits` takes them away too, also one that you pulled into the folder where you are or into your home folder. One in use stays.
- The line that the installer wrote into your shell's file goes with the program, or its folder in your own PATH on Windows. Any other line stays, and it names the file and the line.
- After npm, uv, pipx or pip, and on Windows, it shows the one line that removes the program itself. So it does for a program outside your home folder, because other accounts can use that one.
- It follows no link except to your sign-in. If you moved your kits and left a link, they stay and it names the link.
- Files of other programs stay, also where they lie beside ours. If it can't use a folder, it says how to set that right and takes the rest away.
- `rightnow uninstall --dry-run` only shows the list.
- The last line says what of rightnow is still here, or that all of it is gone.

In each project with the skill, first run `rightnow setup --target claude --remove --project`.

Kits stay until you delete them. They can run without the CLI.

## Start here

On the computer with the GPU, one line does the whole setup:

```sh
rightnow optimize ORG/NAME --gpu here
```

It signs you in, reads the GPU, checks the model and shows the most that a run can cost. It asks before it lends the computer to one run. Then it gives you the link to the finished order. Only you pay and press Start there.

`rightnow` alone shows local status and next steps. Nothing is sent until you choose an action.

Tab completes commands and flags. `rightnow completion bash --human` prints the Bash script. Review it before loading it.

| Shell | Line |
|---|---|
| bash | `eval "$(rightnow completion bash --human)"` |
| zsh | `source <(rightnow completion zsh --human)` |
| fish | `rightnow completion fish --human \| source` |
| PowerShell | `rightnow completion powershell --human > $HOME\rightnow-completion.ps1`, then `. $HOME\rightnow-completion.ps1` |

For future shells, see `rightnow completion --help`. In zsh, load after `compinit`. The CLI writes no shell files.

Give your agent the model, hardware and goal. Replace the capitalized placeholders.

> I run ORG/NAME on one GPU of type KIND, in my own program. Make each answer come sooner. Show a local plan first. Ask before reading files, contacting a service or making changes. Ask one question at a time. Stop at the plan until I approve the next step.

For a local plan using only what you share, copy the prompt from `rightnow guide --plan`. It asks one question at a time and stops at the plan. Use `rightnow guide` for the full workflow. You can also choose settings in the console.

For JSON hosts, `rightnow mcp --plan-only --config --human` prints local planning settings. For Codex, use the TOML preview below. Keep `--plan-only`. It offers only `rightnow_version` and `rightnow_check_preview`. Preview typed settings without sign-in, benchmark files, GPU inspection or service calls. The host may keep your input. A service check needs separate permission.

**Optional agent setup**

- **All detected agents.** Run `rightnow setup` in your terminal. Review agents and files before confirming. Enter writes nothing. Claude Code gets the skill. Codex, Cursor and VS Code each get one MCP entry. Setup preserves your edits and stores no key or sign-in in those files. Undo with `rightnow setup --remove`. For other agents, setup shows how to print an entry.
- **Codex.** `rightnow setup agent --target codex` previews a `rightnow_version` connection check. For local planning, preview the TOML with `rightnow setup agent --target codex --plan-only --human`. Check the CLI path. Keep `args` and `enabled_tools` together. Compare existing entries before saving. Check privately with `codex mcp get rightnow`. The preview never signs in.
- **Claude Code.** `rightnow setup agent --target claude --dry-run` previews the skill. It checks your sign-in with RightNow. To install, omit `--dry-run` in your terminal. A new sign-in uses ordinary access.

With `--target`, setup writes no MCP settings.

### Choose MCP tools

`rightnow mcp` lists tools for sign-in, checks, runs and kits. Hosts read the list each session. For other commands, replies give shell commands. Unlisted calls can only read. Calls that could change, send or cost anything are refused. `rightnow mcp --all` adds all available tools, including logs, kit steps and traces. `rightnow mcp --all --config --human` prints that entry.

### Read-only access

`rightnow mcp --read-only --config --human` prints a restricted entry. Keep `--read-only`. The server uses your existing sign-in for runs, logs, kit status and checks. It refuses other tools. It cannot sign in, order, download, measure, start or change anything.

### Let an agent check one run

With permission, get the original slug and API workspace ID from `rightnow whoami --json`. Dashboard links can use a different ID. Keep the original revision, model, page and settings checks. See `rightnow mcp --run-only --help`.

```sh
rightnow mcp --run-only RUN_ID --workspace SLUG --workspace-id WORKSPACE_ID --config --human
```

Replace the placeholders. This prints settings without sign-in or contacting RightNow. The host and local process list can see the arguments. Even without a name, `--revision`, `--run-model-sha256` and `--run-settings` can identify a model. To keep it private from the host, check locally. Use a trusted host and keep all arguments. The restriction applies only to this server. Other servers and shells are separate.

Only `rightnow_version` and `rightnow_run_status` are available. Neither takes arguments. Status uses your sign-in to check the workspace and read that run. Success returns `ok: true`, `exit: 3` and `data.review_required: true`. Report state, stops and cancellations. Status cannot establish a gain or kit access. On failure, stop and review the original selection.

**From the terminal**

1. **Choose your CLI.** Check `rightnow --version`. With multiple installs, use that CLI's full path throughout.

   **Preview offline.** Run `rightnow check --dry-run ORG/NAME --gpu KIND --count 1 --own` to see the request body. You can add a revision and target as in step 3. Typed settings skip sign-in, files, fit and cost. Use `--gpu here` instead of type and count to read local GPUs. Neither preview sends anything. Omit `--yours-today`. Keep private model names private.

2. **Confirm your workspace.** Run `rightnow whoami --json`. Reuse your sign-in. On `signed_out`, run `rightnow login` for checks or existing runs, then check again. Save `data.workspace.id` as `WORKSPACE_ID` and `data.workspace.slug` as `SLUG` for later sign-in. Stop if either changes or is missing. Browser IDs can differ.

   If `data.kit_key` is `null`, continue to step 3. A server key only downloads paid kits. `data.kit_key.run` must match the run ID or be explicitly `null` for workspace-wide access. If it matches, skip to step 6 and keep reports local. Stop if access is missing or unknown. Leave the key in place.

3. **Check fit and cost.** For an existing run, skip to step 5. With permission, run `rightnow check ORG/NAME --gpu KIND --count 1 --own --workspace-id WORKSPACE_ID`. This sends the model ID and settings to RightNow and creates no order. Use `--own` for company GPUs or `--personal` for your own use on your computer. See the [price page](https://www.rightnowai.co/pricing) for available runs.

   - For a chosen revision, add `--revision COMMIT` with all 40 lowercase hex digits. Confirm it on the run.
   - A target pairs milliseconds per token after the first with concurrent requests. It requires text output. On your own GPUs, a run measures one request at a time.
   - Review **Fit unconfirmed** choices. An estimate cannot prove fit. A matching benchmark load confirms concurrency alone.

4. **Submit once.** An ordinary sign-in covers runs on your GPUs. Run `rightnow connect` on the GPU machine. It shows what runs and what leaves before asking for approval. After a sign-in change, reconfirm the workspace and preview again. Review settings and **At most**, the maximum cost. With approval, use the exact `optimize` command from Next once. Only the owner presses Start or pays.

   Use the supplied Start wait once. For exit 7 with `ok: true` and `data.start_state: pending`, ask before waiting longer. Repeat only the returned read with identical arguments. If uncertain, confirm the original workspace and run ID. Never resubmit.

5. **Follow or resume.** Recheck the workspace. Use the supplied run command unchanged. Keep `--run-page-sha256`, `--run-model-sha256`, `--revision`, `--run-settings` and `--status-only` when present. A status-only read leaves the request under review. With just a confirmed `RUN_ID` and no pending review, use `rightnow run --workspace-id WORKSPACE_ID RUN_ID --watch`. Closing the watch leaves the run going. Only you can press Stop on the run page. Check the charge first.

6. **Verify the kit of a run.** Confirm the run ID and revision on Linux with idle GPUs. Leave any named profile in the original terminal. For kits, use a separate terminal without a profile. Run `rightnow whoami --json` there. Stop unless the workspace slug and API ID match step 2 and you can download this kit.

   With permission, run `rightnow deploy RUN_ID --workspace-id WORKSPACE_ID`. Add `--gpu KIND` for multiple GPU types or `--model MODEL_DIR` for a local model folder. This downloads and checks the kit. For kits with their own test, approve a first look here or use the returned `kit verify` line. Older kits warm and verify in the background. New measurements and errors stay local. Keep the exact kit and model folders. Use the returned status command unchanged. A running check keeps its reporting choice.

**Get a replacement without switching kits**

Get separate approval. Confirm workspace, run, GPU type and model revision. A server key must cover this paid kit. Keep the original kit home and any `--gpu KIND` selection.

```sh
rightnow kit pull RUN_ID --dir KIT_HOME --workspace-id WORKSPACE_ID --json
```

RightNow checks access. A different kit goes beside the selected copy. If `data.home_current` names another folder, it stays selected. Folder names cannot tell you what's serving. Use `data.kit_dir` exactly in `rightnow kit check KIT_DIR --json`. With permission, verify that copy on the intended machine with the approved model folder. The older check cannot verify it. Server keys cannot use `rightnow update`.

**Review and share a check**

- Use the original machine and account. `rightnow kit verify --last --model MODEL_DIR KIT_DIR --json` reads progress or saved results. It takes no measurements. If unsure of either folder, stop before sharing or serving.
- `kit pull`, `deploy`, `update` and `kit verify` keep measurements and errors local by default (`--no-send`). Only `--post` shares them.
- Review `data.body` and `data.sha256`. After approval, use the offered `--last --post` command with `--report-sha256`. For `kit verify`, `data.verified_here` shows local validity. `data.posted` confirms delivery and `data.verdict` gives the server's decision. Never resend automatically. Exit 3 can include a failed check's report. Do not start the kit on that result.

See the [command reference](docs/commands.md) for flags, error codes and exits.

`--json` prints one document on stdout. MCP uses JSON-RPC over stdio. With `ok` true, `exit_means` explains a nonzero result. On failure, read `error.code` and `error.hint`. Review `next` before use. See `docs/commands.json` for errors and exits.

**Where sign-ins are kept**
- The tokens go to the OS keychain (macOS Keychain, Windows Credential Manager, libsecret).
- Without a keychain or with `RIGHTNOW_KEYCHAIN=off`, only your user can read the file. It lives in `~/.config/rightnow/credentials.json` or under `%LOCALAPPDATA%\rightnow-cli` on Windows. On first use, Windows moves older sign-ins from `%APPDATA%\rightnow`. Other files stay untouched.
- Each sign-in goes only to its original address.
- `RIGHTNOW_TOKEN` overrides saved access. The CLI never saves or refreshes the supplied token or server key. `rightnow logout` leaves it in place.
- **Server keys** let machines install paid kits unattended. A workspace owner creates the key in the console. Set `RIGHTNOW_TOKEN` from your deployment secret store. Never put the key on a command line. The machine can download, check and verify paid kits. Login reports the key instead of signing in. It cannot order, pay, read runs or send results.
- For separate workspaces, set `RIGHTNOW_CONFIG_DIR` in each shell to a distinct full path. Each folder holds one sign-in and has its own keychain entry. Logging out of one leaves the others signed in.

**Agent shells** default to JSON with `CLAUDECODE=1`, `AI_AGENT` or another coding agent's own mark set and stdout not a terminal. In a terminal, an agent passes `--json`. Bare `rightnow --version` prints text. Use `--human` for text, `NO_COLOR=1` to disable colour and `RIGHTNOW_NO_BROWSER=1` for a device code.

**What goes where**

- A scoped `kit pull` checks workspace and paid access. The archive uses a private signed link without your CLI sign-in. Only `--post` reports a refusal.
- Local `kit check`, `kit status` and `kit verify` need no sign-in without `--post`. Background checks keep their original reporting choice.
- `trace record` forwards requests and headers to your engine and returns replies to the client. The local trace holds timings, counts and fixed settings. Review it with `rightnow trace show FILE`.
- Ask before `bench` sends synthetic requests. They load your chosen engine.
- Error messages use the CLI's own wording.

**Kit signatures** use public keys pinned in `src/kit/keys.ts`. The keys are `kit-2027-01-a` and the older `kit-2026-12-a`. `kit pull` rejects other keys with `kit_key_unknown`. The older key signs the file list directly. Later keys sign five lines identifying it (`src/kit/signed.ts`). The CLI chooses the format by key.

`contracts/cli-api.md` describes the API at `https://www.rightnowai.co/api/cli/v1`.

## What it never does

- **Sends telemetry.**
- **Includes prompts or answers in a trace or verification report.** The CLI checks the fields before sending.
- **Includes hostnames, IP addresses, GPU serials or environment values in a trace or verification report.**
- **Runs code from a trace.** A trace is data.
- **Carries the optimizer.** The kit measures performance. The CLI checks its results and follows your reporting choice.
- **Updates itself silently.**

## Contracts

| File | What it holds |
|---|---|
| `contracts/rightnow-trace.v1.schema.json` | The traffic shape |
| `contracts/rightnow-verify.v1.schema.json` | What a verify posts |
| `contracts/rightnow-kit-manifest.v1.schema.json` | The signed list of a kit's files and steps |
| `contracts/rightnow-kit-report.v1.schema.json` | One error code for a refused kit or a crashed verification |
| `contracts/cli-api.md` | The API |

## Develop

```
bun install
bun test
bun run typecheck
bun run scripts/build.ts linux-x64   # dist/rightnow-linux-x64 and dist/SHA256SUMS
```
