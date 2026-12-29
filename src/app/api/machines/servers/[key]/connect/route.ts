/**
 * POST /api/machines/servers/[key]/connect
 *
 * Returns the guided connect instructions for one rented server belonging to
 * the signed-in account. The server's IPv4 address is looked up server-side
 * on demand (never exposed in the /api/machines list) so the user's own laptop
 * terminal can SSH straight into their server without Loki ever storing or
 * handling SSH keys or root passwords.
 */
import { NextResponse } from "next/server";
import { APP_URL } from "@/config/brand";
import { getHetznerKey } from "@/db/queries/hetzner-keys";
import { getApiUserId } from "@/lib/session";
import { openSecret } from "@/lib/secret-box";
import { computeProvider } from "@/lib/machines/provider-registry";
import {
  readServerKey,
  serverCloudInitYaml,
  serverInstallCommand,
  serverSshConnectCommand,
} from "@/lib/machines/own-servers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_req: Request, context: { params: Promise<{ key: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { key } = await context.params;
  const parsed = readServerKey(decodeURIComponent(key));
  if (!parsed) return NextResponse.json({ error: "Unknown server." }, { status: 404 });

  let ipv4: string | null = null;
  if (parsed.provider === "hetzner") {
    const keyRow = await getHetznerKey(userId).catch(() => null);
    const secret = keyRow ? openSecret(keyRow.sealed) : null;
    if (secret) {
      const list = await computeProvider("hetzner").listServers(userId, secret);
      if (list.ok) {
        const match = list.servers.find((s) => String(s.id) === parsed.id);
        ipv4 = match?.ipv4 ?? null;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    installCommand: serverInstallCommand(APP_URL),
    sshCommand: serverSshConnectCommand(ipv4, APP_URL),
    consoleUrl: parsed.provider === "hetzner" ? "https://console.hetzner.cloud" : null,
    cloudInit: serverCloudInitYaml(APP_URL),
  });
}
