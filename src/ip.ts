import type { IncomingHttpHeaders } from "node:http";
import { BlockList, isIP } from "node:net";

export const family = (ip: string) => (isIP(ip) === 6 ? "ipv6" : "ipv4");

/** Builds a BlockList from lines of `address/prefix`. */
export function toBlockList(lines: Iterable<string>) {
  const list = new BlockList();
  for (const line of lines) {
    const [address = "", prefix] = line.trim().split("/");
    if (isIP(address)) list.addSubnet(address, Number(prefix ?? (isIP(address) === 6 ? 128 : 32)), family(address));
  }
  return list;
}

const reserved = toBlockList([
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
  "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
  "203.0.113.0/24", "224.0.0.0/3", "::/127", "fc00::/7", "fe80::/10", "ff00::/8", "2001:db8::/32",
]);

export const isReserved = (ip: string) => reserved.check(ip, family(ip));

/** A plain IP without the IPv4-mapped prefix, or null when invalid. */
export function normalizeIp(value: string | undefined): string | null {
  const ip = (value ?? "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
  return isIP(ip) && !ip.includes("%") ? ip : null;
}

/**
 * The visitor's IP. Forwarded headers count only when the connection comes from an
 * internal address (our gateway); anyone else could forge them. Read from the right:
 * each proxy appends the address it saw, the left side is whatever the visitor sent.
 */
export function getClientIp(remoteAddress: string | undefined, headers: IncomingHttpHeaders): string | null {
  const remote = normalizeIp(remoteAddress);
  if (!remote || !isReserved(remote)) return remote;
  const forwarded = String(headers["x-forwarded-for"] ?? "").split(",").reverse();
  for (const value of [...forwarded, String(headers["x-real-ip"] ?? "")]) {
    const ip = normalizeIp(value);
    if (ip && !isReserved(ip)) return ip;
  }
  return remote;
}
