/**
 * Placeholder while a signed-in page's data is on the way. Rows, the same
 * shape the rebuilt Inbox uses, so the page does not jump when the real
 * lines arrive.
 */
const ROWS: Array<[string, string]> = [
  ["w-2/5", "w-3/5"],
  ["w-1/3", "w-1/2"],
  ["w-1/2", "w-2/3"],
  ["w-1/4", "w-2/5"],
  ["w-2/5", "w-1/2"],
];

export function AppRouteLoading({ title }: { title: string }) {
  return (
    <div
      className="app-page ui-page-shell space-y-6 md:space-y-8"
      role="status"
      aria-busy="true"
      aria-label={`Loading ${title}`}
    >
      <div className="hidden h-8 w-40 rounded-lg bg-surface-raised motion-safe:animate-pulse md:block" />
      <ul className="ui-list motion-safe:animate-pulse" aria-hidden="true">
        {ROWS.map(([lead, line], i) => (
          <li key={i} className="ui-listrow">
            <span className="ui-listrow-main">
              <span className="ui-listrow-text gap-2">
                <span className={`h-4 rounded bg-surface-raised ${lead}`} />
                <span className={`h-3 rounded bg-surface-raised ${line}`} />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
