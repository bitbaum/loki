import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction } from "@/lib/public-story";
import fs from "fs";
import path from "path";
import Link from "next/link";
import type { Metadata } from "next";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { DocContents } from "@/components/public/DocContents";
import { extractToc, normalizeMarkdown, parseFrontmatter } from "@bitbaum/bip-kit";
import "@bitbaum/bip-kit/styles.css";
import "../thoughts/[slug]/thoughts-article.css";
import { ThoughtArticleBody } from "@/components/thoughts/ThoughtArticleBody";
import { parseThoughtBlocks } from "@/lib/thoughts-content";
import { APP_NAME } from "@/config/brand";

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
    <PublicSurface right={<PublicHeaderActions />}>
      <div className="relative z-10 mx-auto max-w-3xl px-4 pb-20 pt-10 sm:px-10 sm:pb-32 sm:pt-16">
        <div className="ui-public-doc-header">
          <h1 className="ui-public-doc-title">{title}</h1>
          {subtitle && <p className="ui-public-doc-subtitle">{subtitle}</p>}
          <p className="ui-public-facts">
            Whitepaper · v{version}
            {publishedAt ? ` · ${publishedAt}` : ""} · {minutes} min read
          </p>
        </div>

        {summary.length > 0 && (
          <section className="ui-whitepaper-summary" aria-labelledby="in-short">
            <h2 id="in-short" className="ui-public-h3">
              In short
            </h2>
            <ul className="mt-3 space-y-2">
              {summary.map((line) => (
                <li key={line} className="ui-public-prose-li">
                  <span className="ui-public-prose-bullet" />
                  <span className="min-w-0">{line}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {toc.length > 1 && <DocContents toc={toc} />}

        <article className="ui-whitepaper-body">
          <ThoughtArticleBody blocks={blocks} />
        </article>

        <div className="ui-public-doc-footer">
          <p className="ui-public-doc-footer-title">Ready to close the execution gap?</p>
          {/* One story (lib/public-story): while sign-ups are paused this
              offers the waitlist, not an account that cannot be made. */}
          <p className="ui-public-doc-footer-note">
            {open
              ? `Create an account and give ${APP_NAME} your first project. It is free while prices are not announced.`
              : "Sign-up is paused for now. Leave your email, and we'll invite you when it reopens."}
          </p>
          <div className="mx-auto max-w-sm sm:max-w-none">
            <Link href={start.href} className="ui-public-cta w-full sm:w-auto">
              {open ? "Get started" : start.label}
            </Link>
          </div>
        </div>
      </div>
    </PublicSurface>
  );
}
