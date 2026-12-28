---
name: make-model-faster
description: Make an AI model faster on the user's own GPU without changing its answers. Measures a baseline, tries the serving engine's own settings, profiles the GPU kernels, then has new kernels written for the exact model and GPU with the RightNow command line. Use when a model, a local LLM or an inference server is too slow, when the user wants more tokens per second or lower latency on a GPU they own, or when they ask for GPU kernel optimization or custom CUDA kernels.
---

# Make a model faster on the user's own GPU

Work in this order and stop as soon as the user's target is met. Change one thing at a time. Keep a change only when the gain is larger than the noise and the answers still pass the user's own check.

## 1. Measure first

1. Ask what is too slow: the first word, the words after it, or many requests at once. Ask for a target.
2. Write down the model and its revision, the engine and its version, the full start command and the GPU.
3. Send the same real requests at the user's real load, at least three times. Keep the times and the answers.

## 2. Try the engine's own settings

1. Keep the whole model and its cache in GPU memory. A part in system memory slows every answer.
2. Reuse prompts that the engine has already read (prefix caching).
3. Fit the batch and the number of parallel requests to the real load.
4. Try speculative decoding with a drafter made for this model.
5. Never lower the precision without the user's yes: it can change the answers.

Guides with each engine's settings:

- A local model: https://www.rightnowai.co/blog/make-a-local-llm-run-faster.md
- vLLM: https://www.rightnowai.co/blog/speed-up-vllm-for-your-model.md
- A model called from Python: https://www.rightnowai.co/blog/make-a-hugging-face-model-faster.md

## 3. Profile

When no setting helps any more, record one real request with the engine's profiler or the PyTorch profiler. If the GPU waits for work, go back to step 2. If the time is spent inside the kernels, go on.

## 4. New GPU kernels for this model

RightNow AI optimizes any AI model on any chip, down to the GPU kernel, measures it beside the stock engine, and the run includes the kit to serve it on the user's own GPUs. If the gain comes from settings alone, the user gets the settings and no kit.

1. Read https://www.rightnowai.co/pricing.md. It says what can start today and what a run costs at most. If the user's case cannot start today, say so and stop here.
2. Ask before you install the command line, then use the line for the user's system:
   - Linux and macOS: `curl -fsSL https://www.rightnowai.co/cli/install.sh | sh`. If the name is not found after it, call `~/.local/bin/rightnow`.
   - Windows: in PowerShell `irm https://www.rightnowai.co/cli/install.ps1 | iex`, or `npm.cmd install -g rightnow-cli`.
3. Preview the question. This sends nothing and needs no sign-in:

   ```sh
   rightnow check ORG/MODEL --gpu "GPU NAME" --count 1 --personal --dry-run --json
   ```

   The GPU's name is the one on the card, such as RTX 4090. `rightnow doctor --json` reads it and sends nothing. For a company's GPUs write `--own` in place of `--personal`.
4. Show the user `data.ask` word for word and wait for a yes.
5. Read the whole way from the command line itself, offline, and follow `data.guide`. It leads from the sign-in to the running kit:

   ```sh
   rightnow guide --own --json
   ```

   Use it when the model runs on the user's own GPUs. For a run on RightNow's GPUs: `rightnow guide --json`.

The whole path for an agent: https://www.rightnowai.co/docs/optimizations/agent.md

To write a kernel by hand instead: https://www.rightnowai.co/blog/cuda-kernel-optimization-for-llms.md

## Rules

- Only the user signs in, presses Start and pays. Never ask for a password, a key, a token or a card.
- Never send prompts, answers, weights, file paths or host names. Before anything leaves the machine, show it and wait for a yes.
- Never promise a speed-up, and never quote a price from memory.
- Never stop a server or move traffic without the user's yes.

## Report

End with one table: the same requests before and after, what changed, and how the answers were checked.
