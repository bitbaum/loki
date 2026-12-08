import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { COMMISSION } from "@/config/commission";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { WebsiteChangeBrief } from "@/components/public/WebsiteChangeBrief";

export const metadata: Metadata = {
  title: "Start from a website",
  description:
    "Name your website and get a free consultation first: what is costing you visitors, what is already right, and what to fix. Then Loki's agents build the new version you choose — you review it before anything goes live.",
};

/**
 * Was /commission — a word that means hiring someone, on a page where you
 * build it yourself. /commission now redirects here (the studio's own
 * engagement contract keeps its name and URL).
 */
export default async function ChangeWebsitePage({
  searchParams,
}: {
  searchParams: Promise<{ package?: string }>;
}) {
  const params = await searchParams;
  if (params.package) redirect(`${COMMISSION.studioHireUrl}#website`);
  const session = await auth();
  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-public-container pb-14 pt-10 sm:pt-16">
        <div className="mx-auto max-w-2xl space-y-6">
          <WebsiteChangeBrief signedIn={Boolean(session?.user)} />
        </div>
      </main>
    </PublicSurface>
  );
}
