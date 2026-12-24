import type { Metadata } from "next";
import { auth } from "@/auth";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { PublicPage } from "@/components/public/PublicPage";
import { TakeRepoBrief } from "@/components/public/TakeRepoBrief";

export const metadata: Metadata = {
  title: "Make it yours",
  description:
    "Start your own copy of an open-source Bitbaum project. Loki's agents import it, give it your name and shape it to what you need. MIT, no permission needed.",
};

/**
 * Where OrangeCat's "Steal the cat" lands for people who would rather not
 * fork and set things up by hand. The code is MIT; this page only does the
 * work of taking it.
 */
export default async function TakePage({
  searchParams,
}: {
  searchParams: Promise<{ repo?: string }>;
}) {
  const [{ repo }, session] = await Promise.all([searchParams, auth()]);
  return (
    <PublicPage
      title="Make it yours."
      lede="Pick a project and say what your copy should be. Loki’s agents copy the code into a project of your own, give it your name and look, and show you the result before anything runs."
      facts="Open source under the MIT licence. You can also take the code straight from GitHub, with no account."
    >
      <div data-wide>
        <TakeRepoBrief
          signedIn={Boolean(session?.user)}
          signupsPaused={!signupsOpen()}
          initialRepo={repo}
        />
      </div>
    </PublicPage>
  );
}
