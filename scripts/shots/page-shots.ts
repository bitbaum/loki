/**
 * Photographs every page of the REAL app (built, started, seeded with the
 * showcase account) at 390 and 1920 px, and writes down what a picture cannot
 * show. This is how a page is proven before it is called done. It runs in CI
 * (.github/workflows/chrome-ledger.yml, the `ledger` label), never on the box
 * that serves production.
 *
 *   BASE=http://127.0.0.1:3000 OUT=shots AUTH_SECRET=… DATABASE_URL=… \
 *     npx tsx scripts/shots/page-shots.ts
 *
 * START_APP=3100         seeds the showcase account and starts the built app on
 *                        that port, with a secret of its own for this run.
 * ROUTES=inbox,projects  photographs only the named pages.
 * WIDTHS=390,1440        the widths, default 390 and 1920.
 * THEMES=dark,light      default dark, the owner's. Light pictures end in -light.
 * ENGINE=webkit          the browser: chromium (default), webkit or firefox.
 * A11Y=off               leaves out the accessibility scan (axe-core, WCAG 2 A
 *                        and AA), which runs on every page and lands in
 *                        report.json as `a11y` (redesign PRD R18.5).
 * VITALS=off             leaves out the speed of the main screens on a phone
 *                        profile (vitals.ts), written to vitals.md.
 *
 * For each page: <name>-<width>.png (first screen), <name>-<width>-full.png,
 * <name>-<width>.txt (the words on it) and a row in report.json with sideways
 * scrolling, small tap targets, raw values shown as content, requests that
 * CHANGE something just because the page was opened, and errors.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import postgres from "postgres";
import { chromium, firefox, webkit, type BrowserContextOptions, type Page } from "playwright";
import { createActionLinkToken } from "@/lib/actions/action-link";
import { createFeedbackClaimToken } from "@/lib/feedback/claim-token";
import { createFeedbackLinkToken } from "@/lib/feedback/decision-link";
import { privateZoneCookiePair } from "@/lib/private-zone-token";
import { measureVitals } from "./vitals";

const START_PORT = process.env.START_APP;
const BASE = (
  START_PORT ? `http://127.0.0.1:${START_PORT}` : (process.env.BASE ?? "http://127.0.0.1:3000")
).replace(/\/$/, "");
const OUT = process.env.OUT ?? "shots";
const THEMES = (process.env.THEMES || "dark")
  .split(",")
  .map((t): "light" | "dark" => (t.trim() === "light" ? "light" : "dark"));
const EMAIL = "owner@loki.local";
const PASSWORD = "showcase-owner";
const WIDTHS = (process.env.WIDTHS || "390,1920").split(",").map(Number);
const ENGINES = { chromium, firefox, webkit };
const ENGINE = (process.env.ENGINE || "chromium") as keyof typeof ENGINES;
const A11Y = process.env.A11Y !== "off";
const VITALS = process.env.VITALS !== "off";
const WORKERS = Number(process.env.SHOTS_PARALLEL ?? 4);

type As = "owner" | "unlocked" | "visitor";
type Shot = { name: string; route: string; as: As };

/** Values that belong in a log, never on a page. */
const RAW: [string, RegExp][] = [
  ["uuid", /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{20,}/g],
  ["hash", /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g],
  ["pid", /\bpid:?\s*\d+/g],
  ["session id", /\bloki~\S+/g],
  ["api path", /\/api\/\S+/g],
  ["env name", /\b[A-Z]{3,}_[A-Z_]{3,}\b/g],
  ["enum", /\b[a-z]+_[a-z_]+\b/g],
  ["iso time", /\d{4}-\d\d-\d\dT\S+/g],
  ["broken age", /\b[2-9]\dy\b/g],
  ["broken value", /\bundefined\b|\bNaN\b|\[object/g],
];

async function pages(): Promise<{ shots: Shot[]; ownerId: string }> {
  const sql = postgres(process.env.DATABASE_URL ?? "", { max: 1 });
  try {
    const [owner] = await sql`select id from users where email = ${EMAIL}`;
    if (!owner) throw new Error("The showcase account is missing: run pnpm run seed:showcase.");
    const ownerId = owner.id as string;
    const one = async (rows: PromiseLike<readonly Record<string, unknown>[]>) =>
      (await rows)[0]?.id as string | undefined;
    const project = await one(
      sql`select entity_project_id as id from user_projects where user_id = ${ownerId} and entity_project_id is not null order by (live_url is null), created_at limit 1`,
    );
    const person = await one(
      sql`select id from entities where user_id = ${ownerId} and type = 'person' limit 1`,
    );
    const goal = await one(sql`select id from goals where user_id = ${ownerId} limit 1`);
    const robot = await one(
      sql`select id from entities where user_id = ${ownerId} and type = 'robot' limit 1`,
    );
    const action = await one(
      sql`select id from actions where user_id = ${ownerId} and status = 'draft' limit 1`,
    );
    const report = await one(
      sql`select id from site_feedback where user_id = ${ownerId} and status = 'new' limit 1`,
    );
    const task = await one(
      sql`update human_tasks set share_token = 'shots-task', shared_at = now(), revoked_at = null where id = (select id from human_tasks where user_id = ${ownerId} limit 1) returning id`,
    );

    const share =
      project &&
      (await one(
        sql`insert into project_shares (project_id, user_id, token) values (${project}, ${ownerId}, 'shots-project') on conflict (token) do update set revoked_at = null returning id`,
      ));

    const owned: [string, string | undefined][] = [
      ["inbox", "/inbox"],
      ["inbox-sent", "/inbox/sent"],
      ["approvals", "/inbox/approvals"],
      ["feedback", "/inbox/reports"],
      ["feedback-studio", "/inbox/studio"],
      ["suggestions", "/inbox/suggestions"],
      ["loki", "/loki"],
      ["voice", "/voice"],
      ["prompts", "/prompts"],
      ["fill", "/fill"],
      ["projects", "/projects"],
      ["project", project && `/projects/${project}`],
      ["project-prd", project && `/projects/${project}#prd`],
      ["project-sessions", project && `/projects/${project}#sessions`],
      ["project-site", project && `/projects/${project}#site`],
      ["project-feedback", project && `/projects/${project}#feedback`],
      ["project-share", project && `/projects/${project}#share`],
      ["project-settings", project && `/projects/${project}#settings`],
      ["project-review", project && `/projects/${project}/review`],
      ["new-scratch", "/control/new-from-scratch"],
      ["new-github", "/control/import"],
      ["new-local", "/control/import-local"],
      ["terminal", "/terminal"],
      ["in-flight", "/activity/in-flight"],
      ["compute", "/compute"],
      ["robots", "/robots"],
      ["compute-ai", "/compute/ai"],
      ["compute-speed", "/compute/speed"],
      ["compute-desk", "/compute/desk"],
      ["ideas", "/inbox/ideas"],
      ["compute-health", "/compute/health"],
      ["models", "/models"],
      ["packages", "/packages"],
      ["package", "/packages/chatkit"],
      ["activity", "/activity"],
      ["settings", "/settings"],
      ["settings-you", "/settings#you"],
      ["settings-notifications", "/settings#notifications"],
      ["settings-ai", "/settings#ai"],
      ["settings-projects", "/settings#projects"],
      ["settings-team", "/settings#team"],
      ["settings-developer", "/settings#developer"],
      ["settings-admin", "/settings#admin"],
      ["admin", "/admin"],
      ["admin-deck", "/admin/presentations/investors"],
      ["new-site", "/sites/new"],
      ["unlock", "/unlock"],
      ["compute-more", "/compute/more"],
      ["compute-offer", "/compute/more?tab=offer"],
      ["admin-marketplace", "/admin/marketplace"],
      ["project-watch", project && `/projects/${project}/watch`],
      ["project-workbench", project && `/projects/${project}/workbench`],
      ["project-walkthrough", project && `/projects/${project}/walkthrough`],
      ["project-send-code", project && `/projects/${project}/send-code`],
      ["onboarding", "/onboarding"],
      ["setup", "/setup"],
      ["sign-out", "/sign-out"],
    ];
    const privateArea: [string, string | undefined][] = [
      ["private", "/private"],
      ["private-memory", "/memory"],
      ["private-people", "/people"],
      ["private-person", person && `/people/${person}`],
      ["private-crew", "/crew"],
      ["private-goals", "/goals"],
      ["private-goal", goal && `/goals/${goal}`],
      ["private-habits", "/habits"],
      ["private-events", "/events"],
      ["private-money", "/money"],
      ["robot", robot && `/robots/${robot}`],
    ];
    const open: [string, string | undefined][] = [
      ["landing", "/"],
      ["why", "/why"],
      ["pricing", "/pricing"],
      ["pricing-plan", "/pricing/pro"],
      ["docs", "/docs"],
      ["docs-quickstart", "/docs/quickstart"],
      ["docs-widget", "/docs/feedback-widget"],
      ["docs-compute", "/docs/compute"],
      ["thoughts", "/thoughts"],
      ["thought", "/thoughts/from-idea-to-first-commit-the-loki-bootstrap-loop"],
      ["download", "/download"],
      ["fleet", "/fleet"],
      ["fleet-project", "/fleet/loki"],
      ["how-it-works", "/how-it-works"],
      ["compare", "/compare"],
      ["no-screen", "/no-screen"],
      ["investors", "/investors"],
      ["roadmap", "/roadmap"],
      ["changelog", "/changelog"],
      ["releases", "/releases"],
      ["whitepaper", "/whitepaper"],
      ["support", "/support"],
      ["license", "/license"],
      ["privacy", "/privacy"],
      ["marketplace-rules", "/terms/marketplace"],
      ["terms", "/terms"],
      ["build", "/build"],
      ["change", "/change"],
      ["take", "/take"],
      ["profile", "/u/cato"],
      ["sign-in", "/sign-in"],
      ["sign-in-error", "/sign-in/error?error=OAuthCallbackError"],
      ["sign-up", "/sign-up"],
      ["signed-out", "/signed-out"],
      ["forgot-password", "/forgot-password"],
      ["reset-password", "/reset-password/shots"],
      ["verify-email", "/verify-email"],
      ["waitlist", "/waitlist"],
      ["waitlist-confirm", "/waitlist/confirm?token=shots"],
      ["waitlist-leave", "/waitlist/leave?token=shots"],
      ["fund", "/fund"],
      ["verify-email-token", "/verify-email/shots"],
      ["invite-email", "/invite/confirm-email"],
      ["orangecat-build", "/integrations/orangecat/build"],
      ["checkout", "/checkout/personal"],
      ["invite", "/invite"],
      ["invite-token", "/invite/shots"],
      ["invite-project", "/invite/project/shots"],
      [
        "link-action",
        action &&
          `/a/${createActionLinkToken({ actionId: action, userId: ownerId, verb: "approve" })}`,
      ],
      [
        "link-report",
        report &&
          `/f/${createFeedbackLinkToken({ feedbackId: report, userId: ownerId, verb: "approve" })}`,
      ],
      ["claim-feedback", report && `/claim-feedback?token=${createFeedbackClaimToken(report)}`],
      ["share-project", share && "/share/project/shots-project"],
      ["share-task", task && "/share/task/shots-task"],
      ["studio-partner", "/studio/partner"],
      ["studio-connect", "/studio/connect"],
      ["not-found", "/this-page-does-not-exist"],
    ];
    const as = (who: As, rows: [string, string | undefined][]): Shot[] =>
      rows.flatMap(([name, route]) => {
        if (!route) console.log(`left out: ${name} (the seed has nothing to open)`);
        return route ? [{ name, route, as: who }] : [];
      });
    return {
      ownerId,
      shots: [...as("owner", owned), ...as("unlocked", privateArea), ...as("visitor", open)],
    };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

type AxeResult = {
  violations: { id: string; impact: string | null; help: string; nodes: { target: unknown[] }[] }[];
};

let axeSource: string | null = null;

/** What axe finds on the page as it is drawn: the serious ones, with one place
 *  each. Read as text into the page, so the page's own rules about scripts
 *  (CSP) do not stop it. */
async function scan(page: Page): Promise<string[]> {
  axeSource ??= fs.readFileSync(
    createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
    "utf8",
  );
  await page.evaluate(axeSource);
  const found = (await page.evaluate(
    `axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"], resultTypes: ["violations"] })`,
  )) as AxeResult;
  return found.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} ×${v.nodes.length}: ${v.help} (${v.nodes[0]?.target.join(" ") ?? ""})`);
}

type Row = {
  name: string;
  route: string;
  width: number;
  theme: "light" | "dark";
  landedOn?: string;
  sideways?: number;
  /** Words cut off at the right edge, with where they end. */
  cutOff?: string[];
  scrollers?: string[];
  smallTargets?: string[];
  raw?: string[];
  /** Serious and critical accessibility findings (axe-core). */
  a11y?: string[];
  changesOnOpen?: string[];
  errors?: string[];
  failed?: string;
};

/** The built app, on a port and with a secret of its own. The script mints the
 *  link pages' tokens and the private area's cookie with that same secret,
 *  through the app's own functions. */
async function startApp(port: string): Promise<ChildProcess> {
  process.env.AUTH_SECRET = randomBytes(32).toString("hex");
  execFileSync("pnpm", ["run", "seed:showcase"], { stdio: "inherit" });
  // The showcase account runs this instance, so the owner's own pages (Business)
  // open instead of answering "not found".
  process.env.LOKI_OPERATOR_USER_ID = (await pages()).ownerId;
  const log = fs.openSync(path.join(OUT, "app.log"), "w");
  const app = spawn("pnpm", ["start", "-p", port], {
    env: { ...process.env, AUTH_URL: BASE, NEXTAUTH_URL: BASE, AUTH_TRUST_HOST: "true" },
    stdio: ["ignore", log, log],
    detached: true,
  });
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`${BASE}/api/health`).then(
        // Any answer means it is up: health is 503 here, where no runner and
        // no mail key exist, and the pages do not need either.
        () => true,
        () => false,
      )
    )
      return app;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`The app did not start on port ${port}; see app.log.`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const app = START_PORT ? await startApp(START_PORT) : null;
  try {
    await photograph();
  } finally {
    if (app?.pid) process.kill(-app.pid);
  }
}

async function photograph() {
  const { shots: all, ownerId } = await pages();
  const only = process.env.ROUTES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const shots = only?.length ? all.filter((s) => only.includes(s.name)) : all;
  fs.writeFileSync(path.join(OUT, "order.json"), JSON.stringify(shots.map((s) => s.name)));
  const browser = await ENGINES[ENGINE].launch();

  const login = await browser.newContext();
  const { csrfToken } = await (await login.request.get(`${BASE}/api/auth/csrf`)).json();
  await login.request.post(`${BASE}/api/auth/callback/email-password`, {
    form: {
      csrfToken,
      email: EMAIL,
      password: PASSWORD,
      callbackUrl: `${BASE}/inbox`,
      json: "true",
    },
    maxRedirects: 0,
  });
  const owner = await login.storageState();
  if (!owner.cookies.some((c) => c.name.includes("session-token"))) {
    throw new Error("Sign-in as the showcase account failed.");
  }
  const [pinName, ...pinValue] = privateZoneCookiePair(ownerId).split("=");
  await login.addCookies([{ name: pinName, value: pinValue.join("="), url: BASE }]);
  const unlocked = await login.storageState();
  await login.close();
  const state: Record<As, BrowserContextOptions["storageState"]> = {
    owner,
    unlocked,
    visitor: undefined,
  };

  const jobs = shots.flatMap((shot) =>
    WIDTHS.flatMap((width) => THEMES.map((theme) => ({ shot, width, theme }))),
  );
  const report: Row[] = [];

  const work = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { shot, width, theme } = job;
      // The phone's layout ends at 1024px (--breakpoint-md); a tablet is touched too.
      const phone = width < 768;
      const touch = width < 1024;
      const file = path.join(OUT, `${shot.name}-${width}${theme === "light" ? "-light" : ""}`);
      const row: Row = { name: shot.name, theme, route: shot.route.split("?token=")[0], width };
      const context = await browser.newContext({
        storageState: state[shot.as],
        viewport: { width, height: phone ? 844 : 1080 },
        // Firefox has no phone mode; it gets the width and the touch.
        ...(ENGINE === "firefox" ? {} : { isMobile: phone }),
        hasTouch: touch,
        colorScheme: theme,
        locale: "en-CH",
        timezoneId: "Europe/Zurich",
      });
      await context.addInitScript((t) => {
        try {
          localStorage.setItem("loki-theme", t);
        } catch {}
      }, theme);
      const page = await context.newPage();
      const changes = new Set<string>();
      const errors = new Set<string>();
      page.on("request", (r) => {
        if (["GET", "HEAD", "OPTIONS"].includes(r.method()) || !r.url().startsWith(BASE)) return;
        changes.add(`${r.method()} ${r.url().slice(BASE.length)}`);
      });
      page.on("pageerror", (e) => errors.add(String(e).slice(0, 200)));
      page.on("response", (r) => {
        if (r.status() >= 400)
          errors.add(`${r.status()} ${r.url().replace(BASE, "").slice(0, 120)}`);
      });
      try {
        await page.goto(BASE + shot.route, { waitUntil: "domcontentloaded", timeout: 45_000 });
        // Live pages hold a stream open, so "network idle" may never come.
        await page.waitForLoadState("networkidle", { timeout: 6_000 }).catch(() => undefined);
        await page.waitForTimeout(600);
        const seen = await page.evaluate(() => {
          const scrollers: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("body *")) {
            const o = getComputedStyle(el).overflowX;
            if (
              (o === "auto" || o === "scroll") &&
              el.clientWidth > 0 &&
              el.scrollWidth > el.clientWidth + 1
            ) {
              scrollers.push(
                `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} ${el.scrollWidth}>${el.clientWidth}`,
              );
            }
          }
          // Text past the right edge that nothing scrolls to. `sideways` misses it:
          // the page's own box clips it, so the document is never wider.
          const cutOff: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("main *, body > div *")) {
            const own = [...el.childNodes].some(
              (n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "",
            );
            const r = el.getBoundingClientRect();
            if (!own || r.width === 0 || r.height === 0 || r.right <= innerWidth + 1) continue;
            if (r.left >= innerWidth || el.closest("[aria-hidden=true]")) continue;
            let scrolls = false;
            for (let up = el.parentElement; up && !scrolls; up = up.parentElement) {
              const o = getComputedStyle(up).overflowX;
              scrolls = (o === "auto" || o === "scroll") && up.scrollWidth > up.clientWidth + 1;
            }
            if (!scrolls) cutOff.push(`${el.innerText.trim().slice(0, 40)} ${Math.round(r.right)}`);
          }
          const small: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>(
            "a,button,select,[role=button]",
          )) {
            const r = el.getBoundingClientRect();
            const inline = el.tagName === "A" && getComputedStyle(el).display === "inline";
            if (r.width > 0 && r.height > 0 && r.height < 44 && !inline) {
              small.push(
                `${(el.innerText || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`,
              );
            }
          }
          return {
            cutOff: [...new Set(cutOff)].slice(0, 8),
            sideways: document.documentElement.scrollWidth - innerWidth,
            scrollers: scrollers.slice(0, 8),
            small: [...new Set(small)].slice(0, 25),
            text: document.body.innerText,
            at: location.pathname + location.search + location.hash,
          };
        });
        row.landedOn = seen.at.split("?token=")[0];
        row.sideways = seen.sideways;
        row.cutOff = seen.cutOff;
        row.scrollers = seen.scrollers;
        if (touch) row.smallTargets = seen.small;
        row.raw = RAW.flatMap(([kind, re]) =>
          [...new Set(seen.text.match(re) ?? [])].slice(0, 5).map((v) => `${kind}: ${v}`),
        );
        fs.writeFileSync(`${file}.txt`, seen.text);
        await page.screenshot({ path: `${file}.png` });
        await page.screenshot({ path: `${file}-full.png`, fullPage: true }).catch(() => undefined);
        if (A11Y)
          row.a11y = await scan(page).catch((e) => [`not scanned: ${String(e).slice(0, 120)}`]);
      } catch (e) {
        row.failed = String(e).slice(0, 200);
      }
      row.changesOnOpen = [...changes];
      row.errors = [...errors].slice(0, 8);
      report.push(row);
      await context.close();
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, work));
  // Only Chromium can slow itself to a phone, and only a full run is measured.
  if (VITALS && ENGINE === "chromium" && !only?.length)
    await measureVitals({ browser, base: BASE, out: OUT, owner });
  await browser.close();

  report.sort((a, b) => a.name.localeCompare(b.name) || a.width - b.width);
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 1));
  for (const r of report) {
    const notes = [
      r.failed && `FAILED ${r.failed}`,
      r.sideways && r.sideways > 1 && `sideways by ${r.sideways}px`,
      r.cutOff?.length && `cut off at the right: ${r.cutOff.join(" | ")}`,
      r.scrollers?.length && `scrolls sideways: ${r.scrollers.join(" | ")}`,
      r.a11y?.length && `accessibility: ${r.a11y.join(" | ")}`,
      r.raw?.length && `raw: ${r.raw.join(" · ")}`,
      r.changesOnOpen?.length && `changes on open: ${r.changesOnOpen.join(", ")}`,
      r.errors?.length && `errors: ${r.errors.join(", ")}`,
    ].filter(Boolean);
    console.log(
      `${r.name} ${r.width} ${r.theme} → ${r.landedOn ?? "?"}${notes.length ? `\n    ${notes.join("\n    ")}` : ""}`,
    );
  }
  const failed = report.filter((r) => r.failed);
  if (failed.length > 0) {
    throw new Error(`${failed.length} pages could not be photographed.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
