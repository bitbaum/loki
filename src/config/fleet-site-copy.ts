/**
 * Editorial copy for the public fleet footer, keyed by CANONICAL slug. Also the ONLY
 * text /fleet, /fleet/[slug], /u/[username] and the public map say a project is (projectWhat
 * in src/lib/register/map.ts): no entry here, no public description.
 *
 * The LIST of sites is not kept here — it is derived from apps.conf by
 * scripts/generate-fleet-sites.ts, because a hand-kept list drifted (it named a
 * host that had been renamed and missed twelve that were live). What apps.conf
 * cannot say is how a site describes itself; that is this file's only job.
 *
 * `name` and `blurb` are each site's OWN words, condensed from its title and
 * meta description. Nothing here describes a site in terms it does not use.
 * A site missing from this map is still listed — by its register name, with no
 * blurb — so adding copy is an improvement, never a precondition.
 *
 * `host` (optional) links the listing to another of the site's own apps.conf
 * hosts than the first; the generator refuses a host the app does not serve.
 */
export const FLEET_SITE_COPY: Readonly<
  Record<string, { name: string; blurb: string; host?: string }>
> = {
  loki: {
    name: "Loki",
    blurb: "Tell Loki what you want, in plain words: it builds it, puts it online and improves it.",
  },
  bitbaum: {
    name: "bitbaum",
    blurb: "A studio in Zürich, and a place for builders who work with agents.",
  },
  skif: { name: "Skif", blurb: "Safety and freedom, from every side." },
  klangy: { name: "DJoyride", blurb: "Say what you feel and hear it." },
  orangecat: { name: "OrangeCat", blurb: "Fund, lend, invest, and coordinate with any identity." },
  "aoz-begleitung": {
    name: "AOZ Begleitung",
    blurb: "Gemeinsam wohnen — kompatibilitätsbasierte Wohnplatzierung.",
  },
  biaslens: {
    name: "BiasLens",
    blurb: "Explore questions, inspect the evidence, challenge the explanations.",
  },
  botsmann: { name: "Botsmann", blurb: "Private AI that works with your own documents." },
  "camille-boulangerie": {
    name: "Camille",
    blurb: "Französische Boulangerie am Limmatquai. Demo, fiktives Geschäft.",
  },
  causius: {
    name: "Causius",
    blurb: "Bring the letter: it finds the rules, keeps your deadlines and drafts the reply.",
  },
  datacat: { name: "datacat", blurb: "KI-gestützter Formular-Editor für jede Branche." },
  diplodoctor: {
    name: "Diplodoctor",
    blurb: "Your health in one place: add a lab report and see what it says, in plain words.",
  },
  evig: { name: "evig", blurb: "Refurbished IT kaufen und Reparaturwerkstätten finden." },
  kivvi: { name: "kivvi", blurb: "Open-Source-ERP für Kreislaufbetriebe." },
  petvity: { name: "Petvity", blurb: "Track your pet's health, vets, sitters and essentials." },
  printcraft: { name: "Printcraft", blurb: "Turn photos into artwork printed on real surfaces." },
  "reparaturbonus-zh": {
    name: "Reparaturbonus",
    blurb: "Werkstatt finden und den Reparaturbonus der Stadt nutzen.",
  },
  "revamp-info": {
    name: "Hirnli",
    blurb: "Die richtigen Stiftungen finden. Mit Belegen überzeugen.",
    host: "hirnli.orangecat.ch",
  },
  "sbb-fundbuero": { name: "SBB Fundbüro", blurb: "Verlorene Gegenstände melden — Konzeptdemo." },
  solon: { name: "Solon", blurb: "Bitcoin-native governance for the digital age." },
  "surf-your-life": { name: "Surf Your Life", blurb: "Psychiatry-led burnout recovery in Zürich." },
  tlonix: {
    name: "Tlonix",
    blurb: "A Linux distribution built on NixOS: every change can be rolled back.",
  },
  vitareba: {
    name: "Vita",
    blurb: "Metabolische Psychiatrie und systemische Longevity, Zürich.",
  },
  heidi: { name: "Heidi", blurb: "Schweizerdeutsch verstehen. Wir fangen mit Zürichdeutsch an." },
  substrata: {
    name: "Substrata",
    blurb: "Open research on the physical chokepoints between here and a singularity.",
  },
  "s-ink": { name: "S-Ink Tattoo", blurb: "Tattoo studio in Zürich." },
};
