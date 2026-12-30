/** One machine's own page. */
export const machineHref = (key: string) => `/compute/machines/${encodeURIComponent(key)}`;

/** A fresh viewer requests view only. Control needs a separate action. */
export const screenHref = (id: string) => machineHref(id) + "/control";
