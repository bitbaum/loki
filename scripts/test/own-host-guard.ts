/**
 * Co-hosted public domains (DLE-65, hotfix 2026-12-13): a name that resolves
 * to the box is fetched only when Caddy serves it as a public https site
 * (lib/own-site-hosts.ts reads the config), over https on 443, by name (SNI),
 * and every redirect hop is judged again (lib/public-fetch.ts). Heidi moved
 * to fragheidi.ch, served by the same Caddy; refusing it blinded the Atlas,
 * the fix check and the concierge, and refused its live URL on the Site tab.
 *
 * Pins, with DNS and the transport as recorded fakes and the vhost list read
 * from a fixture Caddyfile with imports (scripts/test/fixtures/caddy-own-hosts):
 * - fragheidi.ch, www.fragheidi.ch and served *.orangecat.ch names are
 *   allowed, and heidi.orangecat.ch → fragheidi.ch is followed to the end;
 * - still refused, never fetched: http to the box, side ports, a literal box
 *   address, a box name Caddy does not serve, a served name that answers
 *   privately, localhost, loopback, metadata, LAN, and redirects into any;
 * - the list follows the config: a vhost added to it is allowed, and an
 *   unreadable config allows nothing extra (one log line);
 * - the connect-time judge sees the connection's scheme, port and SNI;
 * - each caller still goes through the guard: verify-live, the Atlas probe,
 *   site-consult, widget reachable, the widget install route, the Atlas site
 *   route.
 *
 * Run: npx tsx scripts/test/own-host-guard.ts
 */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import vm from "node:vm";
import {
  fetchPublicUrl,
  judgePublicAnswers,
  PublicFetchRefused,
  publicTransport,
  targetOf,
  vetPublicUrl,
} from "@/lib/public-fetch";
import {
  httpsHostOf,
  matchesServedHost,
  parseCaddyfile,
  readServedHosts,
  resetServedHostsCache,
  servedHttpsHosts,
} from "@/lib/own-site-hosts";
import { connectTargetOf, guardedDispatcher } from "@/lib/models/endpoint-guard";

const FIXTURE = resolve("scripts/test/fixtures/caddy-own-hosts");
process.env.LOKI_CADDYFILE = join(FIXTURE, "Caddyfile");
process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.LOKI_SITES_IP;

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const BOX = "167.233.22.31";
/** DNS: our sites answer with the box; *.lan.test privately; others publicly. */
const answersFor = (host: string): Array<{ address: string; family: number }> => {
  const h = host.toLowerCase();
  if (h === "internal.fragheidi.ch") return [{ address: "10.0.0.5", family: 4 }];
  if (h === "loop.fragheidi.ch") return [{ address: "127.0.0.1", family: 4 }];
  if (h === "meta.fragheidi.ch") return [{ address: "169.254.169.254", family: 4 }];
  if (h.endsWith("lan.test")) return [{ address: "192.168.1.10", family: 4 }];
  if (
    h.endsWith("fragheidi.ch") ||
    h.endsWith("orangecat.ch") ||
    h.endsWith("sinktattoo.com") ||
    h.endsWith("box.test")
  )
    return [{ address: BOX, family: 4 }];
  return [{ address: "93.184.216.34", family: 4 }];
};
const lookup = async (host: string) => answersFor(host);

type Hit = { url: string };
function transport(routes: Record<string, () => Response>) {
  const hits: Hit[] = [];
  const fetchImpl = async (url: string) => {
    hits.push({ url });
    const route = routes[url];
    if (!route) throw new Error(`unexpected fetch ${url}`);
    return route();
  };
  return { hits, fetchImpl };
}
const html = (body: string) =>
  new Response(body, { status: 200, headers: { "content-type": "text/html" } });
const redirect = (to: string, status = 301) =>
  new Response(null, { status, headers: { location: to } });

const ALLOWED = [
  "https://fragheidi.ch/",
  "https://www.fragheidi.ch/",
  "https://fragheidi.ch:443/",
  "https://heidi.orangecat.ch/",
  "https://causius.orangecat.ch/",
  "https://kivvi.orangecat.ch/",
  "https://sinktattoo.com/",
  "https://anna.hirnli.orangecat.ch/",
];

const BLOCKED = [
  "http://fragheidi.ch/",
  "http://fragheidi.ch:80/",
  "https://fragheidi.ch:8443/",
  "https://fragheidi.ch:33081/",
  "http://fragheidi.ch:33081/",
  `https://${BOX}/`,
  `http://${BOX}/`,
  "https://[::ffff:167.233.22.31]/",
  "https://[64:ff9b::a7e9:161f]/",
  "https://188.245.155.231/",
  "https://notserved.box.test/",
  "https://unlisted.orangecat.ch/",
  "https://a.b.hirnli.orangecat.ch/",
  "https://plain.orangecat.ch/",
  "https://side.orangecat.ch/",
  "https://internal.fragheidi.ch/",
  "https://loop.fragheidi.ch/",
  "https://meta.fragheidi.ch/",
  "https://localhost/",
  "http://localhost:3000/",
  "https://127.0.0.1/",
  "http://169.254.169.254/latest/meta-data/",
  "http://10.0.0.5/",
  "http://192.168.1.1/",
  "https://nas.lan.test/",
];

console.log("own-host-guard:");

async function main() {
  await check("the vhost list is read from the Caddyfile and every file it imports", () => {
    resetServedHostsCache();
    const hosts = new Set(readServedHosts(process.env.LOKI_CADDYFILE!));
    for (const h of [
      "bridge.orangecat.ch",
      "loki.orangecat.ch",
      "causius.orangecat.ch",
      "*.hirnli.orangecat.ch",
      "fragheidi.ch",
      "www.fragheidi.ch",
      "heidi.orangecat.ch",
      "internal.fragheidi.ch",
      "sinktattoo.com",
      "www.sinktattoo.com",
      "kivvi.orangecat.ch",
    ])
      assert.ok(hosts.has(h), h);
    for (const h of ["plain.orangecat.ch", "side.orangecat.ch", BOX, "access_log", ""])
      assert.ok(!hosts.has(h), `${h} is not an https vhost`);
    assert.equal(hosts.size, 11, [...hosts].join(" "));
  });

  await check("an address counts only when it serves https on 443 by name", () => {
    for (const [a, h] of [
      ["fragheidi.ch", "fragheidi.ch"],
      ["https://fragheidi.ch", "fragheidi.ch"],
      ["fragheidi.ch:443", "fragheidi.ch"],
      ["FragHeidi.CH.", "fragheidi.ch"],
      ["*.hirnli.orangecat.ch", "*.hirnli.orangecat.ch"],
    ] as const)
      assert.equal(httpsHostOf(a), h, a);
    for (const a of [
      "http://fragheidi.ch",
      "fragheidi.ch:80",
      "fragheidi.ch:8443",
      "https://",
      ":443",
      "*",
      "*.*.orangecat.ch",
      "a.*.orangecat.ch",
      "167.233.22.31",
      "[::1]",
      "localhost",
      "{$SITE_HOST}",
      "(snippet)",
    ])
      assert.equal(httpsHostOf(a), null, a);
    // A wildcard covers one label only, as Caddy and the certificate do.
    assert.equal(matchesServedHost("anna.hirnli.orangecat.ch", ["*.hirnli.orangecat.ch"]), true);
    assert.equal(matchesServedHost("a.b.hirnli.orangecat.ch", ["*.hirnli.orangecat.ch"]), false);
    assert.equal(matchesServedHost("hirnli.orangecat.ch", ["*.hirnli.orangecat.ch"]), false);
    assert.equal(matchesServedHost("fragheidi.ch.evil.example", ["fragheidi.ch"]), false);
    // Snippets and placeholders inside blocks are not addresses; braces must balance.
    assert.deepEqual(
      parseCaddyfile(
        '(x) {\n\tfoo\n}\na.example {\n\tredir https://b.example{uri}\n\trespond "}"\n}\n',
      ).hosts,
      ["a.example"],
    );
    assert.throws(() => parseCaddyfile("a.example {\n\trespond hi\n"));
    assert.throws(() => parseCaddyfile("a.example {\n}\n}\n"));
  });

  await check("the judge: a served name on the box passes only over https:443 by name", () => {
    const box = [{ address: BOX }];
    const https = (host: string) => targetOf(new URL(`https://${host}/`));
    assert.equal(judgePublicAnswers("fragheidi.ch", box, https("fragheidi.ch")), null);
    assert.equal(judgePublicAnswers("www.fragheidi.ch", box, https("www.fragheidi.ch")), null);
    const refused = (why: string | null) => assert.match(why ?? "", /own server/);
    refused(judgePublicAnswers("fragheidi.ch", box));
    refused(judgePublicAnswers("fragheidi.ch", box, targetOf(new URL("http://fragheidi.ch/"))));
    refused(
      judgePublicAnswers("fragheidi.ch", box, {
        protocol: "https:",
        port: 8443,
        servername: "fragheidi.ch",
      }),
    );
    refused(
      judgePublicAnswers("fragheidi.ch", box, { protocol: "https:", port: 443, servername: "" }),
    );
    refused(
      judgePublicAnswers("fragheidi.ch", box, {
        protocol: "https:",
        port: 443,
        servername: "evil.example",
      }),
    );
    refused(judgePublicAnswers("notserved.box.test", box, https("notserved.box.test")));
    refused(judgePublicAnswers(BOX, box, { protocol: "https:", port: 443, servername: BOX }));
    assert.match(
      judgePublicAnswers(
        "fragheidi.ch",
        [{ address: BOX }, { address: "10.0.0.5" }],
        https("fragheidi.ch"),
      ) ?? "",
      /private network/,
    );
    assert.match(
      judgePublicAnswers(
        "internal.fragheidi.ch",
        [{ address: "10.0.0.5" }],
        https("internal.fragheidi.ch"),
      ) ?? "",
      /private network/,
    );
    // Public sites elsewhere are untouched, http on 80 included.
    assert.equal(judgePublicAnswers("example.com", [{ address: "93.184.216.34" }]), null);
  });

  await check("allowed: our co-hosted https sites are fetched", async () => {
    for (const url of ALLOWED) {
      const t = transport({ [new URL(url).toString()]: () => html("<title>ok</title>") });
      const { response } = await fetchPublicUrl(url, {}, { lookup, fetchImpl: t.fetchImpl });
      assert.equal(response.status, 200, url);
      assert.equal((await vetPublicUrl(url, { lookup })).ok, true, url);
    }
    // Public sites on other servers keep working, http on port 80 included.
    const t = transport({ "http://example.com/": () => html("ok") });
    await fetchPublicUrl("http://example.com/", {}, { lookup, fetchImpl: t.fetchImpl });
  });

  await check("heidi.orangecat.ch → fragheidi.ch is followed to the end", async () => {
    const t = transport({
      "https://heidi.orangecat.ch/": () => redirect("https://fragheidi.ch/"),
      "https://fragheidi.ch/": () => redirect("https://www.fragheidi.ch/start", 308),
      "https://www.fragheidi.ch/start": () => html("<title>Heidi</title>"),
    });
    const { response, url } = await fetchPublicUrl(
      "https://heidi.orangecat.ch/",
      {},
      { lookup, fetchImpl: t.fetchImpl },
    );
    assert.equal(response.status, 200);
    assert.equal(url, "https://www.fragheidi.ch/start");
    assert.equal(t.hits.length, 3);
  });

  await check("blocked: refused before any fetch", async () => {
    for (const url of BLOCKED) {
      const t = transport({});
      await assert.rejects(
        () => fetchPublicUrl(url, {}, { lookup, fetchImpl: t.fetchImpl }),
        PublicFetchRefused,
        url,
      );
      assert.equal(t.hits.length, 0, `${url} was fetched`);
    }
  });

  await check("a redirect from an allowed host into any blocked target is refused", async () => {
    for (const target of BLOCKED) {
      const t = transport({ "https://fragheidi.ch/go": () => redirect(target, 302) });
      await assert.rejects(
        () => fetchPublicUrl("https://fragheidi.ch/go", {}, { lookup, fetchImpl: t.fetchImpl }),
        PublicFetchRefused,
        target,
      );
      assert.deepEqual(
        t.hits.map((h) => h.url),
        ["https://fragheidi.ch/go"],
        `only the first hop is fetched for ${target}`,
      );
    }
  });

  await check("the list follows the config: an added vhost is allowed", () => {
    const dir = mkdtempSync(join(tmpdir(), "own-hosts-"));
    try {
      cpSync(FIXTURE, dir, { recursive: true });
      process.env.LOKI_CADDYFILE = join(dir, "Caddyfile");
      resetServedHostsCache();
      const target = targetOf(new URL("https://newsite.example/"));
      const box = [{ address: BOX }];
      assert.notEqual(judgePublicAnswers("newsite.example", box, target), null);
      writeFileSync(
        join(dir, "apps.d", "newsite.caddy"),
        "newsite.example {\n\treverse_proxy 127.0.0.1:3999\n}\n",
      );
      resetServedHostsCache();
      assert.equal(judgePublicAnswers("newsite.example", box, target), null);
      assert.equal(
        judgePublicAnswers("fragheidi.ch", box, targetOf(new URL("https://fragheidi.ch/"))),
        null,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
      process.env.LOKI_CADDYFILE = join(FIXTURE, "Caddyfile");
      resetServedHostsCache();
    }
  });

  await check("an unreadable or broken config allows nothing extra, with one log line", () => {
    const dir = mkdtempSync(join(tmpdir(), "own-hosts-bad-"));
    const warn = console.warn;
    const logged: string[] = [];
    console.warn = (...a: unknown[]) => void logged.push(a.join(" "));
    const box = [{ address: BOX }];
    const target = targetOf(new URL("https://fragheidi.ch/"));
    try {
      const cases: Array<[string, () => void]> = [
        ["missing", () => {}],
        ["broken", () => writeFileSync(join(dir, "Caddyfile"), "fragheidi.ch {\n\trespond hi\n")],
        [
          "missing import",
          () => writeFileSync(join(dir, "Caddyfile"), "fragheidi.ch {\n}\nimport nowhere.caddy\n"),
        ],
      ];
      for (const [name, setup] of cases) {
        setup();
        process.env.LOKI_CADDYFILE = join(dir, "Caddyfile");
        resetServedHostsCache();
        logged.length = 0;
        for (let i = 1; i <= 3; i++) {
          // Each read is two cache lifetimes after the last: the config is read
          // again every time, and the same failure is still logged once.
          servedHttpsHosts(Date.now() + i * 120_000);
          assert.match(judgePublicAnswers("fragheidi.ch", box, target) ?? "", /own server/, name);
        }
        assert.equal(logged.length, 1, `${name}: ${logged.join(" | ")}`);
        assert.match(logged[0]!, /Caddy config unreadable/);
      }
    } finally {
      console.warn = warn;
      rmSync(dir, { recursive: true, force: true });
      process.env.LOKI_CADDYFILE = join(FIXTURE, "Caddyfile");
      resetServedHostsCache();
    }
  });

  await check(
    "connect time: the dialer's judge sees the connection's scheme, port and SNI",
    async () => {
      assert.deepEqual(
        connectTargetOf({ hostname: "fragheidi.ch", protocol: "https:", port: "" }),
        {
          protocol: "https:",
          port: 443,
          servername: "fragheidi.ch",
        },
      );
      assert.deepEqual(
        connectTargetOf({ hostname: "fragheidi.ch", protocol: "http:", port: "33081" }),
        { protocol: "http:", port: 33081, servername: "" },
      );
      assert.deepEqual(
        connectTargetOf({ hostname: BOX, protocol: "https:", port: 443, servername: null }),
        { protocol: "https:", port: 443, servername: "" },
        "an IP is never an SNI",
      );
      // The real dialer, with DNS faked so nothing leaves the machine: a judge
      // that records what it saw and refuses, so no socket is ever opened.
      const require = createRequire(import.meta.url);
      const dns = require("node:dns") as typeof import("node:dns");
      const realLookup = dns.lookup;
      (dns as { lookup: unknown }).lookup = (
        host: string,
        _o: unknown,
        cb: (e: null, a: Array<{ address: string; family: number }>) => void,
      ) => cb(null, answersFor(host));
      syncBuiltinESMExports();
      const seen: Array<{ host: string; target: unknown }> = [];
      try {
        const dispatcher = await guardedDispatcher((host, _answers, target) => {
          seen.push({ host, target });
          return "refused by the test judge";
        });
        const { fetch: undiciFetch } = await import("undici");
        for (const url of ["https://fragheidi.ch/", "http://fragheidi.ch:33081/"]) {
          await assert.rejects(() =>
            undiciFetch(url, { dispatcher, signal: AbortSignal.timeout(5000) }),
          );
        }
        assert.deepEqual(seen, [
          {
            host: "fragheidi.ch",
            target: { protocol: "https:", port: 443, servername: "fragheidi.ch" },
          },
          { host: "fragheidi.ch", target: { protocol: "http:", port: 33081, servername: "" } },
        ]);
        // And the public judge at connect: http to the box is refused there too.
        await assert.rejects(
          () => publicTransport("http://fragheidi.ch/", { signal: AbortSignal.timeout(5000) }),
          (e: Error) =>
            /own server/.test(String((e as { cause?: Error }).cause?.message ?? e.message)),
        );
        await assert.rejects(
          () =>
            publicTransport("https://notserved.box.test/", { signal: AbortSignal.timeout(5000) }),
          (e: Error) =>
            /own server/.test(String((e as { cause?: Error }).cause?.message ?? e.message)),
        );
      } finally {
        (dns as { lookup: unknown }).lookup = realLookup;
        syncBuiltinESMExports();
      }
    },
  );

  // ── Each caller still goes through the shared guard ─────────────────────────

  const { readPage } = await import("@/lib/feedback/verify-live");
  await check("verify-live: fragheidi.ch is read; http to the box is refused", async () => {
    const t = transport({ "https://fragheidi.ch/": () => html("<main>Frag Heidi</main>") });
    assert.match(
      (await readPage("https://fragheidi.ch/", { lookup, fetchImpl: t.fetchImpl })) ?? "",
      /Frag Heidi/,
    );
    const bad = transport({});
    assert.equal(
      await readPage("http://fragheidi.ch/", { lookup, fetchImpl: bad.fetchImpl }),
      null,
    );
    assert.equal(bad.hits.length, 0);
  });

  const { probeSite } = await import("@/lib/atlas/probe");
  await check(
    "atlas probe: fragheidi.ch is up; a box name Caddy does not serve is refused",
    async () => {
      const t = transport({ "https://fragheidi.ch/": () => html("<title>Frag Heidi</title>") });
      const ok = await probeSite("https://fragheidi.ch/", { lookup, fetchImpl: t.fetchImpl });
      assert.equal(ok.ok, true);
      assert.equal(ok.title, "Frag Heidi");
      const bad = transport({});
      const no = await probeSite("https://notserved.box.test/", {
        lookup,
        fetchImpl: bad.fetchImpl,
      });
      assert.equal(no.ok, false);
      assert.equal(bad.hits.length, 0);
    },
  );

  const { fetchPage } = await import("@/lib/site-consult/fetch-page");
  await check(
    "site-consult: fragheidi.ch is read on its own hop loop; a side port is refused",
    async () => {
      const hops: string[] = [];
      const ok = await fetchPage("https://heidi.orangecat.ch", {
        lookup,
        fetchFn: async (url) => {
          hops.push(url);
          return url === "https://heidi.orangecat.ch/"
            ? redirect("https://fragheidi.ch/")
            : html("<title>Heidi</title>");
        },
      });
      assert.equal(ok.ok, true);
      assert.deepEqual(hops, ["https://heidi.orangecat.ch/", "https://fragheidi.ch/"]);
      for (const [start, to] of [
        ["https://fragheidi.ch", "https://fragheidi.ch:8443/"],
        ["https://fragheidi.ch", "http://fragheidi.ch/"],
        ["https://fragheidi.ch", "https://internal.fragheidi.ch/"],
      ]) {
        const seen: string[] = [];
        const r = await fetchPage(start, {
          lookup,
          fetchFn: async (url) => {
            seen.push(url);
            return redirect(to);
          },
        });
        assert.equal(r.ok, false, to);
        assert.deepEqual(seen, ["https://fragheidi.ch/"], `${to} is never fetched`);
      }
      const plain = await fetchPage("http://fragheidi.ch", {
        lookup,
        fetchFn: async () => assert.fail("fetched"),
      });
      assert.equal(plain.ok, false);
    },
  );

  const { probeAddressWith } = await import("@/lib/widget-chat/reachable");
  await check(
    "widget reachable: fragheidi.ch is a door; the box over a side port is not",
    async () => {
      const t = transport({ "https://www.fragheidi.ch/": () => html("ok") });
      assert.equal(
        await probeAddressWith("https://www.fragheidi.ch/", { lookup, fetchImpl: t.fetchImpl }),
        true,
      );
      const bad = transport({});
      assert.equal(
        await probeAddressWith("https://fragheidi.ch:33081/", { lookup, fetchImpl: bad.fetchImpl }),
        false,
      );
      assert.equal(bad.hits.length, 0);
    },
  );

  // ── The routes, bundled with their seams: DNS and undici are fakes ──────
  // esbuild leaves import("undici") and import("node:dns…") as real
  // dynamic imports, which a vm context cannot run; the plugin below swaps
  // both for these fakes, which read the test's DNS table and record fetches.

  const state = {
    saved: [] as string[],
    origin: null as string | null,
    fetched: [] as string[],
    answersFor,
    html,
  };
  const NET_MOCKS: Record<string, string> = {
    undici:
      "export async function fetch(url) { state.fetched.push(url); return state.html('<title>ok</title>'); } export class Agent {} export function buildConnector() { return () => undefined; }",
    "node:dns": "export function lookup() {} export default { lookup };",
    "node:dns/promises":
      "export async function lookup(host) { return state.answersFor(host); } export default { lookup };",
  };
  const routeRequire = createRequire(import.meta.url);

  async function loadRoute<T>(entry: string, mocks: Record<string, string>): Promise<T> {
    const bundled = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
      packages: "external",
      plugins: [
        {
          name: "seams",
          setup(b) {
            b.onResolve({ filter: /^(@\/|undici$|node:dns(\/promises)?$)/ }, (args) =>
              mocks[args.path] || NET_MOCKS[args.path]
                ? { path: args.path, namespace: "mock" }
                : undefined,
            );
            b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
              contents: mocks[args.path] ?? NET_MOCKS[args.path],
              loader: "js",
            }));
          },
        },
      ],
    });
    const mod = { exports: {} as T };
    vm.runInNewContext(bundled.outputFiles[0]!.text, {
      module: mod,
      exports: mod.exports,
      require: routeRequire,
      state,
      console,
      process,
      Request,
      Response,
      Headers,
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      setTimeout,
      clearTimeout,
      AbortController,
      AbortSignal,
    });
    return mod.exports;
  }

  const site = await loadRoute<{ PATCH: (req: Request) => Promise<Response> }>(
    "src/app/api/atlas/site/route.ts",
    {
      "@/lib/session": "export async function getSessionUserId() { return 'u1'; }",
      "@/db/queries/atlas":
        "export async function setProjectLiveUrl(u, p, url) { state.saved.push(url); return true; } export async function saveSiteSnapshot() {}",
      "@/lib/atlas/probe": "export async function probeSite(url) { return { ok: true }; }",
    },
  );
  const patch = (liveUrl: string) =>
    site.PATCH(
      new Request("http://localhost/api/atlas/site", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000001", liveUrl }),
      }),
    );

  await check(
    "atlas site route: Heidi's live URL can be https://fragheidi.ch; blocked ones are not stored",
    async () => {
      for (const url of ["https://fragheidi.ch", "fragheidi.ch", "https://www.fragheidi.ch/"]) {
        state.saved = [];
        const res = await patch(url);
        assert.equal(res.status, 200, `${url}: ${await res.clone().text()}`);
        assert.equal(state.saved.length, 1, url);
      }
      for (const url of [
        "http://fragheidi.ch",
        "https://fragheidi.ch:8443",
        "https://notserved.box.test",
        "https://internal.fragheidi.ch",
        `https://${BOX}`,
      ]) {
        state.saved = [];
        const res = await patch(url);
        assert.equal(res.status, 400, url);
        assert.equal(state.saved.length, 0, `${url} was stored`);
      }
    },
  );

  const install = await loadRoute<{
    POST: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
  }>("src/app/api/projects/[id]/widget-token/install/route.ts", {
    "@/lib/session": "export async function getApiUserId() { return 'u1'; }",
    "@/db/queries/projects":
      "export async function getProjectCore() { return { name: 'heidi', gitUrl: 'https://example.invalid/heidi.git' }; }",
    "@/db/queries/widget-tokens":
      "export async function getActiveWidgetToken() { return { token: 'tok', origins: [] }; } export async function upsertWidgetToken() { return { token: 'tok', origins: [] }; }",
    "@/lib/inject-core":
      "export async function injectPrompt() { return { status: 200, body: { ok: true } }; }",
    "@/lib/fleet-context": "export function injectWatchUrls() { return {}; }",
    "@/config/executor-copy":
      "export const EXECUTOR_COPY = { honesty: { notificationWhenDone: '' } };",
    "@/lib/email": "export function appUrl() { return 'https://loki.example.invalid'; }",
    "@/lib/feedback/project-site":
      "export async function resolveProjectPublicOrigin() { return state.origin; } export async function resolveProjectRepoTarget() { return { gitUrl: null, dirPath: null }; }",
  });
  const installFor = async (origin: string) => {
    state.origin = origin;
    state.fetched = [];
    const res = await install.POST(
      new Request("http://localhost/api/projects/x/widget-token/install", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "install" }),
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    return { status: res.status, body: (await res.json()) as { siteProbe?: { ok: boolean } } };
  };

  await check(
    "widget install route: fragheidi.ch is probed; a blocked origin is never fetched",
    async () => {
      const ok = await installFor("https://fragheidi.ch");
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.siteProbe?.ok, true);
      assert.deepEqual(state.fetched, ["https://fragheidi.ch/"]);
      for (const origin of [
        "http://fragheidi.ch",
        "https://notserved.box.test",
        "http://127.0.0.1:18789",
      ]) {
        const bad = await installFor(origin);
        assert.equal(bad.status, 422, origin);
        assert.equal(bad.body.siteProbe?.ok, false, origin);
        assert.deepEqual(state.fetched, [], `${origin} was fetched`);
      }
    },
  );

  console.log(`\n${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
