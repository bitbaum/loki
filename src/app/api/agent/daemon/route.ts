import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { APP_NAME, APP_SLUG } from "@/config/brand";

/**
 * GET /api/agent/daemon: the headless agent as one file, for the installer
 * (packages/agent, /api/agent/install). Built with the site by
 * scripts/build-agent-runner.mjs, so a server always gets the runner that
 * matches the Loki it talks to.
 *
 * Public (no auth), like the installer: the file holds no credential, and the
 * agent does nothing without the person's token.
 */
export async function GET() {
  try {
    const body = await readFile(
      path.join(process.cwd(), "public", "loki-agent-runner.mjs"),
      "utf8",
    );
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=300",
      },
    });
  } catch (e) {
    console.error(`[${APP_SLUG}/agent/daemon] failed to read:`, (e as Error)?.message);
    return NextResponse.json({ error: `${APP_NAME} agent unavailable` }, { status: 500 });
  }
}
