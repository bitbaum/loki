import { PublicPage } from "@/components/public/PublicPage";
import { FinalCta } from "@/components/public/FinalCta";
import { ThoughtsLibrary } from "@/components/thoughts/ThoughtsLibrary";
import { Rss } from "lucide-react";
import { NewsletterSignup } from "@/components/thoughts/NewsletterSignup";
import { listThoughtTags, listThoughts } from "@/lib/thoughts-content";

export const metadata = {
  title: "Thoughts",
  description: "Essays on architecture, execution systems, and project momentum",
  alternates: {
    types: { "application/rss+xml": "/rss.xml" },
  },
};

export default function ThoughtsPage() {
  const articles = listThoughts();
  const tags = listThoughtTags();

  return (
    <PublicPage
      title="Thoughts"
      lede="Notes from building Loki with Loki, newest first."
      facts={
        <a href="/rss.xml">
          <Rss className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden />
          Follow by RSS
        </a>
      }
      after={<FinalCta />}
    >
      <div data-wide>
        <ThoughtsLibrary articles={articles} tags={tags} />
      </div>
      <div data-wide className="ui-pp-newsletter">
        <NewsletterSignup source="thoughts-index" />
      </div>
    </PublicPage>
  );
}
