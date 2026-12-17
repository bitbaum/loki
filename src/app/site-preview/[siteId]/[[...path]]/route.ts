/**
 * The latest version of a data site at its unguessable id (src/lib/sites/served.ts).
 * Never indexed; script-free and sandboxed like the published site.
 */
import { serveSitePreview } from "@/lib/sites/render/serve";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ siteId: string; path?: string[] }> },
) {
  const { siteId, path } = await params;
  return serveSitePreview(siteId, path, new URL(req.url).searchParams);
}
