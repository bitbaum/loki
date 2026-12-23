import { PublicPage } from "@/components/public/PublicPage";
import { FinalCta } from "@/components/public/FinalCta";
import {
  COMPARE_CHECKED_ON,
  COMPARE_DIFFERENCES,
  COMPARE_GROUPS,
  COMPARE_HONEST,
  COMPARE_LOKI_ROW,
} from "@/config/compare";
import { longDate } from "@/lib/dates";

export const metadata = {
  title: "Compare",
  description:
    "How Loki sits next to Claude Code, Codex, Cursor, Copilot, Devin, Lovable, Replit, v0 and open agents — where the work runs, how you hand it over, and what goes online.",
};

const COLUMNS = [
  "Tool",
  "Where it works",
  "How you hand it work",
  "Opens pull requests",
  "Puts it online",
];

export default function ComparePage() {
  return (
    <PublicPage
      title={<>Loki runs the agents. It isn&rsquo;t one.</>}
      lede="Most tools on this page are a single company’s AI that writes code, or a website builder with its own hosting. Loki is the place where those agents do your work — from a description to a site that is online and keeps improving."
      after={<FinalCta />}
    >
      <section id="difference" data-stack>
        <h2>What is different</h2>
        <ul className="ui-pp-points" data-wide>
          {COMPARE_DIFFERENCES.map((d) => (
            <li key={d.title}>
              <h3>{d.title}</h3>
              <p>{d.body}</p>
            </li>
          ))}
        </ul>
      </section>
      <section id="side-by-side" data-stack>
        <h2>Side by side</h2>
        <p className="ui-public-meta">
          As of {longDate(COMPARE_CHECKED_ON)}, from each company&rsquo;s own pages (linked). “—”
          means their page does not say. Prices change too often to list.
        </p>
        <div className="ui-public-compare-wrap" data-wide>
          <table className="ui-public-compare">
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{COMPARE_LOKI_ROW.name}</td>
                <td>{COMPARE_LOKI_ROW.runs}</td>
                <td>{COMPARE_LOKI_ROW.handoff}</td>
                <td>{COMPARE_LOKI_ROW.prs}</td>
                <td>{COMPARE_LOKI_ROW.hosts}</td>
              </tr>
              {COMPARE_GROUPS.map((group) => [
                <tr key={group.title} className="ui-public-compare-group">
                  <td colSpan={COLUMNS.length}>{group.title}</td>
                </tr>,
                ...group.rows.map((row) => (
                  <tr key={row.name}>
                    <td>
                      <a
                        href={row.source}
                        className="ui-public-link inline-flex"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {row.name}
                      </a>
                    </td>
                    <td>{row.runs}</td>
                    <td>{row.handoff}</td>
                    <td>{row.prs}</td>
                    <td>{row.hosts}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
        <ul className="ui-pp-points" data-wide>
          {COMPARE_GROUPS.map((group) => (
            <li key={group.title}>
              <h3>{group.title}</h3>
              <p>{group.lede}</p>
            </li>
          ))}
        </ul>
      </section>
      <section id="others-better" data-stack>
        <h2>Where the others are better</h2>
        <ul className="ui-pp-points" data-wide>
          {COMPARE_HONEST.map((line) => (
            <li key={line}>
              <p>{line}</p>
            </li>
          ))}
        </ul>
      </section>
    </PublicPage>
  );
}
