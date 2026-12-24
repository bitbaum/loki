/** R15: every mail kind can be stopped or is one that always comes, and the link does only that. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAIL_KINDS } from "../../src/config/comms";
import { MAIL_KIND_LIST, MAIL_LISTS } from "../../src/config/mail-lists";
import { decisionMailTemplate, digestEmailTemplate } from "../../src/lib/email";
import { readUnsubscribe, unsubscribeFor } from "../../src/lib/mail/unsubscribe";

process.env.AUTH_SECRET = "a-test-secret";
const USER = "11111111-1111-4111-8111-111111111111";
const BASE = "https://loki.example";

assert.deepEqual(Object.keys(MAIL_KIND_LIST).sort(), [...MAIL_KINDS].sort());
for (const kind of ["verify", "reset", "email_change", "pass_receipt"] as const)
  assert.equal(MAIL_KIND_LIST[kind], "always", kind);
for (const list of Object.keys(MAIL_LISTS))
  assert.ok(Object.values(MAIL_KIND_LIST).includes(list as never), `${list} has a mail`);

const stop = unsubscribeFor(USER, "sessions", BASE)!;
const token = new URL(stop.page).searchParams.get("token")!;
assert.deepEqual(readUnsubscribe(token), { userId: USER, list: "sessions" });
assert.equal(readUnsubscribe(`${token}x`), null);
assert.equal(readUnsubscribe(null), null);
assert.match(stop.headers["List-Unsubscribe"]!, /\/api\/unsubscribe\?token=/);
assert.equal(stop.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
assert.deepEqual(unsubscribeFor(USER, "digest", "http://localhost:3000")!.headers, {});
process.env.AUTH_SECRET = "another-secret";
assert.equal(readUnsubscribe(token), null, "made with another secret");
delete process.env.AUTH_SECRET;
delete process.env.NEXTAUTH_SECRET;
assert.equal(unsubscribeFor(USER, "digest", BASE), null);
assert.equal(readUnsubscribe(token), null, "no secret opens nothing");

const mail = decisionMailTemplate({
  subject: "s",
  lines: ["l"],
  buttons: [],
  unsubscribeUrl: stop.page,
});
assert.ok(mail.html.includes("Stop these emails") && mail.text.includes(stop.page));
const digest = digestEmailTemplate({
  markdown: "m",
  cadenceLabel: "daily",
  windowLabel: "today",
  activityUrl: BASE,
  unsubscribeUrl: stop.page,
});
assert.ok(digest.html.includes("Stop these emails") && digest.text.includes(stop.page));
const plain = decisionMailTemplate({ subject: "s", lines: ["l"], buttons: [] });
assert.ok(!plain.html.includes("Stop these emails"), "a receipt has no such link");

// Only the POST changes anything: mail scanners open links.
const route = readFileSync("src/app/api/unsubscribe/route.ts", "utf8");
assert.match(route, /export async function POST/);
assert.doesNotMatch(route, /export async function GET/);
assert.doesNotMatch(readFileSync("src/app/unsubscribe/page.tsx", "utf8"), /stopMailList/);
console.log("email-unsubscribe: ok");
