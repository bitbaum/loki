# Pictures: the private R2 bucket

The owner's rule (2026-11-26): pictures live in Cloudflare R2, not in Postgres
and not on the box's disk, and the database gets cleaned up.

## What goes where

| Picture | Before | With a bucket |
| --- | --- | --- |
| A picture put into a Loki chat | `conversation_images.data` (bytea) | `chat/<user>/<conversation>/<image>.<ext>`, key in `conversation_images.object_key` |
| A report's screenshots | `site_feedback.screenshots` (base64 data URLs in jsonb) | `feedback/<owner>/<random>.<ext>`, keys in `site_feedback.screenshot_keys` |
| Screenshots a command carried to an agent | `pending_commands.payload.attachments[].dataBase64` | while the command waits: unchanged; once it has run: `commands/<user>/<command>/<attachment>.<ext>`, the key in the attachment's `objectKey` |
| A bot browser's shots | a folder under the temp directory | `cache/bot-shots/`, deleted after seven days |
| A private project's tile picture | a folder under the temp directory | `cache/private-shots/`, deleted after twelve hours |
| A preview's before/after pictures | the preview's `.loki/pictures/` <!-- docs-truth: keep — a path inside a preview's own folder, not in this repository --> | `previews/<slug>/` |

`~/.loki/attachments` stays on disk: it is where the runner writes a
screenshot for the agent to open, on the machine the agent runs on.

Every key above is relative to `loki/` in `MEDIA_PRIVATE_S3_BUCKET`. Code:
`src/lib/media/r2.ts` (the client, signed by hand, no SDK),
`src/lib/media/objects.ts` (keys, verified writes),
`src/lib/media/private-cache.ts` (the picture caches),
`src/lib/feedback/screenshots.ts`, `src/lib/media/command-images.ts`.

## Private, always

None of these pictures is ever given a bucket address. Each is read by the app
and served through the route that served it before, with the same gate (a
session, an unguessable name, or the preview's access code):
`/api/conversations/<id>/images/<imageId>`, `/api/feedback/<id>/screenshot`
and `/api/feedback/<id>/screenshot/<n>`, `/api/orangecat/shot/<token>`,
`/api/fleet/private/shot/<slug>`, and the preview's own pages behind its
access code.

The photos bucket that Solon and Heidi use (`fleet-media`) will have a public
domain, so a private picture never goes into it. The private store is
`MEDIA_PRIVATE_S3_BUCKET`, a bucket with no public access, and it is
required: unset, or the same name as `PHOTOS_S3_BUCKET`, means there is no
private store and pictures stay in Postgres. Every key also has a part nobody
else can know (a random id, the owner's own row id, or a keyed hash,
`opaqueName`, keyed with `AUTH_SECRET`, where the name would otherwise be a
slug or a page address), as a second line of defence.

## Settings

The four `PHOTOS_S3_*` names (the R2 account, all or none) and
`MEDIA_PRIVATE_S3_BUCKET` (`.env.example`, "Pictures"). Loki reads them from
its environment: `/opt/fleet/env`, which every app's launch script sources,
or the app's own `.env`. The boot check (`src/lib/env.ts`, counted on
`/api/health`) warns in one line when three of the four are set, or when the
account is set but `MEDIA_PRIVATE_S3_BUCKET` is unset or names the photos
bucket. In each of those cases every picture stays in Postgres.

Without the private store, everything works exactly as before: new pictures
go to Postgres and the folders, and nothing is moved.

## What happens on deploy, once `MEDIA_PRIVATE_S3_BUCKET` is set

1. The deploy applies `drizzle/0140_pictures_in_the_bucket.sql`: one nullable
   column on each table, and `conversation_images.data` may now be null.
   Nothing is dropped.
2. From the first request, a new chat picture or report screenshot is written
   to the bucket, and the row keeps the key. If the bucket does not take it,
   the row keeps the bytes as before, so nothing a person sent is lost to an
   outage; the drain moves it later.
3. A minute after the server starts, the drain (`src/lib/media/drain.ts`)
   moves what Postgres still holds: ten rows a batch, about 2 MB/s, one
   batch at a time across every instance (a transaction-scoped Postgres
   advisory lock on its own connection). For each row it writes the object,
   reads it back with a HEAD (length, content type, and the MD5 when the ETag
   is one), and only then sets the key and nulls the bytes in one statement.
   A failure backs off from 30 seconds, doubling, to 30 minutes. A screenshot
   that is not a clean data URL is left where it is. When nothing is left it
   looks again every hour.
4. Progress is on `/api/health` under `media`: whether there is a bucket, the
   drain's state, and per table how many rows moved, failed, were skipped and
   are left. `IMAGE_DRAIN=0` in the environment stops it before its next batch.

Retry on a failed command (Control) puts a moved screenshot's bytes back into
the command it sends again, because a runner (Loki Desktop
included, at any installed version) reads only `dataBase64` and holds no
bucket credentials. That is why a command that has not run keeps its bytes.

## The manual step: giving the space back

The drain empties the columns; it does not shrink the tables, and it does not
drop the columns. `scripts/hetzner/apply-schema.sh` refuses a migration with
`DROP COLUMN` on purpose, so this is done by hand, once `/api/health` shows
`left: 0` for `chat-images` and `feedback-screenshots`:

1. Confirm on the box that no row holds bytes:
   `SELECT count(*) FROM conversation_images WHERE data IS NOT NULL;` and
   `SELECT count(*) FROM site_feedback WHERE screenshots IS NOT NULL;`
   both answer 0.
2. Give the space back: `VACUUM FULL conversation_images, site_feedback, pending_commands;`
   (it locks each table while it rewrites it, so run it at a quiet hour).
3. Merge a change that removes `data` and `screenshots` from
   `src/db/schema/conversation-images.ts` and `src/db/schema/site-feedback.ts`
   and from every reader, with its generated migration. Apply that migration
   by hand and record its tag ([migration-strategy.md](migration-strategy.md), "Guarding destructive
   statements"), so the deploy skips it. The order matters: dropping a column the running
   code still selects breaks it, and the deploy's drift gate rolls back a
   schema that is missing a column the code declares.

## What is not deleted from the bucket on its own

Deleting a chat deletes its pictures (by prefix), and deleting an account
deletes everything under its three prefixes. A report deleted with its
project (a cascade from `entities`) and a preview folder that is removed leave
their objects in the bucket; they are private and keyed, and an R2 lifecycle
rule on `previews/` is the way to bound them if that ever matters.
