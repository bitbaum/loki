import type { WriteupSection } from "@/lib/business/writeup";
import { NOT_RECORDED } from "@/lib/business/deck";

/**
 * A business model write-up (redesign PRD 9.2 point 2): a table of contents,
 * then each section with its paragraphs and its figures, every figure with
 * its source. Reusable: it is given the sections.
 */
export function Writeup({
  sections,
  idPrefix = "model",
}: {
  sections: WriteupSection[];
  idPrefix?: string;
}) {
  return (
    <div className="ui-fin">
      <nav aria-label="Sections of the business model">
        <ol className="ui-writeup-toc">
          {sections.map((s) => (
            <li key={s.id}>
              <a href={`#${idPrefix}-${s.id}`}>{s.title}</a>
            </li>
          ))}
        </ol>
      </nav>
      {sections.map((s) => (
        <div key={s.id} id={`${idPrefix}-${s.id}`} className="ui-fin-block scroll-mt-24">
          <h3 className="ui-fin-title">{s.title}</h3>
          {s.paragraphs.map((p) => (
            <p key={p} className="text-sm text-text-secondary">
              {p}
            </p>
          ))}
          {s.figures.length > 0 && (
            <dl className="ui-biz-figures">
              {s.figures.map((f) => (
                <div key={f.label} className="ui-biz-figure">
                  <dt>{f.label}</dt>
                  <dd className={f.value === null ? "ui-biz-figure-none" : "ui-biz-figure-value"}>
                    {f.value ?? NOT_RECORDED}
                  </dd>
                  <dd className="ui-biz-source">
                    {f.href ? (
                      <a href={f.href} className="underline underline-offset-2">
                        {f.source}
                      </a>
                    ) : (
                      f.source
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
    </div>
  );
}
