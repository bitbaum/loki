/** An AI tool by the name a person knows it by. */
import { PROVIDERS } from "@/lib/agents/provider-specs";

export function aiToolLabel(id: string): string {
  return PROVIDERS.find((p) => p.id === id)?.label ?? id;
}
