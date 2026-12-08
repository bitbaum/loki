/**
 * Which addresses the server's own fetches and browsers refuse
 * (lib/private-address): every private, loopback, link-local and reserved
 * range, and nothing public next to them. 192.0.43.8 (iana.org) was refused
 * as "192.0.0.0/24" because the check read 192.0/16 (6 Dec 2026).
 */
import assert from "node:assert/strict";
import { isPrivateAddress } from "../../src/lib/private-address";

const refused = [
  "10.1.2.3",
  "127.0.0.1",
  "169.254.169.254",
  "172.16.0.1",
  "172.31.255.255",
  "192.168.1.1",
  "192.0.0.8",
  "192.0.2.1",
  "100.64.0.1",
  "198.18.0.1",
  "0.0.0.0",
  "224.0.0.1",
  "::1",
  "fe80::1",
  "fd00::1",
  "::ffff:10.0.0.1",
  "::ffff:a00:1",
  "not-an-ip",
];
const allowed = [
  "192.0.43.8", // iana.org
  "192.0.3.1",
  "192.1.0.1",
  "172.15.0.1",
  "172.32.0.1",
  "93.184.215.14",
  "104.18.24.232",
  "2001:500:88:200::8",
  "2606:4700::6812:18e8",
];
for (const ip of refused) assert.equal(isPrivateAddress(ip), true, `refused: ${ip}`);
for (const ip of allowed) assert.equal(isPrivateAddress(ip), false, `allowed: ${ip}`);
console.log(`✓ private-address: ${refused.length} refused, ${allowed.length} allowed`);
