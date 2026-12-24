"use client";

import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { ownerChangeWords } from "@/lib/admin/owner-change-words";
import { formatViewerDateTime } from "@/lib/dates";

/** What the owner changed here and when, newest first, in their own time. */
export function OwnerChanges({
  changes,
}: {
  changes: { id: string; action: string; meta: unknown; at: Date }[];
}) {
  const timeZone = useSessionTimeZone();
  if (changes.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" aria-label="Changes">
      {changes.slice(0, 5).map((c) => (
        <li key={c.id} className="text-sm text-text-secondary">
          {ownerChangeWords(c)} {formatViewerDateTime(c.at, timeZone)}
        </li>
      ))}
    </ul>
  );
}
