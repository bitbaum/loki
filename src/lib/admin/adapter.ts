/**
 * Everything Business needs from the product it runs in, in one place (R16.1).
 * The screens (src/app/(app)/admin) read Loki only through `lokiBusiness`; the
 * model, the write-up, the decks and the export under it know no product. This
 * is what moves behind @bitbaum/adminkit when that package takes the screens.
 */
import type { ProductRow } from "@bitbaum/adminkit/products";
import { APP_URL } from "@/config/brand";
import { ECOSYSTEM_LINKS } from "@/config/ecosystem";
import type { ImproveApp } from "@/lib/improve/brief";
import { PRICING_CURRENCY, PRICING_PLANS } from "@/config/plans";
import { PRESENTATIONS } from "@/config/presentations";
import { waitlistCounts } from "@/db/queries/waitlist";
import { loadBusinessModel, type LoadedBusinessModel } from "@/lib/admin/business-model";
import { allProducts } from "@/lib/admin/all-products";
import { lokiWriteup } from "@/lib/admin/business-writeup";
import { deckFigures } from "@/lib/admin/deck-figures";
import { loadAdminMetrics } from "@/lib/admin-metrics/load";
import type { AdminMetricsExport } from "@/lib/admin-metrics/export";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { isOperatorUser } from "@/lib/auth/operator";
import type { WriteupSection } from "@/lib/business/writeup";
import { paymentsOpen } from "@/lib/oc-pay";
import { planEngineUsd } from "@/lib/plan";

export type BusinessAdapter = {
  /** The product's name, as its screens say it. */
  product: string;
  currency: string;
  /** Who may see any of this. */
  mayOpen: (viewer: { id?: string | null } | null | undefined) => boolean;
  /** The plans on sale, at the price and AI time in force now. */
  plans: () => { key: string; name: string; priceMonthly: number; engineUsd: number }[];
  /** What the product recorded in a period. */
  metrics: (period: { from: Date; to: Date; now?: Date }) => Promise<AdminMetricsExport>;
  /** This product and the owner's others, one row each. */
  products: () => Promise<ProductRow[]>;
  finance: () => LoadedBusinessModel;
  signupsOpen: () => boolean;
  waitlist: () => ReturnType<typeof waitlistCounts>;
  writeup: (metrics: AdminMetricsExport) => WriteupSection[];
  decks: typeof PRESENTATIONS;
  /** What a run that improves this app is told (R16.3). */
  improve: ImproveApp;
  /** Where decks are shared and who opened what is counted. */
  room: string;
};

export const lokiBusiness: BusinessAdapter = {
  product: "Loki",
  currency: PRICING_CURRENCY,
  mayOpen: (viewer) => isOperatorUser(viewer),
  plans: () =>
    PRICING_PLANS.flatMap(({ key, name, priceMonthly }) =>
      priceMonthly ? [{ key, name, priceMonthly, engineUsd: planEngineUsd(key) }] : [],
    ),
  metrics: loadAdminMetrics,
  products: () => {
    const now = new Date();
    return allProducts({ name: "Loki", url: APP_URL }, () =>
      loadAdminMetrics({ from: new Date(now.getTime() - 30 * 24 * 3_600_000), to: now, now }),
    );
  },
  finance: () => loadBusinessModel(),
  signupsOpen: () => signupsOpen(),
  waitlist: () => waitlistCounts(),
  writeup: (metrics) => {
    const finance = loadBusinessModel();
    return lokiWriteup({
      figures: deckFigures({ metrics, finance }),
      finance,
      paymentsOpen: paymentsOpen(),
    });
  },
  decks: PRESENTATIONS,
  improve: { app: "Loki", project: "loki", liveUrl: APP_URL, changesAtMost: 5 },
  room: ECOSYSTEM_LINKS.loki,
};
