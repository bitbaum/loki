import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AddThisComputer } from "@/components/compute/machine/AddThisComputer";
import { ROUTES } from "@/config/auth";
import { getUserById } from "@/db/queries/users";
import { ADD_COMPUTER_PATH, readConnectAsk } from "@/lib/machines/desktop-connect";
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
    const back = `${ADD_COMPUTER_PATH}?${new URLSearchParams({ ...ask, port: String(ask.port) })}`;
    redirect(`${ROUTES.SIGN_IN}?${new URLSearchParams({ callbackUrl: back })}`);
  }
  const user = await getUserById(userId);
  return <AddThisComputer ask={ask} account={user?.email ?? user?.name ?? null} />;
}
