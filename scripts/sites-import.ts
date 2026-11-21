/**
 * Move a repository site into the sites engine: one `sites` row, version 1
 * with its content, theme and settings (ADR-0001 D6, step 3).
 *
 * The input is what bitbaum/sites makes of the repository:
 *
 *   (in bitbaum/sites)  pnpm run import <repo dir> --out site.json
 *   DATABASE_URL=… npx tsx scripts/sites-import.ts site.json \
 *     --slug camille --project <user_projects.id> --replaces camille-boulangerie \
 *     [--publish] [--apply]
 *
 * Without --apply it checks everything (address, content, look, project) and
 * writes nothing.
 *
 * `--replaces <apps.conf name>`: the repository site still holds the address
 * in the register, so a new data site may not take it. Naming the row it
 * replaces lets this one site through, and only if that row really serves
 * `<slug>.<base>`. Caddy's explicit block for the old site keeps winning
 * until the row is retired, so the import is visible only through the engine
 * (compare the two renders), never to the public, until that retirement.
 */
import { eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { db } from "@/db";
import { sites, userProjects } from "@/db/schema";
import { createSite, publishSiteVersion } from "@/db/queries/sites";
import { readAppsConf } from "@/lib/register/apps-conf";
import { sitesBaseDomain } from "@/lib/site-cd";
import { checkSiteSlug } from "@/lib/sites/address";
import { checkSiteLook, checkSiteSpec, type SpecIssue } from "@/lib/sites/version";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function refuse(message: string, issues: SpecIssue[] = []): never {
  console.error(`refused: ${message}`);
  for (const i of issues) console.error(`  ${i.path}: ${i.message}`);
  process.exit(1);
}

async function main() {
  const file = process.argv[2];
  const slug = arg("slug");
  const projectId = arg("project");
  const replaces = arg("replaces");
  const apply = process.argv.includes("--apply");
  const publish = process.argv.includes("--publish");
  if (!file || file.startsWith("--") || !slug || !projectId) {
    refuse(
      "usage: sites-import.ts <site.json> --slug <label> --project <id> [--replaces <apps.conf name>] [--publish] [--apply]",
    );
  }
  const input = JSON.parse(readFileSync(file, "utf8")) as {
    spec?: unknown;
    theme?: unknown;
    settings?: unknown;
  };
  const base = sitesBaseDomain();

  let apps = readAppsConf();
  if (replaces) {
    const row = apps.find((a) => a.name === replaces);
    if (!row) refuse(`no apps.conf row named "${replaces}"`);
    if (!row.domains.includes(`${slug}.${base}`)) {
      refuse(`"${replaces}" serves ${row.domains.join(", ") || "no host"}, not ${slug}.${base}`);
    }
    apps = apps.filter((a) => a !== row);
  }
  const address = checkSiteSlug(slug, apps, base);
  if (!address.ok) refuse(address.reason);
  const spec = checkSiteSpec(input.spec);
  if (!spec.ok) refuse("the content does not validate", spec.issues);
  const look = checkSiteLook(input);
  if (!look.ok) refuse("the theme or settings do not validate", look.issues);

  const [project] = await db
    .select({ id: userProjects.id, name: userProjects.name, userId: userProjects.userId })
    .from(userProjects)
    .where(eq(userProjects.id, projectId));
  if (!project) refuse(`no project ${projectId}`);
  const [existing] = await db
    .select({ id: sites.id, slug: sites.slug })
    .from(sites)
    .where(eq(sites.projectId, project.id));
  if (existing)
    refuse(`project "${project.name}" already has a site (${existing.slug}, ${existing.id})`);

  const pages = spec.spec.pages.length;
  console.log(
    `${apply ? "creating" : "would create"} ${address.slug}.${base} for project "${project.name}": ` +
      `${pages} page${pages === 1 ? "" : "s"}, ${look.theme ? "own theme" : "default theme"}, ` +
      `settings ${JSON.stringify(look.settings)}${publish ? ", published" : ", preview only"}`,
  );
  if (!apply) {
    console.log("Dry run — re-run with --apply to write.");
    process.exit(0);
  }

  const created = await createSite(
    {
      slug: address.slug,
      projectId: project.id,
      spec: input.spec,
      theme: input.theme,
      settings: input.settings,
      createdBy: project.userId,
      note: replaces ? `Imported from the ${replaces} repository` : "Imported",
    },
    { apps, base },
  );
  if (!created.ok) {
    refuse(
      created.reason === "spec" ? "validation" : created.message,
      created.reason === "spec" ? created.issues : [],
    );
  }
  console.log(`site ${created.site.id}, version ${created.version.n}`);
  if (publish) {
    const published = await publishSiteVersion(created.site.id);
    if (!published.ok) refuse(`publish: ${published.reason}`);
    console.log(`published version ${published.version.n}`);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
