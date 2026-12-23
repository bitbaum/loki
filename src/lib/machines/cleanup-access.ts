import { isOperatorId } from "@/lib/auth/operator";

/**
 * Who may clean a machine: its owner. Loki Cloud holds every account's work,
 * so only the operator sees what lies on its disk; a person's own computer is
 * reached by their own token alone.
 */
export const mayCleanMachine = (userId: string, machine: "cloud" | "local"): boolean =>
  machine === "local" || isOperatorId(userId);
