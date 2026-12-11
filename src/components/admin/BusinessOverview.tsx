import Link from "next/link";
import type { BusinessFigure, NowCard } from "@/lib/admin/overview";

/**
 * The top of the Business page (redesign PRD 9.2 point 1): the "Now" cards
 * and the key figures, each figure with where it comes from. Drawn from
 * facts the page read; it reads nothing itself.
 */
export function BusinessOverview({
  cards,
  figures,
}: {
  cards: readonly NowCard[];
  figures: readonly BusinessFigure[];
}) {
  return (
    <>
      <section aria-labelledby="now-title" className="ui-biz-section">
        <h2 id="now-title" className="ui-biz-heading">
          Now
        </h2>
        <ul className="ui-biz-cards">
          {cards.map((card) => (
            <li key={card.id} className="ui-biz-card">
              <span
                className={`ui-biz-status ui-biz-status-${card.status.toLowerCase().replace(" ", "-")}`}
              >
                {card.status}
              </span>
              <h3 className="ui-biz-card-title">{card.title}</h3>
              <p className="text-sm text-text-secondary">{card.why}</p>
              {card.next && (
                <Link href={card.next.href} className="ui-btn-secondary min-h-11 self-start">
                  {card.next.label}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="figures-title" className="ui-biz-section">
        <h2 id="figures-title" className="ui-biz-heading">
          Key figures
        </h2>
        <dl className="ui-biz-figures">
          {figures.map((figure) => (
            <div key={figure.label} className="ui-biz-figure">
              <dt>{figure.label}</dt>
              <dd className={figure.known ? "ui-biz-figure-value" : "ui-biz-figure-none"}>
                {figure.value}
              </dd>
              {/* Where it comes from: a second description of the same term. */}
              <dd className="ui-biz-source">{figure.source}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
