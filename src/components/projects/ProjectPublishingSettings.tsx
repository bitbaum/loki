import type { UserProject } from "@/db/schema/user-projects";
import { SettingRow, SettingRows } from "@/components/ui/setting-rows";
import { OrangeCatProfileRow } from "./OrangeCatProfileRow";
import { ProjectPublicListingToggle } from "./ProjectPublicListingToggle";
import { ProjectFeatureToggle } from "./ProjectFeatureToggle";
import { ProjectClientConsent } from "./ProjectClientConsent";
import { SolonFoundButton } from "./SolonFoundButton";
import { SectionHeading } from "@/components/ui/section-heading";

/** Public destinations belong together, away from everyday work. */
export function ProjectPublishingSettings({
  projectId,
  userProject,
  clientWork,
  clientConsentAt,
  awaitingClientConsent,
  viewerIsSiteOperator,
  shareAction,
}: {
  projectId: string;
  userProject: UserProject | null;
  clientWork: boolean;
  clientConsentAt: string | null;
  awaitingClientConsent: boolean;
  viewerIsSiteOperator: boolean;
  shareAction?: React.ReactNode;
}) {
  const destinations = [
    {
      key: "link",
      title: "A link to send",
      explain: "A read-only page for someone without an account. You choose what it shows.",
      control: shareAction ?? null,
    },
    {
      key: "catalogue",
      title: userProject?.listedPublicly ? "Listed in Loki's catalogue" : "Loki's catalogue",
      explain: awaitingClientConsent
        ? "Client work stays off public pages, listed or not, until the client agrees (below)."
        : userProject?.listedPublicly
          ? "Shown on the public fleet page and your profile, credited to you."
          : "Not listed. Listing shows it on the public fleet page and your profile, credited to you.",
      control: (
        <>
          <ProjectPublicListingToggle
            projectId={projectId}
            listedPublicly={userProject?.listedPublicly ?? false}
          />
          {viewerIsSiteOperator && (
            <ProjectFeatureToggle
              projectId={projectId}
              featured={Boolean(userProject?.featuredAt)}
              listedPublicly={userProject?.listedPublicly ?? false}
            />
          )}
        </>
      ),
    },
    {
      key: "client",
      title: clientWork
        ? clientConsentAt
          ? "Client work, shown with consent"
          : "Client work, private"
        : "Client work",
      explain: clientWork
        ? "Built for a real person or organisation. It appears in the public portfolio only once they agree."
        : "Our own work. Mark it if it was built for someone else.",
      control: userProject ? (
        <ProjectClientConsent
          projectId={projectId}
          clientWork={clientWork}
          consentedAt={clientConsentAt}
          consentNote={userProject.portfolioConsentNote ?? null}
        />
      ) : null,
    },
  ];
  const solon = {
    title: "Solon",
    explain:
      "Found it as a venture others govern with you. Signed with your own wallet, so Loki hands you over.",
    control: <SolonFoundButton projectId={projectId} />,
  };
  return (
    <section className="ui-project-detail-block" aria-labelledby="project-sharing-title">
      <SectionHeading id="project-sharing-title" title="Sharing and publishing" />
      <SettingRows>
        {destinations
          .filter((destination) => destination.control)
          .map((destination) => (
            <SettingRow key={destination.key} title={destination.title} note={destination.explain}>
              {destination.control}
            </SettingRow>
          ))}
        {/* Its own row: what it says depends on what OrangeCat answers, and a
            page that differs from the project needs the width under the row. */}
        <OrangeCatProfileRow projectId={projectId} />
        <SettingRow title={solon.title} note={solon.explain}>
          {solon.control}
        </SettingRow>
      </SettingRows>
    </section>
  );
}
