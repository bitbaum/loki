/**
 * Running a site build: the calls lib/sites/generate.ts plans, one at a time,
 * each finished piece saved as a new version of the site, so the person
 * watching sees it appear page by page (the watch page polls the build and
 * reloads the preview at each new version).
 *
 * Runs on Loki's server after the request that started it has answered
 * (`after()` in the route). Nothing here runs a shell or an agent: the only
 * thing a person's words reach is a model asked for JSON, and what comes back
 * is data checked by sitekit before it is saved. That is why a newcomer's
 * first site needs no builder and no approval.
 */
import type { SiteSpec } from "@bitbaum/sitekit";
import { FIRST_SITE, FIRST_SITE_COPY, FIRST_SITE_STEPS } from "@/config/first-site";
import type { SiteBuildStep } from "@/db/schema";
import {
  CHECK_SYSTEM,
  checkPrompt,
  dropUnsupported,
  readUnsupported,
  CHANGE_SYSTEM,
  PAGE_SYSTEM,
  PLAN_SYSTEM,
  assembleSpec,
  changePrompt,
  pagePrompt,
  planPrompt,
  plainSiteFromWords,
  readChange,
  readPage,
  readPlan,
  type SitePlan,
} from "@/lib/sites/generate";
import { FUNDING_REFUSAL } from "@/lib/own-model-verdict";
import { lookOfTheme, lookTheme } from "@/lib/sites/looks";

/** One model call: a system prompt and a user prompt in, the answer out. */
export type AskModel = (
  system: string,
  prompt: string,
  opts: { attempt: number },
) => Promise<string>;

/** What the runner writes through; the database in production, a list in tests. */
export type BuildSink = {
  saveSteps: (steps: SiteBuildStep[]) => Promise<void>;
  addVersion: (v: {
    spec?: SiteSpec;
    theme?: unknown;
    settings?: Record<string, unknown>;
    note: string;
  }) => Promise<{ ok: true; n: number } | { ok: false; reason: string }>;
  finish: (
    outcome: { status: "done" } | { status: "failed"; error: string },
    steps: SiteBuildStep[],
  ) => Promise<void>;
};

/**
 * The page with whatever the checker found unsupported taken out. A checker
 * that does not answer leaves the page as written (its prompt already forbids
 * inventing); one that empties the page returns null.
 */
async function grounded(
  ask: AskModel,
  page: SiteSpec["pages"][number],
  facts: string,
  profile?: string,
): Promise<SiteSpec["pages"][number] | null> {
  let flagged: string[] | null = null;
  try {
    flagged = readUnsupported(
      await ask(CHECK_SYSTEM, checkPrompt(page, facts, profile), { attempt: 0 }),
    );
  } catch {
    flagged = null;
  }
  return flagged ? dropUnsupported(page, flagged) : page;
}

/** A home page always opens with the site's name and line: true by construction. */
function withHero(page: SiteSpec["pages"][number], plan: SitePlan): SiteSpec["pages"][number] {
  if (page.sections[0]?.kind === "hero") return page;
  return {
    ...page,
    sections: [{ kind: "hero", statement: plan.name, lead: [plan.tagline] }, ...page.sections],
  };
}

class Steps {
  list: SiteBuildStep[] = [];
  constructor(private sink: BuildSink) {}
  async doing(key: string, label: string) {
    this.list = [
      ...this.list.filter((s) => s.key !== key),
      { key, label, state: "doing", at: new Date().toISOString() },
    ];
    await this.sink.saveSteps(this.list);
  }
  async end(
    key: string,
    state: "done" | "skipped" | "failed",
    extra?: { n?: number; label?: string },
  ) {
    this.list = this.list.map((s) =>
      s.key === key
        ? {
            ...s,
            state,
            ...(extra?.n ? { n: extra.n } : {}),
            ...(extra?.label ? { label: extra.label } : {}),
            at: new Date().toISOString(),
          }
        : s,
    );
    await this.sink.saveSteps(this.list);
  }
}

/** A vendor's allowance for the whole day, as opposed to its limit for this minute. */
const DAY_ALLOWANCE = /tokens per day|requests per day|\((?:TPD|RPD)\)|daily limit/i;

/**
 * What to say when no model answered. A spent allowance does not come back in
 * a minute, so it is named as one. Addresses are taken out first: a vendor
 * links its billing page from a limit that is over in seconds.
 */
export function modelFailureLine(e: unknown): string {
  const said = (e instanceof Error ? e.message : String(e)).replace(/https?:\/\/\S+/g, "");
  return DAY_ALLOWANCE.test(said) || FUNDING_REFUSAL.test(said)
    ? FIRST_SITE_COPY.spendLimit
    : FIRST_SITE_COPY.noModel;
}

async function askTwice<T>(
  ask: AskModel,
  system: string,
  prompt: string,
  read: (answer: string) => { ok: true; value: T } | { ok: false; reason: string },
): Promise<{ ok: true; value: T } | { ok: false; reason: string; noModel: boolean }> {
  let last: { ok: false; reason: string; noModel: boolean } = {
    ok: false,
    reason: "No answer.",
    noModel: true,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    let answer: string;
    try {
      answer = await ask(system, prompt, { attempt });
    } catch (e) {
      last = { ok: false, reason: modelFailureLine(e), noModel: true };
      continue;
    }
    const got = read(answer);
    if (got.ok) return got;
    last = { ok: false, reason: got.reason, noModel: false };
  }
  return last;
}

/**
 * A first site: plan, then each page, then done. Version 1 (the skeleton) was
 * saved when the site was made; this writes 2, 3, … as it goes.
 */
export async function runFirstSiteBuild(
  input: { name: string; words: string; profile?: string },
  deps: { ask: AskModel; sink: BuildSink },
): Promise<void> {
  const steps = new Steps(deps.sink);
  try {
    await steps.doing("read", FIRST_SITE_STEPS.read);
    await steps.end("read", "done");

    await steps.doing("plan", FIRST_SITE_STEPS.plan);
    const planned = await askTwice(deps.ask, PLAN_SYSTEM, planPrompt(input), (a) =>
      readPlan(a, input.name, input.words),
    );
    if (!planned.ok) {
      // No usable plan: their own words, plainly, so they are never left with
      // the empty skeleton. Said as what it is.
      const plain = await deps.sink.addVersion({
        spec: plainSiteFromWords(input.name, input.words),
        theme: lookTheme("paper").theme,
        note: "From your words, as written (no AI answered)",
      });
      await steps.end("plan", "failed", {
        label: planned.noModel ? planned.reason : FIRST_SITE_STEPS.plan,
        ...(plain.ok ? { n: plain.n } : {}),
      });
      await deps.sink.finish(
        { status: "failed", error: planned.noModel ? planned.reason : FIRST_SITE_COPY.unusable },
        steps.list,
      );
      return;
    }
    const plan: SitePlan = planned.value;
    const look = lookTheme(plan.look);
    const first = await deps.sink.addVersion({
      spec: assembleSpec(plan, []),
      theme: look.theme,
      settings: { lang: plan.lang },
      note: `Pages and look chosen (${plan.pages.length} ${plan.pages.length === 1 ? "page" : "pages"}, ${look.name})`,
    });
    await steps.end("plan", "done", first.ok ? { n: first.n } : undefined);

    const pagePaths = new Set(plan.pages.map((p) => p.path));
    const written: SiteSpec["pages"] = [];
    let noPage: string = FIRST_SITE_COPY.unusable;
    for (const page of plan.pages) {
      const key = `page:${page.path || "home"}`;
      await steps.doing(key, FIRST_SITE_STEPS.page(page.title));
      const got = await askTwice(
        deps.ask,
        PAGE_SYSTEM,
        pagePrompt(plan, page, input.words, input.profile),
        (a) => readPage(a, page, pagePaths),
      );
      if (!got.ok && got.noModel) noPage = got.reason;
      const checked = got.ok
        ? await grounded(deps.ask, got.value, input.words, input.profile)
        : null;
      const kept = page.path === "" && checked ? withHero(checked, plan) : checked;
      if (!kept) {
        await steps.end(key, "skipped");
        continue;
      }
      // Links to a page that was skipped would 404: keep only the written ones
      // plus those still to come (the final check below drops what is left).
      written.push(kept);
      const saved = await deps.sink.addVersion({
        spec: assembleSpec(plan, written),
        note: `“${page.title}” written`,
      });
      await steps.end(key, saved.ok ? "done" : "skipped", saved.ok ? { n: saved.n } : undefined);
    }

    await steps.doing("check", FIRST_SITE_STEPS.check);
    if (!written.length) {
      const plain = await deps.sink.addVersion({
        spec: plainSiteFromWords(plan.name, input.words),
        note: "From your words, as written (no page could be written)",
      });
      await steps.end("check", "failed", plain.ok ? { n: plain.n } : undefined);
      await deps.sink.finish({ status: "failed", error: noPage }, steps.list);
      return;
    }
    const skipped = plan.pages.length - written.length;
    if (skipped > 0) {
      // Drop links to the pages that never came, in one last version.
      const kept = new Set(written.map((p) => p.path));
      const relinked = JSON.parse(
        JSON.stringify(assembleSpec(plan, written)).replace(
          /"href":"\/([a-z0-9-]*)"/g,
          (whole, path: string) => (kept.has(path) ? whole : `"href":"/"`),
        ),
      ) as SiteSpec;
      await deps.sink.addVersion({ spec: relinked, note: "Links checked" });
    }
    await steps.end("check", "done");
    await steps.doing("done", FIRST_SITE_STEPS.done);
    await steps.end("done", "done");
    await deps.sink.finish({ status: "done" }, steps.list);
  } catch {
    await deps.sink
      .finish({ status: "failed", error: FIRST_SITE_COPY.broke }, steps.list)
      .catch(() => {});
  }
}

/** A change: the current site and their words in, one new version out. */
export async function runSiteChange(
  input: {
    request: string;
    current: { spec: SiteSpec; theme: unknown };
    /** Everything the owner has told Loki about the site, this request included. */
    facts: string;
  },
  deps: { ask: AskModel; sink: BuildSink },
): Promise<void> {
  const steps = new Steps(deps.sink);
  try {
    await steps.doing("change", FIRST_SITE_STEPS.change);
    const currentLook = lookOfTheme(input.current.theme);
    const got = await askTwice(
      deps.ask,
      CHANGE_SYSTEM,
      changePrompt(input.current.spec, currentLook, input.request),
      (a) => readChange(a, input.current.spec),
    );
    if (!got.ok) {
      await steps.end("change", "failed");
      await deps.sink.finish(
        {
          status: "failed",
          error: got.noModel ? got.reason : `That change could not be made: ${got.reason}`,
        },
        steps.list,
      );
      return;
    }
    // The same check as a first build, against all they have said, but only
    // for the pages this change touched: a page it left alone was checked
    // when it was written, and a second look can only lose true words. A
    // touched page that the check empties keeps its earlier, checked form.
    const before = new Map(input.current.spec.pages.map((p) => [p.path, p]));
    const pages: SiteSpec["pages"] = [];
    for (const page of got.value.spec.pages) {
      const earlier = before.get(page.path);
      if (earlier && JSON.stringify(earlier) === JSON.stringify(page)) {
        pages.push(page);
        continue;
      }
      const kept = await grounded(deps.ask, page, input.facts);
      if (kept) pages.push(kept);
      else if (earlier) pages.push(earlier);
    }
    if (!pages.length || pages[0].path !== "") {
      await steps.end("change", "failed");
      await deps.sink.finish(
        {
          status: "failed",
          error: "That change would have left the site with nothing true on its home page.",
        },
        steps.list,
      );
      return;
    }
    const checkedSpec: SiteSpec = { ...got.value.spec, pages };
    const newLook =
      got.value.look && got.value.look !== currentLook ? lookTheme(got.value.look) : null;
    const saved = await deps.sink.addVersion({
      spec: checkedSpec,
      ...(newLook ? { theme: newLook.theme } : {}),
      note: got.value.summary || input.request.slice(0, 120),
    });
    await steps.end("change", saved.ok ? "done" : "failed", {
      ...(saved.ok ? { n: saved.n } : {}),
      ...(got.value.summary ? { label: got.value.summary } : {}),
    });
    await deps.sink.finish(
      saved.ok ? { status: "done" } : { status: "failed", error: saved.reason },
      steps.list,
    );
  } catch {
    await deps.sink
      .finish({ status: "failed", error: FIRST_SITE_COPY.broke }, steps.list)
      .catch(() => {});
  }
}

/**
 * The stopped first build a person may start again: the newest one, as long as
 * nothing has been written to the end since and nothing is being written now.
 * `builds` is newest first.
 */
export function retryableFirstBuild<B extends { kind: string; status: string }>(
  builds: readonly B[],
): B | null {
  if (builds.some((b) => b.status !== "failed")) return null;
  return builds.find((b) => b.kind === "first") ?? null;
}

/** Is a running build actually over (the server restarted mid-way)? */
export function buildIsStale(
  build: { status: string; steps: SiteBuildStep[]; createdAt: Date },
  now = new Date(),
): boolean {
  if (build.status !== "running") return false;
  const last = build.steps.reduce(
    (t, s) => Math.max(t, Date.parse(s.at) || 0),
    build.createdAt.getTime(),
  );
  return now.getTime() - last > FIRST_SITE.staleMinutes * 60_000;
}
