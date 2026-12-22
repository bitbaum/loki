import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";

/**
 * What a reader gets when a project has no public build profile.
 *
 * The ask this answers, in the owner's words: "I click the project on
 * OrangeCat, and I expect Heidi's Loki profile if it exists, or an invitation
 * to create one if it doesn't." A bare 404 is neither — and the arriving
 * reader followed a link from a real project's public page, so the one thing
 * they should not hit is a dead end.
 *
 * Deliberately the same page for an unknown slug and for a project whose owner
 * has not consented to public listing: if the two differed, this page would
 * confirm which private projects exist. The status code stays 404 (this is
 * `not-found.tsx`), so nothing pretends an arbitrary slug is a page.
 */
export default function ProjectProfileNotFound() {
  return (
    <PublicPage
      back={<Link href="/fleet">All projects</Link>}
      title="No public page for this project"
      lede="Projects built with Loki can publish a page with their purpose, roadmap and changelog. This one has not, or is not listed publicly."
      actions={
        <>
          <Link href="/fleet" className="ui-public-cta">
            See the projects that have
          </Link>
          <Link href="/build" className="ui-public-cta-ghost">
            Build something
          </Link>
        </>
      }
    >
      <p>
        Building this one yourself? Turn on public listing in the project&apos;s settings, and its
        page appears here.
      </p>
    </PublicPage>
  );
}
