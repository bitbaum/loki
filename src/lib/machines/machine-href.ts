/** One machine's own page. */
export const machineHref = (key: string) => `/compute/machines/${encodeURIComponent(key)}`;

/** A fresh viewer requests view only. Control needs a separate action. */
export const screenHref = (id: string) => machineHref(id) + "/control";

/** Explicitly open the selected computer's terminal rather than a remembered project. */
export const terminalHref = (computer?: string | null) =>
  computer
    ? `/terminal?source=machine&machine=${encodeURIComponent(computer)}&tab=loki-home`
    : "/terminal?source=cloud&tab=loki-home";
