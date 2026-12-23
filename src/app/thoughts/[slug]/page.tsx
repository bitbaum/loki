import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { extractToc } from "@bitbaum/bip-kit";
import { ReadingProgress } from "@bitbaum/bip-kit/react";
import "@bitbaum/bip-kit/styles.css";
import "./thoughts-article.css";
import { APP_URL } from "@/config/brand";
import { PublicPage } from "@/components/public/PublicPage";
import { ThoughtArticleNav } from "@/components/thoughts/ThoughtArticleNav";
import { ShareBar } from "@/components/thoughts/ShareBar";
import { NewsletterSignup } from "@/components/thoughts/NewsletterSignup";
import { ArticleSections } from "@/components/thoughts/ArticleSections";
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
  const toc = extractToc(blocks).filter((entry) => entry.level === 2);
  const { previous, next } = getAdjacentThoughts(slug);
  const related = getRelatedThoughts(slug);
  const superseded = supersededNotice(article);

  return (
    <PublicPage
      back={<Link href="/thoughts">Thoughts</Link>}
      title={article.title}
      lede={article.summary || undefined}
      facts={
        <>
          {article.publishedAt && (
            <>
              <time dateTime={article.publishedAt}>{longDate(article.publishedAt)}</time> ·{" "}
            </>
          )}
          {article.readingTimeMin} min read
        </>
      }
      contents={toc.map((entry) => ({ id: entry.id, label: entry.text }))}
      after={
        <div className="ui-pp ui-pp-after">
          <ThoughtArticleNav previous={previous} next={next} related={related} />
          <NewsletterSignup source={slug} />
        </div>
      }
    >
      <ReadingProgress />
      {superseded && <SupersededNotice notice={superseded} />}
      <ArticleSections blocks={blocks} />
      <ShareBar url={`${APP_URL}/thoughts/${slug}`} title={article.title} />
    </PublicPage>
  );
}
