/**
 * What Loki says about a project's site (R123, R148): up when it answers, down
 * with what came back, and "could not check" when Loki itself would not ask.
 */
import assert from "node:assert/strict";
import { isUpStatus, probeSite } from "@/lib/atlas/probe";
import { sitesDue } from "@/lib/atlas/sites-due";
import { projectListLine } from "@/lib/project-list-line";
import { siteDownLine, siteOkOf, siteUpLine, wasNotChecked } from "@/lib/site-down";

process.env.LOKI_CADDYFILE = "scripts/test/fixtures/caddy-own-hosts/Caddyfile";

const lookup = async (host: string) => {
  if (host === "gone.example") throw new Error("ENOTFOUND");
  // bridge and causius are served by the fixture; other.orangecat.ch is not.
  if (host.endsWith("orangecat.ch")) return [{ address: "167.233.22.31", family: 4 }];
  return [{ address: "93.184.216.34", family: 4 }];
};
const answers = (routes: Record<string, () => Response>) => async (url: string) => {
  const route = routes[url];
  if (!route) throw new Error("connect ETIMEDOUT");
  return route();
};
const page = (status: number) => () => new Response("", { status });
const probe = (url: string, routes: Record<string, () => Response> = {}) =>
  probeSite(url, { lookup, fetchImpl: answers(routes) });
const at = new Date(Date.now() - 3 * 60_000).toISOString();

async function main() {
  // A site that answers is up, also when it asks who you are.
  for (const status of [200, 401, 403, 429]) {
    const seen = await probe("https://shop.example/", { "https://shop.example/": page(status) });
    assert.equal(seen.ok, true, `${status} is a running site`);
    assert.equal(seen.statusCode, status);
  }
  for (const status of [404, 500, 502, 503]) assert.equal(isUpStatus(status), false, `${status}`);

  // One of our own hosts that forwards to another of them is up.
  const forwarded = await probe("https://bridge.orangecat.ch/", {
    "https://bridge.orangecat.ch/": () =>
      new Response(null, { status: 308, headers: { location: "https://causius.orangecat.ch/" } }),
    "https://causius.orangecat.ch/": page(200),
  });
  assert.equal(forwarded.ok, true);
  assert.equal(forwarded.finalUrl, "https://causius.orangecat.ch/");

  // Loki's guard said no: the site was never asked, so it is not down.
  const refused = await probe("https://other.orangecat.ch/");
  assert.equal(wasNotChecked(refused.error), true);
  assert.equal(siteOkOf(refused.ok, refused.error), null);
  const refusedCheck = { url: refused.requestedUrl, status: null, error: refused.error, at };
  const row = projectListLine({
    attrs: {},
    liveUrl: refused.requestedUrl,
    siteOk: siteOkOf(refused.ok, refused.error),
    siteCheck: refusedCheck,
  });
  assert.deepEqual(row, { text: "Could not check other.orangecat.ch", tone: null });

  // Silence, a name with no address, and a circle of redirects are all down.
  for (const [url, routes] of [
    ["https://silent.example/", {}],
    ["https://gone.example/", {}],
    [
      "https://loop.example/",
      {
        "https://loop.example/": () =>
          new Response(null, { status: 302, headers: { location: "https://loop.example/" } }),
      },
    ],
  ] as const) {
    const seen = await probe(url, routes);
    assert.equal(siteOkOf(seen.ok, seen.error), false, url);
  }

  const check = { url: "https://shop.example/", status: 503, error: null, at };
  assert.match(siteDownLine(check), /^Site is down: shop\.example answered 503/);
  assert.match(
    siteDownLine({ ...check, status: null, error: "connect ETIMEDOUT" }),
    /shop\.example did not answer/,
  );
  assert.equal(siteUpLine({ ...check, status: 401 }), "Live, asks for a sign-in");
  assert.equal(siteUpLine(null), "Live");

  // A refused check is not hurried like a site that is down.
  const now = Date.now();
  const seenAt = new Date(now - 10 * 60_000);
  const site = (projectId: string, error: string | null) => ({
    projectId,
    liveUrl: "https://x.example",
    snapshot: { ok: false, error, checkedAt: seenAt },
  });
  assert.deepEqual(
    sitesDue([site("refused", refused.error), site("down", "connect ETIMEDOUT")], now).map(
      (s) => s.projectId,
    ),
    ["down"],
  );
  console.log("✓ site-down");
}

void main();
