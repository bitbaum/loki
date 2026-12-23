// One story on the public pages while sign-ups are paused (lib/public-story;
// redesign PRD 6.1.1, R17). Pure, plus a read of the source for the old words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PAUSED_LINE,
  finalCta,
  landingHero,
  positioningLine,
  startAction,
  storyLink,
} from "../../src/lib/public-story";

// The one action for someone new.
assert.deepEqual(startAction(true), { label: "Start a project", href: "/sign-up" });
assert.deepEqual(startAction(false), { label: "Join the waitlist", href: "/waitlist" });

const signUp = { label: "Start a project", href: "/sign-up", id: "x" };
const docs = { label: "Read the docs", href: "/docs" };
// Open, signed out: as written.
assert.deepEqual(storyLink(signUp, { signedIn: false, signupsAreOpen: true }), signUp);
// Paused, signed out: a link to sign-up is the waitlist, in its words; the rest of the row is kept.
assert.deepEqual(storyLink(signUp, { signedIn: false, signupsAreOpen: false }), {
  label: "Join the waitlist",
  href: "/waitlist",
  id: "x",
});
// "Sign in" stays "Sign in" while paused: people with an account still sign in.
const signIn = { label: "Sign in", href: "/sign-in" };
assert.deepEqual(storyLink(signIn, { signedIn: false, signupsAreOpen: false }), signIn);
// Signed in: a link into an account is the way into Loki, paused or not.
for (const signupsAreOpen of [true, false]) {
  assert.deepEqual(storyLink(signUp, { signedIn: true, signupsAreOpen }), {
    label: "Open Loki",
    href: "/loki",
    id: "x",
  });
}
// Any other link is left alone.
assert.deepEqual(storyLink(docs, { signedIn: false, signupsAreOpen: false }), docs);

// The block that ends a page.
const open = {
  title: "Start a project.",
  note: "Free while Loki is in beta.",
  cta: "Start a project",
};
assert.deepEqual(finalCta(true, open), { ...open, href: "/sign-up" });
const paused = finalCta(false, open);
assert.equal(paused.cta, "Join the waitlist");
assert.equal(paused.href, "/waitlist");
assert.equal(
  paused.note,
  "Sign-up is paused for now. Leave your email, and we'll invite you when it reopens.",
);
// Nothing it says while paused is one of the words the PRD rules out.
for (const said of [paused.title, paused.note, paused.cta]) {
  assert.doesNotMatch(
    said,
    /start a project|start free|create an account|buy|trial|free while in beta|unlimited/i,
  );
}

// The small line above the headline does not say "free" while paused.
const line = { long: "Free while in beta · Open source", short: "Beta · Free · Open source" };
assert.deepEqual(positioningLine(true, line), line);
assert.deepEqual(positioningLine(false, line), {
  long: "Open source",
  short: "Beta · Open source",
});

// The header, the phone menu and the blocks that end a page ask the one
// function; none of them writes "Start a project" itself any more.
const read = (file: string) => readFileSync(join(__dirname, "../../src", file), "utf8");
const strip = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
for (const file of [
  "components/public/PublicHeaderActions.tsx",
  "components/public/PublicActions.tsx",
  "components/public/PublicMasthead.tsx",
  "components/public/FinalCta.tsx",
  "components/public/BuildPaths.tsx",
  "components/public/ProblemsSection.tsx",
]) {
  const code = strip(read(file));
  assert.doesNotMatch(code, />\s*Start a project\s*</, `${file} writes the label itself`);
  assert.doesNotMatch(code, /href=\{ROUTES\.SIGN_UP\}/, `${file} links to sign-up itself`);
}
// The whitepaper's closing block too: the waitlist while paused, its own words while open.
{
  const page = strip(read("app/whitepaper/page.tsx"));
  assert.match(page, /startAction\(open\)/);
  assert.doesNotMatch(page, /href=\{ROUTES\.SIGN_UP\}/);
}
assert.match(read("components/public/PublicHeaderActions.tsx"), /startAction\(signupsOpen\(\)\)/);
assert.match(read("components/public/FinalCta.tsx"), /finalCta\(open, FINAL_CTA\)/);
// Paused and signed out, the closing block holds the email field itself.
assert.match(
  read("components/public/FinalCta.tsx"),
  /const joinHere = !signedIn && !open;[\s\S]*joinHere \? \(\s*<HeroWaitlist closing \/>/,
);

// ── The landing's first screen (PRD 6.1.1, sheets v5-landing-paused-*) ──────
// A visitor while sign-ups are paused: the waitlist's email field, and the counts.
assert.deepEqual(landingHero({ signedIn: false, signupsAreOpen: false }), {
  action: "waitlist",
  counters: true,
});
// Open, or someone with an account: the composer and the counters, as before.
assert.deepEqual(landingHero({ signedIn: false, signupsAreOpen: true }), {
  action: "composer",
  counters: true,
});
assert.deepEqual(landingHero({ signedIn: true, signupsAreOpen: false }), {
  action: "composer",
  counters: true,
});
// One sentence for the pause, wherever the waitlist is offered.
assert.equal(finalCta(false, open).note, PAUSED_LINE);
const landing = read("app/page.tsx");
assert.match(landing, /landingHero\(\{ signedIn, signupsAreOpen: signupsOpen\(\) \}\)/);
assert.match(
  landing,
  /hero\.counters && proof\.length > 0/,
  "the counts stay on the first screen, with where they come from",
);
const heroForm = read("components/public/HeroWaitlist.tsx");
assert.match(heroForm, /\{PAUSED_LINE\}/);
// An email is collected, so the privacy line is under it, from its one source.
assert.match(heroForm, /WAITLIST_PRIVACY_LINE/);
assert.match(heroForm, /postJson\("\/api\/waitlist"/, "the same route as the waitlist page");
console.log("public-story: ok");
