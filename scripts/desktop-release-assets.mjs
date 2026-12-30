import { createHash } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
import { join } from "node:path";

const config = JSON.parse(
  readFileSync(new URL("../src/config/desktop-artifacts.json", import.meta.url)),
);
const [command, scope = "all", source, destination] = process.argv.slice(2);
const platforms = ["linux", "mac", "win"];
if (scope !== "all" && scope !== "available" && !platforms.includes(scope))
  throw new Error("Choose all, available, linux, mac or win");
// "available" is every platform, except macOS when the release has no macOS
// files at all. A partly present macOS build is still an error.
const macFiles = [
  config.mac.primary,
  ...config.mac.secondary,
  ...config.mac.blockmaps,
  config.mac.manifest,
];
const withoutMac =
  scope === "available" &&
  !JSON.parse(readFileSync(source, "utf8")).assets.some((entry) => macFiles.includes(entry.name));
const selected = (
  scope === "all"
    ? platforms
    : scope === "available"
      ? withoutMac
        ? ["linux", "win"]
        : platforms
      : [scope]
).map((platform) => config[platform]);
const installers = selected.flatMap(({ primary, secondary, blockmaps }) => [
  primary,
  ...secondary,
  ...blockmaps,
]);
const manifests = selected.map(({ manifest }) => manifest);
const files = [...installers, ...manifests];

const TAG = /^(?:loki-desktop-v|fleet-runner-v)(\d+\.\d+\.\d+)$/;

function releaseFrom(file) {
  const release = JSON.parse(readFileSync(file, "utf8"));
  const parsed = typeof release.tag_name === "string" ? TAG.exec(release.tag_name) : null;
  if (release.draft || release.prerelease || !parsed)
    throw new Error("Expected a published stable desktop release");
  const version = parsed[1];
  const assets = files.map((name) => {
    const asset = release.assets.find((entry) => entry.name === name && entry.state === "uploaded");
    if (!asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest) || !(asset.size > 0))
      throw new Error(`${version} is missing the verified GitHub asset ${name}`);
    return asset;
  });
  return { version, assets };
}

async function hashFile(file) {
  const sha256 = createHash("sha256");
  const sha512 = createHash("sha512");
  for await (const bytes of createReadStream(file)) {
    sha256.update(bytes);
    sha512.update(bytes);
  }
  return { github: "sha256:" + sha256.digest("hex"), updater: sha512.digest("base64") };
}

function checkManifest(asset, body, version) {
  const lines = body.replaceAll("\r\n", "\n");
  if (!lines.split("\n").includes(`version: ${version}`))
    throw new Error(`${asset.name} does not announce ${version}`);
  if ("sha256:" + createHash("sha256").update(body).digest("hex") !== asset.digest)
    throw new Error(`${asset.name} differs from the published GitHub asset`);
}

if (command === "version") {
  console.log(releaseFrom(source).version);
} else if (command === "files") {
  console.log(files.join("\n"));
} else if (command === "manifests") {
  console.log(manifests.join("\n"));
} else if (command === "verify") {
  const { assets, version } = releaseFrom(source);
  const hashes = new Map();
  for (const asset of assets) {
    const hash = await hashFile(join(destination, asset.name));
    if (hash.github !== asset.digest)
      throw new Error(`${asset.name} differs from the published GitHub asset`);
    hashes.set(asset.name, hash.updater);
  }
  for (const { manifest, primary, secondary } of selected) {
    const body = readFileSync(join(destination, manifest), "utf8");
    checkManifest(
      assets.find((asset) => asset.name === manifest),
      body,
      version,
    );
    const entries = new Map(
      [...body.matchAll(/^  - url: ([^\r\n]+)\r?\n    sha512: ([A-Za-z0-9+/=]+)\r?$/gm)].map(
        ([, name, digest]) => [name, digest],
      ),
    );
    for (const file of [primary, ...secondary]) {
      if (entries.get(file) !== hashes.get(file))
        throw new Error(`${manifest} has the wrong updater checksum for ${file}`);
    }
  }
} else if (command === "live") {
  const { assets, version } = releaseFrom(source);
  const failures = await Promise.allSettled(
    assets.map(async (asset) => {
      const manifest = manifests.includes(asset.name);
      const response = await fetch(`${destination}${config.path}/${asset.name}`, {
        method: manifest ? "GET" : "HEAD",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error(`${asset.name} returned ${response.status}`);
      if (manifest) checkManifest(asset, await response.text(), version);
      else {
        const size = response.headers.get("content-length");
        const disposition = response.headers.get("content-disposition");
        if (!disposition?.includes(`filename="${asset.name}"`))
          throw new Error(`${asset.name} did not return its installer or update file`);
        if (size !== null && Number(size) !== asset.size)
          throw new Error(`${asset.name} has a different size on Loki and GitHub`);
      }
    }),
  );
  const errors = failures.flatMap((result) =>
    result.status === "rejected" ? [result.reason.message] : [],
  );
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(`Loki serves all ${assets.length} expected ${version} assets.`);
} else {
  throw new Error("Choose version, files, manifests, verify or live");
}
