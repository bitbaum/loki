import { cn } from "@/lib/utils";

export type DataTableColumn<T> = {
  id: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
};

/**
 * Dense table on a computer. On a phone the same records render as `phone`
 * (usually ListRow), never as a shrunk table.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  phone,
  empty,
  caption,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  phone: React.ReactNode;
  empty?: React.ReactNode;
  caption?: string;
}) {
  if (rows.length === 0) return <>{empty ?? null}</>;
  return (
    <div className="ui-data-table-wrap">
      <div className="ui-data-table-phone md:hidden">{phone}</div>
      <table className="ui-data-table hidden md:table">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.id} scope="col" className={col.className}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((col) => (
                <td key={col.id} className={cn(col.className)}>
                  {col.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
