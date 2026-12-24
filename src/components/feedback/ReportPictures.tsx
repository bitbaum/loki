"use client";

import { useEffect, useState } from "react";
import { getJson } from "@/lib/api/fetch";
import { Modal } from "@/components/ui/modal";

/**
 * The pictures that came with a report. A tap opens one large, here: it used to
 * be a link to the picture's own data, which browsers refuse to open.
 */
export function ReportPictures({
  feedbackId,
  large = false,
}: {
  feedbackId: string;
  /** In a decision panel: big enough to judge without a tap. */
  large?: boolean;
}) {
  const [pictures, setPictures] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    getJson<{ screenshots?: string[] }>(`/api/feedback/${feedbackId}/screenshot`)
      .then((data) => {
        if (!gone) setPictures(data.screenshots ?? []);
      })
      .catch(() => {
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [feedbackId]);

  if (failed) return <p className="ui-dpanel-age">The picture could not be loaded just now.</p>;
  if (pictures.length === 0) return null;
  const shown = open === null ? undefined : pictures[open];
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {pictures.map((src, i) => (
        <button
          key={i}
          type="button"
          onClick={() => setOpen(i)}
          aria-label={`Open picture ${i + 1} of ${pictures.length}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the API */}
          <img
            src={src}
            alt=""
            className={
              large
                ? "max-h-80 w-auto max-w-full rounded-md border border-border-subtle"
                : "h-14 w-auto rounded-md border border-border-subtle"
            }
          />
        </button>
      ))}
      {shown && (
        <Modal onClose={() => setOpen(null)} size="full" padded={false}>
          <div className="flex max-h-full justify-center overflow-auto p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the API */}
            <img
              src={shown}
              alt={`What the visitor saw, picture ${(open ?? 0) + 1} of ${pictures.length}`}
              className="h-auto max-w-full self-start"
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
