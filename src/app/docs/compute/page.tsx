import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { COMPUTE_EXPLAINED } from "@/config/compute-explained";

export const metadata = {
  title: "Compute, in plain words",
  description:
    "What a machine, an AI tool, a model, Loki Cloud and the rest mean, each in one sentence, with more if you want it.",
};

const CONTENTS = COMPUTE_EXPLAINED.map((group) => ({ id: group.id, label: group.title }));

/**
 * The page the Compute screens link to when a word needs explaining. Every
 * entry is one sentence; the rest opens in place, so the page reads in a
 * minute and still answers the second question.
 */
export default function ComputeExplainedPage() {
  return (
    <PublicPage
      back={<Link href="/docs">Docs</Link>}
      title="Compute, in plain words"
      lede="Every word on Loki’s Compute page, in one sentence each. Open one to read more."
      contents={CONTENTS}
    >
      {COMPUTE_EXPLAINED.map((group) => (
        <section key={group.id} id={group.id}>
          <h2>{group.title}</h2>
          <div className="ui-pp-folds">
            {group.entries.map((e) => (
              <details key={e.id} id={e.id}>
                <summary>
                  <span>
                    <strong>{e.term}.</strong> {e.short}
                  </span>
                </summary>
                <div>
                  {e.more.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </PublicPage>
  );
}
