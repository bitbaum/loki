import { WhereFrom } from "@/components/ui/where-from";
import { PublicPage } from "@/components/public/PublicPage";
import { INVESTORS, INVESTOR_DETAILS } from "@/config/marketing-content";
import { getHeroFleetSnapshot, type HeroFleetSnapshot } from "@/db/queries/public-fleet";

export const metadata = {
  title: "For Investors",
  description: INVESTORS.thesis,
};

const CONTENTS = [
  { id: "why-now", label: "Why now" },
  { id: "built", label: "What we have built" },
  { id: "traction", label: "Traction" },
  { id: "the-ask", label: "The ask" },
  { id: "talk", label: "Talk to the founder" },
] as const;

export default async function InvestorsPage() {
  // Same real data source as the homepage hero: the SHOWCASE tier — projects
  // whose owner consented and the operator featured — plus fleet-wide totals.
  // No longer "the founder's actual fleet": an investor should see how busy
  // Loki is across its tenants, which is also the number that means anything.
  // Degrades to nothing rather than fake numbers.
  const fleet: HeroFleetSnapshot = await getHeroFleetSnapshot().catch(() => ({
    isLive: false,
    projects: [],
    metrics: [],
  }));

  return (
    <PublicPage
      title={INVESTORS.headline}
      lede={INVESTORS.thesis}
      contents={CONTENTS}
      actions={
        <a href={`mailto:${INVESTOR_DETAILS.contact}`} className="ui-public-cta">
          Write to the founder
        </a>
      }
    >
      <section id="why-now">
        <h2>Why now</h2>
        <ol className="ui-pp-numbered">
          {INVESTORS.whyNow.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ol>
      </section>
      <section id="built">
        <h2>What we have built</h2>
        <p>{INVESTORS.built}</p>
      </section>
      <section id="traction">
        <h2>Traction {fleet.metrics.length > 0 && <WhereFrom of="public-figures" />}</h2>
        {fleet.metrics.length > 0 && (
          <dl className="ui-pp-figures">
            {fleet.metrics.map((metric) => (
              <div key={metric.label}>
                <dt>{metric.label}</dt>
                <dd>{metric.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <ul className="list-disc space-y-2 pl-6">
          {INVESTORS.traction.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </section>
      <section id="the-ask">
        <h2>The ask</h2>
        <p>{INVESTORS.ask}</p>
      </section>
      {/* The next step for this reader is a conversation, not a sign-up. */}
      <section id="talk">
        <h2>Talk to the founder</h2>
        <p>
          Deck {INVESTOR_DETAILS.deck.toLowerCase()}. Write to{" "}
          <a href={`mailto:${INVESTOR_DETAILS.contact}`} className="ui-public-link">
            {INVESTOR_DETAILS.contact}
          </a>
          .
        </p>
      </section>
    </PublicPage>
  );
}
