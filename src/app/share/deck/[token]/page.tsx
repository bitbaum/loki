import type { Metadata } from "next";
import { AuthAside } from "@/components/redesign/auth/AuthPage";
import { AuthState } from "@/components/redesign/auth/AuthState";

export const metadata: Metadata = {
  title: "Shared deck",
  robots: { index: false, follow: false },
};

/**
 * A personal link to a presentation (redesign PRD 9.2 point 5, sheets
 * `n-share-deck-*`). Loki does not mint these links: sharing, who opened
 * what, and turning a link off live in the project's room on OrangeCat.
 * Until that room can hand a link here, every address is a clear "this
 * link does not work" page, never the sign-in form.
 */
export default async function SharedDeckPage({ params }: { params: Promise<{ token: string }> }) {
  await params;
  return (
    <AuthState
      title="This deck link does not work"
      body="The link is incomplete, or it is no longer shared. Ask the person who sent it for a new one."
      main={{ href: "/", label: "Go home" }}
      other={{ href: "/support", label: "Tell us where it was" }}
      aside={
        <AuthAside
          kicker="Shared deck"
          title="A presentation opened by a personal link"
          body="When a link works, the deck opens here, one slide at a time, with no account needed. This address does not open a deck."
        />
      }
    />
  );
}
