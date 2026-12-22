/**
 * The memory and CPU ceilings the deploy writes onto each live product
 * (R77). Compute shows these configured values. A live systemd read happens
 * on the box at deploy; this file is the source the scripts and the page share.
 */
export const PRODUCT_LIMITS = [
  { unit: "loki-app", memoryMax: "1G", cpuQuota: "80%" },
  { unit: "loki-embed", memoryMax: "1G", cpuQuota: "50%" },
  { unit: "product apps", memoryMax: "1G", cpuQuota: "80%" },
  { unit: "postgresql", memoryMax: "kept from the unit", cpuQuota: "80%" },
] as const;
