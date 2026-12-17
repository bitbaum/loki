/**
 * PATCH /api/atlas/site and the Atlas probe must never make Loki's box fetch
 * an address only the box can reach (lib/public-fetch.ts). A tenant types the
 * URL; without the guard, `http://127.0.0.1:18789` (the gateway), `:2019`
 * (Caddy's admin API) or the cloud metadata address would be fetched and its
 * title and links shown back.
 *
 * Pins, with the transport and DNS as recorded fakes, that every one of these
 * is refused WITHOUT the private target ever being fetched: 127.0.0.1,
 * localhost, 10.x, 169.254.169.254, [::1], a v4-mapped loopback, :18789,
 * :2019, a name that resolves privately, and a public page that redirects to
 * 127.0.0.1 (or to a name that resolves privately). A public URL is fetched.
 * The preview image a page names goes through the same gate, and the route
 * refuses a private URL before it is stored.
 *
 * Run: npx tsx scripts/test/atlas-ssrf.ts
 */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";
import { checkPublicUrl, fetchPublicUrl, PublicFetchRefused } from "@/lib/public-fetch";
import { probeSite, verifyPreviewImage } from "@/lib/atlas/probe";
import { isPrivateAddress } from "@/lib/private-address";
import { judgePublicAnswers, vetPublicUrl } from "@/lib/public-fetch";
import { readFileSync } from "node:fs";

// verify-live imports the db module; nothing here touches it.
process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
// The co-hosted sites come from a fixture Caddy config, never the box's own
// (lib/own-site-hosts.ts; scripts/test/own-host-guard.ts covers the rest).
process.env.LOKI_CADDYFILE = "scripts/test/fixtures/caddy-own-hosts/Caddyfile";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const PRIVATE_URLS = [
  "http://127.0.0.1/",
  "http://127.0.0.1:18789/",
  "https://localhost/",
  "http://localhost:3000/",
  "http://10.0.0.5/admin",
  "http://192.168.1.1/",
  "http://172.16.0.1/",
  "http://169.254.169.254/latest/meta-data/",
  "http://[::1]/",
  "http://[::ffff:127.0.0.1]/",
  "http://[fd00::1]/",
  "http://[fe80::1]/",
  "http://0.0.0.0/",
  "https://example.com:18789/",
  "http://example.com:2019/config/",
  "http://example.com:22/",
  "http://example.com:8080/",
  "https://example.com:8443/",
  "http://example.com:3000/",
  "http://167.233.22.31/",
  "http://167.233.22.31:33081/",
  "https://188.245.155.231/",
  "http://[::ffff:167.233.22.31]/",
  "http://[64:ff9b::a7e9:161f]/",
  "http://[64:ff9b::127.0.0.1]/",
  "http://[64:ff9b::a9fe:a9fe]/",
  "http://[2002:7f00:1::]/",
  "http://[2002:a00:5::1]/",
  "http://[::127.0.0.1]/",
  "http://[::a00:5]/",
  "http://user:pw@example.com/",
  "ftp://example.com/",
  "file:///etc/passwd",
  "http://box.internal/",
  "http://nas.local/",
];

/** DNS: example names are public; *.rebind.test answers privately. */
const lookup = async (host: string) => {
  if (host.endsWith("rebind.test")) return [{ address: "127.0.0.1", family: 4 }];
  if (host.endsWith("box.test")) return [{ address: "167.233.22.31", family: 4 }];
  if (host.endsWith("nat64.test")) return [{ address: "64:ff9b::7f00:1", family: 6 }];
  if (host.endsWith("6to4.test")) return [{ address: "2002:a9fe:a9fe::1", family: 6 }];
  if (host.endsWith("orangecat.ch")) return [{ address: "167.233.22.31", family: 4 }];
  if (host.endsWith("intranet.test"))
    return [{ address: "93.184.216.34" }, { address: "10.1.2.3" }];
  return [{ address: "93.184.216.34", family: 4 }];
};

type Hit = { url: string; redirect?: RequestRedirect };
function transport(routes: Record<string, () => Response>) {
  const hits: Hit[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    hits.push({ url, redirect: init.redirect });
    const route = routes[url];
    if (!route) throw new Error(`unexpected fetch ${url}`);
    return route();
  };
  return { hits, fetchImpl };
}
const html = (body: string) =>
  new Response(body, { status: 200, headers: { "content-type": "text/html" } });
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

const isPrivateHit = (h: Hit) =>
  /127\.0\.0\.1|localhost|10\.0\.0\.5|169\.254|\[::1\]|:18789|:2019|rebind|intranet/.test(h.url);

console.log("atlas-ssrf:");

async function main() {
  await check(
    "every private, loopback, link-local, LAN, control-port or odd URL is refused before any network",
    async () => {
      for (const url of PRIVATE_URLS) {
        assert.equal(checkPublicUrl(url).ok, false, `${url} should be refused`);
        const t = transport({});
        await assert.rejects(
          () => fetchPublicUrl(url, {}, { lookup, fetchImpl: t.fetchImpl }),
          PublicFetchRefused,
          url,
        );
        assert.equal(t.hits.length, 0, `${url} was fetched`);
      }
    },
  );

  await check("a public URL is fetched, with redirects handled by hand", async () => {
    assert.equal(checkPublicUrl("https://example.com/").ok, true);
    const t = transport({ "https://example.com/": () => html("<title>Hi</title>") });
    const { response, url } = await fetchPublicUrl(
      "https://example.com/",
      {},
      { lookup, fetchImpl: t.fetchImpl },
    );
    assert.equal(response.status, 200);
    assert.equal(url, "https://example.com/");
    assert.deepEqual(t.hits, [{ url: "https://example.com/", redirect: "manual" }]);
  });

  await check("a name that resolves to a private address is refused, not fetched", async () => {
    for (const url of ["http://evil.rebind.test/", "https://mixed.intranet.test/"]) {
      const t = transport({});
      await assert.rejects(
        () => fetchPublicUrl(url, {}, { lookup, fetchImpl: t.fetchImpl }),
        PublicFetchRefused,
      );
      assert.equal(t.hits.length, 0);
    }
  });

  await check(
    "a public page redirecting to 127.0.0.1 is refused without touching 127.0.0.1",
    async () => {
      for (const target of [
        "http://127.0.0.1:18789/",
        "http://127.0.0.1/",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]:2019/config/",
        "http://evil.rebind.test/",
        "/../../",
      ]) {
        const start = "https://public.example/";
        const t = transport({
          [start]: () => redirect(target),
          "https://public.example/../../": () => redirect("http://localhost/"),
        });
        await assert.rejects(
          () => fetchPublicUrl(start, {}, { lookup, fetchImpl: t.fetchImpl }),
          PublicFetchRefused,
          target,
        );
        assert.ok(
          !t.hits.some(isPrivateHit),
          `private hop fetched for ${target}: ${JSON.stringify(t.hits)}`,
        );
      }
    },
  );

  await check("public → public redirects are followed; a loop is cut off", async () => {
    const t = transport({
      "http://example.com/": () => redirect("https://www.example.com/"),
      "https://www.example.com/": () => html("ok"),
    });
    const { url } = await fetchPublicUrl(
      "http://example.com/",
      {},
      { lookup, fetchImpl: t.fetchImpl },
    );
    assert.equal(url, "https://www.example.com/");
    const loop = transport({ "https://loop.example/": () => redirect("https://loop.example/") });
    await assert.rejects(
      () => fetchPublicUrl("https://loop.example/", {}, { lookup, fetchImpl: loop.fetchImpl }),
      /Too many redirects/,
    );
  });

  await check("probeSite: a private target is reported as an error and never fetched", async () => {
    for (const url of ["http://127.0.0.1:18789/", "http://169.254.169.254/", "http://[::1]/"]) {
      const t = transport({});
      const result = await probeSite(url, { lookup, fetchImpl: t.fetchImpl });
      assert.equal(result.ok, false);
      assert.ok(result.error, "the refusal is the probe's error");
      assert.equal(t.hits.length, 0);
    }
  });

  await check(
    "probeSite: a public page is read; its preview at 169.254.169.254 is refused, not fetched",
    async () => {
      const t = transport({
        "https://site.example/": () =>
          html(
            '<title>Site</title><meta property="og:image" content="http://169.254.169.254/latest/meta-data/iam">',
          ),
      });
      const result = await probeSite("https://site.example/", { lookup, fetchImpl: t.fetchImpl });
      assert.equal(result.ok, true);
      assert.equal(result.title, "Site");
      assert.equal(result.previewOk, false);
      assert.deepEqual(
        t.hits.map((h) => h.url),
        ["https://site.example/"],
      );
    },
  );

  await check(
    "verifyPreviewImage: public image passes, a redirect to loopback does not",
    async () => {
      const ok = transport({
        "https://cdn.example/a.png": () =>
          new Response("x", { status: 206, headers: { "content-type": "image/png" } }),
      });
      assert.equal(
        await verifyPreviewImage("https://cdn.example/a.png", { lookup, fetchImpl: ok.fetchImpl }),
        true,
      );
      const bad = transport({
        "https://cdn.example/b.png": () => redirect("http://127.0.0.1/secret.png"),
      });
      assert.equal(
        await verifyPreviewImage("https://cdn.example/b.png", { lookup, fetchImpl: bad.fetchImpl }),
        false,
      );
      assert.ok(!bad.hits.some(isPrivateHit));
    },
  );

  // ── Item 3b ────────────────────────────────────────────────────────────
  await check("ports: 80 and 443 only", async () => {
    for (const ok of [
      "http://example.com/",
      "https://example.com/",
      "http://example.com:80/",
      "https://example.com:443/",
    ])
      assert.equal(checkPublicUrl(ok).ok, true, ok);
    for (const bad of [
      "http://example.com:8080/",
      "https://example.com:1024/",
      "https://example.com:65535/",
      "http://example.com:443/x",
      "https://example.com:80/",
    ])
      assert.equal(
        checkPublicUrl(bad).ok,
        bad === "http://example.com:443/x" || bad === "https://example.com:80/",
        bad,
      );
  });

  await check(
    "our own public IPs are refused: literal, embedded, and as a DNS answer",
    async () => {
      for (const url of [
        "http://167.233.22.31:33081/",
        "http://188.245.155.231/",
        "http://[::ffff:a7e9:161f]/",
      ]) {
        const t = transport({});
        await assert.rejects(
          () => fetchPublicUrl(url, {}, { lookup, fetchImpl: t.fetchImpl }),
          PublicFetchRefused,
        );
        assert.equal(t.hits.length, 0, url);
      }
      const t = transport({});
      await assert.rejects(
        () => fetchPublicUrl("https://evil.box.test/", {}, { lookup, fetchImpl: t.fetchImpl }),
        /Loki's own server/,
      );
      assert.equal(t.hits.length, 0);
      assert.match(
        judgePublicAnswers("x.example", [{ address: "188.245.155.231" }]) ?? "",
        /own server/,
      );
      // A redirect to the box is refused on the hop.
      const r = transport({
        "https://public.example/": () => redirect("http://167.233.22.31:33081/"),
      });
      await assert.rejects(
        () => fetchPublicUrl("https://public.example/", {}, { lookup, fetchImpl: r.fetchImpl }),
        PublicFetchRefused,
      );
      assert.ok(!r.hits.some((h) => h.url.includes("167.233")));
    },
  );

  await check(
    "a site Caddy serves may resolve to the box: https on 443 only, never by suffix",
    async () => {
      const t = transport({ "https://kivvi.orangecat.ch/": () => html("<title>Kivvi</title>") });
      const { response } = await fetchPublicUrl(
        "https://kivvi.orangecat.ch/",
        {},
        { lookup, fetchImpl: t.fetchImpl },
      );
      assert.equal(response.status, 200);
      const https443 = { protocol: "https:" as const, port: 443, servername: "kivvi.orangecat.ch" };
      assert.equal(
        judgePublicAnswers("kivvi.orangecat.ch", [{ address: "167.233.22.31" }], https443),
        null,
      );
      assert.notEqual(
        judgePublicAnswers("kivvi.orangecat.ch", [{ address: "167.233.22.31" }]),
        null,
        "no target, no exception",
      );
      assert.notEqual(
        judgePublicAnswers("orangecat.ch.evil.example", [{ address: "167.233.22.31" }], {
          ...https443,
          servername: "orangecat.ch.evil.example",
        }),
        null,
      );
      // The old suffix rule is gone: a name under orangecat.ch that Caddy does
      // not serve, or one reached over plain http, is the box like any other.
      for (const url of ["https://unlisted.orangecat.ch/", "http://kivvi.orangecat.ch/"]) {
        const r = transport({});
        await assert.rejects(
          () => fetchPublicUrl(url, {}, { lookup, fetchImpl: r.fetchImpl }),
          /own server/,
          url,
        );
        assert.equal(r.hits.length, 0, url);
      }
      assert.equal(
        checkPublicUrl("http://kivvi.orangecat.ch:33081/").ok,
        false,
        "never a side port",
      );
      assert.notEqual(
        judgePublicAnswers("kivvi.orangecat.ch", [{ address: "127.0.0.1" }], https443),
        null,
        "never private",
      );
    },
  );

  await check(
    "NAT64, 6to4, IPv4-compatible (and SIIT) count as private when they carry a private IPv4",
    () => {
      for (const ip of [
        "64:ff9b::127.0.0.1",
        "64:ff9b::7f00:1",
        "64:ff9b::a9fe:a9fe",
        "64:ff9b::a00:1",
        "2002:7f00:1::",
        "2002:a00:1::1",
        "2002:c0a8:101::1",
        "::127.0.0.1",
        "::7f00:1",
        "::a00:5",
        "::ffff:0:127.0.0.1",
        "::ffff:a00:1",
        "64:ff9b:1::1",
        "fe80::1%eth0",
        "zz::1",
      ])
        assert.equal(isPrivateAddress(ip), true, ip);
      for (const ip of [
        "64:ff9b::808:808",
        "2002:808:808::1",
        "::8.8.8.8",
        "2606:4700::1111",
        "2a01:4f8::1",
      ])
        assert.equal(isPrivateAddress(ip), false, ip);
    },
  );

  await check(
    "names answering NAT64 or 6to4 of a private IPv4 are refused before any fetch",
    async () => {
      for (const host of ["a.nat64.test", "a.6to4.test"]) {
        const v = await vetPublicUrl(`https://${host}/`, { lookup });
        assert.equal(v.ok, false, host);
      }
    },
  );

  const { readPage } = await import("@/lib/feedback/verify-live");
  await check("verify-live: the live page goes through public-fetch", async () => {
    const t = transport({ "https://site.example/": () => html("<main>Hello there</main>") });
    assert.ok(
      (await readPage("https://site.example/", { lookup, fetchImpl: t.fetchImpl }))?.includes(
        "Hello",
      ),
    );
    const bad = transport({ "https://site.example/a": () => redirect("http://169.254.169.254/") });
    assert.equal(
      await readPage("https://site.example/a", { lookup, fetchImpl: bad.fetchImpl }),
      null,
    );
    assert.ok(!bad.hits.some(isPrivateHit));
    assert.equal(
      await readPage("http://127.0.0.1:18789/", { lookup, fetchImpl: transport({}).fetchImpl }),
      null,
    );
    assert.doesNotMatch(
      readFileSync("src/lib/feedback/verify-live.ts", "utf8"),
      /await fetch\(url/,
    );
  });

  const { probeAddressWith } = await import("@/lib/widget-chat/reachable");
  await check(
    "widget-chat/reachable: a private or box address is down and never fetched; a 3xx is an answer",
    async () => {
      for (const url of [
        "http://127.0.0.1:3000/",
        "http://167.233.22.31:33081/",
        "https://evil.box.test/",
      ]) {
        const t = transport({});
        assert.equal(await probeAddressWith(url, { lookup, fetchImpl: t.fetchImpl }), false, url);
        assert.equal(t.hits.length, 0, url);
      }
      const t = transport({ "https://moved.example/": () => redirect("http://127.0.0.1/") });
      assert.equal(
        await probeAddressWith("https://moved.example/", { lookup, fetchImpl: t.fetchImpl }),
        true,
      );
      assert.deepEqual(
        t.hits.map((h) => h.url),
        ["https://moved.example/"],
        "the redirect is not followed",
      );
      assert.doesNotMatch(
        readFileSync("src/lib/widget-chat/reachable.ts", "utf8"),
        /await fetch\(/,
      );
    },
  );

  const { fetchPage } = await import("@/lib/site-consult/fetch-page");
  await check(
    "site-consult: the public judge on every hop, and the guarded transport by default",
    async () => {
      for (const host of ["shop.box.test", "shop.nat64.test", "shop.6to4.test"]) {
        const r = await fetchPage(`https://${host}`, {
          fetchFn: async () => assert.fail(host),
          lookup,
        });
        assert.equal(r.ok, false, host);
      }
      const hops: string[] = [];
      const r = await fetchPage("https://public.ch", {
        lookup,
        fetchFn: async (url) => {
          hops.push(url);
          return redirect("https://public.ch:8443/");
        },
      });
      assert.equal(r.ok, false);
      assert.deepEqual(hops, ["https://public.ch/"], "a side-port hop is refused, not fetched");
      const src = readFileSync("src/lib/site-consult/fetch-page.ts", "utf8");
      assert.match(
        src,
        /deps\.fetchFn \?\? \(publicTransport as FetchLike\)/,
        "rebinding: connect-time dialer",
      );
      assert.match(src, /judgePublicAnswers\(host, answers, targetOf\(target\)\)/);
    },
  );

  // ── The route: refused before it is stored ────────────────────────────
  const state = { saved: [] as string[] };
  const mocks: Record<string, string> = {
    "@/lib/session": "export async function getSessionUserId() { return 'u1'; }",
    "@/db/queries/atlas":
      "export async function setProjectLiveUrl(u, p, url) { state.saved.push(url); return true; } export async function saveSiteSnapshot() {}",
    "@/lib/atlas/probe": "export async function probeSite(url) { return { ok: true }; }",
  };
  const bundled = await build({
    entryPoints: ["src/app/api/atlas/site/route.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: mocks[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} as { PATCH: (req: Request) => Promise<Response> } };
  vm.runInNewContext(bundled.outputFiles[0].text, {
    module: mod,
    exports: mod.exports,
    require: createRequire(import.meta.url),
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
    AbortSignal,
  });
  const patch = (liveUrl: string) =>
    mod.exports.PATCH(
      new Request("http://localhost/api/atlas/site", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: "00000000-0000-4000-8000-000000000001", liveUrl }),
      }),
    );

  await check("route: a private URL is refused (400) and never stored", async () => {
    for (const url of [
      "http://127.0.0.1:18789",
      "127.0.0.1",
      "localhost:3000",
      "http://10.0.0.5",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "https://example.com:2019",
      "https://example.com:18789",
      "https://example.com:8443",
      "http://167.233.22.31:33081",
      "http://[64:ff9b::127.0.0.1]",
    ]) {
      state.saved = [];
      const res = await patch(url);
      assert.equal(res.status, 400, url);
      assert.equal(state.saved.length, 0, `${url} was stored`);
    }
  });

  console.log(`\n${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
