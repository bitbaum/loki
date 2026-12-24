"use client";

import type { RefObject } from "react";
import { useSheetDrag } from "@/hooks/use-sheet-drag";

/** The handle at the top of a phone sheet: pull it down and the sheet closes.
 *  The close button beside the title says the same to a keyboard or a reader. */
export function SheetGrip({
  sheet,
  onClose,
}: {
  sheet: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const drag = useSheetDrag(sheet, onClose);
  return (
    <div className="ui-sheet-pull md:hidden" aria-hidden="true" {...drag}>
      <span className="ui-sheet-grip" />
    </div>
  );
}
