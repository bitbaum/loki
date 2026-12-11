# R14 — Ask Loki and the composer pickers; who pays, under answers

State: **started**.

## Built

- **Who pays, under each answer** (`whoPaid`, `src/lib/loki/provenance.ts`):
  the one line under an answer already said "Answered with your xAI key" for
  an answer on the person's own key. An answer on Loki's own models now says
  "Loki's free share": that chain is the free one, and nothing on it is
  billed to the person. For an answer that came through the gateway, nothing
  is claimed, because who pays there is not recorded.
- The status line while an answer is being made (R14.1).

Test: `loki-provenance`.

## Not built

- "Loki usage" as a third payer (a paid plan's AI): the plan's usage models
  are not live (Part II S3 to S4), so no answer is paid that way yet.
- The composer's AI tool picker with usage (it needs R12.2's readings), and
  "free share used up for today" with the same four choices as the Terminal.
- The chat screens redrawn to `pages-chat-*`, and "Your bots on OrangeCat" as
  a link only.
- "The false permission banner goes": this build did not find which banner
  the PRD means on the chat screen, so nothing was removed. The Terminal's
  false "asking for permission" is fixed (R10).
