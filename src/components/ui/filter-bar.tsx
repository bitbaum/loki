import { cn } from "@/lib/utils";

/**
 * Sticky filters under the top bar. On a phone the row scrolls sideways
 * rather than wrapping into orphan chips.
 */
export function FilterBar({
  children,
  className,
  label = "Filters",
}: {
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <div className={cn("ui-filter-bar", className)} role="search" aria-label={label}>
      {children}
    </div>
  );
}
