import { extractToc } from "@bitbaum/bip-kit";
import { ThoughtArticleBody } from "@/components/thoughts/ThoughtArticleBody";
import type { ThoughtBlock } from "@/lib/thoughts-content";

type Chapter = { id: string; title: string | null; blocks: ThoughtBlock[] };

/** The text before the first heading, then one chapter for each `##`. */
export function toChapters(blocks: ThoughtBlock[]): Chapter[] {
  // The same ids the list beside the text links to.
  const ids = extractToc(blocks)
    .filter((entry) => entry.level === 2)
    .map((entry) => entry.id);
  const chapters: Chapter[] = [{ id: "", title: null, blocks: [] }];
  for (const block of blocks) {
    if (block.type === "h2") {
      chapters.push({ id: ids[chapters.length - 1] ?? "", title: block.text, blocks: [] });
    } else {
      chapters[chapters.length - 1].blocks.push(block);
    }
  }
  return chapters.filter((chapter) => chapter.title !== null || chapter.blocks.length > 0);
}

/**
 * A long text laid out as every public page is: each chapter's heading beside
 * its words on a wide screen, above them on a phone.
 */
export function ArticleSections({ blocks }: { blocks: ThoughtBlock[] }) {
  return (
    <>
      {toChapters(blocks).map((chapter, i) => (
        <section key={chapter.id || i} id={chapter.id || undefined}>
          {chapter.title !== null && <h2>{chapter.title}</h2>}
          <div className="ui-pp-article">
            <ThoughtArticleBody blocks={chapter.blocks} />
          </div>
        </section>
      ))}
    </>
  );
}
