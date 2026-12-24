"use client";

import { useSheetDrag } from "@/hooks/use-sheet-drag";

/** The handle at the top of a phone sheet: pull it down and the sheet closes.
 *  It must be the sheet's direct first child. The close button beside the title
 *  says the same to a keyboard or a reader. */
export function SheetGrip({ onClose }: { onClose: () => void }) {
  const drag = useSheetDrag(onClose);
  return (
    <div className="ui-sheet-pull md:hidden" aria-hidden="true" {...drag}>
      <span className="ui-sheet-grip" />
    </div>
  );
}
