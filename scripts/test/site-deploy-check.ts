/**
 * The site setup on a project's Settings tab (found walking a new account,
 * 17 Dec): the repository address may sit on either record, and a missing
 * GitHub account is a state with a way forward, not a 400 on every open.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEEDS_GITHUB_FOR_SITE } from "@/config/site-deploy";

const read = (p: string) => readFileSync(p, "utf8");
const route = read("src/app/api/projects/[id]/register-cd/route.ts");
const steps = read("src/lib/kickoff/steps.ts");

// The page showed "bitbaum/loki" and the check said no repository was linked.
assert.match(route, /const gitUrl = project\.gitUrl \?\? up\.gitUrl \?\? null;/);
assert.match(steps, /const gitUrl = project\.gitUrl \?\? up\?\.gitUrl \?\? null;/);
assert.doesNotMatch(
  steps.split("export async function registerCdStep")[1]!.split("\nexport ")[0]!,
  /parseGithubRepoUrl\(project\.gitUrl\)/,
);

// The check and the step use the same token rule.
assert.match(route, /getRepoWriteToken\(userId, \{ lokiKept: lokiKeepsRepo\(gitUrl, up\) \}\)/);

// No GitHub account: answered as a state, with the sentence and the flag.
assert.match(
  route,
  /if \(!token\)\s*return NextResponse\.json\(\{\s*ok: true,\s*registered: false,\s*needsGithub: true,\s*reason: NEEDS_GITHUB_FOR_SITE,/,
);
assert.ok(
  !/error: "A linked GitHub repository and account are required\."/.test(route),
  "the half-true reply is gone",
);
assert.ok(NEEDS_GITHUB_FOR_SITE.includes("GitHub account"));

// The page offers the way forward.
const status = read("src/components/projects/SiteDeploymentStatus.tsx");
assert.match(status, /deployment\.needsGithub \? \(\s*<LinkGithubButton/);
// Server code reads the sentence from a plain module, never a client one.
assert.match(route, /from "@\/config\/site-deploy"/);
assert.ok(!read("src/config/site-deploy.ts").includes('"use client"'));

console.log("site-deploy-check: ok");
