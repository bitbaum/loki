export type ShareAudience = "advisor" | "team" | "public";

/** What a project's share link shows. */
export type ShareSettings = {
  audience: ShareAudience;
  includeRoadmap: boolean;
  includeChangelog: boolean;
  includeResources: boolean;
  includeRepo: boolean;
  includeLiveUrl: boolean;
};

/** A new share. What was built, and when, is shown only once it is switched on. */
export const NEW_SHARE: ShareSettings = {
  audience: "advisor",
  includeRoadmap: true,
  includeChangelog: false,
  includeResources: true,
  includeRepo: false,
  includeLiveUrl: true,
};

type Stored = Omit<ShareSettings, "audience"> & { audience: string };

/** What is asked for, over what the share shows already, over a new share. */
export function shareSettings(asked: Partial<Stored>, existing: Stored | null): Stored {
  const base = existing ?? NEW_SHARE;
  return {
    audience: asked.audience ?? base.audience,
    includeRoadmap: asked.includeRoadmap ?? base.includeRoadmap,
    includeChangelog: asked.includeChangelog ?? base.includeChangelog,
    includeResources: asked.includeResources ?? base.includeResources,
    includeRepo: asked.includeRepo ?? base.includeRepo,
    includeLiveUrl: asked.includeLiveUrl ?? base.includeLiveUrl,
  };
}
