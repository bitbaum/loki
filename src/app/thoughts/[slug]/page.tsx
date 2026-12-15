import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { extractToc } from "@bitbaum/bip-kit";
import { Toc, ReadingProgress } from "@bitbaum/bip-kit/react";
import "@bitbaum/bip-kit/styles.css";
import "./thoughts-article.css";
import { APP_URL } from "@/config/brand";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { ThoughtArticleNav } from "@/components/thoughts/ThoughtArticleNav";
import { ShareBar } from "@/components/thoughts/ShareBar";
import { NewsletterSignup } from "@/components/thoughts/NewsletterSignup";
import { ThoughtArticleBody } from "@/components/thoughts/ThoughtArticleBody";
import { SupersededNotice } from "@/components/thoughts/SupersededNotice";
import { supersededNotice } from "@/lib/thought-superseded";
import { longDate } from "@/lib/dates";
import {
  getAdjacentThoughts,
  getRelatedThoughts,
  getThought,
  parseThoughtBlocks,
} from "@/lib/thoughts-content";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = getThought(slug);
  if (!article) return { title: "Not Found" };
  // type=article + publishedTime + tags turn the OG preview into a recognized
  // article card on Facebook/LinkedIn/Slack. Image falls back to the root
  // layout's /opengraph-image (generic Loki card) until a per-essay
  // image generator exists.
  return {
    title: article.title,
    description: article.summary,
    alternates: {
      types: { "application/rss+xml": "/rss.xml" },
    },
    openGraph: {
      type: "article",
      title: article.title,
      description: article.summary,
      publishedTime: article.publishedAt || undefined,
      tags: article.tags,
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description: article.summary,
    },
  };
}

export default async function ThoughtArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = getThought(slug);
  if (!article) notFound();
  const blocks = parseThoughtBlocks(article.body);
  const toc = extractToc(blocks);
  const { previous, next } = getAdjacentThoughts(slug);
  const related = getRelatedThoughts(slug);
  const superseded = supersededNotice(article);

  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <ReadingProgress />
      <div className="relative z-10 mx-auto max-w-5xl px-4 pb-20 pt-10 sm:px-10 sm:pt-16">
        <header className="ui-public-doc-header">
          <h1 className="ui-public-doc-title">{article.title}</h1>
          {article.summary && <p className="ui-public-doc-subtitle">{article.summary}</p>}
          {/* One quiet line of facts, not a row of chips and tags. */}
          <p className="ui-public-facts">
            {article.publishedAt && (
              <>
                <time dateTime={article.publishedAt}>{longDate(article.publishedAt)}</time> ·{" "}
              </>
            )}
            {article.readingTimeMin} min read ·{" "}
            <Link href="/thoughts" className="ui-public-link-standalone">
              All essays
            </Link>
          </p>
        </header>

        {superseded && (
          <div className="mb-8">
            <SupersededNotice notice={superseded} />
          </div>
        )}

        {/* On xl the sticky TOC gets a right rail; the article column keeps
            bip-kit's measured line length regardless. Toc hides itself under
            3 headings, so short essays render a clean single column. The
            essay sits on the page, not in a card. */}
        {/* The rail must be as tall as the article or the sticky list inside it
            has nowhere to stick (items-start made it exactly its own height). On
            a phone the same list is one closed line above the essay. */}
        <details className="bp-deep mb-6 lg:hidden">
          <summary className="bp-deep-summary">On this page</summary>
          <div className="bp-deep-body">
            <Toc items={toc} />
          </div>
        </details>
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-8">
          <article>
            <ThoughtArticleBody blocks={blocks} />
          </article>
          <aside className="hidden lg:block">
            <Toc items={toc} />
          </aside>
        </div>

        <div className="mt-10 border-t border-border-subtle pt-6">
          <ShareBar url={`${APP_URL}/thoughts/${slug}`} title={article.title} />
        </div>

        <div className="mt-10 space-y-10">
          <ThoughtArticleNav previous={previous} next={next} related={related} />
          <NewsletterSignup source={slug} />
        </div>
      </div>
    </PublicSurface>
  );
}
