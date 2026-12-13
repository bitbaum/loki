# Suggestions for the PRD from this build

What this build found the PRD gets wrong, leaves open or could say more
exactly, each with its reason. None of these changes the PRD: each is for the
owner to accept (by changing the PRD in a new version) or not. The PRD page
shows this list under "Suggestions from the build" (9A.3, R5.5).

1. **Walk evidence for an item with no screens.** 9A makes "the walk is saved"
   part of Verified and asks for pictures at 390 and 1280. Items such as R0.4,
   R1.1 or R21 have no screen. The page built here treats any saved file in
   `docs/walks/<set>/<item>/` as the walk for an item whose row names no
   mockups, and requires both pictures for an item that names some. Suggest
   the PRD say so.
2. **Where a private PRD lives.** The PRD says a PRD is a file in
   `docs/prd/<slug>/` of the project's repository. This PRD could not be
   committed (the repository is public), so the page also reads
   `LOKI_PRD_PRIVATE_ROOT/<repo>/<slug>/` on the server. Suggest 9A.2 name a
   private location as a first-class case.
3. **"Live" after a squash release.** The release is one squash of `next` into
   `main`, so no item's merge commit is on `main`. "Live" cannot be read from
   "is this commit in production". Suggest: an item is Live when the release
   commit's message or the release record lists its ID.
4. **The item index says R7 is the Shell and R8 the Inbox; section 4's
   redirects are described under R2.** A redirect can only be wired when its
   new place does what the old page did, so most of section 4's redirects
   belong to R8, R9, R10, R12 and R13. The redirect table built here records
   which item each waits for. Suggest Appendix D say this.
5. **R22 before any screen changes is not possible from a build lane.** The
   baseline needs a running app with data. Suggest R22 be run by whoever can
   run `main` (Platform, or a lane with a scratch database), before Session A
   starts, as R0.4 is.
6. **A build lane has no fonts.** Headless screenshots in the lane drew no
   text until the app's own typeface was served to the browser. Suggest the
   lane image carry one font, or the PRD's walk rule name the harness.
7. **"Your computer" in sentences.** 2.2 forbids it as a machine label; 161
   strings use the words, many in sentences the rule allows. Suggest the rule
   say which is which, so the wording test can be exact.
8. **One count, from which list.** 6.2 says the bell, the Inbox badge and
   the phone badge count from `lib/needs-you.ts`. That list also counts
   flagged projects and alerts, which have no line in the Inbox; the Inbox's
   own list counts failed runs and suggested fixes, which that list does not
   (R8). Suggest the PRD say which things are "need", so one list can be
   made of both.
9. **Six tabs or seven.** 6.4 lists six project tabs; 4.1 rule 3 and R9 list
   seven, with PRD. The build follows 4.1. Suggest 6.4 say seven.
10. **The financial model's inputs and a public repository.** 9.2 puts
    Finance's inputs in `src/config/business/model.ts`. They are the
    company's costs, salaries and raise figures, and the repository is public
    today (R16). Suggest the PRD say where they live until it is closed.
11. **"Check AI tools now" cannot read quota.** 7.2 says it reads each tool's
    sign-in and quota. Nothing reads a subscription's remaining share yet
    (7.9 lists its sources as to verify), so the button reads sign-in only
    and says so (R12, R12.2). Suggest 7.2 say "sign-in" until 7.9 is verified.
12. **An expired session and "the same place".** 6.1.1 says the person signs
    in and returns to the same place with their draft. Built as: sign-in
    opens beside the page, so the page and the draft never leave (R17.2).
    Suggest the PRD allow this, since a redirect cannot keep a draft that
    lives only on the page.
13. **Today holds more than the Inbox absorbs.** Section 4 redirects `/today`
    to the Inbox. Today also shows the calendar, commitments, habits and
    check-ins, which section 4 places in the Private area. Suggest the PRD
    say that `/today` goes only once the Private area's landing shows them.
14. **A date handed raw to SQL.** Not about the PRD's words: two queries on
    `main` failed on every call for this reason (the waitlist's confirmation
    and the revenue summary). Suggest the walk in R18 include confirming a
    waitlist entry end to end, which would have found it.
15. **A guest on the owner's subscription is against both providers' terms.**
    7.11 (5.11, 5.12) asks for a guest to use the owner's Claude or Codex
    subscription through the owner's terminal. Anthropic's Consumer Terms
    (effective 8 Oct 2025, section 2) say not to "make your Account available
    to anyone else", and the Claude Code legal page does not permit a product
    "to route requests through Free, Pro, Max, or Ultra plan credentials on
    behalf of their users". OpenAI's terms say the same of an account. A
    sandbox does not change whose account does the work. Suggest 7.11 offer
    instead: the guest's own subscription on the owner's machine, open-weight
    models on the owner's hardware, or a paid seat (R12.8, with sources).
16. **The RPC coordinator is llama.cpp, not Ollama.** 7.11's case B has
    Ollama coordinate a remote GPU through llama.cpp's RPC backend. The RPC
    page's coordinator is `llama-cli` or `llama-server` with `--rpc`; Ollama's
    FAQ offers no such option (R12.8).
17. **Ollama's API has no sign-in.** 7.11 says another computer can call an
    Ollama set to listen on the network. Ollama's own FAQ describes no
    sign-in and points to a proxy. Suggest 7.11 say that Ollama never listens
    beyond its own computer and that Loki Desktop forwards prompts over its
    own connection (R12.8), and cite the first-party page.
18. **The guest cannot be fully protected from the machine's owner.** R12.9
    point 6 says the owner's machine "must not be able to read" the guest's
    data. Whoever owns a machine can read what runs on it. Suggest the PRD
    promise what can be kept: the guest is told before the first use, no
    secret is sent, and private work runs on the person's own machines or on
    Loki Cloud.
19. **The placement example breaks 7.3's limits.** 7.11's example of 11 Dec
    02:00 chooses Falkenstein with its disk at 95.0% and its swap at about
    64%. 7.3 stops a heavy step at 95% disk and a new session on Loki Cloud
    at 60% swap, and step 2 of the same decision says to drop a machine past
    those limits. The build follows the limits: with those readings the
    session waits (R12.7). Suggest the example say so, or 7.3 say which
    limits only warn.
20. **The AI tool and the guest's shell cannot share an environment.** R12.9
    point 1 runs Claude under the owner's login inside the guest's locked
    environment while the login stays invisible. A process that uses a login
    holds it in memory; a guest who can run commands beside it can read it.
    Suggest the PRD say: whatever holds a credential runs in its owner's
    environment, and only the guest's shell and the commands run for the
    guest run in the locked one (R12.9, section 1b).
21. **Which item needs which.** 9A.1 asks for a dependency view ("what is
    blocking R12?"). The item index has no column for it, so the page reads
    the items each item's own text names (R5.1). Suggest a "Needs" column in
    the index (Appendix D), so the view is exact and a session can be told
    what must be done first.
