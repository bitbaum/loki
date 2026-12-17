import type { ReadinessRail } from "@/lib/admin/readiness";

/**
 * The operator's checklist: what each door needs, and whether it is there
 * (lib/admin/readiness.ts). Names only; a value is never drawn.
 */
export function ReadinessList({ rails }: { rails: ReadinessRail[] }) {
  return (
    <ul className="ui-biz-ready">
      {rails.map((r) => (
        <li key={r.id} data-ready={r.ready ? "yes" : "no"}>
          <div className="ui-biz-ready-head">
            <span className="font-medium text-text-primary">{r.title}</span>
            <span className={r.ready ? "text-status-positive" : "text-status-warning"}>
              {!r.ready ? "not ready" : r.on === null ? "ready" : r.on ? "open" : "ready, closed"}
            </span>
          </div>
          <p className="text-sm text-text-secondary">{r.summary}</p>
          {(r.checks.length > 0 || r.steps.length > 0) && (
            <details className="ui-biz-ready-more">
              <summary>What it needs</summary>
              <ul>
                {r.checks.map((c) => (
                  <li key={c.name}>
                    <span className="font-mono text-xs text-text-secondary">{c.name}</span>{" "}
                    <span
                      className={
                        c.set
                          ? "text-status-positive"
                          : c.optional
                            ? "text-text-tertiary"
                            : "text-status-warning"
                      }
                    >
                      {c.set ? "set" : c.optional ? "not set (optional)" : "not set"}
                    </span>
                    <span className="ui-biz-source">{c.note}</span>
                  </li>
                ))}
                {r.steps.map((s) => (
                  <li key={s}>
                    <span className="ui-biz-source">{s}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
