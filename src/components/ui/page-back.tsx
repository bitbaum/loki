"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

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
