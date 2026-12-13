// "Ask for the code" and the share link that opens a private site without
// typing: the signed request link, the share message, the gate's new parts,
// and the gate's POST taking an ask (lib/previews/code-request, handle.ts).
import {
  createCodeRequestToken,
  openWithCodeUrl,
  sendCodePath,
  shareMessage,
  verifyCodeRequestToken,
} from "../../src/lib/previews/code-request";
import { previewGatePage } from "../../src/lib/previews/gate-page";
import { handlePreviewPost, type PreviewDeps } from "../../src/lib/previews/handle";

process.env.LOKI_PREVIEWS_ROOT = "/srv/previews";
process.env.AUTH_SECRET = "test-secret-for-code-requests-0123456789";
process.env.LOKI_PREVIEW_CODE = "cat";

let pass = 0;
let fail = 0;
const ok = (cond: boolean, name: string) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "✓" : "✗"} ${name}`);
};

const PROJECT = "11111111-2222-3333-4444-555555555555";
const DIR = "/srv/previews/hometownvalor-inspired";

async function main() {
  // ---- the signed request link ----
  const now = 1_800_000_000_000;
  const token = createCodeRequestToken({ projectId: PROJECT, email: "ann.b@example.org" }, now);
  const claim = verifyCodeRequestToken(token, now + 1000);
  ok(
    claim?.projectId === PROJECT && claim.email === "ann.b@example.org",
    "a request link names its project and address",
  );
  ok(
    verifyCodeRequestToken(token, now + 15 * 24 * 3600 * 1000) === null,
    "…and runs out after two weeks",
  );
  const [p, , exp, sig] = token.split(".");
  const other = Buffer.from("thief@example.org").toString("base64url");
  ok(
    verifyCodeRequestToken(`${p}.${other}.${exp}.${sig}`, now) === null,
    "another address cannot be swapped in",
  );
  ok(verifyCodeRequestToken("x.y.z", now) === null, "garbage is not a request");
  ok(
    sendCodePath(token, PROJECT).startsWith(`/projects/${PROJECT}/send-code?t=`),
    "Send the code is an app page (the owner signs in)",
  );

  // ---- the share link and message ----
  const site = "https://hometownvalor-inspired.orangecat.ch";
  ok(
    openWithCodeUrl(site, "cat") === `${site}#code=cat`,
    "the share link carries the code in the fragment",
  );
  ok(
    openWithCodeUrl(`${site}/#loki-owner=x`, "cat") === `${site}/#code=cat`,
    "…never the owner's pass",
  );
  const msg = shareMessage({ name: "Steady Watch", siteUrl: site, code: "cat" });
  ok(
    msg.includes(`${site}#code=cat`) && msg.includes("it is: cat"),
    "the message has the link and the code",
  );
  ok(
    !shareMessage({ name: "S", siteUrl: site, code: null }).includes("code"),
    "no code, no code line",
  );

  // ---- the gate page ----
  const gate = previewGatePage({ postUrl: "/" });
  ok(gate.includes("No code? Ask for it"), "the gate offers to ask");
  ok(
    gate.includes('get("code")') && gate.includes("history.replaceState"),
    "…opens from #code= and clears it",
  );
  ok(!/hometown|steady/i.test(gate), "…and still names nobody");

  // ---- the gate's POST taking an ask ----
  const asked: { projectId: string; ownerId: string; email: string }[] = [];
  let budget = 0;
  const deps = (over: Partial<PreviewDeps> = {}): PreviewDeps => ({
    findProject: async (dir) =>
      dir === DIR
        ? { name: "Steady Watch", widgetToken: null, projectId: PROJECT, ownerId: "owner-1" }
        : null,
    readFile: async () => null,
    writeFile: async () => undefined,
    takePicture: async () => ({ ok: false, reason: "none" }) as never,
    allowAttempt: (key) => (key.startsWith("ask:") ? ++budget <= 2 : true),
    secureCookies: true,
    appOrigin: "https://loki.example",
    askForCode: async (i) => {
      asked.push({ projectId: i.projectId, ownerId: i.ownerId, email: i.request.email });
    },
    ...over,
  });
  const post = (body: unknown) =>
    new Request("https://hometownvalor-inspired.orangecat.ch/", {
      method: "POST",
      headers: { "content-type": "application/json", "x-preview-root": "1" },
      body: JSON.stringify(body),
    });

  let res = await handlePreviewPost(
    post({ ask: { email: " Ann@Example.org " } }),
    "hometownvalor-inspired",
    "1.2.3.4",
    deps(),
  );
  let body = (await res.json()) as { asked?: boolean; error?: string };
  ok(res.status === 200 && body.asked === true, "an ask with an email is taken");
  ok(
    asked[0]?.email === "ann@example.org" && asked[0]?.ownerId === "owner-1",
    "…and reaches the owner, address tidied",
  );
  ok(!res.headers.get("set-cookie"), "…and opens nothing");

  res = await handlePreviewPost(
    post({ ask: { email: "not-an-email" } }),
    "hometownvalor-inspired",
    "1.2.3.4",
    deps(),
  );
  ok(
    res.status === 400 && asked.length === 1,
    "no usable address: asked to fix it, owner not bothered",
  );

  res = await handlePreviewPost(
    post({ ask: { email: "b@example.org" } }),
    "hometownvalor-inspired",
    "1.2.3.4",
    deps(),
  );
  body = (await res.json()) as { error?: string };
  ok(
    res.status === 429 && /Already asked/.test(body.error ?? ""),
    "asking again and again is held back",
  );

  res = await handlePreviewPost(
    post({ ask: { email: "c@example.org" } }),
    "hometownvalor-inspired",
    "9.9.9.9",
    deps({ askForCode: undefined }),
  );
  ok(res.status === 503, "where asking is not wired, it says so");

  res = await handlePreviewPost(post({ code: "CAT" }), "hometownvalor-inspired", "5.5.5.5", deps());
  ok(
    res.status === 200 && (res.headers.get("set-cookie") ?? "").includes("Path=/"),
    "the code itself still opens it",
  );

  console.log(`\nsite-code-request: ${pass} passed${fail ? `, ${fail} failed` : ""}`);
  if (fail) process.exit(1);
}

void main();
