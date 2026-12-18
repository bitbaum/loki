# ADR-0001: The sites platform — a site is a row, one engine serves them all

Date: 2026-11-20
Status: Accepted (2026-11-20); being built — see "Progress" at the end
Builds on: orangecat ADR-0003 (Site Factory; a site must be deliverable with
zero OrangeCat dependency), orangecat ADR-0016 D1 (building sites and apps is
Loki's fact), `docs/architecture/prospect-previews.md`
Supersedes, for data sites only: the "one repository per site" rationale in
`docs/infrastructure/custom-domains.md`

## The model (agreed 2026-11-20)

- A customer **site** is data: no repository, no process of its own. One
  shared engine serves every site.
- A customer **app** gets its own repository, and runs on the shared
  Falkenstein box like every app today.
- An **own server** only for legal or trust reasons.

The customer path is: free preview → published site → site plus blocks →
exported to an own app → own server or own team. **At every stage they can
leave with everything.** This ADR is the plan for the first three stages and
for the exit from the third, which is the one hard step.

## What exists today (measured 2026-11-20)

**A new site is a repository, a port, a process and a deploy.**
`scripts/hetzner/new-site.sh` (called by `src/lib/hosted-runner/new-site.ts`
through `provision.ts → requestNewSite`) runs `gh repo create`, sets a deploy
secret with `gh secret set`, adds an `apps.conf` row (which allocates a port),
generates a systemd unit and a Caddy vhost, and deploys through a GitHub
Actions `deploy.yml`. Its own docstring: "takes minutes". Retiring one is
`retire-site.sh`, which exists because deleting a project used to leave the
process serving on the wildcard with a valid certificate.

**That path is currently broken at its last step.** GitHub Actions has been off
for the bitbaum org since 2026-11-15. Deploys run through Gitea `forge-ops` on
the Nuremberg box, and `new-site.sh` still depends on `gh secret set` and an
Actions `deploy.yml`. A plan that needs one CI run per site is a plan that
needs this fixed per site, forever.

**The box pays for every site as an app.** `apps.conf` has 28 rows; the box
runs 21 `next-server` processes (8 cores, 15 GB RAM, 5 GB available, disk
**89%**). Ten rows are site-like (`kind` demo / client-site, or a product
that is a brochure): camille-boulangerie, substrata, skif, farmhouse, keller,
farmaciadelparco, zurich-sublet-compliance-concierge-service,
xhiva-art-refresh-…, center-com (archived), sbb-fundbuero. Each holds a
release tree (camille 89 MB, keller 97 MB, substrata 336 MB) and, when awake, a
Node process (substrata: 471–513 MB across two readings). Sleep-when-idle (`*-wake.socket`) saves the
RAM but not the disk, the build or the deploy; `keller-wake.service` was in
`failed` state when measured.

**The renderer is already shared.** `@bitbaum/sitekit` 0.7.0 (in
`bitbaum/kits`, `packages/sitekit`) models a site as `SiteSpec = { chrome,
pages[], provenance? }`, each page a list of sections from a closed union of
11 kinds (hero, prose, stats, meter, cards, definitions, feature, contact, faq,
index, table), validated by Zod with path-addressed errors. Its renderers emit
semantic classes over `--sk-*` custom properties (`--sk-bg`, `--sk-fg`,
`--sk-line`, `--sk-radius`, `--sk-display`, …). It has **no theme object, no
locale and no schema version** in the spec. Adopters (fleet
`registers/packages.json`): aoz-begleitung, biaslens, camille-boulangerie,
fleet, loki, skif, substrata.

**Camille is already a site-as-data in a repository costume.** Its whole site
is one `site-content.ts` config file in the camille-boulangerie repository plus one catch-all route
(`src/app/[[...path]]/page.tsx`: masthead, page header, `SiteSections`,
footer), a 70-line `globals.css` of its own token values, a `DemoBanner`,
`noindex`, and the Loki widget. Everything specific to the bakery is data or
token values. That is the proof that the engine can serve it.

**Loki already serves sites from one process, by host.** Prospect previews
(`docs/architecture/prospect-previews.md`) are folders on the box served at
`/p/<slug>/` by Loki itself, and `attach-preview-host.sh` + `lib.sh
preview_vhost` make `<label>.orangecat.ch` serve one with a Caddy rewrite. Two
exist on the box (`preview-centersom`, `preview-francesco`). They are
free-form HTML, not sitekit data.

**Caddy already does on-demand TLS backed by a table.** The global options
block has `on_demand_tls { ask http://127.0.0.1:4012/api/tenant-domains/check }`,
and `apps.d/hirnli-tenants.caddy` serves `*.hirnli.orangecat.ch` that way: "so
taking on a customer is an INSERT — no Caddyfile edit, no reload, no deploy".
That is exactly this design, built once, for one app. **There is one global
`ask` URL**, so the sites engine and hirnli must share it.

**Reserved names are a static list.** `src/lib/site-slug.ts`
`RESERVED_SITE_SLUGS` holds 37 labels (www, api, loki, orangecat, solon, …) but
not heidi, causius, diplodoctor, kivvi, git or bitbaum: today a taken name is
refused because its `apps.conf` row exists, not because the list knows it. A
row-insert path has no `apps.conf` row to collide with, so the list must be
derived, not typed.

## Decision

### D1. The engine: one program, `sites`, in its own repository

One small Next.js app (same stack as every site today, `STACK.md`) that:

1. reads the request's `Host`,
2. resolves it to a site (D3) or answers 404,
3. loads the site's **published version** (or preview version, D2),
4. renders it with `@bitbaum/sitekit`'s page shell (D4) and that version's
   theme,
5. caches the rendered HTML per `(version id, path)`; a version never changes,
   so the cache never needs invalidating, only evicting.

**Where it lives: its own repository, `bitbaum/sites`, created only on George's
yes.** Reasons, from the measurements above:

- **Blast radius.** Loki is one of the most-changed processes on the box
  (651 MB resident when measured); its deploy was not yet automated when this
  was decided (it is since 17 Dec 2026: GitHub builds and ships it, the forge
  is the standby, bitbaum/loki#1847); its `verify` is too heavy for the
  Nuremberg runner. Putting every customer's site in that process means
  every Loki deploy and every Loki crash is a customer outage.
- **It fits the light tier.** A Next app with a renderer and three queries
  verifies like camille does (fits comfortably on Nuremberg, measured
  2026-11-20), so it deploys through the existing forge-ops reconciler without
  the laptop.
- **It is the template for export (D7).** An engine that is itself a minimal
  sitekit app is one step from the exported repository.

**If George says no to the repository**, the fallback is a separate app inside
this repo (`sites/` as a pnpm workspace package with its own build, unit and
port). It keeps the blast-radius argument and loses the light tier. Not inside
Loki's own process under any answer.

It gets one `apps.conf` row (`sites|<next free port>|-|…|bitbaum|infra|…`,
domains `-` because Caddy routes to it by wildcard, D3). One process, ~150 MB,
replacing up to ten.

### D2. Site data: three tables in Loki's database, versions append-only

ADR-0016 D1 gives "building sites and apps" to Loki, so the data is Loki's,
in Loki's Postgres (`loki` database, Drizzle migrations in `drizzle/`). Loki is
the only writer; the engine connects with a **SELECT-only role** on these
three tables and nothing else. A Loki outage then stops editing, not serving.

```
sites
  id                uuid pk
  slug              text unique        -- the <slug>.orangecat.ch label; site-slug.ts grammar
  project_id        uuid → user_projects  -- who owns it, its timeline, its widget key
  state             preview | published | offline | deleted
  published_version uuid → site_versions, null until first publish
  preview_version   uuid → site_versions  -- the draft being worked on
  noindex           bool default true     -- previews and demos stay out of search
  created_at, updated_at

site_versions        -- APPEND-ONLY. Never updated, never deleted while referenced.
  id                uuid pk
  site_id           uuid → sites
  n                 int                -- 1, 2, 3 … per site
  spec              jsonb              -- sitekit SiteSpec, validated before insert
  theme             jsonb              -- sitekit SiteTheme (D4), validated before insert
  sitekit_version   text               -- the schema it was validated against, e.g. "0.8.0"
  note              text               -- "what changed", shown in the history
  created_by        uuid → users | null  -- null = an agent run, which is recorded in run_id
  run_id            uuid | null
  created_at

site_domains
  host              text pk            -- "camille.ch", "www.camille.ch"
  site_id           uuid → sites
  verified_at       timestamptz | null -- DNS pointed here when last checked
```

- **Preview** = render `preview_version`. **Publish** = `published_version :=
  preview_version`. **Undo** = point `published_version` at an earlier `n`. All
  three are one `UPDATE` of one pointer; nothing is rebuilt.
- **One row per site, one row per version.** A site's whole history is
  `SELECT … WHERE site_id = $1 ORDER BY n`, which is also the export's git
  history (D7).
- Images live outside the row: content-addressed files under
  `/opt/sites/assets/<site id>/<sha256>.<ext>`, served by Caddy at
  `/_assets/` with an immutable cache header. The spec stores the path. The
  disk is at 89%, so the move of site images to Cloudflare R2 (free tier,
  where Loki media already goes) is planned with the gallery block (D9), not
  before; one site's images today are the same bytes its repo already holds.
- Backups: these are rows in the `loki` database, already covered by
  pg-backup + restic → B2. No new backup job.

### D3. Addresses: a wildcard to the engine, a derived reserved list, one `ask`

**Free addresses.** DNS already sends `*.orangecat.ch` to 167.233.22.31. Add
one Caddy block, `apps.d/zz-sites.caddy`:

```
*.orangecat.ch {
  import access_log
  tls { on_demand }
  encode zstd gzip
  handle_path /_assets/* { root * /opt/sites/assets; file_server }
  reverse_proxy 127.0.0.1:<sites port> { lb_try_duration 20s; lb_try_interval 250ms }
}
```

Caddy matches the most specific host first, so every explicit block
(`heidi.orangecat.ch`, `loki.orangecat.ch`, all of `apps.d/`) keeps winning,
and `*.orangecat.ch` matches one label only, so `*.hirnli.orangecat.ch` is
untouched. **Only names with no block of their own reach the engine.**

**Reserved names are derived, not typed.** `resolveHost()` (Loki,
`src/lib/sites/`) refuses a slug if it is in the union of:

1. `RESERVED_SITE_SLUGS` (infrastructure and impersonation labels, as today);
2. every label in the `domains` column of `apps.conf` (heidi, solon, causius,
   diplodoctor, vita, aoz, …);
3. the handcrafted hosts outside `apps.conf` (bridge, loki, the retired product's redirect,
   orangecat, www, evig, revampit — the 4001–4004 services);
4. names with their own DNS record elsewhere (`git` → Nuremberg).

A test reads `apps.conf` and asserts every host in it resolves `reserved`, so
adding an app reserves its name in the same commit. A site can never take a
name an app holds; an app that later wants a name a site holds is a
conversation, and the test makes it fail loudly instead of silently.

**One `ask` endpoint for the box.** Caddy has a single global `ask` URL, today
pointing at hirnli. It moves to the engine, `GET /_ask?domain=<host>`, which
answers 200 when:

- `<slug>.orangecat.ch` and that site's state is `preview` or `published`; or
- the host is in `site_domains` with `verified_at` set; or
- hirnli's existing `/api/tenant-domains/check` says yes (forwarded on
  loopback with a 1-second timeout).

Anything else is refused, which is the property that matters: without it,
anyone pointing a domain at our IP gets certificates issued in our name. If
the engine is down, no *new* certificate is issued for anyone, hirnli
included; existing ones keep serving. That is accepted and stated.

**Let's Encrypt limits new certificates to 50 per registered domain per
week**, and every `<slug>.orangecat.ch` is one. So a **data-site preview
never gets a subdomain**: it is served at `sites.orangecat.ch/<site id>` (path
routing, one certificate; the id, not the slug, so an unpublished site of a
real business cannot be found by guessing its name), and only publishing
claims `<slug>.orangecat.ch`.
This differs from folder previews, which `attach-preview-host.sh` gives a
subdomain each; that stays as it is for the few that exist. If
publishes approach ~30 a week, switch the wildcard block to one DNS-01
wildcard certificate (needs a Caddy build with the Infomaniak DNS module and
an Infomaniak API token; no cost). Not before.

**Customer domains.** One DNS record: an `A` record for the apex to
167.233.22.31 (and/or `www` CNAME to `sites.orangecat.ch`). Loki checks DNS
before writing `site_domains` (the same rule as `attach-domain.sh`: a host that
does not resolve here is refused, with the record to set), and the free
address then answers 308 to the own domain, as for apps today. Customer
domains reach the engine through a catch-all `https://` block with `tls {
on_demand }`, behind the same `ask`. No Caddyfile edit, no reload, no deploy
per domain.

### D4. Per-site design: a closed theme, not a stylesheet

Sites must not look alike, and the engine cannot run a `globals.css` per site.
So sitekit gains `siteThemeSchema` (additive, 0.8.0), a closed object that maps
one-to-one onto the `--sk-*` properties the renderers already read:

```
palette   page, raised, ink, muted, line, accent, accentInk   (hex)
type      display, body   — from a closed list of self-hosted faces
          displayWeight, displayTracking
shape     radius (none | soft | round), density (airy | normal | compact)
```

- The engine emits it as one `<style>:root{--sk-…}</style>` per page; no
  per-site build.
- **Validation refuses** an ink/page or accentInk/accent pair below WCAG AA
  4.5:1, computed from the hex values (no regex over rendered colour
  strings — see the `lab()` contrast trap in memory).
- **Faces are self-hosted** by the engine from a closed list (starting with
  the faces `@bitbaum/design-tokens` already ships, which Camille uses). No
  request to a font CDN: a site does not leak its visitors to a third party.
- **No bitbaum brand values as defaults.** A customer's site never inherits
  OrangeCat's or Loki's look (fleet `SHARED.md`: "a client's site stays on its
  own tokens"). The generator proposes a theme from the customer's logo or old
  site; a short list of named starting themes exists for "I have nothing".
- sitekit also gains the **page shell** Camille hand-writes today (masthead,
  page header when the first section is not a hero, sections, footer), as one
  exported `SiteDocument` component. The engine and every exported repository
  (D7) render that one component, which is what makes "renders identically"
  true by construction instead of by care.

Site-level settings that are not design (`lang`, `noindex`, demo banner text,
widget key) are columns or a small `settings` object on the version, not part
of the theme.

### D5. Loki's new-site flow: insert a row

`requestNewSite` (`provision.ts`) keeps one door and gains a branch on `kind`:

| kind | Today | After |
|---|---|---|
| `client-site`, `demo` | enqueue `hosted_new_site` → `new-site.sh`: repo, row, port, unit, vhost, deploy (minutes; needs Actions) | **insert `sites` + first `site_versions` row in one transaction; return the preview URL** (under a second; no repo, no CI, no queue) |
| `client-app`, `product`, `infra` | as today | unchanged — an app is still a repository |

- Validation stays where it is: `validateNewSiteRequest` (slug grammar,
  reserved, title) plus `siteSpecSchema` / `siteThemeSchema` for the content.
  A generator that emits an invalid spec gets sitekit's path-addressed errors
  back and retries; nothing invalid is stored.
- The first version comes from the generator (ADR-0003 `siteFromUrl`, or the
  preview brief), or from a named starting theme plus a one-page skeleton.
- **Editing** is a new version: an agent run or the owner's widget note
  produces a spec diff, Loki validates and inserts version `n+1` as the
  preview, and the owner presses Publish. The widget flow on previews today
  (notes start a build) stays; its output becomes a version instead of a
  commit.
- **Retiring a data site needs no script.** `retire-site.ts` modes map onto
  `sites.state`: `offline` → `offline` (engine 404s, `ask` refuses), `private`
  → `preview` behind the access code, `restore` → `published`, `delete` →
  `deleted`, rows kept 30 days, then the assets folder is removed. The
  existing script stays the path for repository-backed sites.
- The `hosted_new_site` command and `LOKI_SITE_FACTORY` remain for apps.

**Folder previews** (`/p/<slug>/`, free HTML) are not migrated by this ADR.
They exist because an agent can build what the closed union cannot express
yet. Once the engine serves, the preview brief tries a data site first and
falls back to a folder preview only when the spec cannot express the request;
the fallback rate is the measurement that tells us which block to build next.

### D6. Migration of existing site repositories

Order, smallest risk first. **Corrected 2026-11-20 after reading each
repository** (the first version of this list put substrata and skif second
and third; both turned out to be apps):

1. **camille-boulangerie** — fictional demo, sitekit 0.7, pure data + tokens.
   Imported and compared: identical to the live site (bitbaum/sites#1).
2. **The content-only prospects**, each once George decides convert or
   retire: farmhouse (1 page, the starter), zurich-sublet-compliance-
   concierge-service (4 pages), farmaciadelparco (3 pages and one API route,
   to be checked: likely the enquiry form, which the `form` block now
   covers), xhiva-art-refresh-… (13 pages; likely needs the gallery block).
   None is sitekit data yet, so each is a re-expression of its content as a
   spec (an agent task with the importer's compare as the gate), not an
   import.
3. **center-com** (archived): retire, no migration.

**Apps, not sites — they stay repositories:** substrata (accounts, chat,
comments, crons, AI keys), skif (accounts, assessments, bookings, cases, ops),
keller (database + 5 API routes). They use sitekit for their chrome, which is
the right use of it, and they are exactly what the platform's "app" tier is
for.

**Not migrated now:** s-ink (real customer, seven locales, a works gallery,
an enquiry API — sitekit has no locale or gallery; adopting would regress a
working site, as `SHARED.md` already concluded), annushka and wild-spirit
(static generators; a port, not a migration), sbb-fundbuero and every
`client-app`.

**Per site, the same five steps:**

1. **Import.** A script turns the repo's `site-content.ts` (or equivalent)
   into a `SiteSpec` and its `globals.css` values into a `SiteTheme`, and
   inserts the site as `preview`. Provenance carries over.
2. **Compare.** Render every page from both — the live site over HTTPS, and
   the engine over loopback with `Host: <slug>.orangecat.ch` (no certificate
   needed) — at 390, 834 and 1440 px, with the same Playwright harness as
   `scripts/hetzner/page-check.mjs`. Regressions by `page-check-compare.mjs`
   rules (sideways scroll, errors, broken images, lost text) block; the
   screenshots are put side by side for a person to look at. For camille the
   bar is "a person cannot tell which is which".
3. **Publish** the version in the engine (it is not reachable yet: the old
   explicit vhost still wins).
4. **Switch.** `retire-site.sh <slug> --mode delete --repo keep` removes the
   unit, the vhost and the port. On Caddy's reload the explicit block is gone
   and the wildcard sends the name to the engine. The gap is one reload.
   Check the address answers, from the engine, at all three widths.
5. **Repository.** Kept until the export round-trip (D7) has been run against
   it; then archived. Camille's repository is the first export fixture: the
   export of the migrated camille must render like the repository it came
   from.

Add each migrated site to loki's `FLEET_SITES` so the fleet's
`render-sweep.mjs` / `ui-defect-audit.mjs` render it (camille is still absent
from that list today).

### D7. Export: a site becomes its own repository that renders identically

Designed now because it is the one step that cannot be bolted on: if the
engine ever renders something an export cannot, "they can leave with
everything" is false, and ADR-0003's "deliverable with zero OrangeCat
dependency" with it.

**What an export is:** a repository generated from the `sites` engine's own
template, containing:

- `site/versions/<n>.json` — every version (spec + theme + settings), and a
  git history with **one commit per published version**, authored at its
  `created_at`, so the history leaves with them;
- `site/current.json` — the published one;
- `package.json` pinning **the exact** `@bitbaum/sitekit` version the
  published version was validated against;
- the same `SiteDocument` shell, a catch-all route, the self-hosted faces the
  theme names, the assets folder;
- a real `verify` (lint, typecheck, and a test that parses `current.json`
  with the pinned schema), so the repo meets the bar we hold our own to;
- for any block with a server half (contact form, D9), the same route the
  engine runs, configured by environment variables they own (their SMTP), not
  by a call to us.

It builds with `output: 'export'` to plain static files when no block needs a
server, so it can be hosted anywhere, including places that run no Node.

**"Identical" is checked, not promised**: the export job builds the
repository, serves it on loopback, and runs the same three-width comparison as
D6 against the engine. Export fails if they differ.

**Where it goes:** a `.zip` download, or a push to a repository **they** own.
Exporting into a new `bitbaum/*` repository (the "own app on our server"
stage) is a new repository, so it needs George's yes, per the standing rule.

What does not leave: the Loki widget (it is our service; the template has the
slot, off), the access code, and nothing OrangeCat at all.

### D8. Shared blocks must not break every site at once

One engine means one renderer for every site, so a renderer bug is now
fleet-wide by default. Four rules:

1. **Additive schema only, inside a major.** A minor sitekit release may add a
   section kind or an optional field. Renaming or removing anything is a major,
   and a major ships with a migration that **writes new versions** (old
   versions are never mutated) plus a test that every stored version parses
   after migration.
2. **The engine pins one exact sitekit version** (no `^`), and every version
   row records the version it was validated against. Upgrading the engine's
   sitekit is a PR to the engine, never ambient.
3. **Render-compare before every engine deploy.** The new build starts on a
   second port beside the running one; a script renders every published site
   (home + each nav page, 390/834/1440) from both and applies the
   `page-check-compare.mjs` rules. Any regression blocks the swap; the old
   process keeps serving. Before startup, the new build also parses every
   published version and refuses to start if one fails.
4. **Staged rollout.** `sites` gets a `channel` (`canary` | `stable`). Our own
   sites (camille, substrata) are `canary`. The engine runs two units
   (`sites-canary`, `sites-stable`) reading the same tables; a new build goes
   to canary, then to stable after a day with no regressions in the fleet
   render sweep. Until there are customer sites, one unit is enough; the
   column exists from step 1 so nothing has to be migrated later.

### D9. Missing blocks, in order

Each is a new section kind in sitekit (rule D8.1: additive), a renderer, and —
where it needs one — a server half in the engine that the export template
carries too.

1. **Contact form.** Fields + a POST to the engine's `/_forms/<site id>`;
   mail through `mail-kit` to an address in the site's settings; rate limited
   with `limitkit`, keyed on the **last** `X-Forwarded-For` hop (the
   first-hop bug recurred in seven repos); honeypot, no captcha service. In an
   export, the same route with their own SMTP env.
2. **Booking.** First version: a slot request (a contact form with date/time
   fields and a calendar file in the mail), or a link out to a booking service
   the business already uses. A real scheduler is an app, not a block.
3. **Shop.** Renders products and pay links from the owner's OrangeCat
   account, offered only after the customer's yes (ADR-0003: no payment or
   crypto vocabulary in first contact). OrangeCat owns money (ADR-0016 D1); the
   engine never holds an order or a payment. In an export the links keep
   working because the account is theirs.
4. **Gallery.** Pure data (images, captions, optional categories). Cheapest of
   the six and the one that unblocks s-ink; brings the move of site images to
   R2.
5. **Map.** A static map image rendered from OpenStreetMap data plus a link
   to OSM, from the `contact` section's locations. No Google embed (it sets
   cookies for every visitor).
6. **Newsletter.** Needs a list, double opt-in and unsubscribe, which is a
   data-protection obligation, not a widget. First version links to a
   provider the business uses; our own list waits for a real request.

Locales (s-ink's need) are a schema change to `SiteSpec`, not a block; they
come after the contact form and before the shop if a multilingual customer is
waiting.

## Cost

**No new spending.** Everything runs on the existing Falkenstein box, and the
plan frees capacity: each migrated site returns a port, a unit, its release
tree and (when awake) its Node process. No second box is proposed. If one is
ever needed (the trigger would be the engine's render-compare and the box's
apps competing for RAM at deploy time), its monthly price must be read from
Hetzner's price list and put to George first; nothing here depends on it.

## Build order

Each step is one PR unless marked. Step 1 needs nothing from anyone.

1. **Loki: the tables and the address rule, no serving.** Drizzle migration
   adding `sites`, `site_versions`, `site_domains` (additive, no drop, so it
   cannot block a deploy). `src/lib/sites/resolve-host.ts`: pure
   `resolveHost(host) → site slug | reserved | not ours`, with the reserved
   set derived from `RESERVED_SITE_SLUGS` + `apps.conf` + the handcrafted
   hosts, and a test that every host in `apps.conf` resolves `reserved`.
   `src/db/queries/sites.ts`: insert a site + version 1 inside one
   transaction, validated by `siteSpecSchema`. Nothing is served and no
   existing flow changes.
2. **sitekit 0.8.0** (kits monorepo): `siteThemeSchema` with the AA check,
   theme → `--sk-*` CSS, and the `SiteDocument` shell. Camille adopts
   `SiteDocument` in its own repo first, which proves it reproduces the
   hand-written page.
3. **George: create `bitbaum/sites`?** (Or the in-repo fallback, D1.) The
   engine v0: host → version → `SiteDocument`, read-only DB role, `/_ask`,
   `/_assets`, an `apps.conf` row, deployed through forge-ops. Reachable only
   on loopback.
4. **Camille imported and compared** (D6 steps 1–2). Fix differences in
   sitekit or the engine until a person cannot tell them apart.
5. **The wildcard block and the shared `ask`** (D3), then **camille
   switched** (D6 steps 3–4). First site served from a row.
6. **Loki's new-site flow inserts a row** for `client-site` / `demo` (D5),
   with preview at `sites.orangecat.ch/<site id>`, Publish, Undo and the version
   history on the project page.
7. **Own domains for data sites** (`site_domains`, DNS check, 308 from the
   free address).
8. **Export v1** (D7), with camille's original repository as the round-trip
   fixture; then camille's repository is archived.
9. **Engine release safety** (D8.3–4): render-compare on a second port before
   every swap; the canary unit once a customer site exists.
10. **Migrate the content-only prospects** George chooses to keep
    (substrata, skif and keller are apps and stay repositories).
11. **Blocks** in D9 order, one PR each, each with its export half.

## Alternatives considered

- **Engine inside Loki's process**, the way folder previews are served
  today. Rejected: every Loki deploy and crash becomes a customer outage. (Loki's
  deploy was not yet automated then; it ships from GitHub since #1847, which
  makes deploys more frequent, not the outage smaller.)
- **Keep one repository per site, fix `new-site.sh` for Gitea.** Rejected: it
  keeps a process, a port, a build and a deploy per brochure, on a box at 89%
  disk, and it keeps the factory dependent on a CI run per site — the thing
  that just broke.
- **Static files per site, generated on publish, served by Caddy.** Attractive
  (nothing to crash), but every block with a server half (D9) needs a process
  anyway, and a publish would need a build step again. The engine's
  per-version HTML cache gets the same speed. Revisit if the engine's memory
  ever matters.
- **Serve sites from OrangeCat again.** OrangeCat removed that on 2026-08-27
  (`20260827130000_drop_hosted_sites_policy.sql`: "OrangeCat is not the
  host"), for the reason ADR-0003 gives: a site must leave with zero
  OrangeCat dependency. The engine is Loki's and OrangeCat-free, and the
  export (D7) is what keeps "leave with everything" checkable.
- **Site data in its own database owned by the engine.** Rejected: ADR-0016
  D1 makes sites Loki's fact; a second owner is a second source of truth. The
  engine reads, it does not own.
- **A wildcard certificate from day one.** Not rejected, deferred: it needs a
  custom Caddy build and a DNS API token on the box, and on-demand
  certificates with path-routed previews stay far below the weekly limit.
- **Let a site carry its own CSS.** Rejected: it breaks the AA check, makes
  export fidelity unverifiable, and a broken stylesheet passes every check
  (CSS is invisible to lint and typecheck). The closed theme is the
  constraint that keeps a hundredth site as good as the first.

## Decisions taken since (2026-11-20)

1. **`bitbaum/sites` exists** (George, 2026-11-20). Created through the org
   API, public, MIT, mirrored to Gitea; it deploys through the forge-ops
   reconciler from its `deploy.yml` once its `apps.conf` row is on main.
2. **Settings** (`lang`, an optional one-line `banner`) are their own sitekit
   schema (`siteSettingsSchema`) and a `settings` column on `site_versions`,
   so the engine and an export read them the same way.
3. **Engine-internal routes live under `/_sites/`** (`ask`, `fonts`): a page
   path cannot start with `_`, so no site page can collide with them.
4. **The theme refuses text below AA**, and the importer moves an imported
   token to the nearest passing shade rather than failing. Measured on
   camille: `fg-muted` 3.15→4.53:1, the button label 3.94→4.54:1 — the only
   two colours that changed.

5. **Interim: Loki serves data sites itself until the engine is deployed**
   (2026-12-17, agent decision, **needs George's confirmation**). D1 keeps the
   engine out of Loki's process; it is not deployed (`sites.orangecat.ch`
   fails TLS and `LOKI_DATA_SITES` is off), so a site Loki writes would have
   had nowhere to be seen. Until it is, Loki renders a published site at
   `/s/<slug>` and the current preview at `/site-preview/<id>` with the same
   sitekit `SiteDocument`, script-free, under `Content-Security-Policy:
   sandbox` with `default-src 'none'` (`src/lib/sites/render/`). The engine's
   stylesheet is compiled into Loki from sitekit's sources
   (`scripts/sites/build-site-css.mjs --check` guards drift). Setting
   `LOKI_SITES_ENGINE_LIVE=1` turns both into 308s to the engine, and the
   published address becomes the engine's, so nothing has to be migrated.
   Cost of the interim: a site's traffic is Loki's traffic, and a sitekit
   release reaches sites only when Loki redeploys.
6. **A first site is written by Loki directly, not through a builder or the
   studio queue** (2026-12-17). The person's words go to a model as data;
   the model answers JSON; the readers in `src/lib/sites/generate.ts` keep
   only sitekit's section kinds and links to the site's own pages, mail or
   phone; a second model pass lists what nothing in their words supports, and
   that text is removed, not reworded. No shell, no agent, no repository.
   One free site per account, 12 changes, 150 builds a day across Loki
   (`src/config/first-site.ts`). Graduation (D7) pushes the export to the
   person's own GitHub, one commit per version, optionally with database
   pieces (`src/lib/sites/graduate.ts`).

Still open for George: per generated prospect (farmhouse, keller,
farmaciadelparco, zurich-sublet-…, xhiva) — convert or retire? (Step 10.)

## Progress

| Step | Where | State |
|---|---|---|
| 1 tables + address rule | bitbaum/loki#1757 | open, checks green locally (DB test 7/7 → 14/14 with later steps) |
| 2 theme, settings, `SiteDocument` | bitbaum/kits#2 | open; **release 0.8.0 to npm needs George's npm login** (`scripts/release.sh sitekit minor` after merge) |
| 3 engine | bitbaum/sites (`main` + bitbaum/sites#1), bitbaum/loki#1758 (`apps.conf` row, Caddy file) | built and run locally against Loki's schema; box: `sites_reader` role, its `pg_hba` line and `/opt/sites/shared/.env` in place |
| 4 camille imported + compared | bitbaum/sites#1 | live camille vs the engine: **no differences**, 3 pages × 390/834/1440 |
| 5 wildcard + shared ask, switch camille | bitbaum/loki#1758 (`install-sites-caddy.sh`) | validated against the box's full Caddy config; waits for the engine deploy |
| 6 new site = a row; publish / undo / retire | bitbaum/loki#1759 | open (API; project-page buttons next) |
| 7 own domains | bitbaum/loki#1760, bitbaum/sites#1 (308) | open; 308 checked locally |
| 8 export | bitbaum/sites#1 | camille export builds static and matches the engine: **no differences** |
| 9 release safety | bitbaum/sites#1 (`compare-renders.mjs`) | the check exists; wiring it into the deploy swap is next |
| 10 migrate the content-only prospects | — | substrata, skif, keller are apps and stay repos (read 2026-11-20); prospects wait for George's convert-or-retire |
| 11 blocks | bitbaum/kits#2 (sections), bitbaum/sites#2 (engine + export) | **contact form**, **booking request** (form with date/time/people), **gallery**, **map** (OpenStreetMap, loads only when opened), **shop v1** (card actions to where it is sold) built and checked locally at 390 px, no third-party request on load. **Newsletter v1** is a link to the provider the business uses (a card or hero action); an own list waits for a real request, as D9 says. |
| 12 first site, written while you watch | bitbaum/loki#1842 | `/sites/new` → build page with steps and versions → publish at `/s/<slug>` → changes by saying so → graduate to the person's GitHub. Walked as Mara on desktop 2026-12-17; tests `scripts/test/first-site.ts`. Live once #1842 merges and deploys. |
