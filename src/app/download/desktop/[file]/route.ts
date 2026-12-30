import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { releaseFile, releaseNames, savedAs, staleMacDesktopFile } from "@/lib/desktop-releases";

export const dynamic = "force-dynamic";

/**
 * GET /download/desktop/<file> — Loki Desktop's installers and update
 * manifests (lib/desktop-releases). Public, like the download page.
 * Manifests are never cached, so an update shows up at once.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file: name } = await ctx.params;
  if (staleMacDesktopFile(name))
    return NextResponse.json(
      { error: "This version is not published for macOS." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  let found: ReturnType<typeof releaseFile> = null;
  let size = 0;
  for (const candidate of releaseNames(name)) {
    const file = releaseFile(candidate);
    if (!file) continue;
    try {
      const st = await fs.promises.stat(file.file);
      if (!st.isFile()) continue;
      found = file;
      size = st.size;
      break;
    } catch {
      // Not under this name; try the other.
    }
  }
  if (!found) return NextResponse.json({ error: "No such file." }, { status: 404 });
  const body = Readable.toWeb(fs.createReadStream(found.file)) as ReadableStream;
  return new Response(body, {
    headers: {
      "Content-Type": found.type,
      "Content-Length": String(size),
      "Cache-Control": found.manifest ? "no-store" : "public, max-age=300",
      ...(found.manifest
        ? {}
        : { "Content-Disposition": `attachment; filename="${savedAs(name)}"` }),
    },
  });
}
