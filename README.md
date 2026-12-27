# rightnow

Optimize any AI model on any chip, down to the GPU kernel, from your coding agent: the RightNow command line and MCP server. The command orders kernels generated for your model, pulls them and checks every file. What wins is yours to keep.

- Use the CLI in a terminal or give your coding agent the prompt from the dashboard. An MCP host can run `rightnow mcp` to offer tools. It lists those from the check to the kit, and `rightnow mcp --all` lists every one.
- You can record traffic as a trace of timings, token counts and engine details. The trace contains no prompts or answers.
- When a run ends with a kit, verify it on your own GPUs. Starting a service is a separate step.

The binaries are signed, on releases.rightnowai.co.

## Install

Choose one method. To update, use the original installer or the same package manager and package name.
For a project or virtual environment, update the CLI there. Use a global update only for a global install.

**Linux, macOS or Git Bash on Windows**

```sh
curl -fsSL https://www.rightnowai.co/cli/install.sh | sh
```

**Windows, or anywhere with Node 18 or newer**

```sh
npm install -g rightnow-cli
```

**Windows without Node, in PowerShell 5.1 or PowerShell 7**

```powershell
irm https://www.rightnowai.co/cli/install.ps1 | iex
```

The installer scripts check SHA256SUMS against the same pinned Ed25519 release key before anything is written
(`scripts/install.sh`, `scripts/install.ps1`; the PowerShell one carries its own RFC 8032 check, since Windows has none
built in). The website serves the same files at `https://www.rightnowai.co/cli/`.

npm serves this CLI from 2.6.16 on: `npm install -g rightnow-cli` (the same as `@rightnowai/cli`). A version can reach npm a
little after the installers. The npm packages (`scripts/npm-pack.ts`) carry the same binaries, and their launcher
makes the same check before every start (`scripts/npm/launcher.cjs`): the platform package carries the release's
SHA256SUMS and its signature, the launcher's package carries the pinned key, and a binary whose sha256 is not the
signed one never runs. `NPM_LIVE_FROM` in `src/core/packages.ts` names the
first version npm serves, and the install lines the CLI prints name npm from it on.

For an independent check before first use, follow [Verify an npm installation](docs/check-npm-install.md).
It covers the wrapper, the launcher, the selected platform package and the native program's signed checksum.
Review the exact copy you plan to run. A project check cannot verify a separate global installation.

PyPI carries `rightnow-cli` from 2.6.18. If you use Python, choose either `uv tool install rightnow-cli`
or `pipx install rightnow-cli`. The Python installer does not check the RightNow release signature.
Each wheel has a [publisher attestation](https://pypi.org/project/rightnow-cli/#files).
To check it, use the exact wheel filename and the repository in the package README for your release.

### Company networks

For the official standalone installer and the default service, allow outbound HTTPS on port 443
only where each step runs.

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

`rightnow doctor --network` asks the first six from your machine and lists the blocked ones for your
network team. A machine using a local kit offline does not need download access. Keep signed download links
private. For a company mirror, use the exact host your administrator provides and mirror the
signed release files. Specify the exact version to replace a different installed copy.
Package managers use their own registries.

The CLI does not read a browser's proxy settings. Set these where it runs:

| Variable | What it does |
| --- | --- |
| `HTTPS_PROXY` | The proxy for outbound HTTPS, as `http://host:port` |
| `NO_PROXY` | Hosts that skip the proxy. This machine's own addresses always do |
| `NODE_EXTRA_CA_CERTS` | A file with your company's certificate, for a proxy that inspects HTTPS |

### Remove the CLI

1. If you ever lent this computer for a run: `rightnow connect --stop`, then
   `rightnow connect --remove-python`.
2. End each sign-in: `rightnow logout`, once for each profile you saved. It also asks RightNow to end it.
3. If you set up your coding agents: `rightnow setup --remove`, and `rightnow setup --target claude --remove --project`
   in each project that has the skill. Take an entry that you put in yourself out of that agent's settings.
4. Remove the program: delete `rightnow` and `THIRD-PARTY-NOTICES.txt` beside it, or uninstall the
   npm or PyPI package with the tool that installed it.
5. Delete the settings folder, the cache, and what `rightnow connect` kept:

| System | Settings | Cache | Kept by `rightnow connect` |
| --- | --- | --- | --- |
| Linux, macOS | `~/.config/rightnow` | `~/.cache/rightnow` | `~/.rightnow` |
| Windows | `%LOCALAPPDATA%\rightnow-cli` | `%LOCALAPPDATA%\rightnow` | `%USERPROFILE%\.rightnow` |

If you set `RIGHTNOW_CONFIG_DIR`, `XDG_CONFIG_HOME` or `XDG_CACHE_HOME`, look there instead.

Kit folders are yours and stay until you delete them. A kit runs without the CLI.

## Start here

In your own terminal, type `rightnow` alone. It shows what stands on this computer and a list of what you can do next. Nothing is sent before you pick something.

The Tab key can complete its commands and flags. `rightnow completion bash --human` prints the script for that. Review it before loading it. Then one line switches it on in the shell that is open:

| Shell | Line |
|---|---|
| bash | `eval "$(rightnow completion bash --human)"` |
| zsh | `source <(rightnow completion zsh --human)` |
| fish | `rightnow completion fish --human \| source` |
| PowerShell | Save what `rightnow completion powershell --human` prints as a .ps1 file and dot-source it. |

To keep it, put that line into your shell's own start file. In zsh it stands behind `compinit`. The CLI writes no shell file.

Give your coding agent the model, hardware and goal. Replace the capitalized placeholders below with your settings.

> I run ORG/NAME on one GPU of type KIND, in my own program. Make each answer come sooner. Show a local plan first. Ask before reading files, contacting a service or making changes. Ask one question at a time. Stop at the plan until I approve the next step.

For a conversation that uses only what you share, copy the prompt from `rightnow guide --plan`. It asks one question at a time and stops at a local plan. Use `rightnow guide` for the full workflow. You can also choose the model, hardware and goal in the console.

For an agent host that accepts JSON, `rightnow mcp --plan-only --config --human` prints the local planning configuration. For Codex, use the TOML preview below. Keep `--plan-only` in the entry. This server offers only `rightnow_version` and `rightnow_check_preview`. The preview shows the proposed check body without signing in, reading a benchmark file, inspecting a GPU or contacting RightNow. Your agent host can retain what you enter. A separate service check needs your permission.

**Optional agent setup**

- **Every agent on this computer.** Type `rightnow setup` in your own terminal. It shows the coding agents that it found and each file that it would write, then asks. Enter writes nothing. Claude Code gets the skill. Codex, Cursor and VS Code get one MCP entry each. What you changed in those files stays, and no key and no sign-in goes into them. `rightnow setup --remove` takes it back. For any other agent, it names the line that prints the entry.
- **Codex.** `rightnow setup agent --target codex` previews a connection check with `rightnow_version` only. For local planning, run `rightnow setup agent --target codex --plan-only --human` to preview the TOML. Review the CLI path and keep `args` and `enabled_tools` together. Compare any existing entry before saving. Use `codex mcp get rightnow` to check it privately. The preview never signs in.
- **Claude Code.** `rightnow setup agent --target claude --dry-run` previews the skill and checks your sign-in with RightNow. To install the skill, omit `--dry-run` in your own terminal. A new sign-in uses ordinary access.

With `--target`, setup writes no MCP settings.

### Every command as a tool

`rightnow mcp` lists the tools of the way: sign in, check, your runs and the kit. A host reads the whole list in every session, so it stays short. For each other command an answer gives the line to run in a shell. A call of a tool that is not listed works if it only reads. One that can change, send or cost something is refused, because your host may not have asked you. Start it as `rightnow mcp --all` to list every command as a tool, those for the log, separate kit steps and traces included. `rightnow mcp --all --config --human` prints that entry.

### Let an agent look, and nothing more

`rightnow mcp --read-only --config --human` prints an entry whose server offers only the tools that read: your runs, their logs, a kit's state and its check. None signs in, orders, downloads, measures, starts or changes anything, and a call to any other tool is refused. It uses the sign-in this machine already has. Keep `--read-only` in the entry.

### Let an agent check one run

Choose this mode when an agent only needs to report the state of a run you already started. With your permission, use the original workspace slug and API workspace ID from `rightnow whoami --json`. The workspace ID in a dashboard link can differ. Keep any revision, model, page and settings checks from the original run command. Review `rightnow mcp --run-only --help` for those options.

```sh
rightnow mcp --run-only RUN_ID --workspace SLUG --workspace-id WORKSPACE_ID --config --human
```

Replace the placeholders first. This prints the configuration without signing in or contacting RightNow. The host and local process list can see these arguments. The values of `--revision`, `--run-model-sha256` and `--run-settings` can help identify your model, even if the command omits its name. If the model must stay private from the host, keep the configuration on your own machine and check the run there. Use a trusted host and keep the complete argument list. This limits the tools in this server only. It does not limit a separate shell or another server.

The server offers `rightnow_version` and `rightnow_run_status`. Both take no arguments. Each status call uses the existing sign-in to check the workspace and read the same run. A successful read returns `ok: true`, `exit: 3` and `data.review_required: true`. Report the state and any stop or cancellation. A status read cannot establish a gain or kit access. If a check fails, stop and review the original selection.

**From the terminal**

1. **Choose your CLI.** `rightnow --version` shows the version. With multiple installs, use the selected CLI's full path throughout.

   **Preview offline.** Run `rightnow check --dry-run ORG/NAME --gpu KIND --count 1 --own` to see the exact request body for typed settings. You can add a revision and a target as in step 3. Nothing is sent. This skips sign-in, file reads, fit and cost. On the computer with the GPU, `--gpu here` in place of the type and count reads them there, and that sends nothing either. Leave out `--yours-today`. Keep the output private if it includes a private model name.

2. **Confirm your workspace.** Run `rightnow whoami --json`. Reuse your sign-in. On `signed_out`, use `rightnow login` for a model check or an existing run, then check again. Keep `data.workspace.id` as `WORKSPACE_ID`, and `data.workspace.slug` as `SLUG` for a later sign-in. Stop if either is missing or changes. The browser link can use a different ID.

   If `data.kit_key` is `null`, continue to step 3. A key for a server only allows downloads of the kits of paid runs. Confirm that `data.kit_key.run` matches the exact run ID or is explicitly `null` for this workspace's paid kits. With a matching key, skip to step 6 and keep reports local. Stop if access is missing or unknown. Leave the key in place.

3. **Check fit and cost.** To follow an existing run, skip to step 5. With permission, run `rightnow check ORG/NAME --gpu KIND --count 1 --own --workspace-id WORKSPACE_ID`. `--own` names a run on your company's GPUs. For your own computer and your own use, write `--personal` in its place. The [price page](https://www.rightnowai.co/pricing) shows which runs are open. This sends the model ID and settings to RightNow without placing an order.

   - If you chose a model revision, add `--revision COMMIT` with the full 40-character lowercase commit. Check that the run later confirms it.
   - A target in milliseconds per token is for a model that writes text. On your own GPUs a run measures one request at a time.
   - Review any GPU choices marked **Fit unconfirmed**. An estimate alone cannot confirm that a model fits. A matching load in your benchmark only confirms the number of simultaneous requests.

4. **Submit once.** An ordinary sign-in is enough for a run on your own GPUs. First run `rightnow connect` on the machine with the GPUs. It shows what runs and what leaves, and asks for your yes. Reconfirm the workspace and repeat the preview after any sign-in change. Review the settings and **At most**, the most the run can cost. With approval, run the exact `optimize` command from Next once. Only the owner presses Start or pays.

   Use the supplied Start wait once. If the last check was pending (exit 7, `ok: true`, `data.start_state: pending`), ask before waiting longer. Use only the returned read with the exact same arguments. For an uncertain result, confirm the original workspace and run ID. Never resubmit.

5. **Follow or resume.** Recheck the workspace. Use the supplied run command unchanged. Keep `--run-page-sha256`, `--run-model-sha256`, `--revision`, `--run-settings` and `--status-only` when present. A status-only check leaves the request under review. If you have only a confirmed `RUN_ID` for a run with no outstanding review, use `rightnow run --workspace-id WORKSPACE_ID RUN_ID --watch`. Closing the watch leaves the run alone. To stop the run itself, use Stop on its dashboard page.

6. **Verify the kit of a run.** On the Linux machine with idle GPUs, confirm the run ID and model revision. If you follow the run with a named profile, leave it in the original terminal. Use a separate terminal without a profile for kit commands. Run `rightnow whoami --json` there. Stop unless the workspace slug and API ID match step 2 and the sign-in can download this kit.

   With permission, run `rightnow deploy RUN_ID --workspace-id WORKSPACE_ID`. Add `--gpu KIND` for multiple GPU types. Use `--model MODEL_DIR` for a specific local model folder. This downloads and checks the kit. A kit with its own test is tested only by the `kit verify` line that comes back. A kit of the older form is warmed and verified in the background. It keeps new measurements and error reports here. Keep the exact kit and model folders. Use the returned status command unchanged. A check already running keeps its original reporting choice.

**Get a replacement without switching kits**

After a separate approval, confirm the same workspace, run, GPU type and model revision. A key for a server must cover this paid kit. Use the original kit home and keep the same `--gpu KIND` if you selected one.

```sh
rightnow kit pull RUN_ID --dir KIT_HOME --workspace-id WORKSPACE_ID --json
```

This checks access with RightNow. A different kit goes beside the selected copy. If `data.home_current` names another folder, that folder is still selected. Neither folder name tells you which version is serving. Use the exact returned `data.kit_dir` for `rightnow kit check KIT_DIR --json`. With permission, verify this copy on the intended machine with the approved model folder. A check of the older copy cannot verify the replacement. A key for a server cannot use `rightnow update`.

**Review and share a check**

- On the original machine and system account, `rightnow kit verify --last --model MODEL_DIR KIT_DIR --json` reads progress or a saved result. It takes no new measurements. If the kit copy or model folder is uncertain, stop before sharing or serving.
- `kit pull`, `deploy`, `update` and `kit verify` send measurements and error codes only with `--post`. `--no-send` is the default said aloud.
- To share a saved report, review `data.body` and `data.sha256` first. Only after approval, use the offered command with `--last --post` and `--report-sha256`. For `kit verify`, read `data.verified_here` for whether the check counts on this machine, `data.posted` for delivery and `data.verdict` for the server's decision. Never resend automatically. Exit 3 can include a report from a failed check. Do not start the kit on that result.

See the [command reference](docs/commands.md) for flags, error codes and exits.

For a terminal result, `--json` prints one JSON document on stdout. The MCP server uses JSON-RPC over stdio. With `ok` true, an exit other than 0 is an answer and no failure: `exit_means` says which. On failure, read `error.code` and `error.hint`. Review any `next` command before using it. `docs/commands.json` lists the errors and exit codes.

**Where the sign-in is kept:**
- The tokens go to the OS keychain (macOS Keychain, Windows Credential Manager, libsecret).
- Where there is none (a headless GPU box), or `RIGHTNOW_KEYCHAIN=off`, they go to `~/.config/rightnow/credentials.json` (Windows: `%LOCALAPPDATA%\rightnow-cli`), readable by your user only. On Windows a sign-in an older version saved in `%APPDATA%\rightnow` moves there on first use; nothing else in that folder is touched.
- A sign-in is bound to the address it came from and is never sent to another one.
- `RIGHTNOW_TOKEN` overrides the saved sign-in. The CLI uses the supplied access token or key for a server without saving or refreshing it. `rightnow logout` leaves it in place.
- **A key for a server** is how a machine installs kits with no owner at it. A workspace owner makes the key in the console. Set it as `RIGHTNOW_TOKEN` from your deploy system's secret store, never on a command line. With it, the machine downloads, checks and verifies the workspace's paid kits, and the login command answers for the key instead of signing in. It cannot order, pay, read runs or send results.
- One machine holds one sign-in per folder. To keep a sign-in for each of two workspaces, give each its own folder with `RIGHTNOW_CONFIG_DIR` (a full path, one folder per workspace), set in the shell that works in that workspace. Each folder keeps its own keychain entry, and a logout in one leaves the other signed in.

**In a coding agent's shell** (`CLAUDECODE=1` or `AI_AGENT` set), JSON is the default for terminal results. Bare `rightnow --version` still prints text. Use `--human` for text, `NO_COLOR=1` to turn colour off and `RIGHTNOW_NO_BROWSER=1` to show the sign-in link instead of opening a browser.

**What goes where**

- A scoped `kit pull` checks the workspace and asks RightNow for the paid kit. The archive download uses a signed link without the CLI sign-in. Keep that link private. A refused kit is reported only with `--post`.
- Local `kit check`, `kit status` and `kit verify` without `--post` need no RightNow sign-in. An existing background check keeps the reporting choice it started with.
- `trace record` forwards requests to your chosen engine and sends the answers back to the client. The trace records timings, counts and fixed settings, and it stays on this machine. Use `rightnow trace show FILE` to review it.
- `bench` sends synthetic requests to the engine you select. It can put load on that engine. Get permission first.
- Error messages use the CLI's own wording.

**Kit signing keys:** `src/kit/keys.ts` pins the public keys a kit may be signed with: `kit-2027-01-a` and the older `kit-2026-12-a`. `kit pull` refuses a kit signed by any other key with `kit_key_unknown`. The older key signs the kit's list itself. Every key pinned after it signs five lines that name the list (`src/kit/signed.ts`), and the CLI alone decides which form belongs to a key.

The API the CLI uses is described in `contracts/cli-api.md`. Its base is `https://www.rightnowai.co/api/cli/v1`.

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
| `contracts/rightnow-kit-report.v1.schema.json` | The one closed code a kit pull sends when it refuses a kit, or a verify when the kit's verify step crashed |
| `contracts/cli-api.md` | The API |

## Develop

```
bun install
bun test
bun run typecheck
bun run scripts/build.ts linux-x64   # dist/rightnow-linux-x64 and dist/SHA256SUMS
```
