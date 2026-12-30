---
name: make-model-faster
description: Make an AI model faster on the user's own GPU without changing its answers. Asks what goes in, how the model is called, how many go in at once and what has to be fast, times the user's real call, then has new GPU kernels written for that exact model, call and GPU with the RightNow command line. Use when a model, a local LLM, an inference server or a program that calls a model is too slow, when the user wants lower latency or more work from a GPU they own, or when they ask for GPU kernel optimization, kernel fusion or custom CUDA kernels.
---

# Make a model faster on the user's own GPU

The way is the same for every model. The user's real call decides what counts, never the model's name. New kernels for that call are the way. The engine's own settings are the floor that the kernels have to beat.

## 1. Know the call

Look first in the code and the files that the user lets you read. Ask only for what is not there, one question at a time:

1. What goes in? One real input as the model gets it: its form and its size.
2. How is the model called? The program or the server, its options, and the other models that work before or after it.
3. How many at once? The inputs in one call, and the calls at the same time.
4. What has to be fast? The start of the answer, the whole answer, or more answers from the same GPU. Take a number if the user has one.

## 2. Time it as it is

1. Write down the model and its revision, the program or engine and its version, how it is started, and the GPU.
2. Time the same real calls at the user's real load, at least three times. Keep the times and the answers.
3. Time the whole call, and the model's part alone inside it. If the model's part is less than half, say so first: new kernels change that part alone.

## 3. Set the floor

Put the engine's own settings right where that takes minutes, one at a time. Keep one only when its gain is larger than the noise and the answers still pass the user's own check.

- Keep the whole model and its cache in GPU memory. A part in system memory slows every answer.
- Fit the inputs in one call, or the requests at the same time, to the real load.
- Reuse what the engine has read already, where it can (prefix caching). For a model that writes text, try speculative decoding with a drafter made for it.
- Never lower the precision without the user's yes: it can change the answers.

Guides with the settings: https://www.rightnowai.co/blog/make-a-hugging-face-model-faster.md for a model called from Python, https://www.rightnowai.co/blog/speed-up-vllm-for-your-model.md for a vLLM server, https://www.rightnowai.co/blog/make-a-local-llm-run-faster.md for a local model.

Show the user the times now. They decide whether that is enough. If not, go on: settings cannot change the kernels that the GPU runs.

## 4. New GPU kernels for this call

RightNow AI optimizes any AI model on any chip, down to the GPU kernel, measures it beside the stock engine, and the run includes the kit to serve it on the user's own GPUs. If the gain comes from settings alone, the user gets the settings and no kit.

1. Read https://www.rightnowai.co/pricing.md. It says what can start today and what a run costs at most. If nothing can start for the user today, say so, give them the report below and stop here.
2. Ask before you install the command line, then use the line for the user's system:
   - Linux and macOS: `curl -fsSL https://www.rightnowai.co/cli/install.sh | sh`. If the name is not found after it, call `~/.local/bin/rightnow`.
   - Windows: in PowerShell `irm https://www.rightnowai.co/cli/install.ps1 | iex`, or `npm.cmd install -g rightnow-cli`. After npm, type `rightnow.cmd` wherever this page says `rightnow`.
3. Let it read the machine that has the GPU: `rightnow doctor --json`. It sends nothing. Take the GPU's name and the number of GPUs from there.
4. Preview the question. This sends nothing and needs no sign-in:

   ```sh
   rightnow check ORG/MODEL --gpu "GPU NAME" --count N --own --dry-run --json
   ```

   For the user's own use on their own computer write `--personal` in place of `--own`.
5. Show the user `data.ask` word for word and wait for a yes.
6. The guide of step 7 says what an order takes today. Where it asks for one real call out of the user's Python program, the command line records it on the user's computer: show them the whole record, and send it only after their yes. An order is for one model, unless the command line says that it takes several that work together. Of several, order the one that takes most of the time.
7. Read the whole way from the command line itself, offline, and follow `data.guide`. It leads from the sign-in to the running kit:

   ```sh
   rightnow guide --own --json
   ```

   Use it when the model runs on the user's own GPUs.
8. Before a kit goes into the user's program, look whether that program changes weights in memory, for example by merging an adapter. The kit uses the weights of the model files it was made for, and it doesn't see such a change. Let the user's own model answer those calls. If the user's own model cuts or pads its answers by the length of the input, let it answer itself.

The whole path for an agent: https://www.rightnowai.co/docs/optimizations/agent.md

To write a kernel by hand instead: https://www.rightnowai.co/blog/cuda-kernel-optimization-for-llms.md

## Rules

- Only the user signs in, presses Start and pays. Never ask for a password, a key, a token or a card.
- Never send prompts, answers, weights, file paths or host names. Before anything leaves the machine, show it and wait for a yes.
- Never promise a speed-up, and never quote a price from memory.
- Never stop a server or move traffic without the user's yes.

## Report

End with one table: the same calls before and after, what the settings gave and what the kernels gave, and how the answers were checked.
