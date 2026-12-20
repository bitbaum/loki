"use client";

import { useId } from "react";

export function OrangecatCallLimit({
  limit,
  used,
  busy,
  onSave,
}: {
  limit: number | null;
  used: number;
  busy: boolean;
  onSave: (limit: number | null) => void;
}) {
  const id = useId();
  return (
    <details className="mt-2 text-sm">
      <summary className="min-h-11 cursor-pointer content-center">
        OrangeCat usage · {used.toLocaleString()}
        {limit === null ? "" : ` / ${limit.toLocaleString()}`} calls this month
      </summary>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get("limit");
          if (typeof value === "string") onSave(value === "" ? null : Number(value));
        }}
      >
        <label className="grid gap-1" htmlFor={id}>
          Monthly call limit
          <input
            key={limit ?? "unlimited"}
            className="ui-input w-40"
            id={id}
            name="limit"
            type="number"
            min={0}
            max={1_000_000}
            step={1}
            defaultValue={limit ?? ""}
            placeholder="No limit"
            aria-describedby={`${id}-hint`}
            disabled={busy}
          />
        </label>
        <button type="submit" className="ui-btn-secondary min-h-11" disabled={busy}>
          Save limit
        </button>
        <p id={`${id}-hint`} className="w-full text-xs text-text-secondary">
          Leave blank for no monthly limit, or enter 0 to pause calls. Resets on the first of each
          month in UTC. Your AI tool’s charges vary by call.
        </p>
      </form>
    </details>
  );
}
