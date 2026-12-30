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

1. Look. Run `rightnow guide --json`. Follow data.guide and data.never. My yes above counts where the guide or an answer asks for the same. Everything else in data.never holds. From here on start each line of yours with what data.executable says in place of `rightnow`, the same every time. A line in next you run unchanged.
2. Prepare. Run `rightnow prepare MODEL --gpu here --json`, with `--personal` if it is for me. It looks at the computer, checks the model, signs in only if nobody is signed in, and prepares the Start page. Tell me data.say of each answer. Unless stopped, run the line in next, unchanged, when offered. Never repeat an order. Keep the GPU computer on and lent. Offline, the run can end in minutes.
   - data.if_yes is there: show me data.say and data.question word for word. With data.warns show me that first. If my yes above covers all of it, run the line in data.if_yes in the same turn. Otherwise ask me, and run it after my yes. Lending a computer always takes a yes of its own. At lend show data.card first. Keep a foreground command open. If interrupted check `{{connect}} --status --json` first. Never repeat the offer automatically. Then use data.resume at getting_ready or offered.
   - data.needs is there: ask only the first question and wait. Keep every other setting.
   - data.state is record: this run needs a recording of one real call of mine first. Tell me data.say and do data.next_step. From there go by each answer, not by prepare: show me all of data.ask, run data.if_yes unchanged after my yes, and if data.record.kept is not true, tell me data.record.says.
   - data.state is stopped: tell me data.say and wait. Never run next automatically after a stop.
   - data.state is ready: show me what data.next_step names, with the link, and run the line in next. It waits for my Start.
3. Sign in, only when data.state is authorize. Write me "Press Authorize only if you asked me for this just now. The sign-in stays for up to 90 days, or until you sign out." With next, the page has opened: run next in the same turn. It waits, so don't wait for me to tell you. Without next, write me the link, or the code and its page, and end your turn. When I say that I pressed, run data.resume. For a private model run `rightnow login --json` first, the same way, until data.state is signed_in.
4. Follow only the returned steps. While something downloads, say how far it is. Prepare the Start page without asking again for anything I already approved.

Run one rightnow command per line, without pipes. Say in one short line what you do. Ask only what you can't find out, one question at a time.

Only I press Authorize, say yes to lending a computer, press Start, pay, stop a run, start or stop a server, and accept changes to my code.
Ask me first: before the name of a private model leaves, before you touch a server that others use, and before anything else leaves the computer. A private model: step 3 comes before step 2.
Never ask for a password, key, token or card. Never send my prompts, weights, file paths or host names.
