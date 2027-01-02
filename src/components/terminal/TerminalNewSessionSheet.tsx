"use client";

import type { ComponentProps } from "react";
import { Modal } from "@/components/ui/modal";
import { TerminalLaunch } from "./TerminalLaunch";
import type { useNewSession } from "./use-new-session";

/**
 * New session, as a dialog: a bottom sheet on a phone. It closes as soon as the
 * session is asked for; the header's row of sessions is where the new one
 * appears, already selected. Start stays in the foot, whatever is scrolled.
 */
export function TerminalNewSessionSheet({
  onClose,
  onStarted,
  onOpenSession,
  ...launch
}: ComponentProps<typeof TerminalLaunch> & { onClose: () => void }) {
  return (
    <Modal
      onClose={onClose}
      position="bottom-mobile"
      padded={false}
      size="lg"
      className="ui-sheet"
      labelledBy="new-session-title"
    >
      <TerminalLaunch
        {...launch}
        framed={false}
        onCancel={onClose}
        onStarted={(tab, commandId) => {
          onStarted?.(tab, commandId);
          onClose();
        }}
        onOpenSession={(tab) => {
          onOpenSession?.(tab);
          onClose();
        }}
      />
    </Modal>
  );
}

/** The dialog while it is open and there is something to start. */
export function NewSessionDialog({
  state,
  launch,
}: {
  state: ReturnType<typeof useNewSession>;
  launch: ComponentProps<typeof TerminalLaunch> | null;
}) {
  if (!state.open || !launch) return null;
  return (
    <TerminalNewSessionSheet
      {...launch}
      draft={state.draft}
      onDraft={state.onDraft}
      stayOnMachine={state.box !== null}
      onClose={state.close}
    />
  );
}
