/** What a machine answered to a cleanup command, checked before a page shows it. */
import type { CleanupKind, CleanupPlan } from "./cleanup-plan";
import { sanitizeCleanupRecord, type CleanupRecord } from "./cleanup-record";

export type CleanupAnswer =
  | { status: "pending" }
  | { status: "error"; error: string }
  | { status: "plan"; plan: CleanupPlan }
  | { status: "done"; record: CleanupRecord }
  | { status: "refused"; error: string };

const KINDS: readonly CleanupKind[] = [
  "worktree",
  "cache",
  "build-output",
  "container",
  "lane-image",
  "trash",
  "program",
];

/** Why a machine refused a confirmed plan, as the person reads it. */
const REFUSED: Record<string, string> = {
  stale: "That list is older than 15 minutes, so nothing was removed. Look again first.",
  "another plan": "The machine has a newer list, so nothing was removed. Look again first.",
  "already confirmed": "That list was already cleaned up. Nothing was removed twice.",
  "nothing to remove": "There was nothing to remove.",
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const size = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e15 ? v : null;
const rows = (v: unknown) =>
  (Array.isArray(v) ? v.slice(0, 500) : []).filter(
    (r): r is Record<string, unknown> => Boolean(r) && typeof r === "object",
  );

function readPlan(raw: unknown): CleanupPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || !/^[0-9a-f]{8}$/.test(p.id)) return null;
  if (typeof p.madeAt !== "string" || !Number.isFinite(Date.parse(p.madeAt))) return null;
  const remove = rows(p.remove).flatMap((r) =>
    KINDS.includes(r.kind as CleanupKind) && typeof r.path === "string"
      ? [
          {
            id: text(r.id, 40),
            kind: r.kind as CleanupKind,
            path: text(r.path, 400),
            bytes: size(r.bytes) ?? 0,
          },
        ]
      : [],
  );
  // A row this page cannot show must not be confirmed unseen.
  if (!Array.isArray(p.remove) || remove.length !== p.remove.length) return null;
  return {
    id: p.id,
    madeAt: p.madeAt,
    remove,
    kept: rows(p.kept).map((k) => ({
      path: text(k.path, 400),
      bytes: size(k.bytes),
      why: text(k.why, 200),
    })),
    bytes: remove.reduce((n, r) => n + r.bytes, 0),
    largest: rows(p.largest)
      .slice(0, 10)
      .flatMap((r) => {
        const bytes = size(r.bytes);
        return bytes ? [{ path: text(r.path, 400), bytes }] : [];
      }),
  };
}

export function readCleanupAnswer(result: unknown): CleanupAnswer {
  const failed = (error: string): CleanupAnswer => ({ status: "error", error });
  const r = result as { ok?: unknown; error?: unknown; text?: unknown } | null;
  if (r?.ok !== true) return failed(text(r?.error, 200) || "The machine could not do it.");
  let body: { plan?: unknown; done?: { ok?: unknown; record?: unknown; why?: unknown } } | null;
  try {
    body = JSON.parse(String(r.text ?? ""));
  } catch {
    return failed("The machine's answer could not be read.");
  }
  if (body?.done) {
    if (body.done.ok !== true) {
      return { status: "refused", error: REFUSED[text(body.done.why, 40)] ?? REFUSED.stale! };
    }
    const record = sanitizeCleanupRecord(body.done.record);
    return record ? { status: "done", record } : failed("The machine did not say what it removed.");
  }
  const plan = readPlan(body?.plan);
  return plan ? { status: "plan", plan } : failed("The machine's list could not be read.");
}
