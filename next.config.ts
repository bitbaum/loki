import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { execSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { UNKNOWN_ADDRESS_HEADER } from "./src/config/app-addresses";
import { WIRED_REDIRECTS } from "./src/config/redirects";

// Build-time version stamp — baked into the client bundle as NEXT_PUBLIC_* so
// the UI can show "which build is this" under the logo (and a changelog link).
// SHA is the precise build identity; the package version is the marketing
// semver. Computed once at build; on the box the push-deploy hook builds
// locally then rsyncs, so the SHA reflects the deployed commit. The desktop
// (Loki Desktop) version is read separately at runtime from the User-Agent
// (`FleetRunner/<ver>`, set in desktop/src/main/index.ts).
function buildSha(): string {
  if (process.env.LOKI_BUILD_SHA) return process.env.LOKI_BUILD_SHA;
  try {
    return execSync("git rev-parse --short HEAD", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "dev";
  }
}
const PKG_VERSION = (() => {
  try {
    return (JSON.parse(readFileSync("./package.json", "utf8")) as { version: string }).version;
  } catch {
    return "0.0.0";
  }
})();

/**
 * The folder the bundler may read from. Everywhere a release is built it is
 * the project's own folder, `process.cwd()`.
 *
 * One case needs more, in development only: a worktree whose `node_modules`
 * is a link to another checkout's (how the lanes on a laptop are set up, so
 * that no second copy is installed). Turbopack refuses to follow a link out
 * of its root, so `next dev` could not start there at all. Then the root is
 * the nearest folder that holds both. It is worked out from where the link
 * points; no machine's path is written here (scripts/test/next-config-root).
 */
function projectRoot(): string {
  const cwd = process.cwd();
  if (process.env.NODE_ENV === "production") return cwd;
  try {
    const modules = realpathSync(path.join(cwd, "node_modules"));
    if (modules.startsWith(cwd + path.sep)) return cwd;
    const here = cwd.split(path.sep);
    const there = modules.split(path.sep);
    let shared = 0;
    while (shared < here.length && shared < there.length && here[shared] === there[shared])
      shared += 1;
    return here.slice(0, shared).join(path.sep) || path.sep;
  } catch {
    return cwd;
  }
}
const ROOT = projectRoot();

const SITE_RENDER_FILES = [
  "./node_modules/react/**",
  "./node_modules/react-dom/**",
  "./node_modules/@bitbaum/sitekit/**",
  "./node_modules/.pnpm/react@*/**",
  "./node_modules/.pnpm/react-dom@*/**",
  "./node_modules/.pnpm/scheduler@*/**",
  "./node_modules/.pnpm/@bitbaum+sitekit@*/**",
  "./node_modules/.pnpm/zod@4*/**",
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Pin file tracing to the project dir. Without this, a build run inside a
  // nested git worktree (.claude/worktrees/*) walks up to the outer checkout's
  // lockfile as the inferred workspace root: server.js lands nested inside
  // standalone/ and the traced externals (require-in-the-middle, node-pty)
  // become symlinks that escape the tree — both shipped a broken standalone
  // on 2026-07-28. `npm run build` always runs from the project dir.
  outputFileTracingRoot: ROOT,
  // Only set when it differs: a build, and a checkout with its own
  // node_modules, get exactly what they had before.
  ...(ROOT === process.cwd() ? {} : { turbopack: { root: ROOT } }),
  // node-pty is a native addon (compiled .node) — it must stay external, never
  // bundled by Turbopack/webpack, and only runs in the Node runtime. It backs
  // the LocalPtyExecutor (Loki-owned agent PTYs). See
  // docs/architecture/agent-execution-platform.md.
  // (shiki no longer needs to be external: bip-kit 0.2.1's setHighlighterLoader
  // seam — registered in ThoughtArticleBody — puts the literal import("shiki")
  // in our own code, so the bundler ships it like any other dependency.)
  // playwright drives a real browser from a server route (feedback/page-picture.ts
  // takes the picture Loki reads a shipped fix against, and a preview's tour
  // photographs the live page and the new one); it must stay external like
  // node-pty. Being external is NOT enough to be shipped: the tracer never
  // carried it, so the box's /api/health read pictures.playwright=false from
  // the day the feature shipped until 2026-10-17 and every picture fell back
  // to a link. outputFileTracingIncludes below copies it explicitly.
  serverExternalPackages: ["node-pty", "undici", "playwright"],
  env: {
    NEXT_PUBLIC_APP_VERSION: PKG_VERSION,
    NEXT_PUBLIC_BUILD_SHA: buildSha(),
    // The date locale, for the browser too. APP_LOCALE is a server variable,
    // so a client component formatting a date fell back to the default while
    // the server used the configured one: the same date drawn two ways, and a
    // hydration error on every page that shows one (see lib/constants/locale.ts).
    NEXT_PUBLIC_APP_LOCALE: process.env.APP_LOCALE ?? process.env.LOKI_LOCALE ?? "",
  },
  // An address the proxy marked as nothing is the page-not-found page, before
  // any page of that name is looked for (src/config/app-addresses.ts).
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/:path*",
          has: [{ type: "header", key: UNKNOWN_ADDRESS_HEADER }],
          destination: "/page-not-found",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    // Assembled so the repo carries no literal of the retired product name.
    const OLD = ["fleet", "crown"].join("");
    return [
      // Old addresses of app pages, from the one table (redesign PRD
      // section 4). Only rows whose new place already does what the old page
      // did are wired; the rest keep their page until that is true.
      ...WIRED_REDIRECTS.map((row) => ({
        source: row.from,
        destination: row.to,
        permanent: row.permanent,
      })),
      // The product was renamed on 2026-09-14; three article slugs carried the
      // old name and had been shared. Keep the links alive.
      {
        source: `/thoughts/from-idea-to-first-commit-the-${OLD}-bootstrap-loop`,
        destination: "/thoughts/from-idea-to-first-commit-the-loki-bootstrap-loop",
        permanent: true,
      },
      {
        source: `/thoughts/from-polling-to-listening-${OLD}-v0-6`,
        destination: "/thoughts/from-polling-to-listening-loki-v0-6",
        permanent: true,
      },
      {
        source: `/thoughts/the-levelsio-pattern-productized-who-${OLD}-is-for`,
        destination: "/thoughts/the-levelsio-pattern-productized-who-loki-is-for",
        permanent: true,
      },
      // The desktop app is Loki Desktop; one essay's address carried its
      // earlier name (owner, 24 Dec 2026). Same rule: no literal of it here.
      {
        source: `/thoughts/the-local-${["fleet", "runner"].join("-")}-and-remote-control-plane-architecture`,
        destination: "/thoughts/loki-desktop-and-the-remote-control-plane-architecture",
        permanent: true,
      },
    ];
  },
  async headers() {
    // Security headers on every response. Shape follows the fleet reference
    // implementation, aoz-begleitung/next.config.js. Everything in this list is
    // inert for rendering: it constrains sniffing, framing, referrer detail,
    // transport and device APIs — never what a page is allowed to load.
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      // SAMEORIGIN is safe for the embeddable feedback widget. widget/main.ts
      // mounts a shadow-DOM host into the CUSTOMER page's own <body>
      // (attachShadow + document.body.appendChild) — Loki serves no document
      // that is framed on a customer site, and there is no iframe anywhere in
      // widget/ or src/. /api/widget-boot and the ingest API are cross-origin
      // fetches; framing rules do not touch CORS, and those routes keep setting
      // their own Access-Control-* headers.
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      // microphone=(self) — deliberately NOT the empty `microphone=()`. An
      // empty allowlist denies the feature to EVERY origin including this one,
      // so the browser never prompts and getUserMedia rejects immediately with
      // NotAllowedError. That would silently kill speak-to-report in the
      // dogfood widget (widget/voice.ts) and the app's own dictation
      // (chatkit's Composer and DictationField microphones, voice mode).
      // orangecat.ch shipped the empty form once and had to undo it for exactly
      // this reason. camera and geolocation stay fully denied — nothing here
      // uses them.
      { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
      // REPORT-ONLY on purpose, and it must stay that way until it has been
      // observed. An enforcing Content-Security-Policy blocks SILENTLY: a
      // policy one source short breaks a stylesheet, an image or a third-party
      // script with nothing on screen to explain it. Report-Only asks the
      // browser to report what WOULD have been blocked and block nothing, so
      // this header cannot change how any page looks or behaves.
      //
      // What has to be observed before it could ever become an enforcing
      // `Content-Security-Policy`:
      //   1. a report sink is actually wired up (report-to / report-uri, e.g.
      //      via the Sentry tunnel at /monitoring) — today nothing collects
      //      these reports, so the header is a placeholder for that work;
      //   2. zero violations over real traffic covering the authenticated
      //      shell, /docs/feedback-widget and the widget itself, the Sentry
      //      tunnel, and the markdown content pages (/thoughts, /whitepaper);
      //   3. 'unsafe-inline' and 'unsafe-eval' replaced by per-request nonces —
      //      while they are present script-src is largely decorative.
      {
        key: "Content-Security-Policy-Report-Only",
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https:",
          "font-src 'self' data:",
          "media-src 'self' blob: data:",
          "connect-src 'self' https://*.sentry.io",
          "frame-src 'self'",
          "frame-ancestors 'self'",
          "base-uri 'self'",
          "form-action 'self'",
          "object-src 'none'",
        ].join("; "),
      },
    ];

    return [
      { source: "/(.*)", headers: securityHeaders },
      // An invite link carries its token in the path: no page reached from it
      // may learn the URL, not even this site's own (Skif DLE-24 S8). Listed
      // AFTER the catch-all so this Referrer-Policy wins.
      ...["/invite", "/invite/:path*"].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  outputFileTracingExcludes: {
    "/api/agent/launch": ["./next.config.ts"],
    "/api/system/doctor": ["./next.config.ts"],
    // CRITICAL — without this glob the standalone build's per-route bundles
    // ballooned (the tracer copies traced deps into each), wasting disk and
    // build time. The desktop/ subtree is the Electron app + its
    // node_modules + AppImage build artifacts.
    // It has NOTHING to do with the web app, but Next.js's output:
    // "standalone" tracer was copying the whole tree into every function
    // on the off chance any web code happened to import something from
    // `desktop/`. Nothing does. The "*" key applies the exclusion to
    // every route bundle.
    "*": [
      "./ROADMAP.md",
      "./next.config.ts",
      "./desktop/**",
      // The v0.6 event bridge is its own Node service that runs on the box
      // (alongside Postgres) — not part of the web app bundle. Excluding the
      // directory keeps its node_modules out of every route bundle. Same
      // lesson as desktop/.
      "./bridge/**",
      // AppImage extraction artifacts (e.g., from `./Loki-Desktop-*.AppImage
      // --appimage-extract`) drop a `squashfs-root/` tree containing the
      // full unpacked Electron app (~300 MB). It also has nothing to do
      // with the web app; tracing was including it whenever a dev had
      // extracted an AppImage in the repo root for inspection.
      "./squashfs-root/**",
    ],
  },
  outputFileTracingIncludes: {
    // Playwright and its driver, for every route that can take a picture
    // (the preview tour, the fix check, the feedback moment). External
    // packages are not traced into the standalone on their own — see
    // serverExternalPackages above. pnpm keeps the real files under
    // node_modules/.pnpm and symlinks them; both spellings are named so the
    // copy holds the files, not a link that escapes the tree.
    "*": [
      "./node_modules/playwright/**",
      "./node_modules/playwright-core/**",
      "./node_modules/.pnpm/playwright@*/**",
      "./node_modules/.pnpm/playwright-core@*/**",
    ],
    // Serves the @loki/agent CLI script to new customers (the package
    // isn't published to npm yet and the repo is private). Without explicit
    // tracing, the standalone tracer would drop the file from the build.
    "/api/agent/install": ["./packages/agent/bin/**"],
    // Markdown content read at runtime via process.cwd()/content (e.g. the
    // /whitepaper page). Tracing it INTO the standalone build makes it
    // deterministically present at .next/standalone/content/, instead of
    // relying on the postbuild deploy-local.sh copy — which raced with the
    // standalone recreate and intermittently left /whitepaper 500-ing
    // (ENOENT content/whitepaper.md), repeatedly failing the pre-push smoke.
    "/whitepaper": ["./content/**"],
    // A data site's pages are rendered with the real React, react-dom/server
    // and sitekit, loaded at runtime past the bundler (src/lib/sites/render/
    // html.tsx says why), so the tracer cannot see them: name them.
    // The keys are globs, and "[slug]" in a glob is a character class: the
    // routes' own names matched nothing, so the first release served every
    // site page as a 500 (2026-12-17). scripts/sites/check-standalone.mjs
    // fails the build if these files are not in the standalone.
    "/s/*": SITE_RENDER_FILES,
    "/site-preview/*": SITE_RENDER_FILES,
    // The headless agent, built into public/ by scripts/build-agent-runner.mjs.
    "/api/agent/daemon": ["./public/loki-agent-runner.mjs"],
    "/install.sh": ["./scripts/install-desktop.sh"],
  },
};

// Sentry build options — safe without env: sourcemap upload only runs when
// SENTRY_AUTH_TOKEN is set, so builds never fail on a missing token. The SDK
// itself is env-gated at runtime via NEXT_PUBLIC_SENTRY_DSN (see
// sentry.server.config.ts / sentry.edge.config.ts / src/instrumentation-client.ts).
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
});
