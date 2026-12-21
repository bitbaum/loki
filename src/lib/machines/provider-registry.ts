import { hetznerProvider } from "./hetzner";
import { providerFor, type ComputeProvider } from "./providers";

export const COMPUTE_PROVIDERS: readonly ComputeProvider[] = [hetznerProvider];

export function computeProvider(id: string): ComputeProvider {
  return providerFor(COMPUTE_PROVIDERS, id);
}
