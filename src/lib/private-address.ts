/**
 * isPrivateAddress — "is this IP something a server-side fetch must never
 * touch": loopback, RFC 1918, link-local / cloud metadata, CGNAT, ULA,
 * multicast, reserved, and v4-mapped v6 forms of all of them.
 *
 * Ported from bitbaum/orangecat src/lib/security/private-address.ts, where
 * it is the one implementation behind the Cat's website reader; the IPv6
 * part here also judges NAT64, 6to4, IPv4-compatible and SIIT forms by the
 * IPv4 they carry, and fails closed on an IPv6 that does not parse (2026-12-06,
 * hotfix item 3b). Port that back to orangecat. Loki's
 * first server-side fetch of a stranger-supplied address is the site
 * consultation (lib/site-consult/fetch-page.ts). Keep the two in step: a range
 * added to one and not the other is a silent SSRF hole.
 *
 * Fail-closed: any string that is not a well-formed address counts as private.
 */

/**
 * The eight 16-bit groups of an IPv6 address, or null when it is not one.
 * Accepts brackets, a zone (`%eth0`), `::` and a dotted IPv4 tail.
 */
export function parseIpv6(input: string): number[] | null {
  let addr = input
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  const zone = addr.indexOf("%");
  if (zone >= 0) addr = addr.slice(0, zone);
  if (!addr.includes(":")) return null;
  const tail = addr.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const o = tail[2]!.split(".").map(Number);
    if (o.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
    addr = `${tail[1]}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const group = (part: string) => (part === "" ? [] : part.split(":"));
  const head = group(halves[0]!);
  const rest = halves.length === 2 ? group(halves[1]!) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const out: number[] = [];
  for (const g of all) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

const dotted = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/**
 * The IPv4 address an IPv6 address carries, in the forms a host or a
 * translator actually routes to that IPv4: v4-mapped `::ffff:a.b.c.d`, SIIT
 * `::ffff:0:a.b.c.d`, IPv4-compatible `::a.b.c.d`, NAT64 `64:ff9b::a.b.c.d`
 * and 6to4 `2002:aabb:ccdd::`. Null for any other address.
 */
export function embeddedIpv4(groups: readonly number[]): string | null {
  const zero = (from: number, to: number) => groups.slice(from, to).every((g) => g === 0);
  if (zero(0, 5) && groups[5] === 0xffff) return dotted(groups[6]!, groups[7]!); // mapped
  if (zero(0, 4) && groups[4] === 0xffff && groups[5] === 0) return dotted(groups[6]!, groups[7]!); // SIIT
  if (zero(0, 6) && !(groups[6] === 0 && groups[7]! <= 1)) return dotted(groups[6]!, groups[7]!); // compatible
  if (groups[0] === 0x64 && groups[1] === 0xff9b && zero(2, 6))
    return dotted(groups[6]!, groups[7]!); // NAT64
  if (groups[0] === 0x2002) return dotted(groups[1]!, groups[2]!); // 6to4
  return null;
}

export function isPrivateAddress(ip: string): boolean {
  const addr = ip.trim().toLowerCase();

  // IPv6. Every form that carries an IPv4 (v4-mapped, SIIT, IPv4-compatible,
  // NAT64 64:ff9b::/96, 6to4 2002::/16) is judged by the IPv4 it carries: a
  // translator or tunnel delivers `64:ff9b::7f00:1` to 127.0.0.1. Dotted and
  // hex spellings alike (`new URL` turns `[::ffff:10.0.0.1]` into
  // `[::ffff:a00:1]`). An address that does not parse is private.
  if (addr.includes(":")) {
    const groups = parseIpv6(addr);
    if (!groups) return true;
    const v4 = embeddedIpv4(groups);
    if (v4) return isPrivateAddress(v4);
    const first = groups[0]!;
    return (
      groups.every((g, i) => g === 0 || (i === 7 && g === 1)) || // :: unspecified, ::1 loopback
      (first === 0x64 && groups[1] === 0xff9b && groups[2] === 1) || // 64:ff9b:1::/48 local NAT64
      (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
      (first & 0xfe00) === 0xfc00 || // unique-local fc00::/7
      (first & 0xffc0) === 0xfec0 || // deprecated site-local fec0::/10
      (first & 0xff00) === 0xff00 // multicast ff00::/8
    );
  }

  // IPv4
  const octets = addr.split(".").map(Number);
  if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
    return true; // not a well-formed IPv4 — refuse rather than guess
  }
  const [a, b, c] = octets;
  return (
    a === 0 || // 0.0.0.0/8 "this network"
    a === 10 || // 10.0.0.0/8 private
    a === 127 || // 127.0.0.0/8 loopback
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
    (a === 169 && b === 254) || // 169.254.0.0/16 link-local (cloud metadata!)
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 private
    // 192.0.0.0/24 special + 192.0.2.0/24 documentation — not the rest of
    // 192.0/16: iana.org is 192.0.43.8, and the browser refused it (6 Dec 2026).
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) || // 192.168.0.0/16 private
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    a >= 224 // multicast 224/4 + reserved 240/4 + broadcast
  );
}
