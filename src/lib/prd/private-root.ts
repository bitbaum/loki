/**
 * Who may read the private plans on this server.
 *
 * They are kept in one folder, found by the repository's name. A name proves
 * nothing: any account can add a project whose repository has the same one. So
 * the folder opens for this server's operator only, by the id of the person
 * asking, and a caller that does not say who asks gets the public plans.
 */
import { isOperatorId } from "@/lib/auth/operator";

export const PRD_PRIVATE_ROOT_ENV = "LOKI_PRD_PRIVATE_ROOT";

export function privateRootFor(
  viewerId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return isOperatorId(viewerId, env) ? env[PRD_PRIVATE_ROOT_ENV] : undefined;
}

export type PrdReader = {
  /** Who asks. Private plans open only for the operator (privateRootFor). */
  viewerId?: string | null;
  /** A folder named outright, for a test. */
  privateRoot?: string;
};

export const privateRootOf = (reader: PrdReader): string | undefined =>
  reader.privateRoot ?? privateRootFor(reader.viewerId);
