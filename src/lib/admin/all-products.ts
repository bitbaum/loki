/**
 * Every product's figures for Business › All products. The others answer over
 * the web; Loki's own are read here, the way its Numbers screen reads them, so
 * the two cannot disagree.
 */
import { usageReport } from "@bitbaum/adminkit/numbers";
import {
  figuresOf,
  productMetrics,
  readProducts,
  type ProductRow,
} from "@bitbaum/adminkit/products";
import { ownProducts } from "@/config/own-products";
import { loadUsageFacts } from "@/db/queries/usage-facts";
import type { AdminMetricsExport } from "@/lib/admin-metrics/export";

export async function allProducts(
  self: { name: string; url: string },
  metrics: () => Promise<AdminMetricsExport>,
): Promise<ProductRow[]> {
  const [others, facts, own] = await Promise.all([
    readProducts(ownProducts(process.env)),
    loadUsageFacts().catch(() => null),
    metrics().catch(() => null),
  ]);
  const figures = figuresOf(
    productMetrics({
      app: "loki",
      report: facts && usageReport(facts, new Date()),
      customersByPlan: own?.revenue.customers_by_plan ?? null,
      mrrChf: own?.revenue.mrr_gross ?? null,
    }),
  )!;
  return [
    {
      id: "loki",
      name: self.name,
      href: new URL("/admin", self.url).href,
      up: true,
      state: facts || own ? "read" : "unreadable",
      figures,
    },
    ...others,
  ];
}
