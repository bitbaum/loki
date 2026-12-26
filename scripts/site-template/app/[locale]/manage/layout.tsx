import type { Metadata } from "next";
import "@bitbaum/adminkit/styles.css";
import "@bitbaum/chartkit/styles.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The back office is wider than the reading pages: it holds lists and charts. */
export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">{children}</div>;
}
