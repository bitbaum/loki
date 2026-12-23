import { PublicPage } from "@/components/public/PublicPage";
import { FinalCta } from "@/components/public/FinalCta";
import { ProblemsSection } from "@/components/public/ProblemsSection";
import { MISSION, PHILOSOPHY } from "@/config/marketing-content";

export const metadata = {
  title: "Why Loki",
  description: MISSION.statement,
};

const CONTENTS = [
  { id: "mission", label: "Why it exists" },
  { id: "rules", label: "The rules we keep" },
  { id: "solves", label: "What it solves" },
] as const;

/**
 * Why Loki — the mission and the principles on one page.
 *
 * They used to be two pages (/mission, /philosophy) plus throughlines on the
 * roadmap and a thesis on /investors, restating the same three ideas and
 * contradicting each other ("autonomy is a dial" vs "a switch"; local models
 * "first-class" vs "where this is going"). One page, one set of claims.
 */
export default function WhyPage() {
  return (
    <PublicPage
      title={MISSION.statement}
      contents={CONTENTS}
      after={
        <>
          {/* The whole list; the homepage shows three and links here. */}
          <ProblemsSection />
          <FinalCta />
        </>
      }
    >
      <section id="mission">
        <h2>Why it exists</h2>
        {MISSION.paragraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>
      <section id="rules">
        <h2>The rules we keep</h2>
        <ol className="ui-pp-points" data-wide>
          {PHILOSOPHY.values.map((value) => (
            <li key={value.name}>
              <h3>{value.name}</h3>
              <p>{value.description}</p>
            </li>
          ))}
        </ol>
        <p className="ui-public-meta">{PHILOSOPHY.closer}</p>
      </section>
    </PublicPage>
  );
}
