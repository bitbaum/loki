/**
 * The one prompt for a session that ended, in a real browser with the app's
 * stylesheet (redesign PRD 6.1.1 "Found live" item 4; item R17.2).
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R17.2 npx tsx scripts/test/session-expired-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import {
  isAppApiRequest,
  signInAgainHref,
  worthAskingTheSession,
} from "../../src/lib/session-expired";
import { openStage, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const origin = "https://loki.example";

// Which answers make the app ask about the session.
assert.equal(worthAskingTheSession(401, "/api/v1/inbox", origin), true);
assert.equal(worthAskingTheSession(401, "https://loki.example/api/control/dispatch", origin), true);
assert.equal(
  worthAskingTheSession(403, "/api/v1/inbox", origin),
  false,
  "refused is not signed out",
);
assert.equal(worthAskingTheSession(500, "/api/v1/inbox", origin), false);
// Not the sign-in machinery itself, another site, or a page.
assert.equal(isAppApiRequest("/api/auth/session", origin), false);
assert.equal(isAppApiRequest("https://other.example/api/x", origin), false);
assert.equal(isAppApiRequest("/projects", origin), false);
assert.equal(isAppApiRequest("::::", "not a url"), false);
// Signing in again comes back to the screen the person is on.
assert.equal(
  signInAgainHref("/sign-in", { pathname: "/terminal", search: "?tab=loki~1" }),
  "/sign-in?callbackUrl=%2Fterminal%3Ftab%3Dloki~1",
);

async function main() {
  // `window.signedIn` is what the staged session answers; the page flips it.
  const stage = await openStage({
    label: "session-expired",
    entry: `import{SessionExpiredPrompt}from'./src/components/shell/SessionExpiredPrompt';
            window.signedIn=false;
            window.stage={screen:()=><><textarea aria-label="Draft" defaultValue=""/><SessionExpiredPrompt/></>};`,
    routes: {
      "/api/v1/inbox": { status: 401, body: { error: "Unauthorized" } },
      "/api/v1/brief": { status: 401, body: { error: "Unauthorized" } },
      "/api/private/notes": { status: 401, body: { error: "locked" } },
      "/api/v1/status": { status: { machines: [] } },
    },
    modules: {
      "next-auth/react": `
        export const getSession = async () => (window.signedIn ? { user: { name: "Fixture Owner" } } : null);
        export const useSession = () => ({ data: null, status: "unauthenticated" });
        export const signIn = () => Promise.resolve();
        export const signOut = () => Promise.resolve();
        export const SessionProvider = ({ children }) => children;`,
    },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" as const },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" as const },
    ]) {
      const page = await stage.page(view);
      await stage.mount(page, "screen");
      const draft = page.getByRole("textbox", { name: "Draft" });
      await draft.fill("Make the menu bigger on the phone");

      // A request that works says nothing.
      await page.evaluate(() => fetch("/api/v1/status"));
      await page.waitForTimeout(200);
      assert.equal(await page.getByRole("dialog").count(), 0);

      // A 401 while the person IS signed in (an endpoint behind a PIN): nothing.
      await page.evaluate(() => {
        (window as unknown as { signedIn: boolean }).signedIn = true;
        return fetch("/api/private/notes");
      });
      await page.waitForTimeout(300);
      assert.equal(
        await page.getByRole("dialog").count(),
        0,
        "a 401 with a live session is not expiry",
      );

      // The session ended: any request of the app brings the one prompt.
      await page.evaluate(() => {
        (window as unknown as { signedIn: boolean }).signedIn = false;
        return Promise.all([fetch("/api/v1/inbox"), fetch("/api/v1/brief")]);
      });
      const dialog = page.getByRole("dialog", { name: "You were signed out" });
      await dialog.waitFor();
      assert.equal(await page.getByRole("dialog").count(), 1, "two failed requests, one prompt");
      const text = (await dialog.innerText()).replace(/\s+/g, " ");
      assert.match(text, /this screen and anything you typed stay as they are/);
      assert.doesNotMatch(text, /401|Unauthorized|HTTP/);
      const link = dialog.getByRole("link", { name: /Sign in again/ });
      assert.equal(await link.getAttribute("target"), "_blank", "it opens beside the page");
      assert.match((await link.getAttribute("href"))!, /^\/sign-in\?callbackUrl=%2F/);
      const box = await link.boundingBox();
      assert.ok(box && box.height >= 44);
      // What was typed is still there.
      assert.equal(await draft.inputValue(), "Make the menu bigger on the phone");
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `session-expired-${view.name}.png`) });

      // Signed in beside the page, then back on this tab: the prompt goes and says so.
      await page.evaluate(() => {
        (window as unknown as { signedIn: boolean }).signedIn = true;
        window.dispatchEvent(new Event("focus"));
      });
      await page.getByText("You are signed in again.").waitFor();
      assert.equal(await page.getByRole("dialog").count(), 0);
      assert.equal(await draft.inputValue(), "Make the menu bigger on the phone");
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("session-expired-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
