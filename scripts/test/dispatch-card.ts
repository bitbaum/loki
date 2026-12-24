/**
 * The card under a Loki dispatch: one headline, one next step.
 * Case from the report (2026-10-05): queued for this computer, Loki Desktop
 * offline — the card offered Control state / Cloud terminal / This computer.
 */
import {
  dispatchContentForPerson,
  isDispatchCardAction,
  presentDispatchCard,
  terminalHref,
} from "@/lib/dispatch-card";
import { GONE_DISPATCH_VIEW } from "@/lib/dispatch-status";

let passed = 0;
function check(label: string, cond: boolean): void {
  if (!cond) throw new Error(`✗ ${label}`);
  passed++;
  console.log(`  ✓ ${label}`);
}
const base = {
  live: null,
  staticLabel: "Dispatched",
  warn: false,
  failed: false,
  channel: null,
  project: "loki",
  projectCount: 1,
} as const;
const queued = {
  status: "queued" as const,
  label: "Queued",
  detail: "waiting for a runner to pick it up",
  tone: "neutral" as const,
};

const waitingLocal = { ...base, live: queued, warn: true, channel: "local" as const };

const reported = presentDispatchCard({ ...waitingLocal, cloud: "private" });
check(
  "names the runner it waits for",
  reported.headline === "Waiting for the computer with Loki Desktop",
);
check(
  "with a private cloud, the next step is connecting Loki Desktop",
  !isDispatchCardAction(reported.primary) && reported.primary?.href === "/download",
);
check(
  "no cloud terminal for local work",
  !reported.secondary.some((l) => l.href.includes("terminal")),
);
check("says nothing is lost", /stays queued/.test(reported.detail ?? ""));

// 2026-10-12: the owner on a second computer. The account has the cloud
// builder and it is online; the card offered a download instead.
const owner = presentDispatchCard({ ...waitingLocal, cloud: "online" });
check(
  "with the cloud online, the next step is running it there",
  isDispatchCardAction(owner.primary) && owner.primary.action === "run-in-cloud",
);
check(
  "…and no link to the download anywhere on the card",
  !owner.secondary.some((l) => l.href === "/download"),
);
check("…and it says nothing needs installing", /nothing to install/.test(owner.detail ?? ""));

const cloudDown = presentDispatchCard({ ...waitingLocal, cloud: "offline" });
check(
  "cloud down for an account that has it: the project, not a download",
  !isDispatchCardAction(cloudDown.primary) && cloudDown.primary?.href === "/projects?project=loki",
);
check(
  "…and it names both runners as offline",
  /cloud runner is offline too/.test(cloudDown.detail ?? ""),
);
check("…with no download at all", !cloudDown.secondary.some((l) => l.href === "/download"));

// #1647 made an offline builder read Needs you on the live status; the card
// must still show which builder, and the one-tap move to the cloud.
const offlineNeedsYou = presentDispatchCard({
  ...waitingLocal,
  live: { ...queued, status: "needs_you" as const, label: "Needs you", tone: "warning" as const },
  cloud: "online",
});
check(
  "an offline builder read as Needs you still names it",
  offlineNeedsYou.headline === "Waiting for the computer with Loki Desktop",
);
check(
  "…and still offers to run it in the cloud",
  isDispatchCardAction(offlineNeedsYou.primary) &&
    offlineNeedsYou.primary.action === "run-in-cloud",
);

const unknown = presentDispatchCard(waitingLocal);
check(
  "before presence is known, the download is a quiet secondary, never the primary",
  !isDispatchCardAction(unknown.primary) &&
    unknown.primary?.href === "/projects?project=loki" &&
    unknown.secondary.some((l) => l.href === "/download"),
);

const running = presentDispatchCard({
  ...base,
  live: {
    status: "working",
    label: "Agent is working",
    detail: "still working · 2m",
    tone: "positive",
  },
  channel: "local",
});
check("while it runs, watch it", running.primary?.label === "Watch it");
check(
  "…as the agent's conversation, on the machine it runs on",
  !isDispatchCardAction(running.primary) &&
    running.primary?.href === "/terminal?source=machine&tab=loki&view=chat",
);
check(
  "cloud work opens the cloud terminal",
  terminalHref("loki", "cloud") === "/terminal?project=loki",
);

const failed = presentDispatchCard({ ...base, failed: true });
check(
  "a failure goes to the project",
  !isDispatchCardAction(failed.primary) &&
    failed.primary?.href === "/projects?project=loki" &&
    failed.tone === "negative",
);

// A failure the person can send again: "Try again" leads, Home is the
// quiet second, and there is no "Watch it" — nothing runs (owner audit,
// 2026-11-12). The runner's admin words are said for a person.
const failedRetry = presentDispatchCard({
  ...base,
  canResend: true,
  live: {
    status: "failed",
    label: "Dispatch failed",
    detail:
      "claude is not authenticated (401 / login required) — the prompt was delivered but the agent can't run. On the runner host, remove any stale ~/.claude/.credentials.json and set CLAUDE_CODE_OAUTH_TOKEN (claude setup-token).",
    tone: "negative",
  },
});
check(
  "a failure offers Try again first",
  isDispatchCardAction(failedRetry.primary) && failedRetry.primary.action === "send-again",
);
check("a failure is not called 'Dispatch failed'", failedRetry.headline === "Couldn't start");
check(
  "a failure offers nothing to watch",
  !failedRetry.secondary.some((l) => l.label === "Watch it"),
);
check(
  "a failure hides the runner's admin instructions",
  !/CLAUDE_CODE_OAUTH_TOKEN|credentials\.json/.test(failedRetry.detail ?? ""),
);

// An old card whose record is gone says so and offers to send it again.
const gone = presentDispatchCard({ ...base, canResend: true, live: GONE_DISPATCH_VIEW });
check(
  "a forgotten dispatch is not 'waiting'",
  gone.headline === "No longer tracked" && gone.tone === "neutral",
);
check(
  "a forgotten dispatch can be sent again",
  isDispatchCardAction(gone.primary) && gone.primary.label === "Send it again",
);

const done = presentDispatchCard({
  ...base,
  live: {
    status: "completed",
    label: "Completed",
    detail: "successful outcome recorded",
    tone: "positive",
  },
});
check("a finished run shows its result", done.primary?.label === "See the result");

const many = presentDispatchCard({ ...base, projectCount: 3 });
check(
  "a fan-out links to all of them",
  many.secondary.some((l) => l.label === "All 3 in Inbox"),
);

check("no project, no links", presentDispatchCard({ ...base, project: null }).primary === null);

// A message saved before its status was: the queue state is only in its words
// (QA on 1aa00f8e, 2026-12-06: "Could not dispatch … Injection failed … /
// Couldn't start / Nothing ran. Home shows why.").
const OLD_TEXT =
  "Could not dispatch to qa-test-delete-me: Injection failed: Loki will start this for you. Your request is saved — you do not need to do anything.";
const oldQueued = presentDispatchCard({ ...base, failed: true, messageText: OLD_TEXT });
check(
  "an old queued message's card is the calm status, with nothing to press",
  oldQueued.tone === "neutral" &&
    oldQueued.primary === null &&
    !/couldn|nothing ran|shows why/i.test(`${oldQueued.headline} ${oldQueued.detail}`),
);
check(
  "its words read as the status line, not the chain",
  !/dispatch|injection/i.test(dispatchContentForPerson(OLD_TEXT)) &&
    /Loki will start this for you/.test(dispatchContentForPerson(OLD_TEXT)),
);
check(
  "other words are left alone",
  dispatchContentForPerson("Started on Heidi.") === "Started on Heidi.",
);

console.log(`\n${passed}/${passed} dispatch-card cases passed`);
