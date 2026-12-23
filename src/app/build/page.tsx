import type { Metadata } from "next";
import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { BuildPaths } from "@/components/public/BuildPaths";
import { BUILD_PAGE, fromHost } from "@/config/build-paths";
import { FUND_LINE } from "@/config/fund-path";
import { APP_NAME } from "@/config/brand";

export const metadata: Metadata = {
  title: "Build something",
  description:
    "Three ways to get something built with Loki: do it yourself, build it with a builder, or have the bitbaum studio build it.",
};

/**
 * Where every "I want one too" lands.
 *
 * A stranger meets Loki on somebody else's site — the panel in the corner, a
 * fix they watched arrive — and the only invitation used to be a bare
 * homepage. This page is the invitation: the site they came from, named, and
 * the three ways in. Nothing to decide yet; each door says who it is for.
 */
export default async function BuildPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { from } = await searchParams;
  const host = fromHost(from);
  return (
    <PublicPage
      title={BUILD_PAGE.title}
      lede={BUILD_PAGE.lede}
      facts={
        host ? (
          <>
            You came from <span className="text-text-primary">{host}</span>. That site is built and
            changed this way.
          </>
        ) : undefined
      }
    >
      <div data-wide>
        <BuildPaths cards />
      </div>
      <section id="not-sure">
        <h2>None of these yet?</h2>
        <ul className="ui-pp-points" data-wide>
          <li>
            <h3>{FUND_LINE.question}</h3>
            <p>
              Put the idea on OrangeCat and let people chip in.{" "}
              <Link href={FUND_LINE.href} className="ui-public-link">
                {FUND_LINE.cta}
              </Link>
            </p>
          </li>
          <li>
            <h3>You already have a website?</h3>
            <p>
              Name it, and {APP_NAME} says what to fix first.{" "}
              <Link href="/change" className="ui-public-link">
                Start from your website
              </Link>
            </p>
          </li>
        </ul>
      </section>
    </PublicPage>
  );
}
