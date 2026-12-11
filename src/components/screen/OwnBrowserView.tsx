"use client";

import Image from "next/image";
import { deleteJson } from "@/lib/api/fetch";
import { usePoll } from "@/hooks/use-poll";
import type { OwnPage } from "@/lib/own-browser-page";

/** The last page the person sent from their own browser (the Loki
 *  extension's "Send this page to Loki"), or null; polled while shown. */
export function useOwnPage() {
  const { data, refetch } = usePoll<{ page: OwnPage | null }>("/api/browser/own-page", 5_000);
  return { page: data?.page ?? null, refetch };
}

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 90 ? "just now" : `${Math.round(s / 60)} min ago`;
}

/**
 * "Your browser": the page from the person's own browser — signed in as them,
 * so nothing refuses it — with "Fix this" under it (passed in as `children`).
 * It is a picture of the moment they pressed the button, and says so.
 */
export function OwnBrowserView({
  page,
  onForget,
  children,
}: {
  page: OwnPage;
  onForget: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="ui-screen-chrome">
        <span className="min-w-0 flex-1 truncate text-sm text-text-secondary" title={page.url}>
          {page.url.replace(/^https?:\/\//, "")}
        </span>
        <span className="shrink-0 text-xs text-text-tertiary">sent {ago(page.at)}</span>
      </div>
      <div className="ui-screen-stage">
        <div className="ui-screen-live">
          <Image
            src={page.image}
            alt={`Your browser on ${page.title || page.url}`}
            width={1280}
            height={800}
            unoptimized
            className="h-auto w-full object-contain"
          />
        </div>
      </div>
      <p className="text-xs text-text-tertiary">
        A picture of your own browser when you pressed “Send this page to Loki”. Press it again
        after a change to see it here.{" "}
        <button
          type="button"
          className="ui-link-subtle"
          onClick={() => void deleteJson("/api/browser/own-page").then(onForget)}
        >
          Forget it
        </button>
      </p>
      {children}
    </div>
  );
}
