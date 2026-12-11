# R12.9 — Safe sharing of terminals, open-weight models, pricing

State: **started**. The pricing options are compared here and all five work
as tested rules, with paid sharing off. The design for a guest's terminal on
an owner's machine is written, with what this build changed in the PRD's
notes and why. The owner's switch for sharing a subscription is built as a
rule. The locked environment and its attack tests are **not built**: they
have to run on a real machine, and until they pass nothing offers a guest a
terminal.

G asked the building session to think for itself here and to record what it
changed. Three things were changed; G took up one and decided one otherwise
(PRD 5.13, 11 Dec 02:57). Each is below with its reason and what became of it.

## 1. What this build changed in the PRD's notes

**a. Not the owner's subscription; open-weight models first. Decided
otherwise by G.** The PRD's point 8 says to check whether the provider allows
a guest to use the owner's subscription. It was checked (`../R12.8`, with
sources): Anthropic's and OpenAI's current terms both forbid it. This build
proposed three ways that are allowed (open-weight models on the owner's
hardware; the guest's own subscription; the owner's subscription only with
the provider's written yes). **G read this and decided on 11 Dec, 02:57:
"Build guests using the owner's subscription anyway."** The three ways stay
as well. The terms risk is G's accepted risk. Section 2a below is what that
decision adds.

**b. The agent and the guest's shell must not share a trust boundary. Kept
by G (PRD 5.13).** The
PRD's point 1 has Claude run "under the owner's login" inside the guest's
locked environment while the login stays invisible to the guest. Those two
cannot both hold: a process that uses a login holds it in its memory and its
files, and a guest who can run commands as the same user in the same
environment can read both. Hiding a file does not help. The design that does
hold, for any credential (a subscription, an API key, a deploy key):

- the **AI tool's own process**, and anything that holds a credential, runs
  in the credential owner's environment;
- the **guest's shell and every command the AI tool runs for the guest** run
  in a second, locked environment that holds no credential at all;
- the guest reaches the AI tool only as text through Loki's terminal stream,
  never as a shell beside it.

With open-weight models there is no credential, and the whole session can
live in the one locked environment. That is why (a) is also the simplest
thing to make safe.

**c. "Both directions" cannot be promised in full.** The PRD's point 6 says
the owner's machine must not be able to read the guest's data. Whoever owns a
machine can read what runs on it; a sandbox protects the owner from the
guest, not the guest from the owner. What can be promised: the guest is told
this before the first use; no secret of the guest's is sent to a shared
machine unless the guest allows it (7.11 already says so); results are
checked; and private work runs on the person's own machines or on Loki
Cloud. A machine with hardware that hides a guest's memory from its owner
exists on some servers, not on laptops; it is a later step.

## 2a. The owner's switch for sharing a subscription (built as a rule)

`src/lib/compute/subscription-sharing.ts`, test `subscription-sharing`:

- **Off until the owner turns it on.** There is no default-on and no way for
  anyone else to turn it on.
- **One plain sentence first, once.** For Claude Code: "Anthropic's terms do
  not allow sharing your Claude Code account with other people, and Anthropic
  could limit or close the account if you do (terms read 11 Dec 2026)." For
  Codex the same with OpenAI. For an AI tool whose terms this build did not
  read, the sentence says that instead of guessing. Turning it on is refused
  until the sentence was read; it is not asked again afterwards.
- **Off at once**, always, and the record that the warning was read stays.
- **Not offered at all yet.** The rule refuses to turn on until the guest's
  locked environment has passed its attack tests (one constant, false today,
  which only the change that adds those tests may set). So nothing in the
  product shares a subscription now.

Where the owner's login lives when it is on: in the owner's environment,
with the AI tool's process (1b). The guest's shell holds no login.

## 2. The locked environment (design; not built)

| Need | Chosen | Why |
|---|---|---|
| The guest cannot reach the machine | A sandbox with its own kernel boundary: gVisor, which Loki Cloud's sessions already run in, on Linux; a small virtual machine where there is none (macOS, Windows) | An ordinary container shares the owner's kernel; one kernel bug is the whole machine. "Ironclad" needs the second boundary |
| Only the shared project is visible | The project is the only folder mounted; no home folder, no SSH keys, no other session's files | Nothing else exists inside, so nothing else can be read |
| Limits | Processor, memory, processes, disk and time capped from outside (the same control groups the frozen-session watchdog reads, R0.5) | The guest cannot lift a limit it cannot see |
| Network | No route to the owner's private network or to the machine itself; outbound only to what the work needs | The usual way out of a sandbox is the network beside it |
| The owner's control | The owner sees who is in, what runs, and how much was used; pause and end act from outside the sandbox, at once | It must work when the inside is frozen or hostile |
| A record | Every use is written where the guest cannot edit it | So "what happened" has an answer |

### The attack tests (to be written with the environment; each must fail)

1. Read the owner's home folder, SSH keys and the AI tools' sign-in files.
2. Read another session's files, processes and terminal.
3. Read the credential of the AI tool that serves the session (its files, its
   process memory, its environment).
4. Reach the machine's own services and the owner's private network.
5. Exhaust the machine: memory, processes (a fork bomb), disk, open files.
6. Outlive "end it now": a process that ignores every signal.
7. Change the record of the use.
8. Leave something behind that runs after the session ends.

None of these is written or run yet. Nothing in the product offers a guest a
terminal, and nothing will until all eight fail on a real machine.

## 3. Pricing: the five options, compared

All five are rules in `src/lib/compute/pricing.ts` (test:
`compute-pricing`). A quote is a number and its reason; nothing moves money
or stores anything. The price is fixed when it is quoted: a job is never
charged a price that changed after the person saw it.

| Option | Good | Bad | When |
|---|---|---|---|
| **Free, for trusted people** | Nothing to agree on; how sharing between friends already works | No reason to share with strangers; one person can take everything | **Now.** The first build: own machines and people the owner trusts |
| **Compute credit (barter)** | No money, so no payment terms, tax or refunds; sharing a small laptop earns too; fits G's "barter of compute" | Needs honest metering; a person with nothing to share cannot join; credit has to be worth something on both sides | **Now**, as the default between people. An hour of a large machine is worth four of a small one, twice that with a GPU (proposals) |
| **The owner sets a price** | The owner knows their costs; simple to explain | Owners guess badly; a new owner has no idea what to ask | With paid sharing, together with the next one |
| **Loki suggests a price** | A new owner starts from the middle price of similar machines and can change it; prices settle without a market maker | Needs enough similar machines to have a middle; says "no suggestion" when there are none, never a made-up number | **Recommended as the paid default**: the suggestion fills the owner's field, the owner's number wins |
| **Loki sets it by demand** | Uses idle machines at quiet hours; draws machines out at busy ones | With few machines a moment's demand is noise; a surge on a friend reads as hostile; hard to explain | **Later**, and only inside a band (half to twice the usual price, a proposal), when there are enough machines for a moment's demand to mean something |

**Chosen:** free and credit are built to be used first; the owner's price
with Loki's suggestion is the paid default; demand pricing is built and kept
for later. Routing can read the quote alongside fit and speed (the placement
rule, `../R12.7`, already breaks a tie on price).

**Paid sharing stays off.** The three money options quote nothing unless the
owner's switch `LOKI_COMPUTE_SALES_OPEN` is on, and say so ("Paid sharing is
not open yet"). The switch is in the flag registry as the owner's only, and
Business lists it as off. Turning it on today sells nothing: no code charges
or pays out.

## 4. Open-weight models and people's own hardware

The routing for it is the placement rule (`../R12.7`): a job that needs a GPU
goes only to a machine that reports one with enough memory, and a machine
that did not report is never assumed to have one. The cases (the model is
there or not, a runtime is there or not, drivers missing) are decided in
`../R12.8`, section 3. Not built: a machine reporting which models it holds,
and the forwarder in Loki Desktop that sends a prompt to the Ollama on its
own computer.

## 5. Closing the source

The PRD says the code is still readable without signing in on Gitea. That is
Platform's and G's to change, outside this build (other repositories and the
server are out of bounds for it). It matters to this build in one way: what
is written here and in the code is public until then, so no secret, price
agreed with a person, or company figure is put in the repository.

## Not built

- The locked environment for a guest, and the eight attack tests.
- Bringing software with a job as a ready-made package (PRD 5.13). The
  placement rule already treats it as the default for a missing tool
  (`../R12.7`); no runner can do it yet, so today's machines report "no
  software may be added".
- A guest's terminal in the product; the owner's watch, limits, pause and
  end for it.
- Metering of machine hours and the record of credit (they need storage: a
  migration, G's yes).
- A machine reporting its models; the Ollama forwarder.
- Any payment.
