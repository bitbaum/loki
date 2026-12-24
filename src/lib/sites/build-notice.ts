import { APP_URL } from "@/config/brand";
import type { PersonNotice } from "@/lib/notify/tell-person";

/**
 * How a first site ended, for whoever asked and closed the page. A failure
 * carries its reason, which already says when to try again (FIRST_SITE_COPY).
 */
export function siteBuildNotice(
  site: { id: string; name: string },
  outcome: { status: "done" } | { status: "failed"; error: string },
): PersonNotice {
  const url = `${APP_URL}/sites/${site.id}`;
  return outcome.status === "done"
    ? {
        title: `${site.name} is ready to look at`,
        body: "Your website is written. It is private until you put it online.",
        url,
        buttons: [[{ text: "Open the site", url }]],
      }
    : {
        title: `${site.name} is not finished`,
        body: outcome.error,
        url,
        buttons: [[{ text: "Open it to try again", url }]],
      };
}
