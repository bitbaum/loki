import type { ListedProject } from "./public-register";

/**
 * The footer's list for the root layout. It never fails: every page of the app
 * hangs on that layout, so without a database the footer has no list and keeps
 * its link to /fleet. Imported lazily because the database module throws at
 * load when it is not configured.
 */
export async function footerProjects(): Promise<ListedProject[]> {
  try {
    const { loadListedProjects } = await import("./load-fleet-page");
    return await loadListedProjects();
  } catch (error) {
    console.error("[footer] the listed projects could not be read", error);
    return [];
  }
}
