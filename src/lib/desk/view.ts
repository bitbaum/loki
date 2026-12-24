import { listViewingDevices, sessionNames } from "@/db/queries/desk";
import { deskDevices, type DeskDevice } from "./rules";

export type DeskView = {
  devices: DeskDevice[];
  /** The names the person gave sessions, by machine and tab. */
  names: { cloud: Record<string, string>; local: Record<string, string> };
};

/** What every screen of an account hears about its devices. */
export async function deskView(userId: string, me: string | null): Promise<DeskView> {
  const [rows, names] = await Promise.all([listViewingDevices(userId), sessionNames(userId)]);
  return { devices: deskDevices(rows, me, Date.now()), names };
}

export const channelOf = (source: "cloud" | "machine"): "cloud" | "local" =>
  source === "machine" ? "local" : "cloud";
