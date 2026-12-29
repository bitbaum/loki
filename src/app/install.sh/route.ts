/**
 * GET /install.sh — the one-line Linux install. Public, like /download.
 * The script lives in scripts/install-desktop.sh so it can be tested.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";

export async function GET() {
  const file = path.join(process.cwd(), "scripts", "install-desktop.sh");
  const body = await readFile(file, "utf8");
  return new Response(body, {
    headers: {
      "Content-Type": "text/x-shellscript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
