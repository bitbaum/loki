import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ROUTES } from "@/config/auth";
import { getUserProjects } from "@/db/queries/user-projects";
import { getOrangeCatLinksForUser } from "@/db/queries/orangecat-links";
import { getOrangeCatLink } from "@/lib/integrations/orangecat-identity";
import { verifyOrangeCatBuildIntent } from "@/lib/integrations/orangecat-build-intent";
import { registeredProjectDomains } from "@/lib/project-domains";
import { OrangeCatBuildHandoff } from "@/components/integrations/OrangeCatBuildHandoff";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { PublicSurface } from "@/components/public/PublicSurface";
import { StateCard } from "@/components/auth/StateCard";

export const metadata = {
  title: "Build from OrangeCat",
  description: "Bring a project from OrangeCat into Loki.",
};

export default async function OrangeCatBuildPage({
  searchParams,
}: {
  searchParams: Promise<{ intent?: string; review?: string }>;
}) {
  const { intent: token, review } = await searchParams;
  if (!token || token.length > 20_000) {
    return <InvalidHandoff message="The address is not complete. Open the project on OrangeCat and press “Build it with Loki” again." />;
  }

  const session = await auth();
  if (!session?.user?.id) {
    const callback = `/integrations/orangecat/build?intent=${encodeURIComponent(token)}`;
    redirect(`${ROUTES.SIGN_IN}?callbackUrl=${encodeURIComponent(callback)}`);
  }

  let intent;
  try {
    intent = verifyOrangeCatBuildIntent(token, await registeredProjectDomains());
  } catch {
    // Expired is by far the usual case: a link lives ten minutes and works once.
    return (
      <InvalidHandoff message="It has expired or was changed. Open the project on OrangeCat and press “Build it with Loki” again." />
    );
  }

  const link = await getOrangeCatLink(session.user.id);
  if (!link || link.actorId !== intent.sub) {
    return (
      <InvalidHandoff message="You are signed in with another account. Sign in with the OrangeCat account this project belongs to." />
    );
  }

  const [projects, links] = await Promise.all([
    getUserProjects(session.user.id),
    getOrangeCatLinksForUser(session.user.id),
  ]);

  // A picker that shows only names cannot be reasoned about: every option reads
  // like a repository, and none of them is one. A Loki project is a
  // workspace row that MAY carry a repo, a local checkout and a live site — so
  // send those three facts down and let the reader see which a project has.
  const linksOfThisType = links.filter((row) => row.entityType === intent.entity.type);
  const options = projects.map((project) => {
    const owned = linksOfThisType.filter((row) => row.projectId === project.id);
    const foreign = owned.find((row) => row.entityId !== intent.entity.id);
    return {
      id: project.id,
      name: project.name,
      // Where this project lives in Loki. Same id the API redirects to on
      // confirm, so an already-connected project can be opened directly instead
      // of spending the one-shot handoff token to arrive at the same page.
      lokiPath: `/projects/${project.entityProjectId ?? project.id}`,
      repoUrl: project.gitUrl,
      dirPath: project.dirPath,
      liveUrl: project.liveUrl,
      // Already the origin of a DIFFERENT OrangeCat entity. Confirming would
      // repoint this project's OrangeCat origin and its funding read path.
      linkedTo: foreign ? { title: foreign.title, publicUrl: foreign.publicUrl } : null,
      // Already linked to THIS entity — re-confirming is a no-op, not a stomp.
      alreadyLinked: owned.some((row) => row.entityId === intent.entity.id),
    };
  });

  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="mx-auto w-full max-w-screen-2xl px-4 py-8 sm:px-8 sm:py-12">
        <OrangeCatBuildHandoff
          token={token}
          intent={intent}
          projects={options}
          review={review === "1"}
        />
      </main>
    </PublicSurface>
  );
}

function InvalidHandoff({ message }: { message: string }) {
  return (
    <StateCard
      title="This link cannot be used"
      body={message}
      main={{ href: "https://orangecat.ch", label: "Return to OrangeCat" }}
    />
  );
}
