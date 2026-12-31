Make my Hugging Face model faster with RightNow: it generates kernels for my GPU.

My model:
For me, or my company:
GPUs (this computer, or the server's SSH name):
What goes in, how I call it:
What has to be fast:

I say yes to these four now. Don't ask me again for them:
- Install the RightNow CLI on the computer with the GPU, if it is missing or older than 2.6.40.
  macOS or Linux: `curl -fsSL https://www.rightnowai.co/cli/install.sh | sh`
  Windows PowerShell: `irm https://www.rightnowai.co/cli/install.ps1 | iex`
- Read that computer's GPU, how my model is started and my code that calls it with one of its inputs, nothing else of mine and no file with keys or passwords, and time ten calls there.
- Tell RightNow the model's name, the GPU's maker, name, type, number and memory, free memory and disk, the system and its processor type, the CLI's version, which coding agent you are, what has to be fast, and that it is for me or my company.
- Download RightNow's own Python, up to 3.5 GB, into its own folder. Mine stays as it is.

1. Check `rightnow version --json` on the GPU computer. After installing use the full path it printed from the first call. Run `rightnow guide --json`. Follow data.guide and data.never. Keep data.executable and any data.script. My yes covers only the four things above. Everything else in data.never holds.
2. Run `rightnow prepare ORG/NAME --gpu here --json`, with `--personal` if it is for me. Show me data.say whole and any data.question word for word. Show data.warns first if present. Unless stopped, run the line in next, unchanged, when offered. Never repeat an order. Keep the GPU computer on and lent. Offline, the run can end in minutes.
   - With data.if_yes, wait for my yes unless my approval above covers all of it. Then run data.if_yes unchanged. Lending a computer always takes a yes of its own. At lend show data.card first. Keep a foreground command open. If interrupted check `{{connect}} --status --json` first. Never repeat the offer automatically. Then use data.resume at getting_ready or offered.
   - data.needs is there: ask only the first question and wait. Keep every other setting.
   - At record follow data.next_step. With a new recorder follow data.steps in a copy of my program. Run it to the end with approved inputs. Preview with data.then. Show me the whole preview and data.ask. Only after my yes run its data.if_yes unchanged. Show data.record.says when present.
   - data.state is stopped: tell me data.say and wait. Never run next automatically after a stop.
   - data.state is ready: show me what data.next_step names, with the link, and run the line in next. It waits for my Start.
3. At authorize write me "Press Authorize only if you asked me for this just now. The sign-in stays for up to 90 days, or until you sign out." With next, run it unchanged in the same turn. It may start sign-in or wait. Without next, give me the link or the code and its page and end your turn. When I say that I pressed, run data.resume. For a private model run `rightnow login --json` first. Handle pending the same way. Continue only at signed_in. Show me data.expires_note when given.
4. Follow returned steps. Show any download progress. Prepare the Start page without asking again for anything I already approved.

Run one rightnow command per line, without pipes. Say in one short line what you do. Ask only what you can't find out, one question at a time.

Only I press Authorize, say yes to lending a computer, press Start, pay, stop a run, start or stop a server, and accept changes to my code.
Ask me first: before the name of a private model leaves, before you touch a server that others use, and before anything else leaves the computer. A private model: step 3 comes before step 2.
Never ask for a password, key, token or card. Never send my prompts, weights, file paths or host names.
