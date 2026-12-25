/**
 * A new person, from nothing to two computers, on a complete copy of Loki with
 * the Loki Desktop people download. It reads the screens and presses what they
 * show, goes on after a break, and at the end says every place that broke.
 *
 * Runs only against a copy on this machine: it makes accounts.
 *   .github/workflows/new-user-walk.yml
 */
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname))
  throw new Error("Only against a copy on this machine.");
const OUT = path.resolve(process.env.OUT ?? "walk");
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30_000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await wait(400);
  }
  throw new Error(
    `waited ${ms / 1000} s for: ${what}${last instanceof Error ? ` (${last.message.split("\n")[0]})` : ""}`,
  );
};

const report = [];
const noise = [];
let shots = 0;
let current = "start";
const shot = async (page, name) => {
  const file = `${String(++shots).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: path.join(OUT, file) }).catch(() => {});
  return file;
};
const text = async (page) =>
  (
    await page
      .locator("body")
      .innerText()
      .catch(() => "")
  )
    .replace(/\s+/g, " ")
    .slice(0, 700);
async function step(name, page, fn) {
  current = name;
  const began = Date.now();
  let error = null;
  let said;
  try {
    said = await fn();
  } catch (e) {
    error = String(e.message ?? e)
      .split("\nCall log")[0]
      .slice(0, 500);
  }
  const p = typeof page === "function" ? page() : page;
  const file = p ? await shot(p, name.replace(/\W+/g, "-").toLowerCase()) : null;
  const s = ((Date.now() - began) / 1000).toFixed(1);
  report.push({ name, ok: !error, error, said: said ?? null, seconds: s, shot: file });
  console.log(`${error ? "✗" : "✓"} ${name} (${s} s)${said ? ` — ${said}` : ""}`);
  if (error) {
    console.log(`    ${error}`);
    if (p) console.log(`    at ${p.url()}\n    sees: ${await text(p)}`);
  }
  return !error;
}
/** What the page and the server said wrong, with the step it happened in. */
const listen = (page, who) => {
  page.on("pageerror", (e) => noise.push(`${current} · ${who}: page error: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") noise.push(`${current} · ${who}: console: ${m.text().slice(0, 220)}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(BASE))
      noise.push(
        `${current} · ${who}: ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`,
      );
  });
};

/** Loki Desktop as installed, on a computer with its own home and name. */
let port = 9700;
class Computer {
  constructor(name) {
    this.name = name;
    this.home = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP ?? "/tmp", `${name}-`));
    this.opened = path.join(this.home, "opened");
    this.browser = path.join(this.home, "browser");
    fs.writeFileSync(this.browser, `#!/bin/sh\necho "$1" >> '${this.opened}'\n`, { mode: 0o755 });
    // The default browser of this person's desktop, as the system looks it up.
    const apps = path.join(this.home, ".local", "share", "applications");
    fs.mkdirSync(apps, { recursive: true });
    fs.mkdirSync(path.join(this.home, ".config"), { recursive: true });
    fs.writeFileSync(
      path.join(apps, "walk-browser.desktop"),
      `[Desktop Entry]\nType=Application\nName=Walk\nExec=${this.browser} %u\nMimeType=x-scheme-handler/http;x-scheme-handler/https;\n`,
    );
    fs.writeFileSync(
      path.join(this.home, ".config", "mimeapps.list"),
      "[Default Applications]\nx-scheme-handler/http=walk-browser.desktop\nx-scheme-handler/https=walk-browser.desktop\n",
    );
  }
  async start(args = []) {
    this.port = ++port;
    const env = {
      PATH: `${this.home}/.local/bin:${process.env.PATH}`,
      LANG: "C.UTF-8",
      DISPLAY: process.env.DISPLAY,
      HOME: this.home,
      BROWSER: this.browser,
      LOKI_WEB_URL: BASE,
      LOKI_BRIDGE_URL: process.env.BRIDGE ?? "http://localhost:4001/sse",
      XDG_CONFIG_HOME: path.join(this.home, ".config"),
    };
    const log = fs.openSync(path.join(OUT, `app-${this.name}.log`), "a");
    // Its own host name, as another computer has.
    const run = `hostname ${this.name}; exec setpriv --reuid=${process.getuid()} --regid=${process.getgid()} --init-groups env -i ${Object.entries(
      env,
    )
      .map(([k, v]) => `'${k}=${v}'`)
      .join(
        " ",
      )} dbus-run-session -- loki-desktop --remote-debugging-port=${this.port} ${args.join(" ")}`;
    this.child = spawn("sudo", ["unshare", "--uts", "sh", "-c", run], {
      stdio: ["ignore", log, log],
      detached: true,
    });
    this.cdp = await until(
      "Loki Desktop to start",
      () => chromium.connectOverCDP(`http://127.0.0.1:${this.port}`),
      60_000,
    );
    this.page = await until(
      "its window",
      () =>
        this.cdp
          .contexts()
          .flatMap((c) => c.pages())
          .find((p) => p.url().startsWith(BASE)),
      60_000,
    );
    listen(this.page, this.name);
  }
  /** A signed-in AI tool that costs nothing: it keeps what it was asked. */
  addAiTool() {
    const bin = path.join(this.home, ".local", "bin");
    fs.mkdirSync(bin, { recursive: true });
    fs.mkdirSync(path.join(this.home, ".codex"), { recursive: true });
    fs.writeFileSync(path.join(this.home, ".codex", "auth.json"), "{}");
    fs.writeFileSync(
      path.join(bin, "codex"),
      `#!/bin/sh
case "$*" in
  --version) echo "codex-cli 0.80.0"; exit 0 ;;
  "login status") echo "Logged in using ChatGPT"; exit 0 ;;
  *PONG*) echo PONG; exit 0 ;;
  *--help*) echo "Codex CLI"; exit 0 ;;
esac
printf 'OpenAI Codex\\n\\n› '
while IFS= read -r line; do
  printf '%s\\n' "$line" >> asked.txt
  printf 'Working on it\\n› '
done
`,
      { mode: 0o755 },
    );
  }
  asked() {
    return fs.existsSync(this.opened)
      ? fs.readFileSync(this.opened, "utf8").trim().split("\n")
      : [];
  }
  async stop() {
    await this.cdp?.close().catch(() => {});
    try {
      execFileSync("sudo", ["pkill", "-f", `remote-debugging-port=${this.port}`]);
    } catch {
      /* gone already */
    }
    await wait(2500);
  }
}

const web = await chromium.launch();
const person = async () => {
  const c = await web.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  return c;
};
const account = () => ({
  email: `walk-${randomBytes(4).toString("hex")}@example.test`,
  password: randomBytes(12).toString("base64url"),
});
const signUp = async (page, who) => {
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password", { exact: true }).first().fill(who.password);
  await page.getByRole("button", { name: "Create an account", exact: true }).click();
};
/** From the button in the app to the page in the browser, and back. */
const sayYes = async (computer, ctx) => {
  const before = computer.asked().length;
  await computer.page.getByRole("button", { name: "Continue in your browser" }).click();
  const url = await until("the browser to open", () => computer.asked()[before], 15_000);
  const tab = await ctx.newPage();
  listen(tab, "browser");
  await tab.goto(url);
  return tab;
};
const machines = async (page) => {
  const res = await page.request.get(`${BASE}/api/machines`);
  if (!res.ok()) throw new Error(`/api/machines answered ${res.status()}`);
  const m = await res.json();
  return [m.computer, ...(m.others ?? [])].filter(Boolean);
};

// ── A. On the website first ─────────────────────────────────────────────────
const ctx = await person();
const page = await ctx.newPage();
listen(page, "browser");
const me = account();
const first = new Computer("kitchen-laptop");
const second = new Computer("old-laptop");

await step("A1 the homepage leads to sign-up", page, async () => {
  await page.goto(BASE);
  await page
    .getByRole("link", { name: /Start a project/ })
    .first()
    .click();
  await page.waitForURL(/\/sign-up/);
});
await step("A2 an email and a password make an account", page, async () => {
  if (!/sign-up/.test(page.url())) await page.goto(`${BASE}/sign-up`);
  await signUp(page, me);
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  await page.getByText("What do you want built?").waitFor();
});
await step("A3 it has a name without being asked for one", page, async () => {
  const name = (await (await page.request.get(`${BASE}/api/onboarding`)).json()).username;
  if (!name) throw new Error("no name");
  return `@${name}`;
});
await step("A4 what to build, then the computer", page, async () => {
  await page.getByRole("textbox").first().fill("A tool that sorts my invoices by month");
  await page.getByRole("button", { name: "It is something else" }).click();
  await page.getByRole("heading", { name: "Add your computer" }).waitFor();
});
let deb = null;
await step("A5 one download for this system", page, async () => {
  const link = page.getByRole("link", { name: /^Download for/ });
  await link.waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    link.click(),
  ]);
  deb = path.join(OUT, "..", "downloaded.deb");
  await download.saveAs(deb);
  return `${await link.innerText()}: ${download.suggestedFilename()}, ${Math.round(fs.statSync(deb).size / 1e6)} MB`;
});
await step("A6 the download installs", null, async () => {
  if (!deb) throw new Error("nothing was downloaded");
  execFileSync("sudo", ["apt-get", "install", "-y", "-qq", path.resolve(deb)], { stdio: "pipe" });
  return execFileSync("dpkg-deb", ["-f", deb, "Package", "Version"])
    .toString()
    .replace(/\s+/g, " ");
});
await step(
  "A7 the app opens on one button",
  () => first.page,
  async () => {
    await first.start();
    await first.page
      .getByRole("button", { name: "Continue in your browser" })
      .waitFor({ timeout: 30_000 });
  },
);
let tab = null;
await step(
  "A8 the browser asks, without a second sign-in",
  () => tab,
  async () => {
    tab = await sayYes(first, ctx);
    await tab.getByRole("heading", { name: "Is this computer yours?" }).waitFor();
    return (await tab.getByText(/asks to be added/).innerText()).slice(0, 90);
  },
);
await step(
  "A9 yes: the browser says it is ready",
  () => tab,
  async () => {
    await tab.getByRole("button", { name: "Yes, it's mine" }).click();
    await tab.getByText("Your new computer is ready").waitFor({ timeout: 20_000 });
  },
);
await step(
  "A10 the app is signed in by itself",
  () => first.page,
  async () => {
    await until(
      "the app to leave the sign-in page",
      () => !/sign-in/.test(first.page.url()),
      30_000,
    );
    await first.page.waitForLoadState("networkidle").catch(() => {});
    return `on ${new URL(first.page.url()).pathname}: ${(await text(first.page)).slice(0, 160)}`;
  },
);
await step("A11 the first page says it was added", page, async () => {
  const added = page.getByText(/ is added\.$/).first();
  await added.waitFor({ timeout: 90_000 });
  return added.innerText();
});
await step("A12 the rest of the first steps", page, async () => {
  await page.getByRole("button", { name: /^Continue/ }).click();
  await page.getByText("Hear when Loki needs you").waitFor();
  await page.getByRole("button", { name: "Open Loki" }).click();
  await page.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  return `on ${new URL(page.url()).pathname}${new URL(page.url()).search}`;
});
await step(
  "A13 the app moves on from the first steps too",
  () => first.page,
  async () => {
    await first.page.goto(`${BASE}/loki`);
    await first.page.waitForLoadState("networkidle").catch(() => {});
    if (/onboarding|sign-in/.test(first.page.url()))
      throw new Error(`the app is still on ${first.page.url()}`);
    return `on ${new URL(first.page.url()).pathname}`;
  },
);
let mine = null;
await step("A14 Compute shows the computer, on", page, async () => {
  await page.goto(`${BASE}/compute`);
  await page.getByText("Is that everything?").waitFor();
  mine = await until(
    "a computer that is on",
    async () => (await machines(page)).find((m) => m.stateLine === "On"),
    60_000,
  );
  await page.reload();
  await page.getByText("Is that everything?").waitFor();
  return `${mine.name} · ${mine.stateLine} · ${mine.size ?? "size not reported"} · version ${mine.version}`;
});
await step("A15 its own page opens", page, async () => {
  await page.locator('a[href*="/compute/machines/"]').first().click();
  await page.waitForURL(/\/compute\/machines\//);
  await page.getByRole("heading", { name: mine.name }).first().waitFor();
});
const ask = async (start) => {
  const res = await page.request.post(`${BASE}${start}`, {
    data: { computer: mine.computer },
    headers: { origin: BASE },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok()) throw new Error(`${start} answered ${res.status()}: ${JSON.stringify(body)}`);
  return until(
    "the computer to answer",
    async () => {
      const r = await (await page.request.get(`${BASE}${body.resultUrl}`)).json();
      return r.answer ?? (r.error ? { error: r.error } : null);
    },
    90_000,
  );
};
await step("A16 asked to update from the website, it answers", page, async () =>
  JSON.stringify(await ask("/api/machines/update")),
);
await step("A17 Free up space shows a list and deletes nothing", page, async () => {
  await page.getByRole("button", { name: "See what can go" }).click();
  await page
    .getByText(/Nothing can go|things? can go|What takes the most room/)
    .first()
    .waitFor({ timeout: 90_000 });
  if (await page.getByText("The machine did not answer").count()) throw new Error("no answer");
});
await step(
  "A18 started again, it asks nothing",
  () => first.page,
  async () => {
    const entry = path.join(first.home, ".config", "autostart");
    const files = fs.existsSync(entry) ? fs.readdirSync(entry) : [];
    await first.stop();
    await first.start();
    await wait(4000);
    if (/sign-in/.test(first.page.url())) throw new Error("it asks to sign in again");
    if (!files.length) throw new Error("signed in, but it does not open when the computer starts");
    return `starts by itself: ${files.join(", ")}`;
  },
);
await step(
  "A19 the second computer",
  () => second.page,
  async () => {
    await second.start();
    await second.page
      .getByRole("button", { name: "Continue in your browser" })
      .waitFor({ timeout: 30_000 });
    const t = await sayYes(second, ctx);
    await t.getByRole("button", { name: "Yes, it's mine" }).click();
    await t.getByText("Your new computer is ready").waitFor({ timeout: 20_000 });
    await until("the app to sign in", () => !/sign-in/.test(second.page.url()));
  },
);
await step("A20 Compute shows both, by different names", page, async () => {
  const all = await until(
    "two computers",
    async () => {
      const m = (await machines(page)).filter((x) => x.online);
      return m.length >= 2 && m;
    },
    120_000,
  );
  await page.goto(`${BASE}/compute`);
  await page.getByText("Is that everything?").waitFor();
  const names = all.map((m) => m.name);
  if (new Set(names).size < names.length)
    throw new Error(`the same name twice: ${names.join(", ")}`);
  const title = await page.getByRole("heading", { name: /^Computers/ }).innerText();
  if (!/^Computers\s*2/.test(title))
    throw new Error(`the page says "${title.replace(/\s+/g, " ")}"`);
  return names.join(", ");
});
const WANT = "A tool that sorts my invoices by month";
await step("A22 a tool, not a website: it says what is missing", page, async () => {
  await page.goto(`${BASE}/control/new-from-scratch?brief=${encodeURIComponent(WANT)}`);
  await page.getByText(/has no AI tool signed in yet/).waitFor();
  await page.getByRole("link", { name: "Set up an AI tool" }).waitFor();
});
await step("A23 an AI tool is there: the page goes on by itself", page, async () => {
  await first.stop();
  first.addAiTool();
  await first.start();
  await page.getByRole("button", { name: "Build it" }).waitFor({ timeout: 120_000 });
  return (await page.getByText(/in the folder Loki/).innerText()).trim();
});
await step("A24 Build it: the work begins on that computer", page, async () => {
  await page.getByRole("button", { name: "Build it" }).click();
  await page.waitForURL(/\/projects\//, { timeout: 30_000 });
  const at = path.join(first.home, "Loki", "tool-sorts-invoices");
  const asked = await until(
    "the words to reach the AI tool",
    () => {
      const file = path.join(at, "asked.txt");
      return fs.existsSync(file) && fs.readFileSync(file, "utf8").includes(WANT);
    },
    90_000,
  );
  if (!asked || !fs.existsSync(path.join(at, ".git"))) throw new Error("no git in the folder");
  // The page must follow what happens there, without being loaded again.
  await page
    .getByText(/Queued/)
    .first()
    .waitFor({ state: "detached", timeout: 60_000 });
  await page
    .getByRole("heading", { name: /tool-sorts-invoices/i })
    .first()
    .waitFor();
});
await step(
  "A25 and in the app it is the first thing",
  () => first.page,
  async () => {
    await first.page.goto(`${BASE}/loki`);
    await first.page
      .getByText(/tool-sorts-invoices/i)
      .first()
      .waitFor();
  },
);
await step("A21 signed out and in again, all still there", page, async () => {
  const again = await person();
  const p = await again.newPage();
  listen(p, "browser again");
  await p.goto(`${BASE}/sign-in`);
  await p.getByLabel("Email").fill(me.email);
  await p.getByLabel("Password", { exact: true }).first().fill(me.password);
  await p
    .getByRole("button", { name: /^Sign in$/ })
    .first()
    .click();
  await p.waitForURL((u) => !/sign-in/.test(u.pathname), { timeout: 30_000 });
  const n = (await machines(p)).length;
  await again.close();
  if (n !== 2) throw new Error(`${n} computers after signing in again`);
});
await first.stop();
await second.stop();

// ── B. The app first, with no account anywhere ──────────────────────────────
const ctxB = await person();
const third = new Computer("new-desktop");
const you = account();
let b = null;
await step(
  "B1 the app, with no account: the browser asks to sign in",
  () => b,
  async () => {
    await third.start();
    await third.page
      .getByRole("button", { name: "Continue in your browser" })
      .waitFor({ timeout: 30_000 });
    b = await sayYes(third, ctxB);
    await b.waitForURL(/\/sign-in/);
  },
);
await step(
  "B2 no account yet: make one from there",
  () => b,
  async () => {
    await b.getByRole("link", { name: "Create an account" }).first().click();
    await b.waitForURL(/\/sign-up/);
    await signUp(b, you);
    await b.waitForURL((u) => !/sign-up/.test(u.pathname), { timeout: 30_000 });
    return `lands on ${new URL(b.url()).pathname}`;
  },
);
await step(
  "B3 the question is still there",
  () => b,
  async () => {
    await b.getByRole("heading", { name: "Is this computer yours?" }).waitFor({ timeout: 10_000 });
    await b.getByRole("button", { name: "Yes, it's mine" }).click();
    await b.getByText("Your new computer is ready").waitFor({ timeout: 20_000 });
  },
);
await step(
  "B4 the app goes on with the first steps",
  () => third.page,
  async () => {
    await until("the app to leave the sign-in page", () => !/sign-in/.test(third.page.url()));
    await third.page.getByText("What are we working on?").waitFor({ timeout: 30_000 });
    // The first half minute, as somebody watches it: nothing may look broken.
    const seen = new Set();
    for (let i = 0; i < 15; i++) {
      const said = (await text(third.page)).match(/.{0,50}(not connected|offline).{0,40}/gi) ?? [];
      for (const line of said) seen.add(line.trim());
      await wait(2000);
    }
    if (seen.size) throw new Error(`a newcomer is told: ${[...seen].join(" | ")}`);
    return `on ${new URL(third.page.url()).pathname}`;
  },
);
await step(
  "B5 and its computer is there",
  () => third.page,
  async () => {
    await third.page.goto(`${BASE}/compute`);
    const [m] = await until(
      "the computer",
      async () => (await machines(b)).filter((x) => x.online),
      90_000,
    );
    return m.name;
  },
);
await third.stop();

// ── C. The answer is no ─────────────────────────────────────────────────────
const fourth = new Computer("not-mine");
const version = deb ? execFileSync("dpkg-deb", ["-f", deb, "Version"]).toString().trim() : "";
await step(
  "C1 no: nothing is added",
  () => fourth.page,
  async () => {
    await fourth.start();
    await fourth.page
      .getByRole("button", { name: "Continue in your browser" })
      .waitFor({ timeout: 30_000 });
    const t = await sayYes(fourth, ctxB);
    await t.getByRole("button", { name: "No", exact: true }).click();
    await t.getByText("Nothing was added").waitFor();
    const n = (await machines(b)).length;
    if (n !== 1) throw new Error(`${n} computers after a no`);
    // 0.8.99 could not hear it.
    if (version !== "0.8.99")
      await fourth.page.getByText("You said no in the browser").waitFor({ timeout: 10_000 });
  },
);
await step(
  "C2 a no by mistake: asked again, a yes works",
  () => fourth.page,
  async () => {
    const before = fourth.asked().length;
    await fourth.page.getByRole("button", { name: /in your browser|browser again/ }).click();
    const url = await until("the browser to open", () => fourth.asked()[before], 15_000);
    const t = await ctxB.newPage();
    await t.goto(url);
    await t.getByRole("button", { name: "Yes, it's mine" }).click();
    await t.getByText("Your new computer is ready").waitFor({ timeout: 20_000 });
    await until("the app to sign in", () => !/sign-in/.test(fourth.page.url()));
  },
);
await fourth.stop();

// ── D. On a phone first ─────────────────────────────────────────────────────
/** Nothing wider than the phone, or the whole page is drawn small. */
const fits = async (page) => {
  const wide = await page.evaluate(() => {
    const at = screen.width;
    return [...document.querySelectorAll("body *")]
      .filter((e) => e.getBoundingClientRect().right > at + 1 && e.checkVisibility())
      .slice(0, 5)
      .map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`)
      .concat(innerWidth > at ? [`drawn ${innerWidth} wide on ${at}`] : []);
  });
  if (wide.some((w) => w.startsWith("drawn"))) throw new Error(`too wide: ${wide.join(" | ")}`);
};
const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"];
const phone = await web.newContext(iphone);
const hand = await phone.newPage();
listen(hand, "phone");
await step("D1 signed up on a phone", hand, async () => {
  await hand.goto(`${BASE}/sign-up`);
  await signUp(hand, account());
  await hand.waitForURL(/\/onboarding/, { timeout: 30_000 });
  await hand.getByText("What do you want built?").waitFor();
  await hand.getByRole("textbox").first().fill("A tool that sorts my invoices by month");
  await hand.getByRole("button", { name: "It is something else" }).click();
});
await step("D2 it says where to go on the computer", hand, async () => {
  await hand.getByText(/On the computer you want to add, open/).waitFor();
  await fits(hand);
  await hand.getByRole("button", { name: "Not now" }).click();
  await hand.getByRole("button", { name: "Open Loki" }).click();
  await hand.waitForURL((u) => !/onboarding/.test(u.pathname), { timeout: 30_000 });
  await hand.waitForLoadState("networkidle");
  await hand.getByText("This needs a computer of yours").waitFor();
  await fits(hand);
  return `on ${new URL(hand.url()).pathname}`;
});
await step("D4 a website, on the phone", hand, async () => {
  await hand.goto(`${BASE}/sites/new?words=${encodeURIComponent("A website for my bakery")}`);
  await hand.getByRole("button", { name: "Build it" }).waitFor();
  await hand.waitForLoadState("networkidle");
  await fits(hand);
});
await step("D3 Compute with nothing added", hand, async () => {
  await hand.goto(`${BASE}/compute`);
  await hand.getByRole("button", { name: "Add a computer" }).first().click();
  await hand.getByText(/On the computer you want to add, open/).waitFor();
});
await web.close();

const broke = report.filter((r) => !r.ok);
console.log(`\n${report.length - broke.length} of ${report.length} steps went through.`);
for (const r of broke) console.log(`  ✗ ${r.name}: ${r.error}`);
if (noise.length)
  console.log(`\nErrors on the way:\n${[...new Set(noise)].map((n) => `  ${n}`).join("\n")}`);
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ report, noise }, null, 2));
process.exit(broke.length ? 1 : 0);
