/**
 * A change to a preview FOLDER is a draft first (docs/architecture/feedback-widget.md,
 * "Drafts for folder previews").
 *
 * The folder IS the served site: an approved change used to edit what the
 * client sees at once. So approval makes a git branch `draft/<feedbackId>` in
 * its own worktree BESIDE the folder — `<previews root>/.drafts/<slug>/<id>` —
 * the agent edits there, and the page is served behind the preview's own code
 * at /p/<slug>/_loki/draft/<id>/. The live folder is untouched until Publish:
 * a fast-forward of the folder's branch plus a tag, so undoing it is one
 * `git revert`. Discard removes the worktree and the branch and leaves live
 * exactly as it was. No database column, no new service.
 *
 * Loki's app only READS drafts (it serves them); the three git moves below run
 * on the box, by the builder agent, from the commands this file composes — the
 * app's sandbox may not write the folder, and must not.
 */
import path from "path";
import { previewsRoot } from "@/lib/previews/root";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isDraftId = (v: string) => UUID.test(v);
export const draftBranch = (feedbackId: string) => `draft/${feedbackId}`;
export const publishedTag = (feedbackId: string) => `published/${feedbackId}`;

/** The worktree of one draft, or null when previews are off or an id is not a uuid. */
export function draftDirFor(slug: string, feedbackId: string): string | null {
  const root = previewsRoot();
  if (!root || !/^[a-z0-9-]+$/.test(slug) || !isDraftId(feedbackId)) return null;
  return path.join(root, ".drafts", slug, feedbackId);
}

/** Where a visitor with the code opens the draft. */
export const draftPath = (slug: string, feedbackId: string) =>
  `/p/${slug}/_loki/draft/${feedbackId}/index.html`;

/** The git moves, as argv lists run inside the preview folder. */
export function draftGit(folder: string, draftDir: string, feedbackId: string) {
  const branch = draftBranch(feedbackId);
  return {
    create: [["git", "worktree", "add", "-b", branch, draftDir]],
    publish: [
      ["git", "merge", "--ff-only", branch],
      ["git", "tag", publishedTag(feedbackId)],
      ["git", "worktree", "remove", "--force", draftDir],
      ["git", "branch", "-d", branch],
    ],
    discard: [
      ["git", "worktree", "remove", "--force", draftDir],
      ["git", "branch", "-D", branch],
    ],
    cwd: folder,
  };
}
