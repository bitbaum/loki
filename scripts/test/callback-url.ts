// Where a person lands after signing in (lib/auth/callback-url; redesign PRD
// 6.1.1 "Found live" items 2 and 3, R17.2). Pure.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { safeCallbackUrl } from "../../src/lib/auth/callback-url";
import { REDIRECTS, WIRED_REDIRECTS } from "../../src/config/redirects";

const home = "/loki";
const lands = (raw: string | null) => safeCallbackUrl(raw, home);

// Nothing asked for: the app's opening screen.
assert.equal(lands(null), home);
assert.equal(lands(""), home);

// A place on this site is kept, with its query and its hash.
assert.equal(lands("/projects/abc/watch?run=1#top"), "/projects/abc/watch?run=1#top");
assert.equal(lands("/share/task/tok_123"), "/share/task/tok_123");
assert.equal(lands("/api/widget/owner?token=x"), "/api/widget/owner?token=x");

// Never another site.
for (const elsewhere of [
  "https://evil.example/",
  "//evil.example/path",
  "/\\evil.example",
  "javascript:alert(1)",
  "evil.example",
]) {
  assert.equal(lands(elsewhere), home, elsewhere);
}

// Never an auth page: signing in after signing out landed back on the goodbye page.
for (const auth of [
  "/sign-out",
  "/signed-out",
  "/sign-in",
  "/sign-in?callbackUrl=/sign-out",
  "/sign-in/error",
  "/sign-up",
  "/sign-up/",
  "/forgot-password",
  "/reset-password?token=x",
  "/verify-email",
  "/login",
  "/signin",
  "/signup",
  "/register",
]) {
  assert.equal(lands(auth), home, auth);
}
// A page that only starts with the same letters is not an auth page.
assert.equal(lands("/sign-in-help"), "/sign-in-help");

// An old address goes to today's route, in one hop.
assert.equal(lands("/chat"), "/loki");
assert.equal(lands("/home"), "/inbox");
assert.equal(lands("/control"), "/inbox");
assert.equal(lands("/welcome"), "/onboarding");
assert.equal(lands("/control/workspace"), "/terminal");
// An address that still has its own page is left alone (its redirect waits).
for (const waiting of REDIRECTS.filter((row) => row.waitsFor)) {
  assert.equal(lands(waiting.from), waiting.from);
}

// The old spellings are served as addresses too, and none hops twice.
for (const from of ["/chat", "/login", "/signin", "/signup", "/register", "/welcome"]) {
  const row = WIRED_REDIRECTS.find((r) => r.from === from);
  assert.ok(row, `${from} redirects`);
  assert.ok(!WIRED_REDIRECTS.some((r) => r.from === row!.to), `${from} lands in one hop`);
}
assert.ok(
  !WIRED_REDIRECTS.some((r) => r.from === "/inbox"),
  "/inbox is a page now, not an old address",
);

// While sign-ups are paused, the sign-in card's link for someone new says
// "Join the waitlist" and goes there ("Found live" item 6). Read from the
// source: the card needs a session provider to be drawn.
{
  const form = readFileSync(join(__dirname, "../../src/components/auth/SignInForm.tsx"), "utf8");
  const page = readFileSync(join(__dirname, "../../src/app/sign-in/page.tsx"), "utf8");
  assert.match(
    page,
    /signupsPaused=\{!signupsOpen\(\)\}/,
    "the page tells the card, from the server",
  );
  assert.match(
    form,
    /signupsPaused\s*\?\s*\{ href: `\$\{WAITLIST_PATH\}\?from=sign-in`, label: "Join the waitlist"/,
  );
  // Both cards (the shared kit's and Loki's own) use the same link.
  assert.equal((form.match(/newHere\.href/g) ?? []).length, 2);
  assert.ok(!/href=\{keepCallback\(ROUTES\.SIGN_UP/.test(form), "no link bypasses it");
}
{
  // Someone already signed in is not shown an empty form: they go where they
  // were going, through the same check, and a stale cookie still gets the form.
  const page = readFileSync(join(__dirname, "../../src/app/sign-in/page.tsx"), "utf8");
  assert.match(
    page,
    /if \(await getSessionUserId\(\)\.catch\(\(\) => null\)\)\s*redirect\(safeCallbackUrl\(\[callbackUrl\]\.flat\(\)\[0\], ROUTES\.APP_HOME\)\)/,
  );
}
console.log("callback-url: ok");
