import { cn } from "@/lib/utils";

export type StatusChipTone = "positive" | "warning" | "negative" | "neutral";

/**
 * One status: a word and a dot. Colour never stands alone.
 * Desktop and phone use the same chip; the row around it stays the target.
 */
export function StatusChip({
  tone = "neutral",
  children,
  className,
}: {
  tone?: StatusChipTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("ui-status-chip", `ui-status-chip-${tone}`, className)}>
      <span className={`ui-dot ui-dot-${tone}`} aria-hidden />
      <span>{children}</span>
    </span>
  );
}
