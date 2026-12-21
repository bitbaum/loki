"use client";

import { DetailSheet } from "./detail-sheet";

/**
 * Phone: bottom sheet. Computer: the same record in a centred dialog.
 * DetailSheet already uses Modal `bottom-mobile`.
 */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <DetailSheet title={title} subtitle={subtitle} onClose={onClose} size="lg">
      {children}
    </DetailSheet>
  );
}
