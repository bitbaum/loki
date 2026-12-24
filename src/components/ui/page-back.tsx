"use client";

import Link from "next/link";
import { ArrowLeft, ChevronLeft } from "lucide-react";
import { TopbarPortal } from "@/components/shell/TopbarSlot";

/**
 * The way back from a page opened from another. On a phone it is the top bar's
 * left end, where a phone app keeps it; from md up it stands over the title.
 */
export function ScreenBack({ href, label }: { href: string; label: string }) {
  return (
    <>
      <TopbarPortal>
        <Link href={href} className="ui-topbar-back">
          <ChevronLeft className="h-6 w-6 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
        </Link>
      </TopbarPortal>
      <span className="max-md:hidden">
        <PageBack href={href} label={label} />
      </span>
    </>
  );
}

/** Top-left back. The coarse-pointer floor makes the hit 44px. */
export function PageBack({
  href,
  label,
  onClick,
}: {
  href?: string;
  label: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
      {label}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="ui-page-back" onClick={onClick}>
        {body}
      </button>
    );
  }
  return (
    <Link href={href ?? "/"} className="ui-page-back">
      {body}
    </Link>
  );
}
