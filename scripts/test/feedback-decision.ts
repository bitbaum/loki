/**
 * Approve / Decline links, the card, the sender's words and language
 * (lib/feedback/decision-link.ts, card-words.ts, config/feedback-status.ts).
 *
 * Run: npx tsx scripts/test/feedback-decision.ts
 */
import { createActionLinkToken, verifyActionLinkToken } from "@/lib/actions/action-link";
import {
  createFeedbackLinkToken,
  declinedReason,
  FEEDBACK_LINK_TTL_MS,
  parseDeclined,
  verifyFeedbackLinkToken,
} from "@/lib/feedback/decision-link";
import { cardWords, stripLinks } from "@/lib/feedback/card-words";
import { isFinalStage, senderStage } from "@/lib/feedback/sender-stage";
import {
  DECLINE_REASON_WORDS,
  detectLang,
  FEEDBACK_LANGS,
  STAGE_COPY,
  stageWords,
  MAIL_STRINGS,
} from "@/config/feedback-status";

process.env.AUTH_SECRET = "test-only-feedback-decision-secret";
let failures = 0;
function check(name: string, cond: boolean) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.log(`  ✗ ${name}`);
  }
}
console.log("feedback-decision:");

const claim = { feedbackId: "fb-1", userId: "u-1", verb: "approve" as const };
const t = createFeedbackLinkToken(claim, 1_000);
check(
  "a link verifies to its one report and one verb",
  JSON.stringify(verifyFeedbackLinkToken(t, 2_000)) === JSON.stringify(claim),
);
check(
  "it expires after 30 days",
  verifyFeedbackLinkToken(t, 1_000 + FEEDBACK_LINK_TTL_MS + 1) === null,
);
check(
  "a changed verb breaks the signature",
  verifyFeedbackLinkToken(t.replace(".approve.", ".decline."), 2_000) === null,
);
check(
  "a changed report id breaks it",
  verifyFeedbackLinkToken(t.replace("fb-1", "fb-2"), 2_000) === null,
);
check(
  "an unknown verb is refused even when signed",
  verifyFeedbackLinkToken(
    createFeedbackLinkToken({ ...claim, verb: "merge" as never }, 1_000),
    2_000,
  ) === null,
);
const actionTok = createActionLinkToken(
  { actionId: "fb-1", userId: "u-1", verb: "approve" },
  1_000,
);
check(
  "an approvals link is not a feedback link (separate namespaces)",
  verifyFeedbackLinkToken(actionTok, 2_000) === null,
);
check("…and a feedback link is not an approvals link", verifyActionLinkToken(t, 2_000) === null);
check("no owner pass travels in it", !/pass|owner|session/i.test(t));

check(
  "declined is a reason code in archive_reason",
  declinedReason("not-now") === "declined:not-now",
);
check(
  "it reads back",
  parseDeclined("declined:duplicate").reason === "duplicate" &&
    parseDeclined("declined:none").declined,
);
check(
  "an ordinary archive is not a decline",
  !parseDeclined("autopilot night").declined && !parseDeclined(null).declined,
);

// The card.
const card = cardWords({
  projectName: "Francesco Tarallo",
  excerpt: "Replace the link, see https://evil.example/x?a=1 for details",
  where: "/",
  handle: "client",
  meaning: "Play the song on the page instead of a link",
  size: "small",
  risk: "needs a hosted, licensed audio file",
  people: 3,
});
check(
  "the card names the project, the ask and Loki's size",
  /Francesco Tarallo · Play the song.* · Loki: small/.test(card.title),
);
check(
  "links are text, never tappable",
  !/https?:\/\//.test(card.title + card.body) && stripLinks("go to http://a.b/c") === "go to a·b/c",
);
check("it says who: a handle, no email", /From a client/.test(card.body) && !/@/.test(card.body));
check("it says how many people asked", /3 people asked/.test(card.body));
check("Loki's risk line is on the card", /licensed audio file/.test(card.body));
check(
  "large reads as needing a quote",
  /Large: needs a quote/.test(
    cardWords({
      projectName: "P",
      excerpt: "an online shop",
      handle: "visitor",
      meaning: null,
      size: "large",
      risk: null,
      people: 1,
    }).title,
  ),
);

// What the sender reads: every stage, every language, no insider words.
const insider =
  /(?<!\p{L})(run|repo|repository|branch|PR|pull request|error|agent|runner|token|cost|Telegram|Claude|stack)(?!\p{L})/iu;
let words = 0;
let leaks = 0;
for (const stage of Object.keys(STAGE_COPY) as (keyof typeof STAGE_COPY)[])
  for (const lang of FEEDBACK_LANGS) {
    const w = STAGE_COPY[stage][lang];
    words += 1;
    if (!w.title || !w.body || insider.test(w.title + " " + w.body)) leaks += 1;
  }
check(`all ${words} stage sentences exist in en/de/it/fr and use no internal words`, leaks === 0);
check(
  "the reason chips are written for the sender in all four languages",
  Object.values(DECLINE_REASON_WORDS).every((r) => FEEDBACK_LANGS.every((l) => r[l]?.length > 10)),
);
check(
  "a declined report shows the reason in plain words",
  stageWords("declined", "de", "not-now").reason === "Das ist im Moment nicht eingeplant.",
);
check(
  "a failed build is never called failed to the sender",
  !/fail|scheitert|échou|fallit/i.test(STAGE_COPY.delayed.en.body + STAGE_COPY.delayed.de.body),
);
check(
  "every mail has a delete link label and subject per stage",
  FEEDBACK_LANGS.every((l) => MAIL_STRINGS[l].delete && MAIL_STRINGS[l].subject.live),
);

check(
  "German text is German",
  detectLang(
    "Ich möchte, dass der Button nicht mehr auf Bandcamp führt, sondern das Lied direkt abspielt",
  ) === "de",
);
check(
  "Italian text is Italian",
  detectLang(
    "Vorrei che il pulsante non porti più a Bandcamp ma suoni la canzone con un lettore",
  ) === "it",
);
check(
  "French text is French",
  detectLang(
    "Je voudrais que le bouton ne mène plus à Bandcamp mais lise la chanson dans la page",
  ) === "fr",
);
check(
  "English stays English",
  detectLang("Please replace the button with an inline player that opens on click") === "en",
);
check(
  "too little text falls back to the browser's language",
  detectLang("ok", "it-CH,it;q=0.9") === "it",
);
check("an unsupported language is English", detectLang("ok", "ja-JP") === "en");

// The stepper's stage, from the work phase.
const st = (phase: never, shipState: string | null = null, archiveReason: string | null = null) =>
  senderStage({ phase, shipState, archiveReason });
check("not started = received", st("not_started" as never) === "received");
check(
  "queued = approved, working = building",
  st("queued" as never) === "approved" && st("working" as never) === "building",
);
check(
  "a stuck or failed build says delayed, never failed",
  st("stuck" as never) === "delayed" && st("failed" as never) === "delayed",
);
check(
  "an open PR is ready to see; deployed is live",
  st("needs_verify" as never, "pr_open") === "ready" &&
    st("needs_verify" as never, "deployed") === "live",
);
check(
  "declined wins over any phase",
  st("archived" as never, null, "declined:not-now") === "declined",
);
check(
  "only live and declined stop the refresh",
  isFinalStage("live") &&
    isFinalStage("declined") &&
    !isFinalStage("building") &&
    !isFinalStage("delayed"),
);

if (failures) {
  console.log(`\n  ${failures} failure(s)`);
  process.exit(1);
}
