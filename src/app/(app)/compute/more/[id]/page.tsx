import { notFound } from "next/navigation";
import { ListingPage } from "@/components/redesign/marketplace/ListingPage";
import { loadListing } from "@/lib/compute/market-view";
import { marketplaceOpen } from "@/lib/compute/marketplace-flags";
import { requirePageUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

export const metadata = { title: "A computer on offer" };
export const dynamic = "force-dynamic";

export default async function ListingRoute({ params }: { params: Promise<{ id: string }> }) {
  const userId = await requirePageUserId();
  const { id } = await params;
  if (!marketplaceOpen() || !isValidUuid(id)) notFound();
  const found = await loadListing(userId, id);
  if (!found) notFound();
  return <ListingPage {...found} />;
}
