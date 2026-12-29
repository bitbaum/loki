import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { DesktopDownload } from "@/components/public/DesktopDownload";
import { DESKTOP_DOWNLOAD } from "@/config/marketing-content";
import { isFleetRunnerRequest } from "@/lib/fleet-runner";
import { ROUTES } from "@/config/auth";
import { auth } from "@/auth";
import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction, storyLink } from "@/lib/public-story";
import { publishedDesktopVersion } from "@/lib/desktop-releases";
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";

export const metadata = {
  title: "Download Loki Desktop",
  description: DESKTOP_DOWNLOAD.hero.lede,
};

export default async function DownloadPage() {
  // Reaching /download from inside the desktop app is circular — you already
  // have the runner. Show a "you're set" panel that points back into the app
  // instead of re-pitching the install.
  const insideRunner = await isFleetRunnerRequest();

  if (insideRunner) {
    return (
      <PublicPage
        title="You already have Loki Desktop."
        lede="This is the desktop app, so there is nothing to download. Open Loki to start work on this computer."
        actions={
          <>
            <Link href={ROUTES.APP_HOME} className="ui-public-cta">
              Open Loki
            </Link>
            <Link href="/docs/quickstart" className="ui-public-cta-ghost">
              Quickstart
            </Link>
          </>
        }
      >
        {null}
      </PublicPage>
    );
  }

  // The one story (lib/public-story): on a phone the way on is Loki for
  // someone signed in, and the waitlist while sign-ups are paused.
  const open = signupsOpen();
  const start = storyLink(startAction(true), {
    signedIn: Boolean((await auth())?.user),
    signupsAreOpen: open,
  });
  const version = publishedDesktopVersion() ?? FLEET_RUNNER_RELEASES[0]?.version ?? null;
  return (
    <PublicPage title={DESKTOP_DOWNLOAD.hero.title} lede={DESKTOP_DOWNLOAD.hero.lede}>
      <DesktopDownload start={start} version={version} />
    </PublicPage>
  );
}
