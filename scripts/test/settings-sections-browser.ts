/**
 * Settings' seven sections in a real browser with the app's stylesheet
 * (redesign PRD section 4, item R15): You · Notifications · AI tools and
 * models · Projects and automation · Team and plan · Developer · Admin
 * (operator only). The twelve old sections are parts of these, and every
 * old address still opens its part.
 *
 * The panels themselves are stood in for by their names: this test is about
 * which panel sits where, not about what each one draws.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R15 npx tsx scripts/test/settings-sections-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { openStage, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const PANELS = [
  "ProfileSettings",
  "AccountSettings",
  "AppearanceSettings",
  "PrivacySettings",
  "LocationSettings",
  "VoiceSettings",
  "AiBudgetSettings",
  "AiQuotaSettings",
  "AiFleetSettings",
  "OwnModelSettings",
  "BuildEngineChoice",
  "ProviderOrderSettings",
  "AgentTokenSettings",
  "ProviderInventorySettings",
  "BeaconSettings",
  "BillingSettings",
  "ProjectsSettings",
  "TeamSettings",
  "NotificationSettings",
  "PhonePushCard",
  "TelegramSettings",
  "InstallHelpCard",
];
const stand = (name: string) =>
  `export const ${name} = () => <div data-panel="${name}">[${name}]</div>;`;

async function settings(operator: boolean) {
  return openStage({
    label: `settings-${operator ? "operator" : "member"}`,
    entry: `import{SettingsTabs}from'./src/components/settings/SettingsTabs';
            const user={id:'u1',name:'Fixture Owner',username:'fixture',image:'',email:'owner@fixture.invalid',hasPassword:true,plan:'free',cloudBuilder:true,operator:${operator}};
            window.stage={settings:()=><SettingsTabs user={user} billing={{}} userPrefs={{}} projects={[]} teamProjects={[]} projectLimit={3} invitations={[]} orangecatEnabled={false}/>};`,
    modules: Object.fromEntries(PANELS.map((name) => [`./${name}`, stand(name)])),
  });
}

const visiblePanels = (page: import("playwright").Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-panel]")]
      .filter((e) => e.getClientRects().length > 0)
      .map((e) => e.getAttribute("data-panel")),
  );

async function main() {
  const owner = await settings(true);
  if (!owner) return;
  try {
    // Desktop: the rail lists the seven; You is open.
    const page = await owner.page({ width: 1280, height: 900, theme: "dark" });
    await owner.mount(page, "settings");
    const rail = page.getByRole("navigation", { name: "Settings" });
    assert.deepEqual(await rail.getByRole("button").allInnerTexts(), [
      "You",
      "Notifications",
      "AI tools and models",
      "Projects and automation",
      "Team and plan",
      "Developer",
      "Admin",
    ]);
    assert.deepEqual(await visiblePanels(page), [
      "AppearanceSettings",
      "VoiceSettings",
      "LocationSettings",
      "PrivacySettings",
      "InstallHelpCard",
    ]);
    await page.getByRole("button", { name: "Edit name" }).click();
    assert.ok((await visiblePanels(page)).includes("ProfileSettings"), "Edit opens the name form");
    await page.getByRole("button", { name: "Change email and password" }).click();
    assert.ok((await visiblePanels(page)).includes("AccountSettings"), "Change opens sign-in");
    assert.deepEqual(await page.locator(".ui-settings-part-title").allInnerTexts(), [
      "Profile",
      "Sign-in",
      "Look",
      "Voice",
      "Location",
      "Your PIN and your data",
      "Put Loki on your home screen",
    ]);
    if (WALK_DIR)
      await page.screenshot({ path: path.join(WALK_DIR, "settings-you-1280-dark.png") });

    // Each section holds what the old sections held.
    const open = async (name: string) => {
      await rail.getByRole("button", { name, exact: true }).click();
      return visiblePanels(page);
    };
    assert.deepEqual(await open("AI tools and models"), [
      "AiBudgetSettings",
      "OwnModelSettings",
      "BuildEngineChoice",
      "ProviderInventorySettings",
      "ProviderOrderSettings",
    ]);
    assert.deepEqual(await open("Projects and automation"), ["ProjectsSettings", "BeaconSettings"]);
    assert.deepEqual(await open("Team and plan"), ["BillingSettings", "TeamSettings"]);
    assert.deepEqual(await open("Developer"), ["AgentTokenSettings"]);
    assert.deepEqual(await open("Admin"), ["AiFleetSettings", "AiQuotaSettings"]);
    // Admin keeps a row to the Business area (PRD 9.2).
    assert.equal(
      await page.getByRole("link", { name: /Open Business/ }).getAttribute("href"),
      "/admin",
    );
    assert.deepEqual(await open("Notifications"), [
      "InstallHelpCard",
      "PhonePushCard",
      "TelegramSettings",
      "NotificationSettings",
    ]);

    // Every address Settings ever had opens the section it is in now, with
    // its part on the page.
    for (const [hash, section, panel] of [
      ["account", "You", "AccountSettings"],
      ["privacy", "You", "PrivacySettings"],
      ["location", "You", "LocationSettings"],
      ["appearance", "You", "AppearanceSettings"],
      ["agent", "AI tools and models", "ProviderInventorySettings"],
      ["byok", "AI tools and models", "OwnModelSettings"],
      ["autopilot", "Projects and automation", "BeaconSettings"],
      ["billing", "Team and plan", "BillingSettings"],
      ["tokens", "Developer", "AgentTokenSettings"],
      ["notifications", "Notifications", "NotificationSettings"],
      ["ai", "AI tools and models", "AiBudgetSettings"],
    ] as const) {
      await page.evaluate((h) => {
        window.location.hash = h;
      }, hash);
      await page.waitForFunction(
        (want) =>
          document.querySelector("nav[aria-label=Settings] [aria-current=page]")?.textContent ===
          want,
        section,
      );
      assert.ok((await visiblePanels(page)).includes(panel), `#${hash} shows ${panel}`);
    }
    assert.deepEqual(stageErrors(page), []);
    await page.close();

    // Phone: the list of sections, each a row that opens it.
    const phone = await owner.page({ width: 390, height: 844, theme: "dark" });
    await owner.mount(phone, "settings");
    const list = phone.getByRole("list", { name: "Settings" });
    await list.waitFor();
    const rows = (await list.locator(".ui-listrow-title").allInnerTexts()).map((t) => t.trim());
    assert.equal(rows.length, 7);
    assert.equal(rows[0], "You");
    const cut = await phone.evaluate(() =>
      [...document.querySelectorAll(".ui-listrow-secondary-text")]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.textContent),
    );
    assert.deepEqual(cut, [], "no line of the list is cut off at 390");
    if (WALK_DIR)
      await phone.screenshot({ path: path.join(WALK_DIR, "settings-list-390-dark.png") });
    await list.getByText("Team and plan").click();
    assert.deepEqual(await visiblePanels(phone), ["BillingSettings", "TeamSettings"]);
    await phone.getByRole("button", { name: "Settings" }).click();
    await list.waitFor();
  } finally {
    await owner.close();
  }

  // Anyone but the operator: six sections, and the Admin address opens nothing of it.
  const member = await settings(false);
  if (!member) return;
  try {
    const page = await member.page({ width: 1280, height: 900, theme: "dark" });
    await member.mount(page, "settings");
    const rail = page.getByRole("navigation", { name: "Settings" });
    const names = await rail.getByRole("button").allInnerTexts();
    assert.equal(names.length, 6);
    assert.ok(!names.includes("Admin"));
    await page.evaluate(() => {
      window.location.hash = "admin";
    });
    await page.waitForTimeout(300);
    const shown = await visiblePanels(page);
    assert.ok(!shown.includes("AiFleetSettings") && !shown.includes("AiQuotaSettings"));
    assert.ok(shown.includes("AppearanceSettings"), "it shows You");
  } finally {
    await member.close();
  }
  console.log("settings-sections-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
