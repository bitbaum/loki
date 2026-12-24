"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Bell } from "lucide-react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { NARROW_QUERY } from "@/hooks/use-is-narrow";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { useInboxCount } from "@/hooks/use-inbox-count";
import { bellTitle } from "@/lib/inbox/bell";
import { NotificationPanel } from "./NotificationPanel";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { useEscapeToClose } from "@/hooks/use-escape-to-close";

/**
 * Quiet status pill in the app top bar. Three resting states:
 *  - subscribed  → ringing-bell, accent dot. Click to unsubscribe.
 *  - granted/default/denied → muted bell. Click to subscribe (or open OS settings).
 *  - unsupported / not configured → hidden entirely.
 */
/** "Am I past the server render?" — expressed the way BrandVersion already
 *  does it, because `useEffect(() => setMounted(true))` is banned here by
 *  react-hooks/set-state-in-effect. The server snapshot is false, the client
 *  snapshot true, and nothing ever notifies. */
const subscribeNothing = () => () => {};
const onClient = () => true;
const onServer = () => false;

export function NotificationsPill() {
  const [panelOpen, setPanelOpen] = useState(false);
  // The bell's number is the Inbox's (redesign PRD 6.2, sheets u-bell-*):
  // one count, read once for the sidebar, the phone's bar, the top bar and
  // here. Null while it is not known: a bell with no number, never a zero.
  const inboxCount = useInboxCount();
  const phone = useMediaQuery(NARROW_QUERY);
  const sheetTitleId = useId();

  /**
   * Render NOTHING until mounted, so the server and the first client render
   * always agree — whatever the environment says.
   *
   * This was the source of a React #418 on EVERY authenticated page in
   * production, and of nothing at all locally. `publicKeyMissing` comes from
   * `process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY`, and that value has two
   * different origins: the SERVER reads it at RUNTIME, while the CLIENT gets
   * whatever was INLINED at BUILD time. On the box those disagree — the
   * deploy workflow's build step passes no NEXT_PUBLIC_* env at all, so the
   * client bundle has none of them, while the running server has all of them.
   *
   * Measured on prod: the server-rendered HTML contained this button; the
   * hydrated DOM contained zero; and the key appears in 0 of 17 client chunks
   * (1.1MB scanned). Server said "configured, show it", client said "not
   * configured, hide it", and React threw away the tree.
   *
   * A `mounted` gate makes the first render unconditional, which is the same
   * shape ThemeToggle already uses for the same reason. It is defence, not the
   * whole cure: while the key is missing from the bundle, push genuinely
   * cannot work — see scripts/test/public-env-inlined.ts for that half.
   */
  const mounted = useSyncExternalStore(subscribeNothing, onClient, onServer);
  if (!mounted) return null;

  // It counted notifications: things that HAPPENED (a run failed, a deploy
  // finished), which read 1 beside an Inbox reading 3. Those are still in
  // the panel, under "What happened", uncounted.
  const totalCount = inboxCount ?? 0;
  const close = () => setPanelOpen(false);
  const hasAlerts = totalCount > 0;

  // Icon-only — the bell state communicates whether there are notifications.
  // Hover-tooltip carries the state explanation. Primary action is opening
  // the notification panel; push subscription is a secondary concern.
  return (
    <>
      <button
        type="button"
        onClick={() => setPanelOpen(!panelOpen)}
        // From a tablet up. On a phone the Inbox tab carries this count and
        // opens the same list, so the bar does not say it a second time.
        className={cn(
          "ui-topbar-btn ui-topbar-wide-only relative",
          hasAlerts && "text-text-primary",
        )}
        title={bellTitle(inboxCount)}
        aria-label={bellTitle(inboxCount)}
        aria-haspopup="dialog"
        aria-expanded={panelOpen}
      >
        <Bell className="h-5 w-5" />
        {hasAlerts && (
          // From md up "12 need you" stands beside the bell: one count, once.
          <span className="ui-notification-badge md:hidden">
            {totalCount > 99 ? "99+" : totalCount}
          </span>
        )}
      </button>

      {panelOpen &&
        (phone ? (
          // A bottom sheet on a phone, to <body> so the top bar hiding while
          // a dialog is open cannot take it with it.
          createPortal(
            <Modal
              onClose={close}
              position="bottom-mobile"
              size="md"
              padded={false}
              labelledBy={sheetTitleId}
              className="ui-notification-modal"
            >
              <NotificationPanel onClose={close} titleId={sheetTitleId} />
            </Modal>,
            document.body,
          )
        ) : (
          <DesktopPanel onClose={close} titleId={sheetTitleId} />
        ))}
    </>
  );
}

/**
 * The panel on a desk: a dialog on <body>, like the phone's sheet.
 *
 * It used to be drawn inside the top bar, whose backdrop blur makes the bar
 * the containing block of anything `position: fixed` in it. So the click-away
 * layer covered the bar's 64px and nothing else: a click on the page did not
 * close the panel and went through to whatever was under it. Escape did
 * nothing, and focus stayed on the bell.
 */
function DesktopPanel({ onClose, titleId }: { onClose: () => void; titleId: string }) {
  const ref = useDialogFocus();
  useEscapeToClose(onClose);
  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-labelledby={titleId}
        className="ui-notification-panel"
      >
        <NotificationPanel onClose={onClose} titleId={titleId} />
      </div>
    </>,
    document.body,
  );
}
