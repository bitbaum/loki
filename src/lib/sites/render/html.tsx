/**
 * One page of a data site as a whole HTML document: sitekit's SiteDocument,
 * the shared stylesheet and the site's own theme, inlined. No script, no
 * request to another server: the page is complete in one response, which is
 * what lets the routes serve it under a sandbox that allows no script at all.
 *
 * The same frame the sites engine and an exported repository render
 * (SiteDocument is sitekit's, not ours), so the site looks the same wherever
 * it is served from.
 */
import {
  siteSettingsSchema,
  sitePageAt,
  siteSpecSchema,
  siteThemeCss,
  siteThemeSchema,
  type SiteSpec,
} from "@bitbaum/sitekit";
import { SITE_CSS } from "@/lib/sites/render/site-css.generated";

export type RenderInput = {
  spec: unknown;
  theme: unknown;
  settings: unknown;
  /** The page's path within the site: "" for home, "menu" for /menu. */
  path: string;
  /** Where the site is mounted on this host, without a trailing slash ("/s/flux"). */
  basePath: string;
  /** A line above the site, e.g. "Preview — only you can see this". */
  banner?: string;
  noindex: boolean;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Internal links in sitekit's output are root-relative ("/menu"); this site is
 * mounted under basePath, so each becomes basePath + path. Only attribute
 * values that START with "/" and not "//" (another host) are touched; text is
 * escaped by React and never contains a raw `href="`.
 */
export function mountLinks(html: string, basePath: string): string {
  if (!basePath) return html;
  return html.replace(
    /\shref="\/(?!\/)([^"]*)"/g,
    (_m, rest: string) => ` href="${basePath}/${rest}"`,
  );
}

/**
 * React, react-dom/server and sitekit's renderers, loaded as plain Node
 * modules when a page is first rendered.
 *
 * Why not imported: a route handler is bundled for React SERVER components,
 * where Next refuses react-dom/server and turns sitekit's "use client" parts
 * (NavAutoScroll) into references that cannot be rendered to a string. A
 * whole static document is exactly what renderToStaticMarkup is for, so this
 * reaches the real packages in node_modules by file URL, past the bundler, and
 * all three share one React. next.config.ts traces these files into the
 * standalone build (outputFileTracingIncludes, "/s" and "/site-preview").
 */
type Renderers = {
  createElement: (type: unknown, props: unknown, ...children: unknown[]) => unknown;
  renderToStaticMarkup: (node: unknown) => string;
  SiteDocument: unknown;
};
let renderers: Promise<Renderers> | null = null;

async function loadRenderers(): Promise<Renderers> {
  const [{ pathToFileURL }, path] = await Promise.all([import("node:url"), import("node:path")]);
  const at = (rel: string) => pathToFileURL(path.join(process.cwd(), "node_modules", rel)).href;
  const load = (url: string) => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
  const [react, server, kit] = await Promise.all([
    load(at("react/index.js")),
    load(at("react-dom/server.node.js")),
    load(at("@bitbaum/sitekit/dist/react/index.js")),
  ]);
  const R = (react.default ?? react) as { createElement: Renderers["createElement"] };
  const S = (server.default ?? server) as {
    renderToStaticMarkup: Renderers["renderToStaticMarkup"];
  };
  return {
    createElement: R.createElement,
    renderToStaticMarkup: S.renderToStaticMarkup,
    SiteDocument: kit.SiteDocument,
  };
}

export async function renderSitePage(
  input: RenderInput,
): Promise<{ ok: true; html: string } | { ok: false }> {
  const spec = siteSpecSchema.safeParse(input.spec);
  if (!spec.success) return { ok: false };
  const page = sitePageAt(spec.data.pages, input.path);
  if (!page) return { ok: false };
  const theme = input.theme == null ? null : siteThemeSchema.safeParse(input.theme);
  const settings = siteSettingsSchema.safeParse(input.settings ?? {});
  const lang = settings.success ? settings.data.lang : "en";
  const themeCss = theme?.success ? siteThemeCss(theme.data) : "";
  const s: SiteSpec = spec.data;

  renderers ??= loadRenderers().catch((e) => {
    renderers = null;
    throw e;
  });
  const { createElement: h, renderToStaticMarkup, SiteDocument } = await renderers;
  const banner = input.banner
    ? h(
        "div",
        {
          role: "status",
          className:
            "bg-fg-primary px-4 py-2 text-center text-xs leading-snug text-surface-page sm:text-sm",
        },
        input.banner,
      )
    : undefined;
  const body = renderToStaticMarkup(
    h(SiteDocument, { spec: s, page, currentPath: input.path, mainId: "main", banner }),
  );
  const { name, tagline } = s.chrome;
  const title = page.path ? `${page.title} · ${name}` : `${name} — ${tagline}`;
  const description = page.intro ?? tagline;
  const html = `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(description)}">${input.noindex ? '<meta name="robots" content="noindex, nofollow">' : ""}<meta property="og:title" content="${esc(page.title)}"><meta property="og:site_name" content="${esc(name)}"><style>${SITE_CSS}</style>${themeCss ? `<style>${themeCss}</style>` : ""}</head><body class="flex min-h-screen flex-col">${mountLinks(body, input.basePath)}</body></html>`;
  return { ok: true, html };
}

/**
 * The headers every served site page carries. The sandbox gives the page an
 * opaque origin and no script: whatever a site says, it cannot read this
 * host's cookies, call its APIs as the visitor, or run code. A site Loki
 * writes needs none of that.
 */
export function sitePageHeaders(opts: {
  noindex: boolean;
  cache: "no-store" | "short";
}): HeadersInit {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy":
      "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control":
      opts.cache === "no-store" ? "no-store" : "public, max-age=30, stale-while-revalidate=300",
    ...(opts.noindex ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
  };
}
