import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { FinalCta } from "@/components/public/FinalCta";
import { HOW_DEEP, HOW_IT_WORKS_INTRO, HOW_SHORT, type HowSection } from "@/config/how-it-works";

export const metadata = {
  title: "How it works",
  description: HOW_IT_WORKS_INTRO.lede,
};

const CONTENTS = [
  ...HOW_SHORT.map((s) => ({ id: s.id, label: s.title.replace(/^\d+\. /, "") })),
  { id: "deep", label: "Under the hood" },
];

function Points({ section }: { section: HowSection }) {
  if (!section.points?.length) return null;
  return (
    <ul className="list-disc space-y-2 pl-6">
      {section.points.map((point) => (
        <li key={point}>{point}</li>
      ))}
    </ul>
  );
}

/** The story in four steps, then the machinery, each part opened on request. */
export default function HowItWorksPage() {
  return (
    <PublicPage
      title={HOW_IT_WORKS_INTRO.title}
      lede={HOW_IT_WORKS_INTRO.lede}
      contents={CONTENTS}
      after={<FinalCta />}
    >
      {HOW_SHORT.map((section) => (
        <section key={section.id} id={section.id}>
          <h2>{section.title}</h2>
          <p>{section.lede}</p>
          <Points section={section} />
        </section>
      ))}
      <section id="deep">
        <h2>Under the hood</h2>
        <p>
          For builders who want the machinery. The full design, with the reasoning behind it, is in
          the{" "}
          <Link href="/whitepaper" className="ui-public-link">
            whitepaper
          </Link>
          ; setup steps are in the{" "}
          <Link href="/docs" className="ui-public-link">
            docs
          </Link>
          .
        </p>
        <div className="ui-pp-folds">
          {HOW_DEEP.map((section) => (
            <details key={section.id} id={section.id}>
              <summary>{section.title}</summary>
              <div>
                <p>{section.lede}</p>
                <Points section={section} />
              </div>
            </details>
          ))}
        </div>
        <p>
          Compared with other tools?{" "}
          <Link href="/compare" className="ui-public-link">
            See the comparison
          </Link>
        </p>
      </section>
    </PublicPage>
  );
}
