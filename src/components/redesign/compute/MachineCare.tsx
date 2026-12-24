import type { MachineCard } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { cn } from "@/lib/utils";

/** What a machine needs, most useful first: the same lines on Compute and on
 *  Health, from the one rule (lib/machines/suggestions). */
export function MachineCare({ care }: { care: MachineCard["care"] }) {
  if (care.length === 0) return null;
  return (
    <ul className="ui-machine-care" aria-label={C.facts.care}>
      {care.map((c) => (
        <li key={c.text} className={cn(c.level === "bad" && "ui-machine-care-bad")}>
          {c.text}
        </li>
      ))}
    </ul>
  );
}
