# R12.8 — Sharing AI tools, subscriptions, GPUs and Ollama: what was checked

State: **findings written, nothing built**. The PRD (7.11, version 5.11) asks
the building session to check each claim against the tools' own pages and the
providers' terms, to choose the engineering for each case, and to say where
the PRD's first findings are wrong. Every page below was read on 11 Dec 2026
at about 02:45 Europe/Zurich. What was not read is said as not read.

## 1. A guest using the owner's subscription: the terms say no

This is the finding that matters most, and it changes R12.9.

| Source | What it says |
|---|---|
| Anthropic, Consumer Terms, effective 8 Oct 2025, section 2 ([page](https://www.anthropic.com/legal/consumer-terms)) | "You may not share your Account login information, Anthropic API key, or Account credentials with anyone else", nor "make your Account available to anyone else" |
| The same, section 3 | No help to "another person to access or use" the Services in the listed ways; no reselling ("or resell the Services"); no access "through automated or non-human means" except with an API key or where Anthropic explicitly permits it |
| Claude Code, Legal and compliance, "Authentication and credential use" ([page](https://code.claude.com/docs/en/legal-and-compliance)) | "Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users." A product that works with Claude "should use API key authentication" |
| The same | Allowed: "an end user signing in to the unmodified Claude Code binary with their own Claude subscription", also where a platform hosts Claude Code |
| OpenAI, Terms of Use (rest of world), effective 1 Jan 2026 ([page](https://openai.com/policies/row-terms-of-use/)) | "You may not share your account credentials or make your account available to anyone else"; no leasing, selling or distributing the Services |

What follows from it:

- **A guest working in the owner's terminal where Claude Code is signed in to
  the owner's subscription is the owner making their account available to
  someone else.** Loki offering it as a feature is Loki routing requests
  through plan credentials on behalf of its users. Both are named and
  forbidden. This holds for Codex on a ChatGPT plan in the same words.
- **No sandbox changes that.** The terms are about whose account does whose
  work, not about what the guest can read. A locked environment protects the
  owner's machine; it does not make the use allowed. The cost of getting it
  wrong falls on the owner: the account can be closed.
- **A request-and-answer mode is the same thing** (the guest's request, the
  owner's plan). It is not a way around.

This build therefore did not build "a guest benefits from the owner's
subscription" and wrote it down for G to decide.

**G decided on 11 Dec 2026, 02:57, having read the above: "Build guests using
the owner's subscription anyway."** (PRD 5.13.) The terms risk is G's
accepted risk. It is built G's way: off until the account's owner turns it
on, and before that the owner reads one plain sentence saying that the terms
do not allow it and the account could be limited or closed
(`../R12.9/README.md`). The facts in the table above are unchanged by the
decision, and the warning to the owner is made from them.

### What gives the guest the same thing within the terms (these stay in the product too)

1. **The guest's own subscription on the owner's machine.** The owner shares
   the hardware; each person signs in to the unmodified AI tool with their
   own account. The Claude Code page allows exactly this, hosted too. Loki
   already keeps sign-ins per account for some tools (Machines says "per
   account"); this is that, for every tool, with the sign-in kept inside the
   guest's own locked environment.
2. **Open-weight models on the owner's hardware.** No provider account is
   involved, so there is nothing to share against anyone's terms. The owner's
   GPU serves the guest, and the guest still gets a coding terminal: Ollama
   documents running Claude Code against its own models
   (`ollama launch claude`; section 3 below). This is the clean form of what
   G describes ("they can get benefits from my" machine), and it is the one
   this build recommends building first.
3. **A paid seat.** Paying for another person's use through the provider's
   own team plan or an API key under the commercial terms. Not read here: the
   Team and Enterprise plan terms and Anthropic's Commercial Terms. The
   Consumer Terms name the API key among the things not to share, so "give a
   friend my key" is not this.

## 2. The PRD's first findings on Ollama and llama.cpp

| PRD's claim | Checked against | Result |
|---|---|---|
| Ollama accepts calls only from its own computer by default; set to listen on the network, another computer can use it | [Ollama FAQ](https://docs.ollama.com/faq): "Ollama binds 127.0.0.1 port 11434 by default. Change the bind address with the `OLLAMA_HOST` environment variable." | **True.** The PRD cites a third-party guide; the first-party page says the same and should be the source |
| (not in the PRD) | The same FAQ | **To add:** the page describes no sign-in for this API; it says to put a proxy in front. An Ollama that listens on the network serves anyone who reaches the port |
| llama.cpp's RPC backend lets one machine use other machines' GPUs and memory and split one model across them; its own page calls it fragile and insecure | [llama.cpp RPC README](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/tools/rpc/README.md): "currently in a proof-of-concept development stage"; "Never run the RPC server on an open network or in a sensitive environment!"; weights and the KV cache are spread over local and remote devices by their memory; `--tensor-split` overrides; a cache (`-c`) keeps large tensors on the remote machine | **True**, as the PRD says |
| "G's computer keeps Ollama as the coordinator and uses the remote GPU through the llama.cpp RPC backend" (case B) | Ollama FAQ and the RPC README | **Not supported by what was read.** The RPC README's coordinator is llama.cpp's own `llama-cli` or `llama-server` started with `--rpc host:port`. Nothing on Ollama's FAQ offers that option. The coordinator would be llama.cpp, not Ollama. Whether Ollama exposes it elsewhere was not found and is not claimed |
| Ollama can start coding agents on local models, "for example `ollama launch claude`" | [Ollama, Claude Code](https://docs.ollama.com/integrations/claude-code): the command is there; "Ollama connects Claude Code to local and cloud models through its Anthropic-compatible API"; by hand it is `ANTHROPIC_BASE_URL=http://localhost:11434` with `ANTHROPIC_AUTH_TOKEN=ollama` | **True.** The PRD cites a blog post for version 0.30; that post was not read, the documentation page was |
| (not in the PRD) Several GPUs in one machine | Ollama FAQ: a model that fits on one GPU is loaded on that GPU; one that does not "will be spread across all the available GPUs"; a model can sit partly on the GPU and partly in system memory | **To add:** splitting inside one machine is Ollama's own; splitting across machines is only llama.cpp RPC |

## 3. The chosen engineering, case by case

The rule under all of them: **Ollama stays on `127.0.0.1`.** Loki Desktop on
the machine that has the model forwards a prompt it received over its own
signed-in connection to Loki, and sends the answer back the same way. No port
is opened on anyone's network, and Loki's connection carries the sign-in that
Ollama does not have. The owner's allowance, the record of each use, and
"end it now" sit in that forwarder, not in Ollama.

| Case | Chosen | Why |
|---|---|---|
| A. GPU and Ollama on the remote machine | Forward the prompt as above | Prompts are small; the model does not move |
| B. GPU there, no Ollama there; Ollama here, no GPU | Install a runtime on the GPU machine when its owner's rule allows installs (then case A). When it does not, that GPU cannot serve the job, and Loki says so and looks elsewhere | The model has to run where the GPU is. RPC is not used between different owners (its own page forbids it). Running the model on this computer's processor is offered only for small models, and said to be slow |
| C. GPU there, Ollama nowhere | As B | The same |
| D. No GPU anywhere | Run on the processor, small models only; the answer's speed is measured and shown, not promised | Honest about what a processor does |
| E. Several machines, each with some GPU | Inside one machine: Ollama splits by itself. Across machines: llama.cpp RPC with `llama-server` as coordinator, only between one owner's own machines on a private link, and not in the first build | A proof of concept that its authors call insecure is not for strangers |
| F. GPU present, drivers missing | "No usable GPU" until the drivers are installed, when installs are allowed; the machine profile reports the driver state (R12.7) | A GPU that cannot be used is not capacity |
| G. GPU and runtime present, model not downloaded | Prefer a machine that already has the model. Download only when the disk limit and the owner's rule allow, and show the size first | Model files are large; R12.1's disk limits apply |

Other cases:

- **The GPU's owner starts using it.** The 7.11 rule holds (the owner comes
  first): no new prompt is taken, an answer in flight may finish within a
  short cap, then it is cancelled and sent to another machine that has the
  model.
- **The machine goes offline mid-answer.** The prompt is sent again to
  another machine; the reader gets one whole answer, and the record says it
  was moved.
- **Slow link.** Prompts and answers are fine on any link. Moving weights or
  splitting a model is not: both stay inside one owner's network.
- **Privacy of the prompt on someone else's machine.** The machine's owner
  can read what runs on their own machine; a sandbox protects the owner from
  the guest, not the guest from the owner. This cannot be engineered away on
  a laptop. So: the guest is told before the first use, secrets are not sent
  (7.11 already says so), and work that must stay private runs on the
  person's own machines or on Loki Cloud.

## 4. Corrections for the PRD

They are also in `../PRD-SUGGESTIONS.md` (15 to 18), which the PRD page shows:

- 7.11, "Subscription through the owner's terminal": the current terms of
  both providers forbid it. Taken up in PRD 5.13: G decided to build it, with
  a warning to the owner.
- 7.11, case B: the RPC coordinator is llama.cpp, not Ollama.
- 7.11, Ollama: cite the first-party FAQ; add that its API has no sign-in.
- R12.9, point 6 ("both directions"): the guest cannot be fully protected
  from the owner of the machine; say what is promised instead.
