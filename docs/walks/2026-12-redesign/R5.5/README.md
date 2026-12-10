# PRD suggestions from this build (9A.3, 9A.4)

R5.5 (suggestions as a feature of the PRD page) is not built. These are the
suggestions this build would have filed through it. None changes the PRD file;
each is for the owner to accept or not.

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
