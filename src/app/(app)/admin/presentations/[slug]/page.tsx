import { notFound } from "next/navigation";
import { Deck } from "@/components/business/Deck";
import { APP_NAME } from "@/config/brand";
import { INVESTOR_DETAILS } from "@/config/marketing-content";
import { presentation } from "@/config/presentations";
import { getUserById } from "@/db/queries/users";
import { loadAdminMetrics } from "@/lib/admin-metrics/load";
import { loadBusinessModel } from "@/lib/admin/business-model";
import { deckFigures } from "@/lib/admin/deck-figures";
import { isOperatorUser } from "@/lib/auth/operator";
import { resolveDeck } from "@/lib/business/deck";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Presentation", robots: { index: false, follow: false } };

const DAY = 24 * 3_600_000;

/**
 * A presentation, as the owner sees it before it is shared (redesign PRD 9.2
 * point 5). Only the owner's account: anyone else gets the answer of an
 * address that does not exist, checked before anything is read. Its figures
 * are read now, from their sources.
 */
export default async function PresentationPage({ params }: { params: Promise<{ slug: string }> }) {
  const userId = await requirePageUserId();
  const viewer = await getUserById(userId).catch(() => null);
  if (!isOperatorUser(viewer)) notFound();

  const { slug } = await params;
  const deck = presentation(slug);
  if (!deck) notFound();

  const now = new Date();
  const metrics = await loadAdminMetrics({
    from: new Date(now.getTime() - 30 * DAY),
    to: now,
    now,
  }).catch(() => null);
  return (
    <Deck
      deck={resolveDeck(deck, deckFigures({ metrics, finance: loadBusinessModel() }))}
      product={APP_NAME}
      notice="Your preview. Only you can open this; it is not shared from here."
      contactHref={`mailto:${INVESTOR_DETAILS.contact}`}
    />
  );
}
