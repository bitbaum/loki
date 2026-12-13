// What the redesign must not break (PRD 5.1, R4), the rows that can be
// checked by calling the handler itself, with no server and no database:
// the feeds, the connector's discovery document, and the hops whose target
// must not move. The address list and the cron list are
// scripts/test/must-keep-working.ts; R4's folder in docs/walks says which
// test covers every other row.
//
// Run: npx tsx scripts/test/must-keep-working-flows.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { GET as feed } from "@/app/rss.xml/route";
import { GET as discovery } from "@/app/.well-known/oauth-protected-resource/route";
import { listThoughts } from "@/lib/thoughts-content";
import { APP_URL } from "@/config/brand";
import { NextRequest } from "next/server";
import { GET as studioPrivate } from "@/app/studio-private/route";
import { GET as studioLeft } from "@/app/studio/left/route";
import { GET as studioReturn } from "@/app/studio/return/route";
import { COMMISSION } from "@/config/commission";

async function main() {
  // ── The feed: well-formed, and the newest essay is in it, first ───────────
  const res = await feed();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /xml/);
  const xml = await res.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\s*<rss version="2\.0"/);
  assert.match(xml.trim(), /<\/channel>\s*<\/rss>$/);
  // Every element opened is closed: a cheap well-formedness check that
  // catches the one thing that breaks a reader, an unescaped title.
  const open = [...xml.matchAll(/<(title|link|guid|pubDate|description|category|item)\b[^>]*>/g)];
  const close = [...xml.matchAll(/<\/(title|link|guid|pubDate|description|category|item)>/g)];
  assert.equal(open.length, close.length, "an element in the feed is not closed");
  assert.doesNotMatch(
    xml.replace(/&(amp|lt|gt|quot|apos);/g, ""),
    /&/,
    "a bare & in the feed: a title was not escaped",
  );
  const essays = listThoughts();
  assert.ok(essays.length > 0, "the feed has nothing to list");
  const newest = `${APP_URL}/thoughts/${essays[0]!.slug}`;
  const firstItem = xml.slice(xml.indexOf("<item>"), xml.indexOf("</item>"));
  assert.ok(firstItem.includes(`<link>${newest}</link>`), "the newest essay is not first");
  assert.equal([...xml.matchAll(/<item>/g)].length, essays.length);

  // /thoughts/rss.xml is the same feed at the address readers probe.
  const alias = fs.readFileSync("src/app/thoughts/rss.xml/route.ts", "utf8");
  assert.match(alias, /redirect\("\/rss\.xml"\)/);

  // ── The connector's discovery document ────────────────────────────────────
  const doc = (await discovery().json()) as Record<string, unknown>;
  assert.equal(typeof doc.resource, "string");
  assert.ok(String(doc.resource).endsWith("/api/mcp"), "the document must name /api/mcp");
  assert.ok(
    Array.isArray(doc.authorization_servers) && doc.authorization_servers.length > 0,
    "it names who issues the credential",
  );
  assert.ok(Array.isArray(doc.scopes_supported) && doc.scopes_supported.length > 0);

  // ── Studio hops: where each lands has not moved ───────────────────────────
  // These addresses are in links on studio sites already built. Each must
  // still send a person on, to the studio's own address and nowhere else.
  const origin = new URL(COMMISSION.studioOrigin).origin;
  const priv = studioPrivate();
  assert.equal(priv.status, 303);
  assert.equal(priv.headers.get("location"), `${COMMISSION.studioOrigin}/private/`);
  const left = studioLeft();
  assert.equal(left.status, 303);
  assert.equal(new URL(left.headers.get("location")!).origin, origin);
  const back = studioReturn(new NextRequest("https://loki.example/studio/return?to=/work/"));
  assert.equal(back.status, 303);
  assert.equal(new URL(back.headers.get("location")!).origin, origin);
  // A "to" that points elsewhere is not followed: the origin is fixed.
  const elsewhere = studioReturn(
    new NextRequest("https://loki.example/studio/return?to=https://evil.example/"),
  );
  assert.equal(new URL(elsewhere.headers.get("location")!).origin, origin);
  assert.ok(
    fs.existsSync("src/app/(app)/projects/go/[name]/route.ts"),
    "/projects/go/[name] is gone; studio sites link to it",
  );
  console.log(`must-keep-working-flows: ok (${essays.length} essays in the feed)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
