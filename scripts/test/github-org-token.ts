/**
 * Pins which token an org-scoped GitHub write uses, and who may use the
 * server's org token.
 * Run: npx tsx scripts/test/github-org-token.ts
 */
import { lokiKeepsRepo, mayUseOrgToken, pickRepoWriteToken } from "@/lib/github-org-token";
import { readFileSync } from "node:fs";
import { PgDialect } from "drizzle-orm/pg-core";

const org = pickRepoWriteToken("org-tok", "user-tok");
if (!org || org.source !== "org" || org.token !== "org-tok") {
  throw new Error("a configured org token must win over the person's token");
}
const user = pickRepoWriteToken(null, "user-tok");
if (!user || user.source !== "user" || user.token !== "user-tok") {
  throw new Error("without an org token the person's token is used");
}
if (pickRepoWriteToken(null, null) !== null) throw new Error("no token → null, never a guess");
if (pickRepoWriteToken("", "user-tok")?.source !== "user") {
  throw new Error("an empty org token is no org token");
}

// Who may use the org token. Entitled accounts always; anyone for code Loki
// keeps; nobody else on anything else — that last line is the one that keeps
// "Loki keeps your code" from being a credential aimed at the org.
if (!mayUseOrgToken(true)) throw new Error("an entitled account may always use the org token");
if (!mayUseOrgToken(false, { lokiKept: true })) {
  throw new Error("creating or acting on code Loki keeps needs no GitHub account at all");
}
if (mayUseOrgToken(false)) {
  throw new Error("an unentitled account gets the org token for nothing but Loki-kept code");
}
if (mayUseOrgToken(false, { lokiKept: false })) {
  throw new Error("explicitly not Loki-kept is the same as not saying so");
}

// What counts as code Loki keeps: the repository the row itself links, with
// custody "loki" recorded on it. Everything else is the person's own.
const kept = { gitUrl: "https://github.com/bitbaum/x", codeCustody: "loki" };
for (const same of ["https://github.com/bitbaum/x", "git@github.com:Bitbaum/X.git"]) {
  if (!lokiKeepsRepo(same, kept)) throw new Error(`custody loki → Loki keeps ${same}`);
}

// Two accounts. Ana's row says Loki keeps `x`. Ben owns a project with no
// repository on its row. Neither can name a repository that is not theirs.
const ben = { gitUrl: null, codeCustody: null };
const refused: [string, string | null, Parameters<typeof lokiKeepsRepo>[1]][] = [
  ["no row", "https://github.com/bitbaum/y", null],
  ["an address the row does not hold", "https://github.com/bitbaum/y", ben],
  ["custody of x says nothing about y", "https://github.com/bitbaum/y", kept],
  ["custody without an address", "https://github.com/bitbaum/y", { codeCustody: "loki" }],
  ["no address asked", null, kept],
  ["linked, no custody", kept.gitUrl, { gitUrl: kept.gitUrl, codeCustody: null }],
  ["custody own", kept.gitUrl, { gitUrl: kept.gitUrl, codeCustody: "own" }],
];
for (const [why, url, row] of refused) {
  if (lokiKeepsRepo(url, row)) throw new Error(`${why}: never the org token`);
}

// Custody does not travel to the next address: the write keeps it only while
// the address stays the same repository.
const queries = readFileSync("src/db/queries/user-projects.ts", "utf8");
if ((queries.match(/codeCustody: custodyForRepo\(/g) ?? []).length !== 2) {
  throw new Error("both writers of a repository address reset custody");
}

async function custodyIsCleared() {
  // The module opens a lazy pool; nothing connects.
  process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
  const { custodyForRepo } = await import("@/db/queries/user-projects");
  const set = new PgDialect().sqlToQuery(custodyForRepo(" https://github.com/Bitbaum/X.git "));
  if (!/^case when .* = \$1 then .*"code_custody" else null end$/.test(set.sql)) {
    throw new Error(`unexpected custody update: ${set.sql}`);
  }
  if (set.params[0] !== "https://github.com/bitbaum/x") throw new Error(String(set.params[0]));
}

void custodyIsCleared().then(
  () => {
    console.log("✓ github org token");
    process.exit(0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
