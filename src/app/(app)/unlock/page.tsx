import { redirect } from "next/navigation";
import { requirePageUserId } from "@/lib/session";
import {
  getPrivateZoneBlock,
  isPrivateZoneConfigured,
  isPrivateZoneUnlocked,
  PRIVATE_ZONE_CLOSED_MESSAGE,
} from "@/lib/private-zone";
import { UnlockForm } from "@/components/private/UnlockForm";
import { PageLayout } from "@/components/ui/page-layout";
import { PRIVATE_AREAS_PHRASE } from "@/config/navigation";
import { privateAreas } from "@/lib/private-areas";

export const metadata = { title: "Unlock private zone" };

type SearchParams = Promise<{ next?: string }>;

export default async function UnlockPage({ searchParams }: { searchParams: SearchParams }) {
  const userId = await requirePageUserId();
  const { next } = await searchParams;
  const nextHref = sanitizeNext(next);

  // An agent-token session or the demo: closed, PIN or not (lib/private-zone-block.ts).
  const closed = await getPrivateZoneBlock(userId);
  if (closed) {
    return (
      <PageLayout title="Private zone is closed" maxWidth="max-w-xl">
        <div className="ui-settings-section">
          <p className="text-sm text-text-secondary">{PRIVATE_ZONE_CLOSED_MESSAGE[closed]}</p>
        </div>
      </PageLayout>
    );
  }

  // No PIN set → guide the user to Settings → Privacy.
  if (!(await isPrivateZoneConfigured(userId))) {
    return (
      <PageLayout title="Private zone is open" maxWidth="max-w-xl">
        <div className="ui-settings-section">
          <p className="text-sm text-text-secondary">
            You haven&apos;t set a PIN yet, so the private zone is open. Set one in Settings →
            Privacy to keep {PRIVATE_AREAS_PHRASE} behind a PIN.
          </p>
          <a href="/settings#privacy" className="ui-btn-primary mt-2 inline-flex">
            Open Settings → Privacy
          </a>
        </div>
      </PageLayout>
    );
  }

  // Already unlocked → skip the form, go where the user was headed.
  if (await isPrivateZoneUnlocked(userId)) {
    redirect(nextHref);
  }

  // Concrete counts beat abstract descriptions — the user sees what unlocking
  // actually restores. Falls back to 0 if a count query fails so the page
  // still renders cleanly.
  const areas = await privateAreas(userId);

  return (
    <PageLayout title="Unlock private zone" maxWidth="max-w-xl">
      <UnlockForm next={nextHref} areas={areas} />
    </PageLayout>
  );
}

/**
 * Only allow same-origin destinations; reject anything starting with `//` or a
 * protocol so a crafted `?next=` cannot redirect the user off-site after a
 * successful unlock.
 */
function sanitizeNext(raw: string | undefined): string {
  if (!raw) return "/private";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/private";
  return raw;
}
