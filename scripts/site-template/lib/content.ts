import { join } from "node:path";
import { readCollection, readDevelopment, readEntry } from "@bitbaum/bip-kit/node";
import { SITE } from "@/lib/site";
const folder = join(process.cwd(), "content", "blog");
export const publishedPosts = () => readCollection(folder);
export const publishedPost = (slug: string) => readEntry(folder, slug);

/** ROADMAP.md and CHANGELOG.md, which ship with the build: no other site has to be up. */
export const development = () =>
  readDevelopment(process.cwd(), { slug: SITE.slug, name: SITE.title });
