/**
 * Where Loki keeps pictures: a Cloudflare R2 bucket, through its S3 API,
 * signed with AWS Signature Version 4 by hand (node:crypto + fetch, no SDK).
 *
 * Pictures are files, so they belong in object storage, not in Postgres (where
 * every nightly backup copied them) and not on the box's disk. The signing is
 * the same as Heidi's `scripts/media/s3.mjs`; the settings are the fleet's
 * shared `PHOTOS_S3_*` names, so one bucket account serves every app.
 *
 * Everything Loki keeps here is PRIVATE: a chat picture, a report's
 * screenshot, a photograph of a signed-in page. Nothing here is ever given a
 * public address; the app reads the object and serves it behind its own
 * authenticated routes. They live ONLY in `MEDIA_PRIVATE_S3_BUCKET`, a bucket
 * of their own: the photos bucket has a public domain, so a private picture
 * must never fall back into it. Without that bucket (unset, or the same name
 * as PHOTOS_S3_BUCKET) there is no private store: `mediaBucket()` is null and
 * every caller behaves exactly as it did before (Postgres, or a folder on
 * disk). See docs/infrastructure/media-storage.md.
 */
import { createHash, createHmac } from "node:crypto";

export interface MediaSettings {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  /** Prepended to every key: `loki/` in the private bucket. */
  prefix: string;
}

export interface MediaObject {
  bytes: Buffer;
  contentType: string;
  /** When the bucket last wrote it (ms since epoch), for caches with an age. */
  modifiedMs: number | null;
}

export interface MediaHead {
  length: number;
  contentType: string | null;
  etag: string | null;
  modifiedMs: number | null;
}

/** What Loki asks of the bucket. Keys here are RELATIVE: the prefix is the bucket's business. */
export interface MediaBucket {
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<MediaObject | null>;
  head(key: string): Promise<MediaHead | null>;
  delete(key: string): Promise<void>;
  /** Every key under a prefix, with when it was written. */
  list(prefix: string): Promise<{ key: string; modifiedMs: number | null }[]>;
}

const NAMES = [
  "PHOTOS_S3_ENDPOINT",
  "PHOTOS_S3_BUCKET",
  "PHOTOS_S3_ACCESS_KEY_ID",
  "PHOTOS_S3_SECRET_ACCESS_KEY",
] as const;

/**
 * The private store's settings, or null. It needs all four PHOTOS_S3_* (the
 * account) AND `MEDIA_PRIVATE_S3_BUCKET`, a bucket other than the photos
 * bucket: that one has a public domain, and a private picture never goes there.
 */
export function mediaSettings(
  env: Record<string, string | undefined> = process.env,
): MediaSettings | null {
  const [endpoint, photos, accessKeyId, secretAccessKey] = NAMES.map((n) => env[n]?.trim());
  if (!endpoint || !photos || !accessKeyId || !secretAccessKey) return null;
  const own = env.MEDIA_PRIVATE_S3_BUCKET?.trim();
  if (!own || own === photos) return null;
  return {
    endpoint: endpoint.replace(/\/+$/, ""),
    bucket: own,
    accessKeyId,
    secretAccessKey,
    region: env.PHOTOS_S3_REGION?.trim() || "auto",
    prefix: "loki/",
  };
}

/**
 * Why the private store is off although the account is set, or null: the
 * env check's one line (src/lib/env.ts).
 */
export function privateBucketProblem(
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (!NAMES.every((n) => env[n]?.trim())) return null;
  const own = env.MEDIA_PRIVATE_S3_BUCKET?.trim();
  if (!own) return "MEDIA_PRIVATE_S3_BUCKET is unset — private pictures stay in Postgres";
  if (own === env.PHOTOS_S3_BUCKET?.trim())
    return "MEDIA_PRIVATE_S3_BUCKET is the public photos bucket — private pictures stay in Postgres";
  return null;
}

/** The PHOTOS_S3_* names that are set while others are not (a half-configured bucket). */
export function halfSetMediaSettings(env: Record<string, string | undefined> = process.env) {
  const set = NAMES.filter((n) => env[n]?.trim());
  return set.length === 0 || set.length === NAMES.length
    ? []
    : NAMES.filter((n) => !env[n]?.trim());
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding, as SigV4 wants it. */
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export interface SignedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
}

/**
 * Sign one request with AWS Signature Version 4 (the S3 flavour: the payload
 * hash is a header). `query` is signed in canonical order. Pure; `now` for tests.
 */
export function signRequest(
  s: Pick<MediaSettings, "endpoint" | "bucket" | "accessKeyId" | "secretAccessKey" | "region">,
  method: string,
  objectKey: string | null,
  opts: { query?: Record<string, string>; headers?: Record<string, string>; body?: Buffer } = {},
  now = new Date(),
): SignedRequest {
  const path =
    `/${encode(s.bucket)}` +
    (objectKey === null ? "" : `/${objectKey.split("/").map(encode).join("/")}`);
  const base = new URL(s.endpoint);
  const query = Object.entries(opts.query ?? {})
    .map(([k, v]) => [encode(k), encode(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const payloadHash = sha256(opts.body ?? "");
  const all: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()]),
    ),
    host: base.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const names = Object.keys(all).sort();
  const basePath = base.pathname.replace(/\/+$/, "");
  const canonical = [
    method,
    `${basePath}${path}`,
    query,
    names.map((n) => `${n}:${all[n]}\n`).join(""),
    names.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${day}/${s.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = hmac(
    hmac(hmac(hmac(`AWS4${s.secretAccessKey}`, day), s.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  // fetch sets Host itself: it is signed, not sent.
  const { host: _host, ...sent } = all;
  return {
    url: `${base.origin}${basePath}${path}${query ? `?${query}` : ""}`,
    method,
    headers: {
      ...sent,
      authorization: `AWS4-HMAC-SHA256 Credential=${s.accessKeyId}/${scope},SignedHeaders=${names.join(";")},Signature=${signature}`,
    },
  };
}

/** An error message safe to show on /api/health: no endpoint (it names the account), no key. */
export function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/https?:\/\/\S+/g, "<url>").slice(0, 300);
}

const modified = (h: Headers) => {
  const v = h.get("last-modified");
  const ms = v ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : null;
};

const unxml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

type Fetch = typeof fetch;

/** The bucket over S3's HTTP API. `doFetch` is injectable for tests. */
export function s3MediaBucket(s: MediaSettings, doFetch: Fetch = fetch): MediaBucket {
  const send = (req: SignedRequest, body?: Buffer, ms = 30_000) =>
    doFetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: body ? new Uint8Array(body) : undefined,
      signal: AbortSignal.timeout(ms),
    });
  const full = (key: string) => `${s.prefix}${key}`;
  const fail = async (what: string, res: Response) => {
    const text = await res.text().catch(() => "");
    return new Error(`${what}: HTTP ${res.status} ${text.slice(0, 200)}`);
  };

  return {
    async put(key, bytes, contentType) {
      const headers = {
        "content-type": contentType,
        "content-md5": createHash("md5").update(bytes).digest("base64"),
        // Private, and never changes under the same key.
        "cache-control": "private, max-age=31536000, immutable",
      };
      const res = await send(
        signRequest(s, "PUT", full(key), { headers, body: bytes }),
        bytes,
        120_000,
      );
      if (!res.ok) throw await fail(`PUT ${key}`, res);
      await res.body?.cancel().catch(() => undefined);
    },
    async get(key) {
      const res = await send(signRequest(s, "GET", full(key)), undefined, 60_000);
      if (res.status === 404) return null;
      if (!res.ok) throw await fail(`GET ${key}`, res);
      return {
        bytes: Buffer.from(await res.arrayBuffer()),
        contentType: res.headers.get("content-type") ?? "application/octet-stream",
        modifiedMs: modified(res.headers),
      };
    },
    async head(key) {
      const res = await send(signRequest(s, "HEAD", full(key)));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HEAD ${key}: HTTP ${res.status}`);
      const length = Number(res.headers.get("content-length") ?? "-1");
      return {
        length: Number.isFinite(length) ? length : -1,
        contentType: res.headers.get("content-type"),
        etag: res.headers.get("etag"),
        modifiedMs: modified(res.headers),
      };
    },
    async delete(key) {
      const res = await send(signRequest(s, "DELETE", full(key)));
      if (!res.ok && res.status !== 404) throw await fail(`DELETE ${key}`, res);
      await res.body?.cancel().catch(() => undefined);
    },
    async list(prefix) {
      const out: { key: string; modifiedMs: number | null }[] = [];
      let token: string | undefined;
      do {
        const query: Record<string, string> = { "list-type": "2", prefix: full(prefix) };
        if (token) query["continuation-token"] = token;
        const res = await send(signRequest(s, "GET", null, { query }));
        if (!res.ok) throw await fail(`LIST ${prefix}`, res);
        const xml = await res.text();
        for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const k = m[1].match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
          const at = m[1].match(/<LastModified>([\s\S]*?)<\/LastModified>/)?.[1];
          const ms = at ? Date.parse(at) : NaN;
          if (k)
            out.push({
              key: unxml(k).slice(s.prefix.length),
              modifiedMs: Number.isFinite(ms) ? ms : null,
            });
        }
        const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
        const next = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];
        token = truncated && next ? unxml(next) : undefined;
      } while (token);
      return out;
    },
  };
}

const store = globalThis as unknown as { __lokiMediaBucket?: MediaBucket | null };

/** This deployment's bucket, or null when it has none. One per process. */
export function mediaBucket(): MediaBucket | null {
  if (store.__lokiMediaBucket !== undefined) return store.__lokiMediaBucket;
  const s = mediaSettings();
  store.__lokiMediaBucket = s ? s3MediaBucket(s) : null;
  return store.__lokiMediaBucket;
}

/**
 * A name nobody can derive from what they know: a keyed hash, so a key built
 * from a guessable thing (a slug, a page address) is not itself guessable.
 */
export function opaqueName(name: string): string {
  const secret = process.env.AUTH_SECRET?.trim() || "loki-media";
  return createHmac("sha256", secret).update(name).digest("hex").slice(0, 40);
}

/** Delete keys and whole prefixes, best effort: a failure is logged, never thrown. */
export async function forgetMedia(
  what: { keys?: readonly (string | null | undefined)[]; prefixes?: readonly string[] },
  bucket: MediaBucket | null = mediaBucket(),
): Promise<void> {
  if (!bucket) return;
  const keys = new Set((what.keys ?? []).filter((k): k is string => Boolean(k)));
  for (const prefix of what.prefixes ?? []) {
    const listed = await bucket.list(prefix).catch((e) => {
      console.warn("[media] cannot list", prefix, plainError(e));
      return [];
    });
    for (const o of listed) keys.add(o.key);
  }
  for (const key of keys) {
    await bucket
      .delete(key)
      .catch((e) => console.warn("[media] cannot delete", key, plainError(e)));
  }
}
