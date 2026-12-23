// Which web addresses a program can reach without `--allow-web`: public ones.
//
// An address on this computer or its network can be something never meant
// for a stranger's program: a router's settings, a tool you're building, or
// the page that hands a cloud server its passwords.

import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";
import type { NoAnswer } from "../src/host.js";

const HINT = "If you trust this program with that, allow it: tide run --allow-web <file.tide>";

/** Why a request was never made. Not a failure for `else`: only the person running the program can allow it. */
export function notAllowed(reason: string): NoAnswer {
  return Object.assign(new Error(reason), { blocked: true, hint: HINT });
}

/** Every address that isn't on the public internet. An IPv4 address written as IPv6 (`::ffff:127.0.0.1`) counts too. */
const PRIVATE = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], // "this computer"
  ["10.0.0.0", 8], // home and office networks
  ["100.64.0.0", 10], // networks inside internet providers
  ["127.0.0.0", 8], // this computer
  ["169.254.0.0", 16], // devices nearby, and cloud servers' credentials
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3], // to many computers at once, or reserved
] as const) {
  PRIVATE.addSubnet(address, prefix, "ipv4");
}
for (const [address, prefix] of [
  ["::", 96], // this computer
  ["fc00::", 7], // home and office networks
  ["fe80::", 10], // devices nearby
  ["ff00::", 8], // to many computers at once
] as const) {
  PRIVATE.addSubnet(address, prefix, "ipv6");
}

/** Whether an address like "192.168.1.1" or "::1" is on this computer or its network. */
export function isPrivate(address: string): boolean {
  return PRIVATE.check(address, address.includes(":") ? "ipv6" : "ipv4");
}

/**
 * Refuses a web address that leads to a private one. The name is looked up
 * first, since any name can be made to point anywhere.
 */
export async function requirePublic({ hostname }: URL): Promise<void> {
  // A URL writes an IPv6 address in brackets.
  const found = await lookup(hostname.replace(/^\[|\]$/g, ""), { all: true });
  if (found.some(({ address }) => isPrivate(address))) {
    throw notAllowed("it's on your own computer or network, not the public web");
  }
}
