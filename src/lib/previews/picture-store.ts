/**
 * Where a preview's tour pictures are KEPT (lib/previews/pictures.ts names
 * them): in the private bucket when this deployment has one, in the preview's
 * own `.loki/pictures/` folder otherwise, as before. A picture shows a
 * prospect's site before anyone agreed to anything, so its key is a keyed
 * hash of its path: a slug and a page address are no secret.
 */
import path from "path";
import type { CachedName } from "@/lib/media/private-cache";
import { opaqueName } from "@/lib/media/r2";
import { PICTURES_DIR } from "@/lib/previews/pictures";
import { previewsRoot } from "@/lib/previews/root";

/** The bucket key and file of a tour picture, or null for any other file of a preview. */
export function pictureName(file: string): CachedName | null {
  const root = previewsRoot();
  if (!root) return null;
  const rel = path.relative(root, file);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const [slug, ...rest] = rel.split(path.sep);
  if (!slug || rest.join("/").indexOf(`${PICTURES_DIR}/`) !== 0) return null;
  return { key: `previews/${slug}/${opaqueName(`preview-picture:${rel}`)}.jpg`, file };
}
