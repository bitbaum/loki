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
import { PrivateAreaList } from "@/components/private/PrivateAreaList";
import { privateAreas } from "@/lib/private-areas";

export const metadata = { title: "Private area" };

type SearchParams = Promise<{ next?: string }>;

export default async function UnlockPage({ searchParams }: { searchParams: SearchParams }) {
  const userId = await requirePageUserId();
  const { next } = await searchParams;
  const nextHref = sanitizeNext(next);

  // An agent-token session or the demo: closed, PIN or not (lib/private-zone-block.ts).
  const closed = await getPrivateZoneBlock(userId);
  if (closed) {
    return (
      <PageLayout title="Private area" subtitle="Closed here">
        <p className="text-sm text-text-secondary">{PRIVATE_ZONE_CLOSED_MESSAGE[closed]}</p>
      </PageLayout>
    );
  }

  // No PIN set → guide the user to Settings → Privacy.
  if (!(await isPrivateZoneConfigured(userId))) {
    return (
      <PageLayout title="Private area" subtitle="Open, no PIN yet">
        <div className="ui-pcols">
          <div className="ui-pin">
            <h2 className="text-lg font-semibold text-text-primary">Set a PIN</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Anyone at this computer or phone can open your personal pages now. With a PIN, only
              you can.
            </p>
            <a href="/settings#privacy" className="ui-btn-primary mt-5 w-full">
              Set a PIN in Settings
            </a>
          </div>
          <PrivateAreaList title="Open now" areas={await privateAreas(userId)} linked />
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
    <PageLayout title="Private area" subtitle="Locked">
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
