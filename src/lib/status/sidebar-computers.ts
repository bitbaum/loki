import { machineLine, type Status } from "./model";
import { machineHref } from "@/lib/machines/machine-href";

export function sidebarComputers(status: Pick<Status, "machines" | "computers"> | null) {
  if (!status) return [];
  const computers = status.computers ?? [];
  const rows = status.machines.flatMap((m) => {
    const cloud = m.channel === "cloud";
    const computer = !cloud && m.computer ? computers.find((c) => c.id === m.computer) : null;
    // The local report is one computer's own. Naming a computer that is no
    // longer one of the person's, it is not shown. Naming none, it comes from
    // an older Loki Desktop and stays: that computer used to vanish, with
    // what it was working on, as soon as a newer one joined the account.
    if (!cloud && m.computer && computers.length && !computer) return [];
    const on = computer?.on ?? m.on;
    const working =
      on && m.on && m.takesWork ? m.sessions.filter((s) => s.state === "working") : [];
    const overview = cloud
      ? machineHref("cloud")
      : m.computer
        ? machineHref(m.computer)
        : "/compute";
    const query = new URLSearchParams({ source: cloud ? "cloud" : "machine" });
    if (m.computer) query.set("machine", m.computer);
    if (working.length === 1) query.set("tab", working[0]!.tab);
    return [
      {
        key: m.computer ?? m.channel,
        name: computer?.name ?? m.name,
        on,
        line: on === m.on ? machineLine(m) : on ? "On" : "Off",
        overview,
        href: working.length === 1 ? "/terminal?" + query : overview,
      },
    ];
  });
  const seen = new Set(rows.map((m) => m.key));
  for (const c of computers) {
    if (seen.has(c.id)) continue;
    const overview = machineHref(c.id);
    rows.push({
      key: c.id,
      name: c.name,
      on: c.on,
      line: c.on ? "On" : "Off",
      overview,
      href: overview,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(b.key === "cloud") - Number(a.key === "cloud") ||
      Number(b.on) - Number(a.on) ||
      (a.name ?? "").localeCompare(b.name ?? ""),
  );
}
