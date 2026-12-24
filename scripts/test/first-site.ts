/**
 * A first site, end to end without a network or a database: the readers that
 * stand between a model's answer and a stored version, the build runner with
 * a scripted model, a change, the renderer and the export to a repository.
 *
 * What it holds:
 * - nothing a model invents survives the checker (dropUnsupported);
 * - a link can only point at the site's own pages, mail or phone (cleanHref);
 * - the site's language is the language of the person's words, not of the
 *   country in their address (wordsLanguage, readPlan);
 * - a build saves a version per step and ends "done"; a model that never
 *   answers still leaves their own words as a site;
 * - a change re-checks only the pages it touched;
 * - a rendered page has no script and its links are mounted where it is served;
 * - an export is one commit per version, the first carrying the app.
 */
import assert from "node:assert/strict";
import type { SiteSpec } from "@bitbaum/sitekit";
import {
  CHANGE_SYSTEM,
  CHECK_SYSTEM,
  PAGE_SYSTEM,
  PLAN_SYSTEM,
  cleanHref,
  cutSpans,
  dropUnsupported,
  readChange,
  readPlan,
  readUnsupported,
  wordsLanguage,
} from "../../src/lib/sites/generate";
import {
  buildIsStale,
  modelFailureLine,
  retryableFirstBuild,
  runFirstSiteBuild,
  runSiteChange,
  type AskModel,
  type BuildSink,
} from "../../src/lib/sites/build-run";
import {
  applyContact,
  contactFacts,
  contactOf,
  missingContact,
  siteContactSchema,
  telHref,
} from "../../src/lib/sites/contact";
import { FIRST_SITE_COPY } from "../../src/config/first-site";
import { siteBuildNotice } from "../../src/lib/sites/build-notice";
import { checkSiteSpec } from "../../src/lib/sites/version";
import { siteCard } from "../../src/lib/sites/render/card";
import {
  addressLinks,
  contactLinks,
  mountLinks,
  priceColumns,
  renderSitePage,
} from "../../src/lib/sites/render/html";
import { exportCommits } from "../../src/lib/sites/export-files";
import type { SiteBuildStep } from "../../src/db/schema";

const WORDS =
  "Flux is a small cocktail bar on Langstrasse 120 in Zurich. Open Wednesday to Saturday, 18:00 to 02:00. House cocktails CHF 16, beer CHF 7. Groups of 6 or more book a table by emailing hello@flux-bar.ch.";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  void name;
}

/** A sink that keeps what a build writes, as the database would. */
function memorySink() {
  const versions: Array<{
    n: number;
    spec?: SiteSpec;
    theme?: unknown;
    settings?: Record<string, unknown>;
    note: string;
  }> = [];
  let steps: SiteBuildStep[] = [];
  let finished: { status: string; error?: string } | null = null;
  const sink: BuildSink = {
    saveSteps: async (s) => {
      steps = s;
    },
    addVersion: async (v) => {
      const n = versions.length + 2; // version 1 is the skeleton made with the site
      versions.push({ n, ...v });
      return { ok: true, n };
    },
    finish: async (f, s) => {
      finished = f;
      steps = s;
    },
  };
  return { sink, versions, steps: () => steps, finished: () => finished };
}

const PLAN = JSON.stringify({
  name: "Flux",
  tagline: "A small cocktail bar on Langstrasse",
  lang: "de",
  look: "night",
  pages: [
    { path: "", title: "Home", purpose: "What it is" },
    { path: "visit", title: "Visit", purpose: "Hours and address" },
  ],
});
const HOME = JSON.stringify({
  sections: [
    {
      kind: "hero",
      statement: "Flux",
      lead: ["A small cocktail bar on Langstrasse 120."],
      actions: [
        { label: "Visit", href: "/visit" },
        { label: "Instagram", href: "https://instagram.com/x" },
      ],
    },
    {
      kind: "cards",
      heading: "Drinks",
      cards: [
        { title: "House cocktails", body: "CHF 16" },
        { title: "Flux Fizz", body: "Our signature" },
      ],
    },
  ],
});
const VISIT = JSON.stringify({
  sections: [
    {
      kind: "contact",
      heading: "Visit",
      locations: [
        {
          name: "Flux",
          address: "Langstrasse 120, Zurich",
          hours: ["Wednesday to Saturday, 18:00 to 02:00"],
        },
      ],
    },
  ],
});

function scriptedModel(): { ask: AskModel; asked: string[] } {
  const asked: string[] = [];
  const ask: AskModel = async (system, prompt) => {
    if (system === PLAN_SYSTEM) {
      asked.push("plan");
      return PLAN;
    }
    if (system === PAGE_SYSTEM) {
      asked.push("page");
      return prompt.includes('Write the page "Visit"') ? VISIT : HOME;
    }
    if (system === CHECK_SYSTEM) {
      asked.push("check");
      return JSON.stringify({ unsupported: prompt.includes("Flux Fizz") ? ["Flux Fizz"] : [] });
    }
    if (system === CHANGE_SYSTEM) {
      asked.push("change");
      throw new Error("not scripted");
    }
    throw new Error(`unexpected system prompt: ${system.slice(0, 40)}`);
  };
  return { ask, asked };
}

async function main() {
  await test("the language is the language they wrote in", () => {
    assert.equal(wordsLanguage(WORDS), "en");
    assert.equal(
      wordsLanguage(
        "Wir sind ein kleiner Coiffeur in Bern und schneiden mit Liebe für die ganze Familie.",
      ),
      "de",
    );
    assert.equal(wordsLanguage("Flux bar"), null, "too few words to tell");
    const plan = readPlan(PLAN, "Flux", WORDS);
    assert.ok(plan.ok);
    assert.equal(plan.value.lang, "en", "an English text about a Zurich bar is an English site");
    assert.equal(plan.value.tagline, "Flux", "a tagline written in the wrong language is not kept");
    const same = readPlan(PLAN.replace('"de"', '"en"'), "Flux", WORDS);
    assert.ok(same.ok);
    assert.equal(same.value.tagline, "A small cocktail bar on Langstrasse");
  });

  await test("a link points only at the site's own pages, mail or phone", () => {
    const pages = new Set(["", "visit"]);
    assert.equal(cleanHref("/visit", pages), "/visit");
    assert.equal(cleanHref("/menu", pages), null, "a page that does not exist");
    assert.equal(
      cleanHref("https://instagram.com/x", pages),
      null,
      "another website they never gave",
    );
    assert.equal(cleanHref("//evil.example/x", pages), null);
    assert.equal(cleanHref("javascript:alert(1)", pages), null);
    assert.equal(cleanHref("mailto:hello@flux-bar.ch", pages), "mailto:hello@flux-bar.ch");
    assert.equal(cleanHref("tel:+41 44 000 00 00", pages), "tel:+41 44 000 00 00");
  });

  await test("what the checker flags is removed, not reworded", () => {
    assert.deepEqual(readUnsupported('{"unsupported":["Flux Fizz","coming soon"," x "]}'), [
      "Flux Fizz",
    ]);
    assert.equal(readUnsupported("not json"), null);
    const page = {
      path: "",
      title: "Home",
      sections: [
        { kind: "hero" as const, statement: "Flux", lead: ["A bar.", "Voted best bar in Zurich."] },
        {
          kind: "cards" as const,
          heading: "Drinks",
          cards: [
            { title: "House cocktails", body: "CHF 16" },
            { title: "Flux Fizz", body: "Ours" },
          ],
        },
        { kind: "prose" as const, paragraphs: ["Run by Marco since 2009."] },
      ],
    } as unknown as SiteSpec["pages"][number];
    const kept = dropUnsupported(page, ["voted best bar", "Flux Fizz", "Marco"]);
    assert.ok(kept);
    const text = JSON.stringify(kept);
    assert.ok(!/Voted|Fizz|Marco/.test(text), text);
    assert.ok(text.includes("House cocktails") && text.includes("A bar."));
    assert.equal(kept.sections.length, 2, "the emptied prose section is gone");
    assert.equal(
      dropUnsupported({ ...page, sections: [page.sections[0]] }, ["Flux"]),
      null,
      "nothing true left: no page",
    );
  });

  await test("praise nobody wrote is cut from the big line, and the line survives", async () => {
    assert.equal(
      cutSpans("Seasonal cocktails, vinyl nights, and a cozy vibe", ["a cozy vibe"]),
      "Seasonal cocktails, vinyl nights",
    );
    assert.equal(cutSpans("The best cocktails in Zurich", ["the best"]), "Cocktails in Zurich");
    assert.equal(cutSpans("Cocktails und gemütliche Stimmung", ["gemütliche stimmung"]), null);
    assert.equal(cutSpans("Award-winning", ["award-winning"]), null, "nothing left: no line");
    const page = {
      path: "",
      title: "Home",
      sections: [
        {
          kind: "hero" as const,
          statement: "Seasonal cocktails, vinyl nights, and a cozy vibe",
          lead: ["We play vinyl every Thursday."],
        },
      ],
    } as unknown as SiteSpec["pages"][number];
    const kept = dropUnsupported(page, ["cozy vibe"]);
    assert.ok(kept, "one adjective does not empty a one-section page");
    const hero = kept.sections[0] as { statement: string; lead: string[] };
    assert.ok(!/cozy/i.test(hero.statement), hero.statement);
    assert.equal(hero.statement, "Seasonal cocktails, vinyl nights");
    assert.equal(hero.lead.length, 1);
    assert.match(CHECK_SYSTEM, /praise and mood/);
  });

  await test("a first build saves a version per step and ends done", async () => {
    const mem = memorySink();
    const model = scriptedModel();
    await runFirstSiteBuild({ name: "Flux", words: WORDS }, { ask: model.ask, sink: mem.sink });
    assert.deepEqual(mem.finished(), { status: "done" });
    assert.equal(mem.versions.length, 3, "plan, home, visit");
    assert.deepEqual(mem.versions[0].settings, { lang: "en" });
    const last = JSON.stringify(mem.versions.at(-1)?.spec);
    assert.ok(!last.includes("Flux Fizz"), "the invented drink did not survive");
    assert.ok(!last.includes("instagram"), "a link they never gave did not survive");
    assert.ok(last.includes("CHF 16") && last.includes("Langstrasse 120"));
    assert.ok(
      mem.steps().every((s) => s.state === "done"),
      JSON.stringify(mem.steps()),
    );
  });

  await test("a model that never answers still leaves their words as a site", async () => {
    const mem = memorySink();
    const silent: AskModel = async () => {
      throw new Error("no model");
    };
    await runFirstSiteBuild({ name: "Flux", words: WORDS }, { ask: silent, sink: mem.sink });
    assert.equal(mem.finished()?.status, "failed");
    assert.equal(mem.versions.length, 1);
    assert.ok(JSON.stringify(mem.versions[0].spec).includes("hello@flux-bar.ch"));
  });

  await test("a spent allowance is named as one, a limit for the minute is not", async () => {
    const day = new Error(
      "all 1 model link(s) failed: m → groq 429: Rate limit reached on tokens per day (TPD): Limit 200000",
    );
    const minute = new Error(
      "groq 429: Rate limit reached on tokens per minute (TPM). See https://console.groq.com/settings/billing",
    );
    assert.equal(modelFailureLine(day), FIRST_SITE_COPY.spendLimit);
    assert.equal(
      modelFailureLine(new Error("x 402: payment required")),
      FIRST_SITE_COPY.spendLimit,
    );
    assert.equal(modelFailureLine(minute), FIRST_SITE_COPY.noModel);
    const mem = memorySink();
    const spent: AskModel = async () => {
      throw day;
    };
    await runFirstSiteBuild({ name: "Flux", words: WORDS }, { ask: spent, sink: mem.sink });
    assert.equal(mem.finished()?.error, FIRST_SITE_COPY.spendLimit);
    assert.equal(mem.steps().at(-1)?.label, FIRST_SITE_COPY.spendLimit, "the page says it too");
  });

  await test("only a site that was never written can be tried again", () => {
    const b = (kind: string, status: string) => ({ kind, status });
    const first = b("first", "failed");
    assert.equal(retryableFirstBuild([first]), first);
    assert.equal(retryableFirstBuild([b("change", "failed"), first]), first);
    assert.equal(retryableFirstBuild([b("change", "done"), first]), null, "it would undo a change");
    assert.equal(retryableFirstBuild([b("first", "running"), first]), null);
    assert.equal(retryableFirstBuild([b("change", "failed"), b("first", "done")]), null);
    assert.equal(retryableFirstBuild([]), null);
  });

  await test("a finished or stopped site is told with a link to it", () => {
    const site = { id: "s-1", name: "Flux" };
    const done = siteBuildNotice(site, { status: "done" });
    assert.equal(done.title, "Flux is ready to look at");
    const failed = siteBuildNotice(site, { status: "failed", error: FIRST_SITE_COPY.stale });
    assert.equal(failed.body, FIRST_SITE_COPY.stale);
    for (const n of [done, failed]) assert.match(n.buttons[0][0].url ?? "", /\/sites\/s-1$/);
  });

  await test("a change re-checks only the pages it touched", async () => {
    const current: SiteSpec = {
      chrome: { name: "Flux", tagline: "Flux", footerNote: "Flux" },
      pages: [
        {
          path: "",
          title: "Home",
          sections: [{ kind: "hero", statement: "Flux", lead: ["A small cocktail bar."] }],
        },
        {
          path: "visit",
          title: "Visit",
          sections: [{ kind: "prose", paragraphs: ["Langstrasse 120, Zurich."] }],
        },
      ],
    } as SiteSpec;
    const changed = structuredClone(current);
    (changed.pages[1].sections[0] as { paragraphs: string[] }).paragraphs = [
      "Langstrasse 120, Zurich.",
      "Free parking for all guests.",
    ];
    const checked: string[] = [];
    const ask: AskModel = async (system, prompt) => {
      if (system === CHANGE_SYSTEM)
        return JSON.stringify({ look: "paper", spec: changed, summary: "Lighter, with parking" });
      if (system === CHECK_SYSTEM) {
        checked.push(prompt.includes("parking") ? "visit" : "other");
        return JSON.stringify({ unsupported: ["Free parking"] });
      }
      throw new Error("unexpected");
    };
    const mem = memorySink();
    await runSiteChange(
      { request: "Lighter please", current: { spec: current, theme: null }, facts: WORDS },
      { ask, sink: mem.sink },
    );
    assert.deepEqual(mem.finished(), { status: "done" });
    assert.deepEqual(checked, ["visit"], "the untouched home page was not checked again");
    const saved = JSON.stringify(mem.versions[0].spec);
    assert.ok(saved.includes("A small cocktail bar.") && !saved.includes("parking"));
    assert.ok(mem.versions[0].theme, "the new look came with it");
  });

  await test("a change that brings a section kind or link a build may not have is refused or cleaned", () => {
    const current: SiteSpec = {
      chrome: { name: "Flux", tagline: "Flux", footerNote: "Flux" },
      pages: [
        {
          path: "",
          title: "Home",
          sections: [{ kind: "hero", statement: "Flux", lead: ["A bar."] }],
        },
      ],
    } as SiteSpec;
    const lost = readChange(
      JSON.stringify({
        spec: { pages: [{ path: "x", sections: [{ kind: "script", src: "x" }] }] },
      }),
      current,
    );
    assert.equal(lost.ok, false);
    const cleaned = readChange(
      JSON.stringify({
        spec: {
          pages: [
            {
              path: "",
              title: "Home",
              sections: [
                {
                  kind: "hero",
                  statement: "Flux",
                  lead: ["A bar."],
                  actions: [{ label: "Go", href: "https://evil.example" }],
                },
              ],
            },
          ],
        },
      }),
      current,
    );
    assert.ok(cleaned.ok);
    assert.ok(!JSON.stringify(cleaned.value.spec).includes("evil"));
  });

  await test("a running build is stale only when it stopped moving", () => {
    const at = new Date("2026-12-17T10:00:00Z");
    const steps: SiteBuildStep[] = [
      { key: "read", label: "r", state: "done", at: at.toISOString() },
    ];
    assert.equal(
      buildIsStale({ status: "running", steps, createdAt: at }, new Date(at.getTime() + 60_000)),
      false,
    );
    assert.equal(
      buildIsStale(
        { status: "running", steps, createdAt: at },
        new Date(at.getTime() + 60 * 60_000),
      ),
      true,
    );
    assert.equal(
      buildIsStale({ status: "done", steps, createdAt: at }, new Date(at.getTime() + 60 * 60_000)),
      false,
    );
  });

  await test("a rendered page has no script and its links are mounted", async () => {
    assert.equal(
      mountLinks('<a href="/visit">x</a><a href="//x.y/">y</a>', "/s/flux"),
      '<a href="/s/flux/visit">x</a><a href="//x.y/">y</a>',
    );
    const spec = {
      chrome: { name: "Flux", tagline: "Flux", footerNote: "Flux" },
      pages: [
        {
          path: "",
          title: "Home",
          sections: [
            {
              kind: "hero",
              statement: "Flux</title><script>alert(1)</script>",
              lead: ["A bar."],
              actions: [{ label: "Visit", href: "/visit" }],
            },
          ],
        },
        {
          path: "visit",
          title: "Visit",
          sections: [{ kind: "prose", paragraphs: ["Langstrasse 120."] }],
        },
      ],
    };
    const page = await renderSitePage({
      spec,
      theme: null,
      settings: { lang: "en" },
      path: "",
      basePath: "/s/flux",
      noindex: false,
    });
    assert.ok(page.ok, "the page rendered");
    const html = page.html;
    assert.ok(!/<script/i.test(html), "no script in a served site");
    assert.ok(html.includes('href="/s/flux/visit"'), "links point where the site is served");
    assert.ok(html.includes('lang="en"'));
    assert.ok(html.includes('rel="icon" href="data:image/svg+xml,'), "its own tab icon");
    assert.ok(!html.includes("og:image"), "no share picture unless its address is given");
  });

  await test("an address opens a map, and only an address does", () => {
    const linked = addressLinks('<address class="a">Rue de l&#x27;Or 5 &amp; 7, Bern</address>');
    assert.ok(linked.includes("query=Rue%20de%20l%27Or%205%20%26%207%2C%20Bern"), linked);
    assert.ok(linked.includes(">Rue de l&#x27;Or 5 &amp; 7, Bern</a>"), "the text stays escaped");
    const quoted = addressLinks("<address>1 &quot;&gt;&lt;script&gt;</address>");
    assert.ok(!/<script/.test(quoted) && !/query=[^"]*[<>]/.test(quoted), quoted);
    const vague = "<address>Zurich Wiedikon</address>";
    assert.equal(addressLinks(vague), vague, "no number, nowhere to send anyone");
  });

  const bare = (): SiteSpec => ({
    chrome: { name: "Flux", tagline: "Cocktails", footerNote: "Flux" },
    pages: [
      {
        path: "",
        title: "Home",
        sections: [
          {
            kind: "hero",
            statement: "Cocktails",
            lead: ["A small bar.", "Opening hours: coming soon."],
            actions: [{ label: "See the menu", href: "/menu" }],
          },
          {
            kind: "faq",
            items: [
              { question: "When are you open?", answer: "Coming soon" },
              { question: "Do you take cards?", answer: "Coming soon" },
            ],
          },
        ],
      },
      { path: "menu", title: "Menu", sections: [{ kind: "prose", paragraphs: ["Beer CHF 7."] }] },
    ],
  });
  const full = {
    phone: "+41 (0)44 123 45 67",
    email: "hello@flux.example",
    address: "Langstrasse 120, 8004 Zürich",
    hours: ["Wed–Sat 18:00–02:00", "Sun closed"],
  };

  await test("contact details go on as written, and come off again", () => {
    assert.deepEqual(missingContact(bare()), ["phone", "email", "address", "hours"]);
    const on = applyContact(bare(), full, "en");
    assert.ok(checkSiteSpec(on).ok, "sitekit accepts it");
    assert.deepEqual(contactOf(on), full, "every detail reads back exactly");
    assert.deepEqual(missingContact(on), []);
    const hero = on.pages[0].sections[0];
    assert.ok(hero.kind === "hero");
    assert.deepEqual(
      hero.actions?.map((a) => a.href),
      ["tel:+41441234567", "mailto:hello@flux.example", "/menu"],
      "call, write, then what was there",
    );
    assert.deepEqual(hero.lead, ["A small bar."], "the line that only said 'coming soon' went");
    const faq = on.pages[0].sections[1];
    assert.ok(faq.kind === "faq");
    assert.deepEqual(
      faq.items.map((i) => i.answer),
      ["Wed–Sat 18:00–02:00; Sun closed", "Coming soon"],
      "only the question the hours answer is answered",
    );
    assert.deepEqual(applyContact(on, full, "en"), on, "twice is the same as once");
    const off = applyContact(on, {}, "en");
    assert.deepEqual(contactOf(off), {}, "emptied fields are taken off");
    assert.ok(checkSiteSpec(off).ok);
  });

  await test("without an address the details still have a place, in the site's language", () => {
    const { address: _none, ...rest } = full;
    const on = applyContact(bare(), rest, "de");
    const last = on.pages[0].sections.at(-1);
    assert.ok(last?.kind === "definitions" && last.heading === "Kontakt");
    assert.deepEqual(contactOf(on), rest);
    assert.ok(checkSiteSpec(on).ok);
  });

  await test("a location the site already has is changed where it stands", () => {
    const spec = bare();
    spec.pages[1].sections.push({
      kind: "contact",
      heading: "Visit",
      locations: [{ name: "The bar", address: "Coming soon" }],
    });
    assert.ok(missingContact(spec).includes("address"), "'coming soon' is no address");
    const on = applyContact(spec, full, "en");
    const there = on.pages[1].sections[1];
    assert.ok(there.kind === "contact" && there.locations[0].address === full.address);
    assert.equal(on.pages[0].sections.filter((s) => s.kind === "contact").length, 0);
  });

  await test("a number or a time in a sentence is not asked for again", () => {
    const spec = bare();
    spec.pages[1].sections.push({
      kind: "prose",
      paragraphs: ["Call 044 123 45 67. Open 18:00 to 02:00. Write to a@b.example."],
    });
    assert.deepEqual(missingContact(spec), ["address"]);
  });

  await test("what a person types is checked, and an empty field is allowed", () => {
    assert.ok(siteContactSchema.safeParse({ ...full, phone: "" }).success);
    assert.ok(!siteContactSchema.safeParse({ phone: "javascript:alert(1)" }).success);
    assert.ok(!siteContactSchema.safeParse({ email: "hello@" }).success);
    assert.equal(telHref("044 123 45 67"), "tel:0441234567");
    assert.match(contactFacts(full), /Phone: \+41 \(0\)44 123 45 67/);
  });

  await test("a phone number or an email in a list can be tapped, nothing else", () => {
    assert.ok(contactLinks("<dd>044 123 45 67</dd>").includes('href="tel:0441234567"'));
    assert.ok(contactLinks("<dd>a@b.example</dd>").includes('href="mailto:a@b.example"'));
    for (const plain of ["<dd>2020-2026</dd>", "<dd>CHF 16</dd>", "<dd>Wed 18:00–02:00</dd>"])
      assert.equal(contactLinks(plain), plain);
  });

  await test("prices line up at the edge, sentences do not", () => {
    const table = (cell: string) =>
      priceColumns({
        path: "",
        title: "Menu",
        sections: [{ kind: "table", columns: ["What", "Value"], rows: [["Beer", cell]] }],
      }).sections[0];
    assert.deepEqual((table("CHF 7") as { monoColumns?: number[] }).monoColumns, [1]);
    const menu = table("Rindshackfleisch mit Hörnli, Apfelmus und Reibkäse");
    assert.equal((menu as { monoColumns?: number[] }).monoColumns, undefined);
  });

  await test("a shared link has a picture in the site's own look", async () => {
    const card = await siteCard({
      spec: {
        chrome: { name: "Flux", tagline: "Cocktails", footerNote: "Flux" },
        pages: [{ path: "", title: "Home", sections: [{ kind: "prose", paragraphs: ["A bar."] }] }],
      },
      theme: null,
    });
    assert.ok(card, "a readable site has a picture");
    const bytes = new Uint8Array(await card.arrayBuffer());
    assert.deepEqual([...bytes.slice(1, 4)], [0x50, 0x4e, 0x47], "it is a PNG");
    assert.equal(await siteCard({ spec: { nonsense: true }, theme: null }), null);
  });

  await test("an export is one commit per version, the first carrying the app", () => {
    const v = (n: number, note: string) => ({
      n,
      note,
      createdAt: new Date(`2026-12-17T10:0${n}:00Z`),
      spec: { chrome: { name: "Flux" }, pages: [] },
      theme: null,
      settings: {},
    });
    const plain = exportCommits({
      slug: "flux",
      name: "Flux",
      database: false,
      noindex: false,
      versions: [v(3, "Home"), v(2, "Plan")],
    });
    assert.equal(plain.length, 2);
    assert.ok(plain[0].message.startsWith("v2: Plan"), "oldest first");
    assert.ok(plain[0].files["package.json"] && plain[0].files["site/current.json"]);
    assert.ok(plain[1].files["site/versions/v2.json"] && plain[1].files["site/versions/v3.json"]);
    assert.ok(!plain[0].files["drizzle.config.ts"], "no database pieces unless asked");
    // A static export (no database) must list every page, or `next build` fails.
    assert.ok(
      plain[0].files["src/app/[[...path]]/page.tsx"].includes(
        "export function generateStaticParams",
      ),
      "the exported app lists every page for a static build",
    );
    const withDb = exportCommits({
      slug: "flux",
      name: "Flux",
      database: true,
      noindex: false,
      versions: [v(2, "Plan")],
    });
    assert.ok(withDb[0].files["drizzle.config.ts"] && withDb[0].files[".env.example"]);
    for (const [path, body] of Object.entries(withDb[0].files)) {
      assert.ok(!/gsk_|ghp_|sk-[a-z0-9]{10}/i.test(body), `no secret-looking text in ${path}`);
    }
  });
}

main().then(
  () =>
    console.log(
      `✓ first site: ${passed} checks — readers, language, build, change, render, export`,
    ),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
