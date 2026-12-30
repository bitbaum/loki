import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const fsRead = async (file: string) => readFileSync(file, "utf8");
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { once } from "node:events";
import artifacts from "../../src/config/desktop-artifacts.json";
import { DESKTOP_DOWNLOAD } from "../../src/config/marketing-content";

const run = promisify(execFile);
const command = "scripts/desktop-release-assets.mjs";
const hash = (text: string, kind = "sha256") =>
  createHash(kind)
    .update(text)
    .digest(kind === "sha256" ? "hex" : "base64");

async function main() {
  const scratch = mkdtempSync(join(tmpdir(), "desktop-release-"));
  const files = new Map<string, string>();
  for (const id of ["linux", "mac", "win"] as const) {
    const { primary, secondary, blockmaps, manifest } = artifacts[id];
    const platform = DESKTOP_DOWNLOAD.platforms.find((platform) => platform.id === id);
    assert.equal(platform?.primary.url, artifacts.path + "/" + primary);
    assert.deepEqual(
      platform?.secondary.map((item) => item.url),
      secondary.map((file) => artifacts.path + "/" + file),
    );
    for (const filename of [primary, ...secondary, ...blockmaps]) files.set(filename, filename);
    const entries = [primary, ...secondary]
      .map((filename) => `  - url: ${filename}\n    sha512: ${hash(filename, "sha512")}\n`)
      .join("");
    files.set(manifest, "version: 0.8.84\nfiles:\n" + entries);
  }

  const server = createServer((request, response) => {
    const filename = request.url?.slice(artifacts.path.length + 1) ?? "";
    const body = files.get(filename);
    if (body === undefined) {
      response.writeHead(404).end();
      return;
    }
    if (request.method === "HEAD") {
      response.setHeader("content-disposition", `attachment; filename="${filename}"`);
      response.setHeader("content-length", Buffer.byteLength(body));
    }
    response.end(body);
  });

  function release() {
    const file = join(scratch, "release.json");
    const assets = [...files].map(([name, body]) => ({
      name,
      size: Buffer.byteLength(body),
      state: "uploaded",
      digest: "sha256:" + hash(body),
    }));
    writeFileSync(file, JSON.stringify({ tag_name: "fleet-runner-v0.8.84", assets }));
    return file;
  }

  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const origin = `http://127.0.0.1:${address.port}`;
    const released = release();
    for (const [filename, body] of files) writeFileSync(join(scratch, filename), body);
    await run(process.execPath, [command, "verify", "all", released, scratch]);
    await run(process.execPath, [command, "live", "all", released, origin]);
    const oldVersion = await run(process.execPath, [command, "version", "all", released]);
    assert.equal(oldVersion.stdout.trim(), "0.8.84");
    const renamed = join(scratch, "renamed.json");
    writeFileSync(
      renamed,
      JSON.stringify({
        ...JSON.parse(await fsRead(released)),
        tag_name: "loki-desktop-v0.8.84",
      }),
    );
    const newVersion = await run(process.execPath, [command, "version", "all", renamed]);
    assert.equal(newVersion.stdout.trim(), "0.8.84");
    await run(process.execPath, [command, "verify", "all", renamed, scratch]);

    // A release without any macOS build publishes Linux and Windows only.
    const mac = artifacts.mac;
    const macNames = [mac.primary, ...mac.secondary, ...mac.blockmaps, mac.manifest];
    const savedMac = macNames.map((name) => [name, files.get(name)!] as const);
    for (const name of macNames) files.delete(name);
    const partial = release();
    await run(process.execPath, [command, "verify", "available", partial, scratch]);
    await run(process.execPath, [command, "live", "available", partial, origin]);
    await assert.rejects(run(process.execPath, [command, "verify", "all", partial, scratch]));
    files.set(savedMac[0][0], savedMac[0][1]);
    await assert.rejects(
      run(process.execPath, [command, "verify", "available", release(), scratch]),
    );
    for (const [name, body] of savedMac) files.set(name, body);
    release();
    files.delete(artifacts.win.primary);
    await assert.rejects(
      run(process.execPath, [command, "live", "all", released, origin]),
      /Loki-Desktop-win-x64.exe returned 404/,
    );
    files.set(artifacts.win.primary, artifacts.win.primary);
    files.set(
      artifacts.mac.manifest,
      files.get(artifacts.mac.manifest)!.replace("0.8.84", "0.8.83"),
    );
    await assert.rejects(
      run(process.execPath, [command, "live", "all", released, origin]),
      /latest-mac.yml does not announce/,
    );
    writeFileSync(join(scratch, artifacts.linux.primary), "substituted asset");
    await assert.rejects(
      run(process.execPath, [command, "verify", "all", released, scratch]),
      /differs from the published GitHub asset/,
    );
  } finally {
    server.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

void main().then(() => console.log("desktop-release-contract: passed"));
