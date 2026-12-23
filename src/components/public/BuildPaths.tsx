import Link from "next/link";
import { BUILD_PATHS } from "@/config/build-paths";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { storyLink } from "@/lib/public-story";

/**
 * The three doors, as rows — the landing page and /build render the same
 * list, so a path added to the config appears in both. The whole row is the
 * link. No label above the title: "Do it yourself" over "Build it yourself"
 * said each card's one fact twice (2026-11-12).
 */
export function BuildPaths({
  className = "",
  signedIn = false,
  cards = false,
}: {
  className?: string;
  /** Boxed, for /build, where the doors are the page and not a part of it. */
  cards?: boolean;
  /** Signed in, "Start a project" leads into Loki instead of to sign-up. */
  signedIn?: boolean;
}) {
  // Rendered on the server only: while sign-ups are paused, a door that led
  // to sign-up leads to the waitlist (lib/public-story).
  const signupsAreOpen = signupsOpen();
  return (
    <ul className={`${cards ? "ui-pp-cards" : "ui-public-rows"} ${className}`.trim()}>
      {BUILD_PATHS.map((entry) => {
        const { label: cta, href } = storyLink(
          { label: entry.cta, href: entry.href },
          { signedIn, signupsAreOpen },
        );
        const path = { ...entry, cta, href };
        const external = path.href.startsWith("http");
        return (
          <li key={path.id} className="flex">
            <Link
              href={path.href}
              className={cards ? "ui-pp-card w-full" : "ui-public-start-card w-full"}
              {...(external ? { target: "_blank", rel: "noopener" } : {})}
            >
              <span className="ui-public-start-card-title">{path.title}</span>
              <span className="ui-public-start-card-body">{path.body}</span>
              <span className="ui-public-start-card-link">{path.cta} →</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
