/**
 * A published data site, served by Loki until the sites engine is deployed
 * (src/lib/sites/served.ts). Public: no session, script-free, sandboxed.
 */
import { servePublishedSite } from "@/lib/sites/render/serve";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; path?: string[] }> },
) {
  const { slug, path } = await params;
  return servePublishedSite(slug, path);
}
