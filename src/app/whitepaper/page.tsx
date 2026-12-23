import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction } from "@/lib/public-story";
import fs from "fs";
import path from "path";
import Link from "next/link";
import type { Metadata } from "next";
import { WhereFrom } from "@/components/ui/where-from";
import { PublicPage } from "@/components/public/PublicPage";
import { extractToc, normalizeMarkdown, parseFrontmatter } from "@bitbaum/bip-kit";
import "@bitbaum/bip-kit/styles.css";
import "../thoughts/[slug]/thoughts-article.css";
import { ArticleSections } from "@/components/thoughts/ArticleSections";
import { parseThoughtBlocks } from "@/lib/thoughts-content";
import { APP_NAME } from "@/config/brand";
import { longDate } from "@/lib/dates";

export const metadata: Metadata = {
  title: "Whitepaper",
  description:
    "A technical architecture for sustained autonomous execution across many projects simultaneously.",
};

export default function WhitepaperPage() {
  const open = signupsOpen();
  const start = startAction(open);
  const raw = fs.readFileSync(path.join(process.cwd(), "content", "whitepaper.md"), "utf-8");
  const { meta, body } = parseFrontmatter(raw);
  const blocks = parseThoughtBlocks(normalizeMarkdown(body));
  const field = (key: string) => {
    const value = meta[key];
    return Array.isArray(value) ? value.join(", ") : value;
  };
  const title = field("title") ?? "Whitepaper";
  const subtitle = field("subtitle") ?? "";
  const version = field("version") ?? "0.1";
  const publishedAt = field("publishedAt") ?? "";
  // The same heading ids the rendered headings carry, so the two cannot drift.
  const toc = extractToc(blocks).filter((entry) => entry.level === 2);
  // The short version, from the document's own frontmatter — so a reader can
  // decide whether to read 1,900 words before scrolling 11,000px of them.
  const summary = Array.isArray(meta.summary) ? meta.summary.map(String) : [];
  const minutes = Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 230));

  return (
    <PublicPage
      title={title}
      lede={subtitle || undefined}
      facts={
        <>
          Whitepaper {version}
          {publishedAt ? ` · ${longDate(publishedAt)}` : ""} · {minutes} min read{" "}
          <WhereFrom of="whitepaper-figures" />
        </>
      }
      contents={[
        ...(summary.length > 0 ? [{ id: "in-short", label: "In short" }] : []),
        ...toc.map((entry) => ({ id: entry.id, label: entry.text })),
      ]}
    >
      {summary.length > 0 && (
        <section id="in-short">
          <h2>In short</h2>
          <ul className="list-disc space-y-2 pl-6">
            {summary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      <ArticleSections blocks={blocks} />

      {/* One story (lib/public-story): while sign-ups are paused this offers
          the waitlist, not an account that cannot be made. */}
      <section id="start">
        <h2>Try it</h2>
        <p>
          {open
            ? `Create an account and give ${APP_NAME} your first project. It is free while prices are not announced.`
            : "Sign-up is paused for now. Leave your email, and we'll invite you when it reopens."}
        </p>
        <p>
          <Link href={start.href} className="ui-public-cta">
            {open ? "Get started" : start.label}
          </Link>
        </p>
      </section>
    </PublicPage>
  );
}
