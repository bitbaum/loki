import { NextRequest, NextResponse } from "next/server";
import { z, type ZodSchema } from "zod";
import { isValidUuid } from "@/lib/utils";
import { tooLongMessage } from "@/lib/message-length";

/**
 * Resolve and validate the `id` route param at a `/[id]` API handler.
 *
 * Returns the validated id as a string, or a 400 NextResponse the
 * caller should return as-is. Centralises the boilerplate that every
 * `/api/.../[id]/route.ts` had at the top of every method handler.
 *
 *   const idOrResp = await readIdParam(ctx.params);
 *   if (idOrResp instanceof NextResponse) return idOrResp;
 *   const id = idOrResp;
 */
export async function readIdParam(params: Promise<{ id: string }>): Promise<string | NextResponse> {
  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  return id;
}

/**
 * Read + validate a JSON request body against a zod schema. Caller gets
 * back either the parsed (and typed) data, or a 400 NextResponse with a
 * single human-readable error message — same callsite shape as
 * readIdParam so handlers branch the same way.
 *
 *   const dataOrResp = await readJsonBody(req, CreateEventBody);
 *   if (dataOrResp instanceof NextResponse) return dataOrResp;
 *   const { name, type } = dataOrResp;
 */
export async function readJsonBody<T>(
  req: NextRequest,
  schema: ZodSchema<T>,
): Promise<T | NextResponse> {
  const raw = (await req.json().catch(() => null)) as unknown;
  if (raw === null) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: friendlyZodMessage(parsed.error, raw) }, { status: 400 });
  }
  return parsed.data;
}

/** Pick a human-readable message from the first zod issue, with a
 *  special case for "field is missing" (zod's default there reads as
 *  "Invalid input: expected string, received undefined"). */
function friendlyZodMessage(error: z.ZodError, raw: unknown): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid input";
  if (issue.code === "invalid_type" && issue.path.length > 0) {
    return `${issue.path.join(".")} is required`;
  }
  if (issue.code === "too_big" && issue.origin === "string") {
    const sent = issue.path.reduce<unknown>(
      (value, key) =>
        value && typeof value === "object"
          ? (value as Record<PropertyKey, unknown>)[key as PropertyKey]
          : undefined,
      raw,
    );
    return tooLongMessage(typeof sent === "string" ? sent.length : null, Number(issue.maximum));
  }
  return issue.message;
}

/**
 * Success envelope — `{ ok: true, ...data }`. The de-facto response shape
 * across the API surface; use in new routes instead of hand-rolling
 * NextResponse.json({ ok: true, ... }).
 *
 *   return jsonOk({ mode: "queued", tab });
 */
export function jsonOk(data?: Record<string, unknown>, init?: ResponseInit): NextResponse {
  return NextResponse.json({ ok: true, ...data }, init);
}

/**
 * Error envelope — `{ error, ...extra }` with an explicit status. Matches the
 * shape every route already returns (and what useFetch/postJson expect).
 *
 *   return jsonError("Unauthorized", 401);
 */
export function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({ error: message, ...extra }, { status });
}

/**
 * Handle the unique constraint on (userId, name, type) in the entities table.
 * Returns a 409 NextResponse when the error is a duplicate-name violation,
 * or null if it's a different error (so the caller can re-throw).
 *
 * Usage:
 *   const dup = handleDuplicateEntityNameError(e, "person");
 *   if (dup) return dup;
 *   throw e;
 */
export function handleDuplicateEntityNameError(
  e: unknown,
  entityLabel: string,
): NextResponse | null {
  if (e instanceof Error && e.message.includes("uq_entities_user_name_type")) {
    return NextResponse.json(
      { error: `A ${entityLabel} with that name already exists` },
      { status: 409 },
    );
  }
  return null;
}

/**
 * True when a caught error is a Postgres unique-constraint violation
 * (SQLSTATE 23505). Drizzle/pg surface the driver error with a `code`
 * field; route handlers use this to turn a duplicate insert into a 409
 * instead of a 500.
 */
export function isUniqueViolation(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur && typeof cur === "object"; i++) {
    const rec = cur as { code?: string; cause?: unknown; message?: string };
    if (rec.code === "23505") return true;
    if (typeof rec.message === "string" && rec.message.includes("uq_entities_user_name_type"))
      return true;
    cur = rec.cause;
  }
  return false;
}

// Re-export zod so route files don't have to import from "zod" + this
// helper file — keeps the validation surface in one place.
export { z };
