import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AddThisComputer } from "@/components/compute/machine/AddThisComputer";
import { ROUTES } from "@/config/auth";
import { APP_URL } from "@/config/brand";
import { getUserById } from "@/db/queries/users";
import { connectPage, readConnectAsk } from "@/lib/machines/desktop-connect";
import { getPersonSessionUserId } from "@/lib/session";

export const metadata: Metadata = { title: "Add this computer", robots: { index: false } };

/** Opened by Loki Desktop in the browser: one question, one yes. */
export default async function AddComputerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  if (params.done) return <AddThisComputer said="done" />;
  if (params.refused) return <AddThisComputer said="no" />;
  const ask = readConnectAsk(params);
  if (!ask) return <AddThisComputer />;
  const userId = await getPersonSessionUserId();
  if (!userId) {
    const page = new URL(connectPage(APP_URL, ask));
    const back = `${page.pathname}${page.search}`;
    redirect(`${ROUTES.SIGN_IN}?${new URLSearchParams({ callbackUrl: back })}`);
  }
  const user = await getUserById(userId);
  let replaceName: string | null = null;
  if (ask.replaceMachineId) {
    const { getOwnMachine } = await import("@/db/queries/machines");
    const row = await getOwnMachine(userId, ask.replaceMachineId);
    if (!row) return <AddThisComputer said="no" />;
    replaceName = row.displayName || row.name || "this computer";
  }
  return (
    <AddThisComputer
      ask={ask}
      account={user?.email ?? user?.name ?? null}
      replaceName={replaceName}
    />
  );
}
