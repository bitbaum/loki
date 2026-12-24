// The deploy's page check judges the page a visitor ends up on. A site under
// load may answer a new browser with a small "one moment" page (503 with
// Retry-After) that reloads into the real one; a solon deploy was rolled back
// for it on 2026-12-24 although the page then loaded in full. A page that
// stays 503 is still down, and an error on the page itself still counts.
// Run: npx tsx scripts/test/page-check-busy-browser.ts
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const MOMENT = `<!doctype html><title>One moment</title><p>One moment</p>
<script>document.cookie = "pass=1"; setTimeout(() => location.reload(), 300);</script>`;
const page = (script = "") =>
  `<!doctype html><title>Home</title><h1>Home</h1><p>${"words ".repeat(50)}</p><script>${script}</script>`;

const server = createServer((req, res) => {
  const passed = (req.headers.cookie ?? "").includes("pass=1");
  const send = (status: number, body: string) =>
    res
      .writeHead(status, {
        "content-type": "text/html",
        ...(status === 503 ? { "retry-after": "1" } : {}),
      })
      .end(body);
  if (req.url === "/busy") return passed ? send(200, page()) : send(503, MOMENT);
  if (req.url === "/busy-then-broken")
    return passed ? send(200, page("throw new Error('own fault')")) : send(503, MOMENT);
  if (req.url === "/down") return send(503, "<!doctype html><h1>Down</h1>");
  if (req.url === "/moved") return res.writeHead(302, { location: "/fine" }).end();
  if (req.url === "/fine") return send(200, page());
  return res.writeHead(204).end();
});

async function look(route: string) {
  const { port } = server.address() as AddressInfo;
  const out = path.join(mkdtempSync(path.join(tmpdir(), "page-check-")), "out.json");
  await promisify(execFile)("node", [
    path.join(__dirname, "../hetzner/page-check.mjs"),
    `http://127.0.0.1:${port}${route}`,
    out,
  ]);
  return JSON.parse(readFileSync(out, "utf8"));
}

async function main() {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const [busy, broken, down, moved] = await Promise.all(
      ["/busy", "/busy-then-broken", "/down", "/moved"].map(look),
    );
    assert.deepEqual([busy.ok, busy.status, busy.errors, busy.headings], [true, 200, 0, 1]);
    assert.deepEqual([broken.ok, broken.errors], [true, 1]);
    assert.match(broken.errorTexts[0], /own fault/);
    assert.deepEqual([down.ok, down.status], [false, 503]);
    assert.deepEqual([moved.ok, moved.status], [true, 200]);
  } finally {
    server.close();
  }
  console.log("page-check-busy-browser: ok");
}

void main();
