// A project's own domain is accepted everywhere its orangecat.ch address is.
//
// Heidi moved: https://heidi.orangecat.ch redirects to https://fragheidi.ch.
// Four guards each refused the new domain in turn (the widget origin check,
// the owner's return link, the OrangeCat build handoff, the Cat's Telegram
// button). They all ask src/lib/project-domains.ts now, which reads the
// project's registered live URL and custom domain and the hosting register,
// never a list in code. This pins that each of the four accepts fragheidi.ch
// and that http:, localhost and IP literals stay blocked in every one.
// Run: npx tsx scripts/test/project-domains.ts
import { createHmac } from "node:crypto";
import { parseAppsConf } from "../../src/lib/register/apps-conf";
import {
  expandDomains,
  fleetDomainsFrom,
  isRefusedHost,
  projectDomainsFrom,
  registeredHost,
  urlOnDomains,
} from "../../src/lib/project-domains";
import { ownerReturnUrl } from "../../src/lib/feedback/owner-pass";
import {
  isAcceptedPublicUrl,
  verifyOrangeCatBuildIntent,
} from "../../src/lib/integrations/orangecat-build-intent";
import { shapeCatReply } from "../../src/lib/telegram/cat-bridge";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${label}`);
  } else {
    fail++;
    console.log(`  ✗ ${label}`);
  }
}

const apps = parseAppsConf(
  [
    "# name|port|domains|repo_path|app_dir|db|owner|kind|status",
    "heidi|4025|heidi.orangecat.ch|/h|.|heidi|bitbaum|product|live",
    "evig|4050|evig.orangecat.ch,evig.ch,www.evig.ch|/e|.|-|ops|client-site|live",
    "sink|4051|-|/s|.|-|bitbaum|infra|live",
  ].join("\n"),
);

/** What is blocked in every guard, whatever is registered. */
const BLOCKED = [
  "http://fragheidi.ch/",
  "https://fragheidi.ch:8443/",
  "https://user:pw@fragheidi.ch/",
  "https://localhost/",
  "https://app.localhost/",
  "https://127.0.0.1/",
  "https://10.0.0.5/",
  "https://2130706433/",
  "https://[::1]/",
  "https://fragheidi.ch.evil.io/",
  "https://evil.fragheidi.ch/",
  "https://evil.example/",
  "javascript:alert(1)",
];

console.log("the registry: hosts");
ok(registeredHost("https://fragheidi.ch/") === "fragheidi.ch", "a live URL names its domain");
ok(registeredHost("FragHeidi.CH.") === "fragheidi.ch", "a bare host, any case, trailing dot");
ok(
  [
    "localhost",
    "http://localhost:3000",
    "127.0.0.1",
    "https://10.0.0.5",
    "[::1]",
    "0x7f.1",
    "https://fragheidi.ch:8443",
    "ftp://fragheidi.ch",
    "-",
    "",
    null,
  ].every((raw) => registeredHost(raw) === null),
  "localhost, IPs, ports, other schemes and blanks are never a registered domain",
);
ok(
  isRefusedHost("localhost") && isRefusedHost("127.0.0.1") && !isRefusedHost("fragheidi.ch"),
  "isRefusedHost: localhost and IPs refused, a domain is not",
);

console.log("\nthe registry: a project's domains");
const heidi = projectDomainsFrom({ liveUrl: "https://fragheidi.ch", productionUrl: null }, apps);
ok(
  [...heidi].sort().join(" ") === "fragheidi.ch",
  "Heidi's registered live URL is its domain (apps.conf has no fragheidi.ch row)",
);
const heidiBoth = projectDomainsFrom(
  { liveUrl: "https://fragheidi.ch", productionUrl: "https://heidi.orangecat.ch" },
  apps,
);
ok(
  heidiBoth.has("fragheidi.ch") && heidiBoth.has("heidi.orangecat.ch"),
  "live URL and custom domain both count",
);
const evig = projectDomainsFrom({ liveUrl: "https://evig.ch/", productionUrl: undefined }, apps);
ok(
  [...evig].sort().join(" ") === "evig.ch evig.orangecat.ch www.evig.ch",
  "a registered domain on an apps.conf row brings the row's other addresses",
);
ok(
  !expandDomains(["https://heidi.orangecat.ch"], apps).has("evig.ch"),
  "another hosted app's addresses are never joined",
);
const fleet = fleetDomainsFrom(
  ["https://fragheidi.ch", "http://localhost:3000", "https://10.0.0.5"],
  apps,
);
ok(
  fleet.has("fragheidi.ch") &&
    fleet.has("heidi.orangecat.ch") &&
    fleet.has("evig.ch") &&
    !fleet.has("localhost") &&
    !fleet.has("10.0.0.5"),
  "fleet-wide: every live URL and hosted address, never localhost or an IP",
);
ok(
  urlOnDomains("https://fragheidi.ch/termine", heidi)?.href === "https://fragheidi.ch/termine",
  "urlOnDomains: a page on the domain",
);
ok(
  BLOCKED.every(
    (u) => urlOnDomains(u, [...heidi, "localhost", "127.0.0.1", "10.0.0.5", "[::1]"]) === null,
  ),
  "urlOnDomains: http:, ports, credentials, localhost, IPs and lookalikes refused, even when listed",
);

console.log("\nguard 2: the owner's return link (ownerReturnUrl)");
const tokenOrigins = ["https://heidi.orangecat.ch"];
const owner = (raw: string) =>
  ownerReturnUrl(raw, tokenOrigins, { apps, registeredDomains: heidi });
ok(
  owner("https://fragheidi.ch/termine?x=1") === "https://fragheidi.ch/termine?x=1",
  "a page on fragheidi.ch is a return the owner may be sent to",
);
ok(
  owner("https://heidi.orangecat.ch/a") === "https://heidi.orangecat.ch/a",
  "the orangecat.ch address still is",
);
ok(
  ownerReturnUrl("https://fragheidi.ch/", tokenOrigins, { apps }) === null,
  "without the project's registered domains, fragheidi.ch is refused (no guessing)",
);
ok(
  BLOCKED.every((u) => owner(u) === null),
  "http:, ports, credentials, localhost, IPs and lookalikes stay refused",
);
ok(
  ownerReturnUrl("http://localhost:3000/p", ["http://localhost:3000"], { apps }) ===
    "http://localhost:3000/p",
  "an origin listed exactly on the token keeps working as before (dev tokens)",
);

console.log("\nguard 3: the OrangeCat build handoff's public URL");
ok(
  isAcceptedPublicUrl("https://orangecat.ch/e/x", []) &&
    isAcceptedPublicUrl("https://www.orangecat.ch/e/x", []),
  "orangecat.ch and its subdomains, as before",
);
ok(
  isAcceptedPublicUrl("https://fragheidi.ch/", fleet),
  "a registered project domain (fragheidi.ch) is accepted",
);
ok(!isAcceptedPublicUrl("https://fragheidi.ch/", []), "an unregistered domain is not");
ok(
  [...BLOCKED, "http://orangecat.ch/e/x"].every((u) => !isAcceptedPublicUrl(u, fleet)),
  "http:, ports, credentials, localhost, IPs and lookalikes stay refused",
);
{
  const secret = "s".repeat(40);
  process.env.LOKI_BUILD_INTENT_SECRET = secret;
  const now = Math.floor(Date.now() / 1000);
  const sign = (publicUrl: string) => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
    const body = Buffer.from(
      JSON.stringify({
        iss: "orangecat",
        aud: "loki",
        jti: "j1",
        sub: "actor-1",
        iat: now,
        exp: now + 300,
        entity: { id: "e1", title: "Heidi", publicUrl },
      }),
    ).toString("base64url");
    const sig = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
    return `${header}.${body}.${sig}`;
  };
  ok(
    verifyOrangeCatBuildIntent(sign("https://fragheidi.ch/"), fleet).entity.publicUrl ===
      "https://fragheidi.ch/",
    "a signed handoff with publicUrl on fragheidi.ch verifies",
  );
  const refused = (url: string, domains: Iterable<string>) => {
    try {
      verifyOrangeCatBuildIntent(sign(url), domains);
      return false;
    } catch (e) {
      return e instanceof Error && e.message === "Invalid OrangeCat public URL";
    }
  };
  ok(refused("https://fragheidi.ch/", []), "…and is refused when nothing registers it");
  ok(
    refused("http://fragheidi.ch/", fleet) &&
      refused("https://127.0.0.1/", [...fleet, "127.0.0.1"]) &&
      refused("https://localhost/", [...fleet, "localhost"]),
    "a signed handoff on http:, an IP or localhost is still refused",
  );
}

console.log("\nguard 4: the Cat's Telegram button (shapeCatReply)");
const hosts = ["orangecat.ch"];
const reply = shapeCatReply(
  { text: "Termin bestätigt.", conversationUrl: "https://fragheidi.ch/chat/c1" },
  hosts,
  fleet,
);
ok(
  reply?.buttons[0][0].url === "https://fragheidi.ch/chat/c1",
  "a link to fragheidi.ch keeps its button",
);
ok(
  shapeCatReply({ text: "x", conversationUrl: "https://www.orangecat.ch/m" }, hosts, fleet)
    ?.buttons[0][0].text === "Open in OrangeCat",
  "an OrangeCat link is unchanged",
);
ok(
  shapeCatReply({ text: "x", conversationUrl: "https://fragheidi.ch/c" }, hosts) === null,
  "an unregistered domain gets no button",
);
ok(
  [...BLOCKED, "http://orangecat.ch/m"].every(
    (u) =>
      shapeCatReply({ text: "x", conversationUrl: u }, hosts, [
        ...fleet,
        "localhost",
        "127.0.0.1",
      ]) === null,
  ),
  "http:, ports, credentials, localhost, IPs and lookalikes stay refused",
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
