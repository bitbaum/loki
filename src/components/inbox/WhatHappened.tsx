"use client";

import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useT } from "@/components/i18n/Messages";
import { NotificationPanel } from "@/components/shell/NotificationPanel";
import { Modal } from "@/components/ui/modal";

/**
 * What happened, from the foot of the Inbox on a phone: news with nothing to
 * decide, so it is not among the lines and not in the count. A computer has the
 * same in the bell, which a phone does not show.
 */
export function WhatHappened() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const close = () => setOpen(false);
  return (
    <div className="md:hidden">
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between text-sm text-text-secondary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {t("bell.whatHappened")}
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <Modal
          onClose={close}
          position="bottom-mobile"
          size="md"
          padded={false}
          labelledBy={titleId}
          className="ui-notification-modal"
        >
          <NotificationPanel happenedOnly onClose={close} titleId={titleId} />
        </Modal>
      )}
    </div>
  );
}
