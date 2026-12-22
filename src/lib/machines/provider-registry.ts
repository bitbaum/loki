import { hetznerProvider } from "./hetzner";
import { ownMachinesProvider } from "./own";
import { providerFor, type ComputeProvider } from "./providers";

/** Own machines first, then rented ones. A new provider is one more entry. */
export const COMPUTE_PROVIDERS: readonly ComputeProvider[] = [
  ownMachinesProvider(async () => []),
  hetznerProvider,
];

export function computeProvider(id: string): ComputeProvider {
  return providerFor(COMPUTE_PROVIDERS, id);
}
