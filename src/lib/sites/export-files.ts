/**
 * A data site as a repository of its own (ADR-0001 D7, R945): a small Next.js
 * app that renders the site with the exact sitekit it was made with, the whole
 * site in `site/current.json`, every version in `site/versions/`. Nothing in
 * it calls Loki. Pure: data in, a file map out (graduate.ts commits it).
 *
 * The shape follows the sites engine's export template (bitbaum/sites
 * export/template), without forms and fonts, which a site Loki writes does not
 * use. "With a database" adds the pieces an app grows into: a Drizzle schema,
 * migrations, a health check that reads the database, and a server build
 * instead of static files.
 */
import pkg from "../../../package.json";
import { SITE_CSS_SOURCE } from "@/lib/sites/render/site-css.generated";
import { lookShapeCss } from "@/lib/sites/looks";
import { SITEKIT_VERSION } from "@/lib/sites/version";

export type ExportVersion = {
  n: number;
  note: string | null;
  createdAt: Date;
  spec: unknown;
  theme: unknown;
  settings: unknown;
};

const deps = pkg.dependencies as Record<string, string>;
const devDeps = pkg.devDependencies as Record<string, string>;

function versionFile(v: ExportVersion): string {
  return `${JSON.stringify(
    {
      n: v.n,
      note: v.note,
      createdAt: v.createdAt.toISOString(),
      spec: v.spec,
      theme: v.theme,
      settings: v.settings ?? {},
    },
    null,
    2,
  )}\n`;
}

function currentFile(v: ExportVersion, noindex: boolean): string {
  return `${JSON.stringify(
    {
      spec: v.spec,
      theme: v.theme ?? null,
      settings: v.settings ?? {},
      noindex,
      lookCss: lookShapeCss(v.theme),
    },
    null,
    2,
  )}\n`;
}

/** The app around the site: written once, in the first commit. */
export function appFiles(input: {
  slug: string;
  name: string;
  database: boolean;
}): Record<string, string> {
  const { slug, name, database } = input;
  const packageJson = {
    name: slug,
    version: "1.0.0",
    private: true,
    engines: { node: ">=20" },
    scripts: {
      dev: "next dev",
      build: "next build",
      ...(database ? { start: "next start" } : {}),
      typecheck: "tsc --noEmit",
      test: "tsx --test test/*.test.ts",
      verify: "npm run typecheck && npm run test",
      ...(database
        ? { "db:generate": "drizzle-kit generate", "db:migrate": "drizzle-kit migrate" }
        : {}),
    },
    dependencies: {
      "@bitbaum/sitekit": SITEKIT_VERSION,
      next: deps.next,
      react: deps.react,
      "react-dom": deps["react-dom"],
      ...(database ? { "drizzle-orm": deps["drizzle-orm"], postgres: deps.postgres } : {}),
    },
    devDependencies: {
      "@tailwindcss/postcss": devDeps["@tailwindcss/postcss"] ?? "^4",
      "@types/node": "^24",
      "@types/react": "^19",
      "@types/react-dom": "^19",
      tailwindcss: devDeps.tailwindcss ?? "^4",
      tsx: "^4",
      typescript: devDeps.typescript ?? "^5",
      ...(database ? { "drizzle-kit": devDeps["drizzle-kit"] } : {}),
    },
  };
  const files: Record<string, string> = {
    "package.json": `${JSON.stringify(packageJson, null, 2)}\n`,
    "next.config.mjs": database
      ? "/** @type {import('next').NextConfig} */\nconst nextConfig = { output: 'standalone' };\n\nexport default nextConfig;\n"
      : "/** @type {import('next').NextConfig} */\nconst nextConfig = {\n  // Plain files: host them on any web server, no Node needed.\n  output: 'export',\n  trailingSlash: true,\n};\n\nexport default nextConfig;\n",
    "postcss.config.mjs": "export default { plugins: { '@tailwindcss/postcss': {} } };\n",
    "tsconfig.json": `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2017",
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "react-jsx",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./src/*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2,
    )}\n`,
    ".gitignore": "node_modules\n.next\nout\n*.tsbuildinfo\n.env\n.env.local\n",
    "src/app/globals.css": SITE_CSS_SOURCE.replace(
      /@source "[^"]+";/,
      '@source "../../node_modules/@bitbaum/sitekit/dist";',
    ),
    "src/site.ts": `/**
 * The site, parsed with the exact sitekit it was made with. A file that does
 * not parse fails the build here, with the field that is wrong.
 */
import { siteSettingsSchema, siteSpecSchema, siteThemeSchema } from "@bitbaum/sitekit";
import current from "../site/current.json";

export const site = {
  spec: siteSpecSchema.parse(current.spec),
  theme: current.theme == null ? null : siteThemeSchema.parse(current.theme),
  settings: siteSettingsSchema.parse(current.settings ?? {}),
  noindex: Boolean(current.noindex),
  /** The shape the opening is drawn with (globals.css --shape). */
  lookCss: current.lookCss,
};
`,
    "src/app/layout.tsx": `import type { ReactNode } from "react";
import "./globals.css";
import { site } from "@/site";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={site.settings.lang}>
      <body className="flex min-h-screen flex-col">{children}</body>
    </html>
  );
}
`,
    "src/app/[[...path]]/page.tsx": `import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { siteThemeCss, sitePageAt } from "@bitbaum/sitekit";
import { SiteDocument } from "@bitbaum/sitekit/react";
import { site } from "@/site";

type Params = { params: Promise<{ path?: string[] }> };

export function generateStaticParams() {
  return site.spec.pages.map((p) => ({ path: p.path ? [p.path] : [] }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { path } = await params;
  const page = sitePageAt(site.spec.pages, (path ?? []).join("/"));
  if (!page) return {};
  const { name, tagline } = site.spec.chrome;
  return {
    title: page.path ? \`\${page.title} · \${name}\` : \`\${name} — \${tagline}\`,
    description: page.intro ?? tagline,
    robots: site.noindex ? { index: false, follow: false } : undefined,
  };
}

export default async function Page({ params }: Params) {
  const { path } = await params;
  const currentPath = (path ?? []).join("/");
  const page = sitePageAt(site.spec.pages, currentPath);
  if (!page) notFound();
  const css = (site.theme ? siteThemeCss(site.theme) : "") + site.lookCss;
  return (
    <>
      {css && <style dangerouslySetInnerHTML={{ __html: css }} />}
      <SiteDocument spec={site.spec} page={page} currentPath={currentPath} trailingSlash />
    </>
  );
}
`,
    "test/site.test.ts": `import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { siteSettingsSchema, siteSpecSchema, siteThemeSchema } from "@bitbaum/sitekit";

test("the current site parses against the pinned sitekit", () => {
  const s = JSON.parse(readFileSync("site/current.json", "utf8"));
  assert.ok(siteSpecSchema.safeParse(s.spec).success, "spec");
  if (s.theme != null) assert.ok(siteThemeSchema.safeParse(s.theme).success, "theme");
  assert.ok(siteSettingsSchema.safeParse(s.settings ?? {}).success, "settings");
});

test("every kept version is still readable", () => {
  for (const f of readdirSync("site/versions")) {
    const v = JSON.parse(readFileSync(\`site/versions/\${f}\`, "utf8"));
    assert.ok(v.spec && Array.isArray(v.spec.pages), f);
  }
});
`,
    "README.md": `# ${name}

The complete website of **${name}**, written with Loki and now its own
project. A small Next.js app: the whole site is in \`site/current.json\`,
every earlier version in \`site/versions/\`, and each version is one commit in
this repository's history. Nothing in it calls Loki.

## Run it

\`\`\`bash
npm install
npm run dev        # work on it locally
npm run build      # ${database ? "a Node server in .next/standalone" : "static files in out/ — host them anywhere"}
\`\`\`

## Change it

Edit \`site/current.json\` (pages, sections, theme) and build again, or keep
building it with an agent: link this repository to the project in Loki.
\`npm run verify\` checks the site still parses against
[\`@bitbaum/sitekit\`](https://www.npmjs.com/package/@bitbaum/sitekit), pinned to
the version it was made with, so it renders exactly as it did.
${
  database
    ? `
## The database

It was made ready for one: \`src/db/schema.ts\` is where tables go,
\`npm run db:generate\` writes a migration from it, \`npm run db:migrate\` applies
them to the database in \`DATABASE_URL\` (see \`.env.example\`). Any Postgres
works. \`/api/health\` answers whether the database is reachable.
`
    : ""
}`,
  };
  if (database) {
    Object.assign(files, databaseFiles({ slug, name }), {
      "src/app/api/health/route.ts": `import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!db) return Response.json({ ok: true, database: "not configured" });
  try {
    await db.execute(sql\`select 1\`);
    return Response.json({ ok: true, database: "reachable" });
  } catch {
    return Response.json({ ok: false, database: "unreachable" }, { status: 503 });
  }
}
`,
    });
  }
  return files;
}

/** What it takes to set up a Postgres database later, whatever the site is made of. */
function databaseFiles({ slug, name }: { slug: string; name: string }): Record<string, string> {
  return {
    ".env.example":
      "# A Postgres connection string. Any Postgres works.\nDATABASE_URL=postgres://user:password@localhost:5432/" +
      slug.replace(/-/g, "_") +
      "\n",
    "drizzle.config.ts": `import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
`,
    "src/db/schema.ts": `/**
 * The tables of ${name.replace(/\*\//g, "")}. Add one, run \`npm run db:generate\`,
 * then \`npm run db:migrate\`. This first one is an example to keep or delete.
 */
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
`,
    "src/db/index.ts": `import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;

/** The database, or null when DATABASE_URL is not set (the site still renders). */
export const db = url ? drizzle(postgres(url, { max: 5 }), { schema }) : null;
`,
  };
}

/**
 * The same starter for a site that is plain files (lib/previews/export.ts): it
 * has no package.json yet, so it gets one that can make and run migrations.
 */
export function plainSiteDatabaseFiles(input: {
  slug: string;
  name: string;
}): Record<string, string> {
  const packageJson = {
    name: input.slug,
    version: "1.0.0",
    private: true,
    scripts: { "db:generate": "drizzle-kit generate", "db:migrate": "drizzle-kit migrate" },
    dependencies: { "drizzle-orm": deps["drizzle-orm"], postgres: deps.postgres },
    devDependencies: { "drizzle-kit": devDeps["drizzle-kit"] },
  };
  return {
    "package.json": `${JSON.stringify(packageJson, null, 2)}\n`,
    ...databaseFiles(input),
  };
}

/**
 * The commits, oldest first: each version of the site as one commit. The
 * first carries the app as well; each later one changes `site/current.json`
 * and adds its own `site/versions/vN.json`, so `git log` reads as the site's
 * history and any version can be checked out and built.
 */
export function exportCommits(input: {
  slug: string;
  name: string;
  database: boolean;
  noindex: boolean;
  versions: ExportVersion[];
}): Array<{ message: string; date: Date; files: Record<string, string> }> {
  const sorted = [...input.versions].sort((a, b) => a.n - b.n);
  const app = appFiles(input);
  const all: Record<string, string> = { ...app };
  return sorted.map((v, i) => {
    all[`site/versions/v${v.n}.json`] = versionFile(v);
    all["site/current.json"] = currentFile(v, input.noindex);
    const message =
      i === 0
        ? `v${v.n}: ${v.note ?? "Started"}\n\nThe site and the app that renders it, made with Loki.`
        : `v${v.n}: ${v.note ?? "Changed"}`;
    return { message, date: v.createdAt, files: { ...all } };
  });
}
