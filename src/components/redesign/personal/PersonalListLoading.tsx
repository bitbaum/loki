const ROWS: Array<[string, string]> = [
  ["w-2/5", "w-3/5"],
  ["w-1/3", "w-1/2"],
  ["w-1/2", "w-2/3"],
  ["w-1/4", "w-2/5"],
  ["w-2/5", "w-1/2"],
];

/** Placeholder rows while a private list is on the way. */
export function PersonalListLoading({ label }: { label: string }) {
  return (
    <div
      className="app-page ui-page-shell space-y-6 md:space-y-8"
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      <div className="hidden h-8 w-40 rounded-lg bg-surface-raised motion-safe:animate-pulse md:block" />
      <div className="h-12 rounded-xl bg-surface-raised motion-safe:animate-pulse" />
      <ul className="ui-list motion-safe:animate-pulse" aria-hidden="true">
        {ROWS.map(([title, line], i) => (
          <li key={i} className="ui-listrow">
            <span className="ui-listrow-lead">
              <span className="h-10 w-10 rounded-full bg-surface-raised" />
            </span>
            <span className="ui-listrow-main">
              <span className="ui-listrow-text gap-2">
                <span className={`h-4 rounded bg-surface-raised ${title}`} />
                <span className={`h-3 rounded bg-surface-raised ${line}`} />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
