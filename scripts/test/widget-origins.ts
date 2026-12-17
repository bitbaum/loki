// A site's widget works on every address the site is hosted at — and on no
// other site's.
//
// The token's `origins` list is written at install time; apps.conf (the
// hosting SSOT) can gain addresses later. xhiva (2026-10-08) got a short host,
// xhiva.orangecat.ch, in apps.conf only — boot answered {active:false} there
// while the long host still rendered the widget. This pins the rule that
// fixed it (src/lib/widget/origin.ts): the token names the site, apps.conf
// says where the site lives.
//
// Heidi (2026-12) moved to its own domain: heidi.orangecat.ch redirects to
// fragheidi.ch, which is in the project's registered live URL and not in
// apps.conf or the token. The project's registered domains
// (src/lib/project-domains.ts) open the widget there too.
// Run: npx tsx scripts/test/widget-origins.ts
import { parseAppsConf } from "../../src/lib/register/apps-conf";
import {
  expandWidgetOrigins,
  isWidgetOriginAllowed,
  type OriginCheck,
} from "../../src/lib/widget/origin";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${label}`);
  } else {
    fail++;
    console.log(`  ✗ ${label}`);
  }
}

const apps = parseAppsConf(
  [
    "# name|port|domains|repo_path|app_dir|db|owner|kind|status",
    "xhiva|4032|xhiva.orangecat.ch,xhiva-art-refresh-abc.orangecat.ch|/x|.|-|ops|client-site|live",
    "other|4033|other.orangecat.ch,www.other.ch|/o|.|-|ops|client-site|live",
    "heidi|4025|heidi.orangecat.ch|/h|.|heidi|bitbaum|product|live",
  ].join("\n"),
);
const LONG = "https://xhiva-art-refresh-abc.orangecat.ch";
const SHORT = "https://xhiva.orangecat.ch";
const HEIDI = "https://heidi.orangecat.ch";
const HEIDI_PROJECT = { userId: "u-heidi", projectId: "p-heidi" };

/** The project's registered domains, as projectDomains() would read them. */
const registered: Record<string, string[]> = { "u-heidi:p-heidi": ["fragheidi.ch"] };
let lookups = 0;
const sources = {
  apps,
  projectDomains: async (userId: string, projectId: string) => {
    lookups++;
    return registered[`${userId}:${projectId}`] ?? [];
  },
};
const allowed = (check: OriginCheck) => isWidgetOriginAllowed(check, sources);

async function main() {
  console.log("widget origins follow the site's hosted addresses");

  ok(
    await allowed({ tokenOrigins: [LONG], origin: SHORT, allowMissingOrigin: false }),
    "a site's address added in apps.conf after install is allowed",
  );
  ok(
    await allowed({ tokenOrigins: [LONG], origin: LONG, allowMissingOrigin: false }),
    "the address on the token is still allowed",
  );
  ok(
    !(await allowed({
      tokenOrigins: [LONG],
      origin: "https://other.orangecat.ch",
      allowMissingOrigin: false,
    })),
    "another hosted site's address is NOT allowed",
  );
  ok(
    !(await allowed({
      tokenOrigins: [LONG],
      origin: "https://evil.example",
      allowMissingOrigin: false,
    })),
    "an unrelated origin is NOT allowed",
  );
  ok(
    !(await allowed({
      tokenOrigins: [LONG],
      origin: "http://xhiva.orangecat.ch",
      allowMissingOrigin: false,
    })),
    "only https: the plain-http twin of an address is NOT allowed",
  );
  ok(
    await allowed({
      tokenOrigins: ["https://www.other.ch"],
      origin: "https://other.orangecat.ch",
      allowMissingOrigin: false,
    }),
    "a custom domain on the token opens the site's preview host too",
  );
  ok(
    (await allowed({
      tokenOrigins: [],
      origin: "https://anything.example",
      allowMissingOrigin: false,
    })) && (await allowed({ tokenOrigins: null, origin: null, allowMissingOrigin: false })),
    "an empty allowlist still means any origin",
  );
  ok(
    (await allowed({ tokenOrigins: [LONG], origin: null, allowMissingOrigin: true })) &&
      !(await allowed({ tokenOrigins: [LONG], origin: null, allowMissingOrigin: false })),
    "a missing Origin passes only where the route allows it (boot), not on input routes",
  );
  ok(
    (await allowed({
      tokenOrigins: ["https://unhosted.example"],
      origin: "https://unhosted.example",
      allowMissingOrigin: false,
    })) &&
      !(await allowed({
        tokenOrigins: ["https://unhosted.example"],
        origin: SHORT,
        allowMissingOrigin: false,
      })),
    "a token for a site not in apps.conf keeps exactly its own list",
  );
  ok(
    [...expandWidgetOrigins([LONG], apps)].sort().join(" ") === [LONG, SHORT].sort().join(" "),
    "expansion adds exactly the site's own addresses",
  );

  console.log("\nwidget origins follow the project's registered domains (fragheidi.ch)");
  const heidi = (origin: string | null): OriginCheck => ({
    tokenOrigins: [HEIDI],
    origin,
    allowMissingOrigin: false,
    project: HEIDI_PROJECT,
  });

  ok(
    await allowed(heidi("https://fragheidi.ch")),
    "the project's own domain (fragheidi.ch) is allowed with an orangecat.ch token",
  );
  ok(await allowed(heidi(HEIDI)), "the orangecat.ch address stays allowed");
  ok(
    !(await allowed({ ...heidi("https://fragheidi.ch"), project: null })),
    "without the token's project, the moved domain is not guessed",
  );
  ok(
    !(await allowed({
      ...heidi("https://fragheidi.ch"),
      project: { userId: "u-other", projectId: "p-other" },
    })),
    "another project's token does not get fragheidi.ch",
  );
  ok(!(await allowed(heidi("http://fragheidi.ch"))), "http://fragheidi.ch stays blocked");
  ok(
    !(await allowed(heidi("https://fragheidi.ch:8443"))),
    "fragheidi.ch on another port stays blocked",
  );
  ok(
    !(await allowed(heidi("https://evil.fragheidi.ch"))) &&
      !(await allowed(heidi("https://fragheidi.ch.evil.io"))),
    "a lookalike or subdomain of fragheidi.ch is not the registered domain",
  );

  registered["u-bad:p-bad"] = ["localhost", "127.0.0.1", "http://10.0.0.5", "[::1]", "0x7f.1"];
  const bad = { userId: "u-bad", projectId: "p-bad" };
  for (const origin of [
    "https://localhost",
    "http://localhost:3000",
    "https://127.0.0.1",
    "https://10.0.0.5",
    "https://[::1]",
  ]) {
    ok(
      !(await allowed({ tokenOrigins: [HEIDI], origin, allowMissingOrigin: false, project: bad })),
      `${origin} stays blocked even when a project registers it`,
    );
  }

  const before = lookups;
  await allowed(heidi(HEIDI));
  await allowed({ tokenOrigins: [LONG], origin: SHORT, allowMissingOrigin: false, project: bad });
  ok(lookups === before, "no registry lookup when the token or apps.conf already allows it");

  ok(
    !(await isWidgetOriginAllowed(heidi("https://fragheidi.ch"), {
      apps,
      projectDomains: async () => {
        throw new Error("db down");
      },
    })),
    "a failed registry read allows nothing extra",
  );

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
