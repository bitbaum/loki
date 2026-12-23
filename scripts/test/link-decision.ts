/**
 * Opening an Approve / Decline link from a message decides nothing: a mail
 * program that previews links must never answer for a person. Only a press,
 * a POST, decides.
 *
 * Run: npx tsx scripts/test/link-decision.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { LinkDecision, type LinkOutcome } from "@/components/auth/LinkDecision";
import { actionAsk } from "@/lib/actions/link-ask";
import { ACTION_TYPE } from "@/lib/constants/statuses";

// ── The page a GET renders reaches nothing that changes a row ───────────────
const WRITES =
  /\b(approveAction|rejectAction|finalizeApproved|recordActionAuditEvent|approveFeedback|declineFeedback|setDeclineReason|implementFeedback)\b/;
for (const [dir, verify] of [
  ["a", "verifyActionLinkToken(token)"],
  ["f", "verifyFeedbackLinkToken(token)"],
] as const) {
  const page = readFileSync(`src/app/${dir}/[token]/page.tsx`, "utf8");
  assert.doesNotMatch(page, WRITES, `/${dir} page decides something when it is opened`);
  assert.doesNotMatch(page, /searchParams/, `/${dir} page takes an instruction from its address`);
  const action = readFileSync(`src/app/${dir}/[token]/actions.ts`, "utf8");
  assert.match(action, /^"use server";/);
  // The endpoint checks the link itself, before its first write.
  const body = action.slice(action.indexOf("export async function"));
  assert.ok(
    body.indexOf(verify) > 0 && body.indexOf(verify) < body.search(WRITES),
    `/${dir}: the link is checked before anything is written`,
  );
}

// ── What is asked, and how it is answered ───────────────────────────────────
const ask = actionAsk(
  {
    type: ACTION_TYPE.CREATE_EVENT,
    title: "Dentist",
    payload: {
      eventStart: "2026-12-28T13:00:00Z",
      eventEnd: "2026-12-28T14:00:00Z",
      eventLocation: "Bahnhofstrasse 1",
    },
    createdAt: new Date("2026-12-23T06:40:00Z"),
  },
  "Europe/Zurich",
);
assert.equal(ask.title, "Dentist");
const facts = Object.fromEntries((ask.facts ?? []).map((f) => [f.label, f.value]));
assert.match(facts.When, /28 Dec, 14:00–15:00$/, "in the owner's own time zone");
assert.equal(facts.Where, "Bahnhofstrasse 1");
assert.match(facts.Asked, /23 Dec.*07:40$/);
assert.ok(!("To" in facts), "a fact that is not known is not shown");

let pressed = 0;
const decide = async (): Promise<LinkOutcome> => {
  pressed += 1;
  return { title: "", body: "" };
};
const draw = (props: { ask: typeof ask | null; outcome: LinkOutcome | null }) =>
  renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: {} as never },
      createElement(LinkDecision, { decide, ...props }),
    ),
  );

const asked = draw({ ask, outcome: null });
assert.equal(pressed, 0, "drawing the page decides nothing");
const form = asked.match(/<form[\s\S]*?<\/form>/)?.[0] ?? "";
const press = (html: string, name: string, value: string) =>
  (html.match(/<button[^>]*>[^<]*/g) ?? []).find((b) =>
    ['type="submit"', `name="${name}"`, `value="${value}"`].every((part) => b.includes(part)),
  ) ?? "";
assert.match(press(form, "decision", "approve"), />Approve$/);
assert.match(press(form, "decision", "decline"), />Decline$/);
assert.doesNotMatch(form, /<a /, "an answer is a press, never a link a preview can follow");
assert.match(asked, /This link works for one decision\. No sign-in needed\./);

// Declined: the reasons are presses too. They were links that wrote when opened.
const declined = draw({
  ask: null,
  outcome: {
    title: "Declined",
    body: "Nothing is built.",
    reasons: [{ code: "not-now", label: "Not now" }],
    chosen: "not-now",
  },
});
const reason = press(declined, "reason", "not-now");
assert.match(reason, />Not now$/);
assert.match(reason, /aria-pressed="true"/);
assert.doesNotMatch(declined, /value="approve"/, "a decided item is not asked again");

console.log("link-decision: ok");
