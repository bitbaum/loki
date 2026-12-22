import type { ReactNode } from "react";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { PageContents, type PageContentsItem } from "@/components/public/PageContents";

/**
 * Every public page that is read: documentation, the legal pages, the
 * changelog, why, how it works, the investor page.
 *
 * On a wide screen the title and its sentence share the first line, the list
 * of sections stays on the left, and each section puts its heading beside its
 * text. That fills the width the header already uses while a line of text
 * stays short enough to read. On a phone everything is one column.
 *
 * Children are `<section id>` elements, each starting with its `<h2>`; the
 * layout is theirs by position (globals.css, `.ui-pp-body`). An element that
 * needs the full width, such as a table, carries `data-wide`.
 */
export function PublicPage({
  title,
  lede,
  facts,
  back,
  actions,
  contents,
  foldContents = true,
  children,
  after,
}: {
  title: ReactNode;
  lede?: ReactNode;
  /** One quiet line under the title: a date, a version. */
  facts?: ReactNode;
  /** The page above this one. */
  back?: ReactNode;
  actions?: ReactNode;
  contents?: readonly PageContentsItem[];
  /** False where the page opens with its own list of the same sections. */
  foldContents?: boolean;
  children: ReactNode;
  /** Full-width blocks under the page, such as the closing invitation. */
  after?: ReactNode;
}) {
  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-pp">
        <header className="ui-pp-head">
          <div className="min-w-0">
            {back && <div className="ui-pp-back">{back}</div>}
            <h1 className="ui-public-page-title">{title}</h1>
            {facts && <p className="ui-public-facts">{facts}</p>}
          </div>
          {(lede || actions) && (
            <div className="min-w-0">
              {lede && <p className="ui-pp-lede">{lede}</p>}
              {actions && <div className="ui-pp-actions">{actions}</div>}
            </div>
          )}
        </header>
        {contents && contents.length > 1 ? (
          <div className="ui-pp-cols">
            <PageContents items={contents} fold={foldContents} />
            <div className="ui-pp-body ui-public-prose">{children}</div>
          </div>
        ) : (
          <div className="ui-pp-body ui-public-prose">{children}</div>
        )}
      </main>
      {after}
    </PublicSurface>
  );
}
