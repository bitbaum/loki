import { NextRequest, NextResponse } from "next/server";
import {
  answerCloudRequest,
  listCloudRequests,
  readCloudPrices,
  saveCloudPrice,
} from "@/db/queries/compute-marketplace";
import {
  closeReport,
  listListingsForSiteOwner,
  setListingBlocked,
} from "@/db/queries/compute-listings";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { isOperatorId } from "@/lib/auth/operator";
import { MAX_RAPPEN, priceUnitOf, priceWords, publicName } from "@/lib/compute/market";
import { tellCloudAnswer, tellListingPaused } from "@/lib/compute/market-notify";
import {
  cloudPriceWords,
  computeSalesAreOpen,
  LOKI_CLOUD_OFFERS,
  marketplaceOpen,
} from "@/lib/compute/marketplace-flags";
import { getPersonSessionUserId } from "@/lib/session";

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
const stale = () =>
  NextResponse.json({ error: "This was already done. Here is how it stands." }, { status: 409 });

/** The owner in their own session; an agent's token never opens this. */
async function siteOwner(): Promise<string | null> {
  const userId = await getPersonSessionUserId();
  return userId && isOperatorId(userId) ? userId : null;
}

const titleOf = (offer: string) => LOKI_CLOUD_OFFERS.find((o) => o.id === offer)?.title ?? offer;

async function load() {
  const [requests, prices, { listings, reports }] = await Promise.all([
    listCloudRequests(),
    readCloudPrices(),
    listListingsForSiteOwner(),
  ]);
  return {
    marketplaceOpen: marketplaceOpen(),
    salesOpen: computeSalesAreOpen(),
    requests: requests.map(({ request: r, name, email }) => ({
      id: r.id,
      who: name?.trim() || email || "An account without a name",
      email,
      offer: titleOf(r.kind),
      note: r.note === titleOf(r.kind) ? null : r.note,
      priceWords: r.priceWords,
      state: r.state,
      answer: r.answer,
      at: r.createdAt.toISOString(),
    })),
    offers: LOKI_CLOUD_OFFERS.map((offer) => {
      const price = prices.get(offer.id) ?? null;
      return { id: offer.id, title: offer.title, price, words: cloudPriceWords(price, true) };
    }),
    listings: listings.map((l) => ({
      id: l.id,
      title: l.title,
      goodFor: l.goodFor,
      owner: publicName({ name: l.ownerName, username: l.ownerUsername }),
      priceWords: priceWords({ unit: priceUnitOf(l.priceUnit), rappen: l.priceRappen }),
      payUrl: l.payUrl,
      blocked: l.blockedAt ? (l.blockedWhy ?? "") : null,
    })),
    reports: reports.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
}
export type MarketplaceOfficeView = Awaited<ReturnType<typeof load>>;

export async function GET() {
  if (!(await siteOwner())) return notFound();
  return NextResponse.json(await load(), { headers: { "Cache-Control": "no-store" } });
}

const words = z.string().trim().min(3).max(500);
const Body = z.discriminatedUnion("do", [
  z.object({
    do: z.literal("answer"),
    id: z.string().uuid(),
    accepted: z.boolean(),
    message: words,
  }),
  z.object({
    do: z.literal("price"),
    offer: z.enum(LOKI_CLOUD_OFFERS.map((o) => o.id)),
    price: z
      .object({
        unit: z.enum(["hour", "day", "month"]),
        rappen: z
          .number()
          .int()
          .min(1)
          .max(MAX_RAPPEN * 10),
      })
      .nullable(),
  }),
  z.object({ do: z.literal("pause"), id: z.string().uuid(), why: words }),
  z.object({ do: z.literal("allow"), id: z.string().uuid() }),
  z.object({ do: z.literal("close-report"), id: z.string().uuid() }),
]);

/** Answer a request, set a price, pause a listing or close a report. */
export async function POST(req: NextRequest) {
  const userId = await siteOwner();
  if (!userId) return notFound();
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  switch (body.do) {
    case "answer": {
      const state = body.accepted ? "accepted" : "declined";
      const done = await answerCloudRequest(body.id, state, body.message);
      if (!done) return stale();
      await tellCloudAnswer(done.userId, titleOf(done.offer), body.accepted, body.message);
      break;
    }
    case "price": {
      const before = (await readCloudPrices()).get(body.offer);
      await saveCloudPrice(userId, body.offer, body.price, {
        title: titleOf(body.offer),
        from: cloudPriceWords(before, true),
        to: cloudPriceWords(body.price, true),
      });
      break;
    }
    case "pause": {
      const paused = await setListingBlocked(userId, body.id, body.why);
      if (!paused) return stale();
      await tellListingPaused(paused.ownerId, paused.title, body.why);
      break;
    }
    case "allow":
      if (!(await setListingBlocked(userId, body.id, null))) return stale();
      break;
    case "close-report":
      if (!(await closeReport(body.id))) return stale();
  }
  return NextResponse.json(await load());
}
