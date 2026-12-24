"use client";

import { useEffect, useRef } from "react";
import { NARROW_QUERY } from "@/hooks/use-is-narrow";
import { cn } from "@/lib/utils";
import { PageBack } from "./page-back";
import { PushedDetail } from "./pushed-detail";

/**
 * List beside the open row on a computer. On a phone the open row is a
 * full-screen detail with Back; the list stays behind it. Browser Back
 * closes the detail the same way the on-screen Back does.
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
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (!detailOpen || !onBackRef.current) return;
    // Beside the list nothing was left behind, so Back must leave the page. An
    // entry pushed there swallowed the first press of Back on every computer.
    if (!window.matchMedia(NARROW_QUERY).matches) return;
    window.history.pushState({ lokiListDetail: true }, "");
    const onPop = () => onBackRef.current?.();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [detailOpen]);

  const close = () => {
    onBack?.();
    if (
      window.history.state &&
      (window.history.state as { lokiListDetail?: boolean }).lokiListDetail
    ) {
      window.history.back();
    }
  };

  return (
    <div
      className={cn("ui-list-detail", detailOpen && "ui-list-detail-open", className)}
      data-detail-open={detailOpen ? "true" : "false"}
    >
      <PushedDetail active={detailOpen} />
      <div className="ui-list-detail-list">{list}</div>
      <div className="ui-list-detail-pane">
        {detailOpen ? (
          <>
            <div className="ui-list-detail-phone-back md:hidden">
              <PageBack label={backLabel} onClick={close} />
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
