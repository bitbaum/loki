// The notification bot's chat as a door to the person's Cat on OrangeCat.
//
// The owner talks to his bots through ONE Telegram chat. A message there from
// a linked chat goes to his Cat (signed, with an issuedAt), the Cat's answer
// comes back with one button, and a message that cannot go gets one line
// saying why — never silence. This pins each seam without a network or a DB.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRIDGE_IMAGE_MAX_BYTES,
  BRIDGE_REPLIES,
  CONNECT_ORANGECAT_BUTTON,
  ORANGECAT_TELEGRAM_INBOUND_PATH,
  TELEGRAM_TEXT_MAX,
  bridgeTarget,
  bridgeToCat,
  downloadTelegramImage,
  isBotCommand,
  pickInboundImage,
  refusalLine,
  shapeCatReply,
  type BridgeDeps,
  type BridgeMessage,
} from "../../src/lib/telegram/cat-bridge";
import { postSignedToOrangeCat } from "../../src/lib/integrations/orangecat-signed-post";
import { verifyOrangeCatWebhookSignature } from "../../src/lib/integrations/orangecat-webhook";
import { isFreshIssuedAt } from "../../src/lib/integrations/orangecat-actor-status";

const here = dirname(fileURLToPath(import.meta.url));
const photoUpdate = JSON.parse(
  readFileSync(join(here, "fixtures/telegram-photo-update.json"), "utf8"),
);
const ACTOR = "11111111-1111-4111-8111-111111111111";
const SECRET = "s".repeat(40);

function deps(over: Partial<BridgeDeps> = {}) {
  const calls = {
    typing: 0,
    posted: [] as Array<{ path: string; payload: Record<string, unknown> }>,
  };
  const d: BridgeDeps = {
    typing: async () => {
      calls.typing += 1;
    },
    download: async () => ({ ok: true, image: { mediaType: "image/jpeg", base64: "AAAA" } }),
    post: async (path, payload) => {
      calls.posted.push({ path, payload });
      return {
        ok: true,
        status: 202,
        body: JSON.stringify({ data: { conversationId: "conv-1" } }),
      };
    },
    now: () => Date.parse("2026-11-24T12:00:00Z"),
    ...over,
  };
  return { d, calls };
}

const text = (t: string): BridgeMessage => ({
  message_id: 7,
  chat: { id: 5, type: "private" },
  text: t,
});

async function main() {
  // 1. Routing: a linked chat goes to the Cat; an unlinked one and the bot's
  //    own commands keep today's answers (and commands cost no lookup).
  let lookups = 0;
  const linked = async () => {
    lookups += 1;
    return { userId: "u1", orangecatActorId: ACTOR };
  };
  const unlinked = async () => {
    lookups += 1;
    return null;
  };
  assert.deepEqual(await bridgeTarget(text("what is on tomorrow?"), linked), {
    userId: "u1",
    orangecatActorId: ACTOR,
  });
  assert.equal(await bridgeTarget(text("hello"), unlinked), null, "unlinked → today's reply");
  assert.equal(
    (await bridgeTarget(photoUpdate.message, linked)) !== null,
    true,
    "a photo goes too",
  );
  lookups = 0;
  for (const cmd of ["/start", "/start abcdefgh12", "/stop", "  /start  "]) {
    assert.equal(isBotCommand(cmd), true, cmd);
    assert.equal(await bridgeTarget(text(cmd), linked), null, `${cmd} stays with the bot`);
  }
  assert.equal(lookups, 0, "a command never looks the chat up");
  assert.equal(isBotCommand("/starting a company"), false);
  assert.equal(await bridgeTarget(undefined, linked), null);

  // 2. The photo: Telegram's largest size that fits, as JPEG; files by type.
  assert.deepEqual(pickInboundImage(photoUpdate.message), {
    fileId: "AgACAgQAAxkBAAIQ-large",
    mediaType: "image/jpeg",
  });
  const big = BRIDGE_IMAGE_MAX_BYTES + 1;
  assert.deepEqual(
    pickInboundImage({
      photo: [
        { file_id: "s", file_size: 1000, width: 90, height: 60 },
        { file_id: "xl", file_size: big, width: 4000, height: 3000 },
      ],
    }),
    { fileId: "s", mediaType: "image/jpeg" },
    "the largest that FITS, not the largest",
  );
  assert.equal(
    pickInboundImage({ photo: [{ file_id: "xl", file_size: big, width: 9, height: 9 }] }),
    "too-large",
  );
  const doc = (mime: string, size = 10) => ({
    document: { file_id: "d", mime_type: mime, file_size: size },
  });
  assert.deepEqual(pickInboundImage(doc("image/png")), { fileId: "d", mediaType: "image/png" });
  assert.equal(pickInboundImage(doc("image/heic")), "unsupported-type");
  assert.equal(pickInboundImage(doc("image/png", big)), "too-large");
  assert.equal(pickInboundImage(doc("application/pdf")), null);

  // The download: getFile, then the file URL; base64 out; the token never out.
  const token = "123:SECRET-TOKEN";
  const fetched: string[] = [];
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const ok = await downloadTelegramImage(
    { fileId: "f", mediaType: "image/jpeg" },
    {
      token,
      callBot: (async (method: string, body: Record<string, unknown>) => {
        assert.equal(method, "getFile");
        assert.equal(body.file_id, "f");
        return { ok: true, result: { file_path: "photos/file_1.jpg", file_size: bytes.length } };
      }) as never,
      fetchImpl: (async (url: string) => {
        fetched.push(url);
        return new Response(bytes);
      }) as never,
    },
  );
  assert.deepEqual(ok, {
    ok: true,
    image: { mediaType: "image/jpeg", base64: bytes.toString("base64") },
  });
  assert.equal(fetched[0], `https://api.telegram.org/file/bot${token}/photos/file_1.jpg`);
  const refused = await downloadTelegramImage(
    { fileId: "f", mediaType: "image/jpeg" },
    { token, callBot: (async () => ({ ok: false, description: "Bad Request" })) as never },
  );
  assert.deepEqual(refused, { ok: false, reason: "unavailable" });
  assert.doesNotMatch(JSON.stringify(refused), /SECRET-TOKEN/);
  const tooBig = await downloadTelegramImage(
    { fileId: "f", mediaType: "image/jpeg" },
    {
      token,
      callBot: (async () => ({ ok: true, result: { file_path: "p", file_size: big } })) as never,
    },
  );
  assert.deepEqual(tooBig, { ok: false, reason: "too-large" });
  const noToken = await downloadTelegramImage(
    { fileId: "f", mediaType: "image/jpeg" },
    { token: null, callBot: (async () => ({ ok: true })) as never },
  );
  assert.deepEqual(noToken, { ok: false, reason: "unavailable" });

  // 3. The hand-over: the payload OrangeCat reads, typing shown, the id back.
  {
    const { d, calls } = deps();
    const out = await bridgeToCat({ actorId: ACTOR, message: photoUpdate.message }, d);
    assert.deepEqual(out, { kind: "forwarded", conversationId: "conv-1" });
    assert.equal(calls.posted[0]!.path, ORANGECAT_TELEGRAM_INBOUND_PATH);
    assert.deepEqual(calls.posted[0]!.payload, {
      actorId: ACTOR,
      text: "Geburtstags-Rave, Photobastei",
      images: [{ mediaType: "image/jpeg", base64: "AAAA" }],
      telegramMessageId: 4242,
      issuedAt: "2026-11-24T12:00:00.000Z",
    });
    assert.ok(calls.typing >= 1, "typing is shown while it goes");
  }

  // 4. Failure replies — one line each, never silence.
  const fail = async (
    message: BridgeMessage,
    over: Partial<BridgeDeps> = {},
    actorId: string | null = ACTOR,
  ) => bridgeToCat({ actorId, message }, deps(over).d);
  const noActor = await fail(text("hi"), {}, null);
  assert.deepEqual(noActor, {
    kind: "failed",
    reply: BRIDGE_REPLIES.noActor,
    button: CONNECT_ORANGECAT_BUTTON,
  });
  assert.match(CONNECT_ORANGECAT_BUTTON.url, /^https:\/\/.+\/settings#account$/);
  assert.deepEqual(await fail({ message_id: 1, sticker: {} } as BridgeMessage), {
    kind: "failed",
    reply: BRIDGE_REPLIES.unsupported,
  });
  assert.deepEqual(await fail(doc("image/png", big) as BridgeMessage), {
    kind: "failed",
    reply: BRIDGE_REPLIES.tooLarge,
  });
  assert.deepEqual(
    await fail(photoUpdate.message, {
      download: async () => ({ ok: false, reason: "unavailable" }),
    }),
    { kind: "failed", reply: BRIDGE_REPLIES.pictureUnavailable },
  );
  const refusedBy = (status: number | null, body: string, error = `OrangeCat answered ${status}`) =>
    fail(text("hi"), { post: async () => ({ ok: false, status, error, body }) });
  assert.deepEqual(await refusedBy(null, "", "OrangeCat did not answer in time"), {
    kind: "failed",
    reply: BRIDGE_REPLIES.timeout,
  });
  const r404 = await refusedBy(
    404,
    JSON.stringify({
      success: false,
      error: { code: "UNKNOWN_ACTOR", message: "OrangeCat does not know the account." },
    }),
  );
  assert.equal(
    r404.kind === "failed" && r404.reply,
    "Your Cat did not get this: OrangeCat does not know the account.",
  );
  assert.match(refusalLine(401, "", "x"), /refused Loki's signature/);
  assert.match(refusalLine(503, "", "x"), /not set up on OrangeCat/);
  assert.equal(
    refusalLine(500, "<html>", "x"),
    "Your Cat did not get this: OrangeCat answered 500.",
  );
  for (const line of Object.values(BRIDGE_REPLIES)) {
    assert.doesNotMatch(line, /\n/, "one line");
  }

  // 5. The rail: signed with the shared secret under x-loki-signature, over
  //    the exact bytes sent, with an issuedAt the receiver holds to 5 minutes.
  const sent: Array<{ url: string; init: RequestInit }> = [];
  const res = await postSignedToOrangeCat(
    ORANGECAT_TELEGRAM_INBOUND_PATH,
    { actorId: ACTOR, text: "hi", issuedAt: new Date().toISOString() },
    {
      secret: SECRET,
      origin: "https://orangecat.example",
      fetchImpl: (async (url: string, init: RequestInit) => {
        sent.push({ url, init });
        return new Response('{"data":{}}', { status: 202 });
      }) as never,
    },
  );
  assert.equal(res.ok, true);
  assert.equal(sent[0]!.url, `https://orangecat.example${ORANGECAT_TELEGRAM_INBOUND_PATH}`);
  const headers = sent[0]!.init.headers as Record<string, string>;
  const body = String(sent[0]!.init.body);
  assert.match(headers["x-loki-signature"]!, /^sha256=[0-9a-f]{64}$/);
  assert.equal(verifyOrangeCatWebhookSignature(body, headers["x-loki-signature"]!, SECRET), true);
  assert.equal(
    verifyOrangeCatWebhookSignature(body + " ", headers["x-loki-signature"]!, SECRET),
    false,
  );
  assert.equal(isFreshIssuedAt(JSON.parse(body).issuedAt), true);
  assert.equal(isFreshIssuedAt(new Date(Date.now() - 6 * 60_000).toISOString()), false, "stale");
  const unset = await postSignedToOrangeCat("/x", {}, { secret: "" });
  assert.equal(unset.ok, false, "no secret, no call");
  const slow = await postSignedToOrangeCat(
    "/x",
    {},
    {
      secret: SECRET,
      origin: "https://o.example",
      fetchImpl: (async () => {
        throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
      }) as never,
    },
  );
  assert.deepEqual(slow, { ok: false, status: null, error: "OrangeCat did not answer in time" });

  // 6. The Cat's answer coming back: one button, only ever to OrangeCat.
  const hosts = ["orangecat.ch"];
  const back = shapeCatReply(
    { text: " Dentist at 9. ", conversationUrl: "https://www.orangecat.ch/messages/c1" },
    hosts,
  );
  assert.deepEqual(back, {
    text: "Dentist at 9.",
    buttons: [[{ text: "Open in OrangeCat", url: "https://www.orangecat.ch/messages/c1" }]],
  });
  assert.equal(
    shapeCatReply({ text: "x", conversationUrl: "https://evil.example/m" }, hosts),
    null,
  );
  assert.equal(shapeCatReply({ text: "x", conversationUrl: "http://orangecat.ch/m" }, hosts), null);
  assert.equal(
    shapeCatReply({ text: "x", conversationUrl: "https://orangecat.ch.evil.io/" }, hosts),
    null,
  );
  const long = shapeCatReply(
    { text: "a".repeat(5000), conversationUrl: "https://orangecat.ch/m" },
    hosts,
  );
  assert.equal(long!.text.length, TELEGRAM_TEXT_MAX);
  assert.ok(long!.text.endsWith("…"));

  console.log("telegram-cat-bridge: ok");
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
