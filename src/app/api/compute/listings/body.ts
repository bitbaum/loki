import { z } from "@/lib/api/route-helpers";

/** A listing as the form sends it; lib/compute/market readListing says what is wrong with it. */
export const ListingBody = z.object({
  title: z.string().trim().max(80),
  goodFor: z.string().trim().max(400),
  maxHours: z.number().int(),
  price: z.object({ unit: z.enum(["free", "hour", "day"]), rappen: z.number().int() }),
  payUrl: z.string().trim().max(500).nullable(),
});
