/**
 * Who may open a profile (redesign PRD R24): its owner always, everybody else
 * only once the owner made it public. An account is not a publication.
 */
export type ProfileView = "owner" | "visitor" | "hidden";

export function profileView(
  profile: { id: string; profilePublic: boolean },
  viewerId: string | null,
): ProfileView {
  if (viewerId === profile.id) return "owner";
  return profile.profilePublic ? "visitor" : "hidden";
}

/** Where a name on a public page leads: the profile, if it is public. */
export function publicProfileHref(owner: {
  username: string | null;
  profilePublic: boolean;
}): string | null {
  const handle = owner.username?.trim();
  return handle && owner.profilePublic ? `/u/${handle}` : null;
}
