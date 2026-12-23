import type { Metadata } from "next";
import { NoScreenMode } from "@/components/voice/NoScreenMode";
import { isSiteOperator } from "@/db/queries/users";
import { requirePageUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Talk to Loki" };

// No-screen mode — the fleet by ear. One tap, then the phone goes in the
// pocket: Loki reads the fleet aloud, listens, acts, and announces what
// changes. The loop lives in components/voice/NoScreenMode.
export default async function VoicePage() {
  const userId = await requirePageUserId();
  // The studio-voice notice is Groq's admin steps: only the operator is shown it.
  const isAdmin = await isSiteOperator(userId).catch(() => false);
  return (
    <div className="app-page ui-page-shell app-viewport-pane flex flex-col">
      <NoScreenMode isAdmin={isAdmin} />
    </div>
  );
}
