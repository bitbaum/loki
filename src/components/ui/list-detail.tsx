"use client";

import { cn } from "@/lib/utils";
import { PageBack } from "./page-back";

/**
 * List beside the open row on a computer. On a phone the open row is a
 * full-screen detail with Back; the list stays behind it.
 */
export function ListDetail({
  list,
  detail,
  detailOpen,
  onBack,
  backLabel = "Back",
  emptyDetail,
  className,
}: {
  list: React.ReactNode;
  detail: React.ReactNode;
  detailOpen: boolean;
  onBack?: () => void;
  backLabel?: string;
  emptyDetail?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("ui-list-detail", detailOpen && "ui-list-detail-open", className)}
      data-detail-open={detailOpen ? "true" : "false"}
    >
      <div className="ui-list-detail-list">{list}</div>
      <div className="ui-list-detail-pane">
        {detailOpen ? (
          <>
            <div className="ui-list-detail-phone-back md:hidden">
              <PageBack label={backLabel} onClick={onBack} />
            </div>
            {detail}
          </>
        ) : (
          <div className="ui-list-detail-empty hidden md:block">{emptyDetail}</div>
        )}
      </div>
    </div>
  );
}
