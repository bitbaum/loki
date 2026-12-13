import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { releaseFile } from "@/lib/desktop-releases";

export const dynamic = "force-dynamic";

/**
 * GET /download/desktop/<file> — Loki Desktop's installers and update
 * manifests (lib/desktop-releases). Public, like the download page.
 * Manifests are never cached, so an update shows up at once.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file: name } = await ctx.params;
  const found = releaseFile(name);
  if (!found) return NextResponse.json({ error: "No such file." }, { status: 404 });
  let size: number;
  try {
    const st = await fs.promises.stat(found.file);
    if (!st.isFile()) throw new Error("not a file");
    size = st.size;
  } catch {
    return NextResponse.json({ error: "No such file." }, { status: 404 });
  }
  const body = Readable.toWeb(fs.createReadStream(found.file)) as ReadableStream;
  return new Response(body, {
    headers: {
      "Content-Type": found.type,
      "Content-Length": String(size),
      "Cache-Control": found.manifest ? "no-store" : "public, max-age=300",
      ...(found.manifest ? {} : { "Content-Disposition": `attachment; filename="${name}"` }),
    },
  });
}
