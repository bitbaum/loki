/**
 * The preview route's behaviour, on plain Request/Response with its lookups
 * passed in, so every path through it is tested without a database or a
 * server (scripts/test/previews-route.ts). The route file only wires the real
 * lookups in.
 */
import { createHash } from "crypto";
import path from "path";
import { PREVIEWS, previewEntryPath } from "@/config/previews";
import type { PagePicture, PictureOptions } from "@/lib/feedback/page-picture";
import {
  createPreviewAccessCookie,
  previewAccessSetCookie,
  previewCodeFor,
  previewCodeMatches,
  verifyPreviewAccessCookie,
} from "@/lib/previews/access";
import { beforeAfterPage } from "@/lib/previews/before-after-page";
import { previewGatePage, previewNotFoundPage, previewsOffPage } from "@/lib/previews/gate-page";
import { CodeRequestBody, type CodeRequest } from "@/lib/previews/code-request";
import {
  IMPROVEMENTS_FILE,
  LOKI_PATH,
  SOURCE_FILE,
  beforeAfterPairs,
  parseImprovements,
  parsePreviewSource,
  walkthroughFrom,
  type BeforeAfterPair,
} from "@/lib/previews/improvements";
import {
  PICTURE_HEADER,
  PICTURE_REASON_HEADER,
  pictureFile,
  type PictureSide,
} from "@/lib/previews/pictures";
import { previewDirFor } from "@/lib/previews/root";
import { draftDirFor } from "@/lib/previews/draft";
import {
  injectPreviewWidget,
  isHtmlFile,
  previewContentType,
  resolvePreviewFile,
} from "@/lib/previews/serve";

export type PreviewDeps = {
  /** The project a preview folder belongs to (by folder path). */
  findProject(dir: string): Promise<{
    name: string;
    widgetToken: string | null;
    code?: string | null;
    /** The owner's own code, when the preview has a code of its own beside it. */
    ownerCode?: string | null;
    /** The project and its owner, for "Ask for the code". */
    projectId?: string | null;
    ownerId?: string | null;
    /** They said yes: anyone may read the site, no code. */
    online?: boolean;
    /** Not interested: the site is kept and answers like one that is not there. */
    closed?: boolean;
    /** It has an address of its own, so /p/<slug> is only a copy of it. */
    ownAddress?: boolean;
  } | null>;
  /** Someone who is not the owner got past the gate. */
  onOpened?(project: { projectId: string; ownerId: string }): Promise<void>;
  /** Tell the owner someone asked for the code (lib/previews/notify-code-request). */
  askForCode?(input: {
    projectId: string;
    ownerId: string;
    name: string;
    request: CodeRequest;
  }): Promise<void>;
  /** A file's bytes, or null when it is missing or not a file. */
  readFile(file: string): Promise<Uint8Array | null>;
  /** Keep a picture Loki took (creates the folder it goes in). */
  writeFile(file: string, bytes: Uint8Array): Promise<void>;
  /** Photograph a page the way a visitor on a phone sees it (lib/feedback/page-picture). */
  takePicture(url: string, opts: PictureOptions): Promise<PagePicture>;
  /** Wrong-code attempts: true while this visitor may still try. */
  allowAttempt(clientKey: string): boolean;
  secureCookies: boolean;
  /** Loki's own origin: the widget must load from here when the preview is a host's root. */
  appOrigin: string;
};

/**
 * Is this preview the whole of its own host (<label>.orangecat.ch, via the
 * Caddy vhost from attach-preview-host.sh) rather than a page under /p/<label>?
 * Caddy says so; a visitor who sends the header only changes where their own
 * cookie is scoped and where the gate posts, and the code is still required.
 */
export const ROOTED_HEADER = "x-preview-root";
const isRooted = (req: Request) => req.headers.get(ROOTED_HEADER) === "1";

const PRIVATE_HEADERS: Record<string, string> = {
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

/** What a page of a site that is online says instead: found, and by search
 *  engines at its one real address only. */
function siteHeaders(req: Request, project: Found["project"]): Record<string, string> {
  if (!project.online) return PRIVATE_HEADERS;
  const headers: Record<string, string> = {
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
  };
  if (project.ownAddress && !isRooted(req)) headers["X-Robots-Tag"] = "noindex, nofollow";
  return headers;
}

function htmlResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

async function locate(slug: string, deps: PreviewDeps) {
  const dir = previewDirFor(slug);
  const project = dir ? await deps.findProject(dir) : null;
  // Closed is answered exactly like "no such site", on every path and address.
  return dir && project && !project.closed ? { dir, project } : null;
}

/**
 * The codes that open one preview: its own (or its owner's, or the server's),
 * and the owner's beside a code of its own. A client is handed the preview's
 * own code and it opens only that preview; the owner's opens all of theirs.
 */
function acceptedCodes(project: { code?: string | null; ownerCode?: string | null }): string[] {
  const codes = [
    previewCodeFor(project.code),
    project.ownerCode ? previewCodeFor(project.ownerCode) : null,
  ];
  return [...new Set(codes.filter((c): c is string => Boolean(c)))];
}

const gateFor = (req: Request, slug: string, error?: string) =>
  previewGatePage({ postUrl: isRooted(req) ? "/" : `${PREVIEWS.routePrefix}/${slug}`, error });

export async function handlePreviewGet(
  req: Request,
  slug: string,
  segments: readonly string[],
  deps: PreviewDeps,
): Promise<Response> {
  const found = await locate(slug, deps);
  if (!found) return htmlResponse(previewNotFoundPage(), 404);

  // Open on the file, never the bare folder (see PREVIEWS.entryFile). A
  // redirect keeps the URL fragment, so an owner link survives it.
  if (segments.length === 0) {
    return new Response(null, {
      status: 307,
      headers: { Location: new URL(previewEntryPath(slug), req.url).toString() },
    });
  }
  const file = resolvePreviewFile(found.dir, segments);
  const type = file ? previewContentType(file) : null;
  if (found.project.online && !isForTheOwner(segments))
    return siteFile(req, file, type, found.project, deps);

  const codes = acceptedCodes(found.project);
  if (codes.length === 0) return htmlResponse(previewsOffPage(), 503);

  // The code this visitor's cookie was issued for: everything signed further
  // down is signed for the same one, so it keeps opening for them.
  const cookieValue = readCookie(req, PREVIEWS.cookie);
  const code = codes.find((c) => verifyPreviewAccessCookie(cookieValue, Date.now(), c));
  if (!code) {
    // Pages get the gate; files get nothing, so a photo cannot be fetched by
    // guessing its path.
    const wantsPage =
      !file || isHtmlFile(file) || (req.headers.get("accept") ?? "").includes("text/html");
    if (!wantsPage) return new Response(null, { status: 401, headers: PRIVATE_HEADERS });
    return htmlResponse(gateFor(req, slug), 401);
  }

  if (segments[0] === LOKI_PATH) return lokiPage(req, slug, segments.slice(1), found, code, deps);

  return siteFile(req, file, type, found.project, deps);
}

/** Drafts, the before-and-after tour and the build's own account of what it
 *  changed stay behind the code when the site itself is online. */
function isForTheOwner(segments: readonly string[]): boolean {
  return segments[0] === LOKI_PATH || segments.join("/") === IMPROVEMENTS_FILE;
}

/** One file of the site, for someone who may see it. */
async function siteFile(
  req: Request,
  file: string | null,
  type: string | null,
  project: Found["project"],
  deps: PreviewDeps,
): Promise<Response> {
  const bytes = file && type ? await deps.readFile(file) : null;
  if (!file || !type || !bytes) return htmlResponse(previewNotFoundPage(), 404);
  const headers = siteHeaders(req, project);
  if (isHtmlFile(file))
    return pageResponse(req, new TextDecoder().decode(bytes), project.widgetToken, deps, headers);
  // `private` when online too: a site taken back is gone from every cache but
  // the visitor's own within minutes.
  return new Response(bytes as BodyInit, {
    headers: { ...headers, "Content-Type": type, "Cache-Control": "private, max-age=300" },
  });
}

/** A page of the preview, with Loki's widget on it — unless Loki itself is photographing it. */
function pageResponse(
  req: Request,
  html: string,
  widgetToken: string | null,
  deps: PreviewDeps,
  siteHeaders: Record<string, string> = PRIVATE_HEADERS,
): Response {
  let page = html;
  if (widgetToken && req.headers.get(PICTURE_HEADER) !== "1") {
    // On its own host a relative /widget.js would be asked of the preview.
    const src = isRooted(req) ? `${deps.appOrigin}/widget.js` : undefined;
    page = injectPreviewWidget(page, widgetToken, src);
  }
  return new Response(page, {
    headers: {
      ...siteHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

type Found = NonNullable<Awaited<ReturnType<typeof locate>>>;
type Row = BeforeAfterPair & { newBytes: Uint8Array | null };

const utf8 = (bytes: Uint8Array | null) => (bytes ? new TextDecoder().decode(bytes) : null);

/**
 * The rows of the tour for this folder: the agent's improvements.json over
 * what the preview was made from, each new page read so a missing file shows
 * the homepage (when the agent named it) or drops out (when Loki inferred it).
 */
async function tourRows(dir: string, deps: PreviewDeps): Promise<Row[]> {
  const [source, improvements] = await Promise.all([
    deps.readFile(path.join(dir, SOURCE_FILE)).then((b) => parsePreviewSource(utf8(b))),
    deps.readFile(path.join(dir, IMPROVEMENTS_FILE)).then((b) => parseImprovements(utf8(b))),
  ]);
  const rows: Row[] = [];
  for (const pair of beforeAfterPairs(source, improvements)) {
    const file = resolvePreviewFile(dir, pair.newPath.split("/"));
    const bytes = file && isHtmlFile(file) ? await deps.readFile(file) : null;
    if (bytes) rows.push({ ...pair, newBytes: bytes });
    else if (pair.fromAgent) {
      const home = resolvePreviewFile(dir, [PREVIEWS.entryFile]);
      rows.push({
        ...pair,
        newPath: PREVIEWS.entryFile,
        newBytes: home ? await deps.readFile(home) : null,
      });
    }
  }
  return rows;
}

const inFlight = new Map<string, Promise<PagePicture>>();

async function lokiPage(
  req: Request,
  slug: string,
  rest: readonly string[],
  found: Found,
  code: string,
  deps: PreviewDeps,
): Promise<Response> {
  // A draft of a change, served from its own worktree beside the folder; the
  // live folder is not touched until Publish (lib/previews/draft.ts).
  if (rest[0] === "draft" && rest.length >= 2) {
    const dir = draftDirFor(slug, rest[1]);
    const file = dir ? resolvePreviewFile(dir, rest.length === 2 ? [] : rest.slice(2)) : null;
    const type = file ? previewContentType(file) : null;
    const bytes = file && type ? await deps.readFile(file) : null;
    if (!file || !type || !bytes) return htmlResponse(previewNotFoundPage(), 404);
    if (!isHtmlFile(file))
      return new Response(bytes as BodyInit, {
        headers: { ...PRIVATE_HEADERS, "Content-Type": type, "Cache-Control": "no-store" },
      });
    // No widget on a draft: it is the owner's to judge, not a page to comment on.
    return pageResponse(req, utf8(bytes) ?? "", null, deps);
  }
  if (rest.length !== 1) return htmlResponse(previewNotFoundPage(), 404);
  if (rest[0] === "before-after") {
    const [source, improvements, rows] = await Promise.all([
      deps.readFile(path.join(found.dir, SOURCE_FILE)).then((b) => parsePreviewSource(utf8(b))),
      deps
        .readFile(path.join(found.dir, IMPROVEMENTS_FILE))
        .then((b) => parseImprovements(utf8(b))),
      tourRows(found.dir, deps),
    ]);
    const html = beforeAfterPage({
      name: found.project.name,
      website: source?.website ?? null,
      pairs: rows,
      improvements,
      walkthrough: walkthroughFrom(improvements),
    });
    return pageResponse(req, html, found.project.widgetToken, deps);
  }
  if (rest[0] === "picture") {
    const url = new URL(req.url);
    const side = url.searchParams.get("side");
    const i = Number(url.searchParams.get("i"));
    if ((side !== "before" && side !== "after") || !Number.isInteger(i) || i < 0)
      return new Response(null, { status: 404, headers: PRIVATE_HEADERS });
    const row = (await tourRows(found.dir, deps))[i];
    if (!row) return new Response(null, { status: 404, headers: PRIVATE_HEADERS });
    return picture(side, row, slug, found.dir, code, deps);
  }
  return htmlResponse(previewNotFoundPage(), 404);
}

/**
 * One picture of the tour, taken the first time it is asked for and kept in
 * the folder. A "before" is the live page, keyed by its address; an "after"
 * is the new page served by Loki itself, opened with the preview's own access
 * cookie and keyed by the page's content, so a rebuilt page gets a new picture.
 */
async function picture(
  side: PictureSide,
  row: Row,
  slug: string,
  dir: string,
  code: string,
  deps: PreviewDeps,
): Promise<Response> {
  const target =
    side === "before"
      ? row.liveUrl
      : `${deps.appOrigin}${PREVIEWS.routePrefix}/${slug}/${row.newPath}`;
  const content = row.newBytes ? createHash("sha1").update(row.newBytes).digest("hex") : "";
  const file = pictureFile(dir, side, side === "before" ? target : `${target}#${content}`);
  const jpeg = (bytes: Uint8Array) =>
    new Response(bytes as BodyInit, {
      headers: {
        ...PRIVATE_HEADERS,
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=3600",
      },
    });
  const kept = await deps.readFile(file);
  if (kept) return jpeg(kept);

  const opts: PictureOptions =
    side === "after"
      ? {
          cookies: [
            {
              name: PREVIEWS.cookie,
              value: createPreviewAccessCookie(Date.now(), code) ?? "",
              url: deps.appOrigin,
            },
          ],
          headers: { [PICTURE_HEADER]: "1" },
        }
      : {};
  let taking = inFlight.get(file);
  if (!taking) {
    taking = deps.takePicture(target, opts);
    inFlight.set(file, taking);
    taking.catch(() => undefined).finally(() => inFlight.delete(file));
  }
  const shot = await taking.catch(() => null);
  // No picture is a 404 the page turns into a link; the header says why, so
  // an operator can tell a server without a browser from a page that did not
  // load without reading a log.
  if (!shot?.ok)
    return new Response(null, {
      status: 404,
      headers: {
        ...PRIVATE_HEADERS,
        [PICTURE_REASON_HEADER]: shot
          ? `${shot.reason}${shot.detail ? `: ${shot.detail}` : ""}`
          : "failed",
      },
    });
  const bytes = new Uint8Array(Buffer.from(shot.base64, "base64"));
  await deps.writeFile(file, bytes).catch(() => undefined);
  return jpeg(bytes);
}

/** The code, from the gate's script (JSON) or a plain form post; or an ask. */
async function readGateBody(
  req: Request,
): Promise<{ code: string; ask?: unknown; owner?: boolean }> {
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const body = (await req.json().catch(() => null)) as {
      code?: unknown;
      ask?: unknown;
      owner?: unknown;
    } | null;
    return {
      code: typeof body?.code === "string" ? body.code : "",
      ask: body?.ask,
      owner: body?.owner === true,
    };
  }
  const form = await req.formData().catch(() => null);
  const value = form?.get("code");
  return { code: typeof value === "string" ? value : "" };
}

/** "Ask for the code": the owner is told; the visitor only hears it was asked. */
async function askForCode(
  ask: unknown,
  clientKey: string,
  found: NonNullable<Awaited<ReturnType<typeof locate>>>,
  deps: PreviewDeps,
): Promise<Response> {
  const reply = (body: object, status = 200) =>
    Response.json(body, { status, headers: PRIVATE_HEADERS });
  const { projectId, ownerId } = found.project;
  if (!deps.askForCode || !projectId || !ownerId) {
    return reply({ error: "Asking is not available here. Ask the person who sent the link." }, 503);
  }
  // Its own budget: a mistyped code must not use up the ask, nor the reverse.
  if (!deps.allowAttempt(`ask:${clientKey}`)) {
    return reply({ error: "Already asked. Wait a few minutes before asking again." }, 429);
  }
  const parsed = CodeRequestBody.safeParse(ask);
  if (!parsed.success) return reply({ error: "Enter an email address the code can go to." }, 400);
  await deps.askForCode({ projectId, ownerId, name: found.project.name, request: parsed.data });
  return reply({ ok: true, asked: true });
}

export async function handlePreviewPost(
  req: Request,
  slug: string,
  clientKey: string,
  deps: PreviewDeps,
): Promise<Response> {
  const found = await locate(slug, deps);
  if (!found) return htmlResponse(previewNotFoundPage(), 404);
  const codes = acceptedCodes(found.project);
  if (codes.length === 0) return htmlResponse(previewsOffPage(), 503);

  const json = (req.headers.get("content-type") ?? "").includes("application/json");
  const fail = (error: string, status: number) =>
    json
      ? Response.json({ error }, { status, headers: PRIVATE_HEADERS })
      : htmlResponse(gateFor(req, slug, error), status);

  const body = await readGateBody(req);
  if (json && body.ask !== undefined) return askForCode(body.ask, clientKey, found, deps);
  if (!deps.allowAttempt(clientKey)) {
    return fail("Too many tries. Wait a few minutes and try again.", 429);
  }
  const typed = body.code;
  // Every accepted code is compared, so the time taken says nothing about which.
  const code = codes.filter((c) => previewCodeMatches(typed, c))[0];
  if (!code) {
    return fail("That code does not open this preview. Check it and try again.", 401);
  }
  const cookie = createPreviewAccessCookie(Date.now(), code);
  if (!cookie) return htmlResponse(previewsOffPage(), 503);

  // The first visit by someone else is what "they opened it" means. The
  // owner's own browser says so, and a code only the owner has says so too.
  const { projectId, ownerId, online } = found.project;
  const ownersCode =
    Boolean(found.project.ownerCode) && code === previewCodeFor(found.project.ownerCode);
  if (!online && projectId && ownerId && !body.owner && !ownersCode)
    await deps.onOpened?.({ projectId, ownerId }).catch(() => undefined);

  // Rooted: the preview is the host, so the cookie must reach every path.
  const headers = new Headers(PRIVATE_HEADERS);
  headers.append(
    "Set-Cookie",
    previewAccessSetCookie(cookie, isRooted(req) ? "/" : PREVIEWS.routePrefix, deps.secureCookies),
  );
  if (json) {
    headers.set("Content-Type", "application/json");
    return new Response(JSON.stringify({ ok: true }), { headers });
  }
  headers.set(
    "Location",
    new URL(isRooted(req) ? "/" : previewEntryPath(slug), req.url).toString(),
  );
  return new Response(null, { status: 303, headers });
}
