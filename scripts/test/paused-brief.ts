// The two brief forms a stranger can fill in (/change, /take): while sign-up
// is paused they say so before anything is typed, and never promise a sign-in.
import assert from "node:assert/strict";
import { createElement, type ComponentType, type ContextType, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { TakeRepoBrief } from "@/components/public/TakeRepoBrief";
import { WebsiteChangeBrief } from "@/components/public/WebsiteChangeBrief";

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as NonNullable<ContextType<typeof AppRouterContext>>;
const html = (page: ReactElement) =>
  renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, page));

const PAUSED = /Building starts when sign-up reopens/;
const BRIEFS: ComponentType<{ signedIn: boolean; signupsPaused?: boolean }>[] = [
  TakeRepoBrief,
  WebsiteChangeBrief,
];
for (const Brief of BRIEFS) {
  const paused = html(createElement(Brief, { signedIn: false, signupsPaused: true }));
  assert.match(paused, PAUSED);
  assert.match(paused, /href="\/waitlist"/);
  assert.doesNotMatch(paused, /You sign in next/);

  assert.doesNotMatch(html(createElement(Brief, { signedIn: false })), PAUSED);
  assert.doesNotMatch(
    html(createElement(Brief, { signedIn: true, signupsPaused: true })),
    PAUSED,
    "a person with an account is not told about the pause",
  );
}
console.log("paused-brief: ok");
