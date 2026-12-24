import { BlockList, isIP } from "node:net";

export const family = (ip) => (isIP(ip) === 6 ? "ipv6" : "ipv4");

/** Builds a BlockList from lines of `address/prefix`. */
export function toBlockList(lines) {
  const list = new BlockList();
  for (const line of lines) {
    const [address, prefix] = line.trim().split("/");
    if (isIP(address)) list.addSubnet(address, Number(prefix ?? (isIP(address) === 6 ? 128 : 32)), family(address));
  }
  return list;
}

/** Turns the ranges in data/iran.json into a check for one IP. */
export function toIranCheck({ ipv4, ipv6, ipv6Foreign }) {
  const iran = toBlockList(ipv6);
  for (const [first, last] of ipv4) iran.addRange(first, last, "ipv4");
  const foreign = toBlockList(ipv6Foreign);
  return (ip) => iran.check(ip, family(ip)) && !foreign.check(ip, family(ip));
}

const reserved = toBlockList([
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
  "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
  "203.0.113.0/24", "224.0.0.0/3", "::/127", "fc00::/7", "fe80::/10", "ff00::/8", "2001:db8::/32",
]);

export const isReserved = (ip) => reserved.check(ip, family(ip));

/** A plain IP without the IPv4-mapped prefix, or null when invalid. */
export function normalizeIp(value) {
  const ip = (value ?? "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
  return isIP(ip) && !ip.includes("%") ? ip : null;
}

/**
 * The visitor's IP. Forwarded headers count only when the connection comes from an
 * internal address (our gateway); anyone else could forge them. Read from the right:
 * each proxy appends the address it saw, the left side is whatever the visitor sent.
 */
export function getClientIp(remoteAddress, headers) {
  const remote = normalizeIp(remoteAddress);
  if (!remote || !isReserved(remote)) return remote;
  const forwarded = (headers["x-forwarded-for"] ?? "").split(",").reverse();
  for (const value of [...forwarded, headers["x-real-ip"]]) {
    const ip = normalizeIp(value);
    if (ip && !isReserved(ip)) return ip;
  }
  return remote;
}
