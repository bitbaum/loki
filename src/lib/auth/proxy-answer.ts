/**
 * What the proxy answers a request with on the shared runtime
 * (AUTH_RUNTIME=accountkit), once the session behind its cookie is known.
 *
 * Reading that session can write cookies: better-auth clears a session cookie
 * whose session is gone or expired, and re-sets a cookie it refreshed. Those
 * writes go through `cookies().set()`, and Next copies them onto whatever
 * Response the proxy returns (`response.headers.set('set-cookie', …)` in
 * next/dist/server/web/adapter.js). A Response whose headers are immutable,
 * which is what `Response.redirect()` makes, then throws "TypeError: immutable"
 * and the visitor gets a bare 500 instead of the way to sign in (13 Dec: a
 * stale cookie on /projects and /projects/<id>).
 *
 * So every answer here has headers Next can still write to: the refusal and
 * the onboarding redirect are rebuilt as a NextResponse, whatever
 * authorized() made them with.
 */
import type { Session } from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/auth.config";
import { ROUTES } from "@/config/auth";
import { TOKEN_SESSION_WRITE_HEADER, isReadMethod } from "@/lib/auth/token-session";

/** The same answer, with a fresh (writable) header set. */
export function withWritableHeaders(response: Response): NextResponse {
  return new NextResponse(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

export async function proxyAnswer(
  session: Session | null,
  req: NextRequest,
  site: string,
): Promise<NextResponse> {
  const verdict = await authConfig.callbacks.authorized({
    auth: session,
    request: req,
  } as Parameters<typeof authConfig.callbacks.authorized>[0]);
  if (verdict instanceof Response) return withWritableHeaders(verdict);
  // authorized() answers true or a redirect today; a plain false is Auth.js's "sign in".
  if ((verdict as unknown) === false) {
    const signIn = new URL(ROUTES.SIGN_IN, site);
    signIn.searchParams.set("callbackUrl", `${site}${req.nextUrl.pathname}${req.nextUrl.search}`);
    return NextResponse.redirect(signIn);
  }
  // A write made with a token-opened session is marked for lib/session.ts,
  // which then reads it as signed out on person-only routes. The mark is the
  // proxy's alone: one sent by a client is dropped.
  const tokenWrite = Boolean(session?.user?.viaToken) && !isReadMethod(req.method);
  if (tokenWrite || req.headers.has(TOKEN_SESSION_WRITE_HEADER)) {
    const headers = new Headers(req.headers);
    headers.delete(TOKEN_SESSION_WRITE_HEADER);
    if (tokenWrite) headers.set(TOKEN_SESSION_WRITE_HEADER, "1");
    return NextResponse.next({ request: { headers } });
  }
  return NextResponse.next();
}
