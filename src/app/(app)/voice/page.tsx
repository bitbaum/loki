import type { Metadata } from "next";
import { NoScreenMode } from "@/components/voice/NoScreenMode";
import { TalkNeedsYou } from "@/components/redesign/app/talk-needs-you";
import { PageLayout } from "@/components/ui/page-layout";
import { isSiteOperator } from "@/db/queries/users";
import { requirePageUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Talk to Loki" };

// No-screen mode — the fleet by ear. One tap, then the phone goes in the
// pocket: Loki reads the fleet aloud, listens, acts, and announces what
// changes. The loop lives in components/voice/NoScreenMode.
export default async function VoicePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; source?: string | string[] }>;
}) {
  const { tab, source } = await searchParams;
  const userId = await requirePageUserId();
  // The studio-voice notice is Groq's admin steps: only the operator is shown it.
  const isAdmin = await isSiteOperator(userId).catch(() => false);
  return (
    <PageLayout title="Talk" kind="split">
      <TalkNeedsYou />
      <NoScreenMode
        isAdmin={isAdmin}
        session={
          typeof tab === "string" && tab
            ? { tab: tab.slice(0, 120), channel: source === "machine" ? "local" : "cloud" }
            : null
        }
      />
    </PageLayout>
  );
}
