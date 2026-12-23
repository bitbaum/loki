"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleHelp } from "lucide-react";
import { NUMBER_SOURCES, type NumberSourceId } from "@/config/number-sources";
import { formatViewerDateTime } from "@/lib/dates";
import { Modal } from "./modal";

/**
 * "Where does this come from?" beside a number (redesign PRD R138.5): what it
 * means, who measured it, and when. By hand, keyboard or finger, never only
 * by hovering.
 */
export function WhereFrom({
  of,
  readAt,
}: {
  of: NumberSourceId;
  /** When this very reading was taken; null when the machine never sent one. */
  readAt?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const heading = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const source = NUMBER_SOURCES[of];
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="ui-where-from"
        aria-label={`${source.label}: where does this come from?`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-where-from={of}
        onClick={() => setOpen(true)}
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <Modal onClose={close} position="bottom-mobile" labelledBy={heading}>
            <div className="flex items-center justify-between gap-3">
              <h2 id={heading} className="text-lg font-medium">
                {source.label}
              </h2>
              <button type="button" className="ui-btn-ghost ui-tap" onClick={close}>
                Close
              </button>
            </div>
            <dl className="ui-where-from-facts">
              <dt>What it means</dt>
              <dd>{source.means}</dd>
              <dt>Where it comes from</dt>
              <dd>
                {source.from}{" "}
                {source.link &&
                  (source.link.href.startsWith("/") ? (
                    <Link href={source.link.href} className="underline underline-offset-2">
                      {source.link.label}
                    </Link>
                  ) : (
                    <a
                      href={source.link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2"
                    >
                      {source.link.label}
                    </a>
                  ))}
              </dd>
              {(readAt !== undefined || source.age) && (
                <>
                  <dt>When it was read</dt>
                  <dd>
                    {[
                      readAt
                        ? `${formatViewerDateTime(readAt)}.`
                        : readAt === null
                          ? "Not read yet."
                          : null,
                      source.age,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </dd>
                </>
              )}
            </dl>
          </Modal>,
          document.body,
        )}
    </>
  );
}
