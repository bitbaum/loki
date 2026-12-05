// Build requests end: one status model (transitions, copy), the verdict from
// the agent runs (ready / failed / stale), the sites path reaching ready, and
// the failed and declined copy in the page's source of truth and the email.
// Pure — no database. Run: npx tsx scripts/test/build-request-status.ts
import assert from "node:assert/strict";
import {
  BUILD_REQUEST_COPY,
  BUILD_REQUEST_FAILURES,
  BUILD_REQUEST_STATUSES,
  BUILD_REQUEST_TRANSITIONS,
  BUILD_REQUESTS,
  buildRequestSourcesOf,
  canMoveBuildRequest,
  buildRequestBody,
} from "@/config/build-requests";
import { judgeBuild } from "@/lib/build-requests/judge";
import { buildFromBriefAsSite, type SitePathDeps } from "@/lib/build-requests/site-path";
import { buildRequestTemplate } from "@/lib/email";
import { mailSubject } from "@/config/comms";
import { specFromBrief } from "@/lib/sites/from-brief";
import { checkSiteSpec } from "@/lib/sites/version";

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`✓ ${name}`);
};

const T0 = new Date("2026-12-04T10:00:00Z");
const after = (min: number) => new Date(T0.getTime() + min * 60_000);
const run = (startMin: number, endMin: number | null, outcome: string | null) => ({
  startedAt: after(startMin),
  finishedAt: endMin === null ? null : after(endMin),
  outcome,
});

async function main() {
  await t("every status has copy, an operator line and a transition entry", () => {
    for (const s of BUILD_REQUEST_STATUSES) {
      assert.ok(BUILD_REQUEST_COPY[s].title && BUILD_REQUEST_COPY[s].body, s);
      assert.ok(BUILD_REQUEST_COPY[s].operator, s);
      assert.ok(s in BUILD_REQUEST_TRANSITIONS, s);
    }
  });

  await t("transitions: each allowed move, and the final states stay final", () => {
    assert.ok(canMoveBuildRequest("waiting", "building"));
    assert.ok(canMoveBuildRequest("waiting", "declined"));
    assert.ok(canMoveBuildRequest("building", "ready"));
    assert.ok(canMoveBuildRequest("building", "failed"));
    assert.ok(canMoveBuildRequest("building", "waiting")); // the build could not start
    for (const final of ["ready", "failed", "declined"] as const)
      for (const to of BUILD_REQUEST_STATUSES) assert.ok(!canMoveBuildRequest(final, to), final);
    assert.ok(!canMoveBuildRequest("waiting", "ready"), "no skipping the build");
    assert.ok(!canMoveBuildRequest("waiting", "failed"));
    assert.deepEqual(buildRequestSourcesOf("ready"), ["building"]);
    assert.deepEqual(buildRequestSourcesOf("building"), ["waiting"]);
    assert.deepEqual(buildRequestSourcesOf("declined"), ["waiting"]);
  });

  await t("verdict: a run that finished success is ready", () => {
    const v = judgeBuild({ decidedAt: T0, runs: [run(1, 9, "success")], now: after(10) });
    assert.deepEqual(v, { to: "ready", note: null });
  });

  await t("verdict: a run still open keeps it building, even past the stale limit", () => {
    const now = after(BUILD_REQUESTS.staleStartMinutes + 90);
    assert.equal(judgeBuild({ decidedAt: T0, runs: [run(2, null, null)], now }), null);
  });

  await t("verdict: a run that ended any other way is failed, with what happened", () => {
    for (const outcome of ["error", "hang", "timeout", "partial", "unconfirmed", null]) {
      const v = judgeBuild({ decidedAt: T0, runs: [run(1, 5, outcome)], now: after(6) });
      assert.equal(v?.to, "failed", String(outcome));
      assert.equal(v?.note, BUILD_REQUEST_FAILURES.runEnded(outcome));
    }
    const aborted = judgeBuild({ decidedAt: T0, runs: [run(1, 5, "user_abort")], now: after(6) });
    assert.match(aborted?.note ?? "", /stopped before it finished/);
  });

  await t("verdict: the latest run counts (a retry that succeeded is ready)", () => {
    const runs = [run(1, 5, "error"), run(6, 12, "success")];
    assert.equal(judgeBuild({ decidedAt: T0, runs, now: after(13) })?.to, "ready");
    const worse = [run(1, 5, "success"), run(6, 12, "error")];
    assert.equal(judgeBuild({ decidedAt: T0, runs: worse, now: after(13) })?.to, "failed");
  });

  await t("stale: no run started within the limit becomes failed, honestly", () => {
    const limit = BUILD_REQUESTS.staleStartMinutes;
    assert.equal(judgeBuild({ decidedAt: T0, runs: [], now: after(limit - 1) }), null);
    const v = judgeBuild({ decidedAt: T0, runs: [], now: after(limit) });
    assert.equal(v?.to, "failed");
    assert.equal(v?.note, BUILD_REQUEST_FAILURES.neverStarted(limit));
    assert.match(v?.note ?? "", new RegExp(`${limit} minutes`));
    assert.match(v?.note ?? "", /nothing was built/);
    assert.equal(judgeBuild({ decidedAt: null, runs: [], now: T0 })?.to, "failed");
  });

  await t("copy promises no time and never says ready before it is", () => {
    const all = JSON.stringify(BUILD_REQUEST_COPY) + JSON.stringify(BUILD_REQUEST_FAILURES);
    assert.ok(
      !/few minutes|in \d+ min|within minutes|soon/i.test(all.replace(/within \$\{minutes\}/, "")),
    );
    assert.ok(!/ready/i.test(BUILD_REQUEST_COPY.building.body.replace("when it is ready", "")));
  });

  await t("ready copy says 'link and code' only when there is a code", () => {
    const mail = (accessCode: string | null) =>
      buildRequestTemplate({
        status: "ready",
        website: "https://example.ch/",
        pageUrl: "https://loki.test/change/requests/x",
        previewUrl: "https://sites.orangecat.ch/abc",
        accessCode,
      }).text;
    assert.match(mail("kmtpqr"), /link and code/);
    assert.match(mail("kmtpqr"), /code: kmtpqr/);
    assert.doesNotMatch(mail(null), /code/i, "the sites path has no code, so none is promised");
    assert.match(mail(null), /Open it with the link below/);
    assert.equal(buildRequestBody("failed", false), BUILD_REQUEST_COPY.failed.body);
    assert.equal(buildRequestBody("ready", true), BUILD_REQUEST_COPY.ready.body);
  });

  await t("failed and declined copy: the page's strings are the email's strings", () => {
    for (const status of ["failed", "declined", "ready", "building"] as const) {
      const mail = buildRequestTemplate({
        status,
        website: "https://example.ch/",
        pageUrl: "https://loki.test/change/requests/x",
        previewUrl: "https://sites.orangecat.ch/abc",
        accessCode: "kmtpqr",
        note: status === "failed" ? "No agent started." : "Not this time.",
      });
      assert.ok(mail.text.includes(buildRequestBody(status, true)), `${status} body in mail`);
      assert.equal(mail.subject, mailSubject("build_request", status));
      assert.equal(mail.subject, BUILD_REQUEST_COPY[status].mail!.subject);
      // The link and code are for a build that is ready; no other state hands them out.
      assert.equal(
        mail.text.includes("https://sites.orangecat.ch/abc"),
        status === "ready",
        status,
      );
    }
    const failed = buildRequestTemplate({
      status: "failed",
      website: "https://example.ch/",
      pageUrl: "https://loki.test/p",
      note: "No agent started on it within 30 minutes of the approval, so nothing was built.",
    });
    assert.match(failed.text, /could not be finished/);
    assert.match(failed.html, /nothing was built/);
  });

  await t("sites path: a request becomes a site and a preview link, no agent", async () => {
    const calls: { slug: string; title: string; spec: unknown; note: string }[] = [];
    const deps: SitePathDeps = {
      baseDomain: "orangecat.ch",
      createDataSite: async (_u, req) => {
        calls.push(req);
        return {
          ok: true,
          siteId: "site-1",
          projectId: "proj-1",
          previewUrl: "https://sites.orangecat.ch/site-1",
          host: `${req.slug}.orangecat.ch`,
        };
      },
    };
    const r = await buildFromBriefAsSite(
      "op",
      {
        id: "req-1",
        website: "https://www.baeckerei-muster.ch/",
        brief: { changes: "Warmer headline" },
      },
      deps,
    );
    assert.deepEqual(r, {
      ok: true,
      projectId: "proj-1",
      previewUrl: "https://sites.orangecat.ch/site-1",
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].slug, "baeckerei-muster");
    assert.match(calls[0].note, /req-1/);
    assert.ok(checkSiteSpec(calls[0].spec).ok, "version 1 is a valid spec");
    assert.match(JSON.stringify(calls[0].spec), /Warmer headline/);
  });

  await t("sites path: a taken address tries -2, a bad one is refused at once", async () => {
    const slugs: string[] = [];
    const taken: SitePathDeps["createDataSite"] = async (_u, req) => {
      slugs.push(req.slug);
      return req.slug === "muster"
        ? { ok: false, status: 409, error: "taken" }
        : { ok: true, siteId: "s", projectId: "p", previewUrl: "https://sites.x/s", host: "h" };
    };
    const brief = { id: "r", website: "https://muster.ch/", brief: {} };
    const ok = await buildFromBriefAsSite("op", brief, { baseDomain: "x", createDataSite: taken });
    assert.equal(ok.ok, true);
    assert.deepEqual(slugs, ["muster", "muster-2"]);
    const bad = await buildFromBriefAsSite("op", brief, {
      baseDomain: "x",
      createDataSite: async () => ({ ok: false, status: 400, error: "reserved" }),
    });
    assert.deepEqual(bad, { ok: false, status: 400, error: "reserved" });
  });

  await t("version 1 from a brief: the visitor's words only, valid, no invented facts", () => {
    const spec = specFromBrief("muster", { changes: "  Make it warmer  " });
    assert.ok(checkSiteSpec(spec).ok);
    assert.match(JSON.stringify(spec), /Make it warmer/);
    assert.ok(!/\d{4}|CHF|Uhr|@|\+41/.test(JSON.stringify(spec)));
    assert.ok(checkSiteSpec(specFromBrief("muster", {})).ok, "no words: the skeleton");
    assert.ok(checkSiteSpec(specFromBrief("muster", { changes: "x".repeat(5000) })).ok);
  });

  console.log(`\n${n} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
