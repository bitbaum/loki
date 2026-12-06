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
  "http://user:pw@example.com/",
  "ftp://example.com/",
  "file:///etc/passwd",
  "http://box.internal/",
  "http://nas.local/",
];

/** DNS: example names are public; *.rebind.test answers privately. */
const lookup = async (host: string) => {
  if (host.endsWith("rebind.test")) return [{ address: "127.0.0.1", family: 4 }];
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
    assert.equal(checkPublicUrl("http://example.com:8080/x").ok, true);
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
