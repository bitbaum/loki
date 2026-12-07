/**
 * The waitlist while sign-ups are closed (lib/waitlist.ts,
 * db/queries/waitlist.ts, app/api/waitlist/*, crons/purge-waitlist). Each
 * check is a promise the privacy text makes or a way the form could be abused:
 *
 * - honeypot: a filled trap is answered like a join and stores nothing;
 * - rate limit: DB-backed, refuses past the limit, and its key is a windowed
 *   HMAC that is not the address and is never stored with an entry;
 * - no IP stored: the entries table has no such column, and nothing written
 *   for a join carries the caller's address;
 * - double opt-in: the join only mails a link; the confirm endpoint records
 *   the time; the GET of a link never acts (pages post);
 * - unsubscribe: every mail carries the delete link, and it deletes;
 * - purge: unconfirmed after 30 days, all after 12 months, at once when the
 *   address has an account, rate rows after a day; the cron is on a timer;
 * - no account: nothing in a join touches users;
 * - no session: a signed-in demo user's join stores the same row as an
 *   anonymous one (no user or tenant), and shares the rate limit and honeypot;
 * - no enumeration: a new, a confirmed and a just-mailed address all get the
 *   same answer.
 *
 * Run: npx tsx scripts/test/waitlist.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDbState, installFakeDb, type FakeDbState } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.DATABASE_POOL_URL;
delete process.env.RESEND_API_KEY;
process.env.AUTH_SECRET = "waitlist-test-secret-waitlist-test-secret";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const IP = "203.0.113.77";
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

console.log("waitlist:");

async function main() {
  const wl = await import("@/lib/waitlist");
  const { db } = await import("@/db");
  let state: FakeDbState = fakeDbState();
  const fresh = (over: Partial<FakeDbState> = {}) => {
    state = fakeDbState(over);
    installFakeDb(db, state);
    return state;
  };
  fresh();

  // ── Pure rules ─────────────────────────────────────────────────────────
  await check("honeypot: only a non-blank trap counts", () => {
    assert.equal(wl.isHoneypotFilled({}), false);
    assert.equal(wl.isHoneypotFilled({ website: "   " }), false);
    assert.equal(wl.isHoneypotFilled({ website: "http://spam.example" }), true);
  });

  await check("input: email normalised, optional fields blank to null, junk refused", () => {
    const ok = wl.WaitlistJoinBody.parse({ email: "  Ana@Example.COM ", name: " ", useCase: "" });
    assert.deepEqual(
      { email: ok.email, name: ok.name, useCase: ok.useCase },
      { email: "ana@example.com", name: null, useCase: null },
    );
    assert.equal(wl.WaitlistJoinBody.safeParse({ email: "not-an-email" }).success, false);
    assert.equal(
      wl.WaitlistJoinBody.safeParse({ email: "a@b.ch", useCase: "x".repeat(1001) }).success,
      false,
    );
  });

  await check("the link secret is random and only its hash is kept", () => {
    const a = wl.newWaitlistToken();
    const b = wl.newWaitlistToken();
    assert.notEqual(a, b);
    assert.ok(a.length >= 40);
    assert.match(wl.hashWaitlistToken(a), /^[0-9a-f]{64}$/);
    assert.notEqual(wl.hashWaitlistToken(a), a);
  });

  await check("rate key: not the address, keyed by secret, different every window", () => {
    const w1 = wl.rateWindowStart(new Date("2026-12-06T10:20:00Z"));
    const w2 = wl.rateWindowStart(new Date("2026-12-06T11:20:00Z"));
    assert.equal(w1.toISOString(), "2026-12-06T10:00:00.000Z");
    const k1 = wl.rateKeyHash(IP, w1, "s1");
    assert.match(k1, /^[0-9a-f]{64}$/);
    assert.ok(!k1.includes(IP) && !k1.includes("203"));
    assert.notEqual(k1, wl.rateKeyHash(IP, w2, "s1"), "a new window, an unrelated key");
    assert.notEqual(k1, wl.rateKeyHash(IP, w1, "s2"), "keyed with the secret");
    assert.equal(k1, wl.rateKeyHash(IP, w1, "s1"));
  });

  await check(
    "purge rules: 30 days unconfirmed, 12 months after consent, at once on sign-up",
    () => {
      const now = new Date("2026-12-06T12:00:00Z");
      const day = 86_400_000;
      const at = (d: number) => new Date(now.getTime() - d * day);
      assert.equal(
        wl.purgeReason({ email: "a", requestedAt: at(29), confirmedAt: null }, now, false),
        null,
      );
      assert.equal(
        wl.purgeReason({ email: "a", requestedAt: at(31), confirmedAt: null }, now, false),
        "unconfirmed",
      );
      assert.equal(
        wl.purgeReason({ email: "a", requestedAt: at(400), confirmedAt: at(300) }, now, false),
        null,
      );
      assert.equal(
        wl.purgeReason({ email: "a", requestedAt: at(400), confirmedAt: at(370) }, now, false),
        "retention",
      );
      assert.equal(
        wl.purgeReason({ email: "a", requestedAt: at(1), confirmedAt: at(1) }, now, true),
        "signed-up",
      );
      const cut = wl.purgeCutoffs(now);
      assert.equal(cut.unconfirmedBefore.toISOString(), "2026-11-06T12:00:00.000Z");
      assert.equal(cut.retainedBefore.toISOString(), "2025-12-06T12:00:00.000Z");
      assert.equal(cut.rateRowsBefore.toISOString(), "2026-12-05T12:00:00.000Z");
    },
  );

  await check("resend throttle: one confirmation mail per address per 10 minutes", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    assert.equal(wl.mayResend(new Date(now.getTime() - 9 * 60_000), now), false);
    assert.equal(wl.mayResend(new Date(now.getTime() - 10 * 60_000), now), true);
  });

  await check("links: confirm and delete pages, the secret URL-encoded", () => {
    const links = wl.waitlistLinks("https://loki.example/", "a+b/c");
    assert.equal(links.confirm, "https://loki.example/waitlist/confirm?token=a%2Bb%2Fc");
    assert.equal(links.leave, "https://loki.example/waitlist/leave?token=a%2Bb%2Fc");
  });

  // ── No IP stored, by construction ─────────────────────────────────────
  await check("no IP stored: no address-like column on the entries table", async () => {
    const { waitlistEntries } = await import("@/db/schema");
    const columns = Object.keys(waitlistEntries).filter((k) => !k.startsWith("_"));
    for (const c of columns) assert.doesNotMatch(c, /ip|address|agent|forward/i, c);
    const sql = readFileSync("drizzle/0142_waitlist.sql", "utf8");
    assert.doesNotMatch(sql, /\bip\b|ip_address|user_agent/i);
  });

  // ── POST /api/waitlist ─────────────────────────────────────────────────
  const join = await import("@/app/api/waitlist/route");
  const joinReq = (body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) =>
    new Request("http://localhost/api/waitlist", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": IP,
        "x-real-ip": IP,
        ...extraHeaders,
      },
      body: JSON.stringify(body),
    });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const post = async (body: Record<string, unknown>, extraHeaders: Record<string, string> = {}) =>
    join.POST(joinReq(body, extraHeaders) as any);

  await check(
    "join: a new address is stored with no IP, mailed a link, and no account is made",
    async () => {
      fresh({ selectRows: [], insertRows: [{ hits: 1, id: "e1" }] });
      const res = await post({ email: "New@Example.com", name: "Ana", useCase: "Ship my site" });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).message, wl.WAITLIST_JOINED_MESSAGE);
      await settle();
      const entry = state.calls.find((c) => c.op === "insert" && c.table === "waitlist_entries");
      assert.ok(entry, "an entry was written");
      const values = entry!.values as Record<string, unknown>;
      assert.deepEqual(Object.keys(values).sort(), [
        "email",
        "name",
        "requestedAt",
        "tokenHash",
        "useCase",
      ]);
      assert.equal(values.email, "new@example.com");
      assert.equal(values.confirmedAt, undefined, "consent is the click, not the submit");
      const everything = JSON.stringify(state.calls);
      assert.ok(!everything.includes(IP), "the address appears in nothing written");
      assert.ok(
        !state.calls.some((c) => ["users", "auth_users", "accounts"].includes(c.table ?? "")),
        "no account touched",
      );
      const rate = state.calls.find((c) => c.op === "insert" && c.table === "waitlist_rate_limits");
      assert.match(String((rate!.values as { keyHash: string }).keyHash), /^[0-9a-f]{64}$/);
      // The mail went (mail is not configured here, so the send is logged as skipped).
      const mail = state.calls.find((c) => c.table === "debug_logs");
      assert.match(JSON.stringify(mail?.values), /Confirm your place on the Loki waitlist/);
    },
  );

  await check(
    "join: a demo session stores the same row as an anonymous join (no user or tenant)",
    async () => {
      const src = readFileSync("src/app/api/waitlist/route.ts", "utf8");
      assert.doesNotMatch(
        src,
        /get(Person)?Session|getApiUserId|getApiActor|getApiUser/,
        "the handler must not read the session",
      );
      const { waitlistEntries } = await import("@/db/schema");
      const columns = Object.keys(waitlistEntries).filter((k) => !k.startsWith("_"));
      for (const c of columns) assert.doesNotMatch(c, /user|tenant|session|account/i, c);

      const body = { email: "demo-join@example.com", name: "Dee", useCase: "Try Loki" };
      const keys = ["email", "name", "requestedAt", "tokenHash", "useCase"];
      const demoHeaders = {
        cookie: "authjs.session-token=demo-session-token; Path=/",
        authorization: "Bearer ck_demo_token",
      };

      fresh({ selectRows: [], insertRows: [{ hits: 1, id: "e-anon" }] });
      assert.equal((await post(body)).status, 200);
      await settle();
      const anonEntry = state.calls.find(
        (c) => c.op === "insert" && c.table === "waitlist_entries",
      );
      const anonValues = anonEntry!.values as Record<string, unknown>;
      assert.deepEqual(Object.keys(anonValues).sort(), keys);
      const anonRate = state.calls.find(
        (c) => c.op === "insert" && c.table === "waitlist_rate_limits",
      );
      const anonKey = (anonRate!.values as { keyHash: string }).keyHash;

      fresh({ selectRows: [], insertRows: [{ hits: 1, id: "e-demo" }] });
      const res = await post(body, demoHeaders);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).message, wl.WAITLIST_JOINED_MESSAGE);
      await settle();
      const demoEntry = state.calls.find(
        (c) => c.op === "insert" && c.table === "waitlist_entries",
      );
      const demoValues = demoEntry!.values as Record<string, unknown>;
      assert.deepEqual(Object.keys(demoValues).sort(), keys, "no user or tenant column");
      assert.equal(demoValues.email, anonValues.email);
      assert.equal(demoValues.name, anonValues.name);
      assert.equal(demoValues.useCase, anonValues.useCase);
      for (const k of Object.keys(demoValues)) {
        assert.doesNotMatch(k, /user|tenant|session|account/i, k);
      }
      const written = JSON.stringify(state.calls);
      assert.ok(!written.includes("demo-session-token") && !written.includes("ck_demo_token"));
      // Same IP-keyed rate limit as anonymous traffic, not a user- or tenant-key.
      const demoRate = state.calls.find(
        (c) => c.op === "insert" && c.table === "waitlist_rate_limits",
      );
      assert.equal((demoRate!.values as { keyHash: string }).keyHash, anonKey);
    },
  );

  await check("join: the same answer for a confirmed address, which gets no mail", async () => {
    fresh({
      selectRows: [{ id: "e1", requestedAt: new Date(0), confirmedAt: new Date() }],
      insertRows: [{ hits: 1 }],
    });
    const res = await post({ email: "known@example.com" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).message, wl.WAITLIST_JOINED_MESSAGE);
    await settle();
    assert.ok(!state.calls.some((c) => c.table === "waitlist_entries" && c.op !== "select"));
    assert.ok(!state.calls.some((c) => c.table === "debug_logs"), "no mail");
  });

  await check(
    "join: an unconfirmed address mailed moments ago gets the same answer and no second mail",
    async () => {
      fresh({
        selectRows: [{ id: "e1", requestedAt: new Date(Date.now() - 60_000), confirmedAt: null }],
        insertRows: [{ hits: 1 }],
      });
      const res = await post({ email: "pending@example.com" });
      assert.equal((await res.json()).message, wl.WAITLIST_JOINED_MESSAGE);
      await settle();
      assert.ok(!state.calls.some((c) => c.table === "debug_logs"));
    },
  );

  await check(
    "join: an unconfirmed address from earlier gets a fresh link (the old one stops working)",
    async () => {
      fresh({
        selectRows: [{ id: "e1", requestedAt: new Date(Date.now() - 3600_000), confirmedAt: null }],
        insertRows: [{ hits: 1 }],
      });
      await post({ email: "pending@example.com" });
      await settle();
      const update = state.calls.find((c) => c.op === "update" && c.table === "waitlist_entries");
      assert.match(String((update!.values as { tokenHash: string }).tokenHash), /^[0-9a-f]{64}$/);
      assert.ok(state.calls.some((c) => c.table === "debug_logs"));
    },
  );

  await check("honeypot: a filled trap is answered like a join and stores nothing", async () => {
    fresh({ selectRows: [], insertRows: [{ hits: 1 }] });
    const res = await post({ email: "bot@example.com", website: "http://spam.example" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).message, wl.WAITLIST_JOINED_MESSAGE);
    await settle();
    assert.ok(!state.calls.some((c) => c.table === "waitlist_entries"));
    assert.ok(!state.calls.some((c) => c.table === "debug_logs"), "no mail");
  });

  await check("rate limit: past the limit the form refuses, and nothing is stored", async () => {
    fresh({ selectRows: [], insertRows: [{ hits: wl.WAITLIST_RATE_LIMIT + 1 }] });
    const res = await post({ email: "flood@example.com" });
    assert.equal(res.status, 429);
    assert.ok(!state.calls.some((c) => c.table === "waitlist_entries"));
    fresh({ selectRows: [], insertRows: [{ hits: wl.WAITLIST_RATE_LIMIT }] });
    assert.equal((await post({ email: "last@example.com" })).status, 200);
    await settle();
  });

  await check("rate limit is shared through the database (an upsert that counts)", async () => {
    fresh({ insertRows: [{ hits: 3 }] });
    const { hitWaitlistRateLimit } = await import("@/db/queries/waitlist");
    assert.equal(await hitWaitlistRateLimit("k", new Date(0), 5), true);
    fresh({ insertRows: [{ hits: 6 }] });
    assert.equal(await hitWaitlistRateLimit("k", new Date(0), 5), false);
    assert.equal(state.calls[0].table, "waitlist_rate_limits");
  });

  await check("join: a bad address is refused with a reason, nothing stored", async () => {
    fresh({ insertRows: [{ hits: 1 }] });
    const res = await post({ email: "nope" });
    assert.equal(res.status, 400);
    assert.ok(!state.calls.some((c) => c.table === "waitlist_entries"));
  });

  // ── The mail ───────────────────────────────────────────────────────────
  await check(
    "the mail carries the confirm link and a working delete link, and escapes the name",
    async () => {
      const { waitlistConfirmTemplate } = await import("@/lib/email");
      const mail = waitlistConfirmTemplate({
        confirmUrl: "https://loki.example/waitlist/confirm?token=T",
        leaveUrl: "https://loki.example/waitlist/leave?token=T",
        name: "<b>Ana</b>",
      });
      assert.match(mail.html, /waitlist\/confirm\?token=T/);
      assert.match(mail.html, /waitlist\/leave\?token=T/);
      assert.match(mail.text, /waitlist\/leave\?token=T/);
      assert.ok(!mail.html.includes("<b>Ana</b>"));
    },
  );

  // ── Double opt-in and the delete link ─────────────────────────────────
  const confirm = await import("@/app/api/waitlist/confirm/route");
  const leave = await import("@/app/api/waitlist/leave/route");
  const tokenReq = (token: string) =>
    new Request("http://localhost/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  const token = wl.newWaitlistToken();

  await check(
    "double opt-in: the confirm endpoint records the time, by the link's hash",
    async () => {
      fresh({ updateRows: [{ id: "e1" }] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await confirm.POST(tokenReq(token) as any);
      assert.equal(res.status, 200);
      const update = state.calls.find((c) => c.op === "update");
      assert.equal(update?.table, "waitlist_entries");
      assert.ok("confirmedAt" in (update!.values as object));
      const seen = new WeakSet();
      const written = JSON.stringify(state.calls, (_k, v) => {
        if (typeof v === "object" && v !== null) {
          if (seen.has(v)) return undefined;
          seen.add(v);
        }
        return v;
      });
      assert.ok(!written.includes(token), "the raw secret is never written");
    },
  );

  await check("double opt-in: an unknown or deleted link confirms nothing", async () => {
    fresh({ updateRows: [] });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await confirm.POST(tokenReq(token) as any);
    assert.equal(res.status, 404);
  });

  await check(
    "unsubscribe: the delete link deletes the entry, and answers the same either way",
    async () => {
      fresh({ deleteRows: [{ id: "e1" }] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const a = await leave.POST(tokenReq(token) as any);
      assert.equal(a.status, 200);
      assert.deepEqual(
        state.calls.map((c) => [c.op, c.table]),
        [["delete", "waitlist_entries"]],
      );
      fresh({ deleteRows: [] });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b = await leave.POST(tokenReq(token) as any);
      assert.deepEqual(await a.json(), await b.json());
    },
  );

  await check("a link's GET never acts: the pages only render a button", () => {
    for (const page of ["src/app/waitlist/confirm/page.tsx", "src/app/waitlist/leave/page.tsx"]) {
      const src = readFileSync(page, "utf8");
      assert.doesNotMatch(src, /confirmWaitlist|leaveWaitlist|@\/db/, page);
    }
  });

  // ── The purge ──────────────────────────────────────────────────────────
  await check("purge: the four deletes carry the right conditions and cutoffs", async () => {
    installFakeDb(db, fakeDbState()); // builders only; nothing is awaited here
    const real = await import("drizzle-orm/postgres-js");
    const postgres = (await import("postgres")).default;
    const schema = await import("@/db/schema");
    // A real drizzle builder over an unconnected client, so toSQL is real.
    const builder = real.drizzle(postgres("postgres://x:x@127.0.0.1:1/x", { max: 1 }), { schema });
    const saved = { delete: db.delete };
    db.delete = builder.delete.bind(builder) as typeof db.delete;
    const { purgeQueries } = await import("@/db/queries/waitlist");
    const now = new Date("2026-12-06T12:00:00Z");
    const q = purgeQueries(now);
    db.delete = saved.delete;
    const s = (x: { toSQL: () => { sql: string; params: unknown[] } }) => x.toSQL();
    const signedUp = s(q.signedUp);
    assert.match(
      signedUp.sql,
      /delete from "waitlist_entries" where exists \(select 1 from "users" where lower\(btrim\(normalize\("users"\."email", NFKC\)\)\) = lower\(btrim\(normalize\("waitlist_entries"\."email", NFKC\)\)\)\)/,
    );
    const unconfirmed = s(q.unconfirmed);
    assert.match(
      unconfirmed.sql,
      /"confirmed_at" is null and "waitlist_entries"\."requested_at" < \$1/,
    );
    assert.equal(String(unconfirmed.params[0]), new Date("2026-11-06T12:00:00Z").toISOString());
    const retention = s(q.retention);
    assert.match(
      retention.sql,
      /"confirmed_at" < \$1 or \("waitlist_entries"\."confirmed_at" is null and "waitlist_entries"\."requested_at" < \$2\)/,
    );
    assert.equal(String(retention.params[0]), new Date("2025-12-06T12:00:00Z").toISOString());
    const rate = s(q.rateRows);
    assert.match(
      rate.sql,
      /delete from "waitlist_rate_limits" where "waitlist_rate_limits"\."window_start" < \$1/,
    );
    assert.equal(String(rate.params[0]), new Date("2026-12-05T12:00:00Z").toISOString());
  });

  await check("purge: runs every delete and reports the counts", async () => {
    fresh({ deleteRows: [{ id: "x" }] });
    const { purgeWaitlist } = await import("@/db/queries/waitlist");
    const result = await purgeWaitlist(new Date("2026-12-06T12:00:00Z"));
    assert.deepEqual(result, { unconfirmed: 1, retention: 1, signedUp: 1, rateRows: 1 });
    assert.deepEqual(
      state.calls.map((c) => c.table),
      ["waitlist_entries", "waitlist_entries", "waitlist_entries", "waitlist_rate_limits"],
    );
  });

  await check("purge: the cron needs the cron secret and runs daily", async () => {
    const installer = readFileSync("scripts/install-hetzner-crons.sh", "utf8");
    assert.match(installer, /\[purge-waitlist\]="\d\d:\d\d"/);
    const route = readFileSync("src/app/api/crons/purge-waitlist/route.ts", "utf8");
    assert.match(route, /requireCronAuth\(req\)/);
  });

  // ── The words ──────────────────────────────────────────────────────────
  await check(
    "privacy line: the launch text under the form, German for a German browser",
    async () => {
      const { waitlistLocale, WAITLIST_PRIVACY_LINE, WAITLIST_PRIVACY_SECTION } =
        await import("@/config/waitlist");
      assert.equal(waitlistLocale("de-CH,de;q=0.9,en;q=0.8"), "de");
      assert.equal(waitlistLocale("en-US,en;q=0.9,de;q=0.5"), "en");
      assert.equal(waitlistLocale("fr-CH, fr;q=0.9"), "en");
      assert.equal(waitlistLocale(null), "en");
      // Causius's final text (2026-12-06), verbatim.
      assert.equal(
        WAITLIST_PRIVACY_LINE.en.text,
        "We'll only use your email (and name or use case, if you give them) to invite you when sign-up reopens. Stored in Germany, never sold or shared beyond our email sender, deleted whenever you ask.",
      );
      assert.equal(WAITLIST_PRIVACY_LINE.en.link, "Privacy");
      assert.equal(
        WAITLIST_PRIVACY_LINE.de.text,
        "Wir nutzen deine E-Mail (und Name oder Anwendungsfall, falls angegeben) nur, um dich einzuladen, sobald die Anmeldung wieder offen ist. Gespeichert in Deutschland, nie verkauft oder weitergegeben (ausser an unseren E-Mail-Versanddienst), jederzeit auf Wunsch gelöscht.",
      );
      assert.equal(WAITLIST_PRIVACY_LINE.de.link, "Datenschutz");
      const en = WAITLIST_PRIVACY_SECTION.en;
      const de = WAITLIST_PRIVACY_SECTION.de;
      assert.ok(en.startsWith("When you join the Loki waitlist, we collect your email address"));
      assert.ok(de.startsWith("Wenn du dich auf die Loki-Warteliste setzt"));
      assert.ok(en.includes("double opt-in") && de.includes("Double-Opt-in"));
      assert.ok(en.includes("at the latest after 12 months"));
      assert.ok(de.includes("spätestens aber nach 12 Monaten"));
      assert.ok(
        en.includes(
          "Our emails are sent by Resend, Inc. in the USA, which also acts on our behalf",
        ),
      );
      assert.ok(
        de.includes(
          "Unsere E-Mails verschickt Resend, Inc. in den USA, ebenfalls in unserem Auftrag",
        ),
      );
      assert.ok(
        en.includes("by writing to privacy@orangecat.ch or using the link in any of our emails"),
      );
      assert.ok(
        de.includes("schreib an privacy@orangecat.ch oder nutze den Link in unseren E-Mails"),
      );
      assert.ok(
        en.includes(
          "Controller: Loki, operated by Cato (Zurich, Switzerland), contact privacy@orangecat.ch.",
        ),
      );
      assert.ok(
        de.includes(
          "Verantwortlich: Loki, betrieben von Cato (Zürich, Schweiz), Kontakt privacy@orangecat.ch.",
        ),
      );
      assert.ok(en.endsWith("we process the data transparently and only for this purpose."));
      assert.ok(de.endsWith("bearbeiten wir die Daten transparent und nur für diesen Zweck."));
      // No placeholder and none of the pre-launch notes on either public surface.
      for (const text of [en, de, WAITLIST_PRIVACY_LINE.en.text, WAITLIST_PRIVACY_LINE.de.text]) {
        assert.doesNotMatch(text, /[[\]…]|TODO|before launch|Fill in/i, text.slice(0, 40));
      }
    },
  );

  await check("the waitlist page hands over to sign-up the moment sign-ups open", () => {
    const src = readFileSync("src/app/waitlist/page.tsx", "utf8");
    assert.match(src, /if \(signupsOpen\(\)\) redirect\(ROUTES\.SIGN_UP\)/);
    assert.match(
      readFileSync("src/app/sign-up/page.tsx", "utf8"),
      /if \(!signupsOpen\(\)\) redirect\(`\$\{WAITLIST_PATH\}/,
    );
    // Project invitations: the waitlist for someone signed out; a signed-in
    // person may still take a seat. (/invite/<token>, a sign-up invitation,
    // is the way in: lib/auth/signup-invites.ts.)
    assert.match(
      readFileSync("src/app/invite/project/layout.tsx", "utf8"),
      /if \(!signupsOpen\(\) && !\(await getSessionUserId\(\)\)\) redirect\(`\$\{WAITLIST_PATH\}/,
    );
  });

  console.log(`\n${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
