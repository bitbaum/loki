import { redirect } from "next/navigation";
import { StartSite } from "@/components/sites/StartSite";
import { sitesLokiWroteFor } from "@/db/queries/site-builds";
import { isOperatorId } from "@/lib/auth/operator";
import { requirePageUserId } from "@/lib/session";
import { FIRST_SITE, FIRST_SITE_COPY } from "@/config/first-site";

export const metadata = { title: FIRST_SITE_COPY.title };

/** Say what the site is for; Loki writes it while you watch (lib/sites/first-site.ts). */
export default async function NewSitePage({
  searchParams,
}: {
  searchParams: Promise<{ words?: string; name?: string }>;
}) {
  const userId = await requirePageUserId();
  const { words, name } = await searchParams;
  // An account that already has its free site goes to it: one site, kept changing.
  if (!isOperatorId(userId)) {
    const mine = await sitesLokiWroteFor(userId);
    if (mine.length >= FIRST_SITE.sitesPerAccount) redirect(`/sites/${mine[0].siteId}`);
  }
  return (
    <div className="app-page mx-auto max-w-3xl">
      <StartSite
        initialWords={(words ?? "").slice(0, FIRST_SITE.wordsMax)}
        initialName={(name ?? "").slice(0, 80)}
      />
    </div>
  );
}
