import { toBlockList } from "../src/ip.js";

// Announcements seen by only a few RIPE peers are leaks or mistakes.
const MIN_PEERS = 10;

const toNumber = (ip) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
const toIp = (n) => [24, 16, 8, 0].map((shift) => Math.floor(n / 2 ** shift) % 256).join(".");

/**
 * Builds the Iranian ranges from the RIPE registry and routing dumps (as text).
 * The network that announces an address decides: Iranian network, Iranian address. The registry
 * decides only for addresses nobody announces. Registration alone is wrong both ways:
 * 5.160.0.0/16 is registered in the UAE but used in Iran, and some Iranian ranges are leased abroad.
 */
export function buildIranRanges(registry, routesIpv4, routesIpv6) {
  const registered = registry
    .split("\n")
    .map((line) => line.split("|"))
    .filter(([, country, , , , , status]) => country === "IR" && (status === "allocated" || status === "assigned"))
    .map(([, , type, start, value]) => ({ type, start, value: Number(value) }));

  const iranianAsns = new Set(
    registered
      .filter(({ type }) => type === "asn")
      .flatMap(({ start, value }) => Array.from({ length: value }, (_, i) => String(Number(start) + i))),
  );

  /** Lines are `origin ASN <tab> prefix <tab> number of peers`. Larger ranges first, Iranian last among equals. */
  const parseRoutes = (routes, minPrefix, maxPrefix) =>
    routes
      .split("\n")
      .map((line) => line.split("\t"))
      .filter(([asn, , peers]) => /^\d+$/.test(asn) && Number(peers) >= MIN_PEERS)
      .map(([asn, cidr]) => {
        const [address, prefix] = cidr.split("/");
        return { address, prefix: Number(prefix), iranian: iranianAsns.has(asn) };
      })
      .filter(({ prefix }) => prefix >= minPrefix && prefix <= maxPrefix)
      .sort((a, b) => a.prefix - b.prefix || a.iranian - b.iranian);

  // One cell per /24. Later, more specific routes overwrite earlier ones, as in real routing.
  const cells = new Uint8Array(2 ** 24 + 1);
  for (const { start, value } of registered.filter(({ type }) => type === "ipv4")) {
    cells.fill(1, toNumber(start) / 256, (toNumber(start) + value) / 256);
  }
  for (const { address, prefix, iranian } of parseRoutes(routesIpv4, 8, 24)) {
    const first = toNumber(address) / 256;
    cells.fill(iranian ? 1 : 0, first, first + 2 ** (24 - prefix));
  }
  const ipv4 = [];
  for (let cell = 0, first = -1; cell < cells.length; cell++) {
    if (cells[cell] && first < 0) first = cell;
    if (!cells[cell] && first >= 0) {
      ipv4.push([toIp(first * 256), toIp(cell * 256 - 1)]);
      first = -1;
    }
  }

  // IPv6 is too large for cells: keep the Iranian ranges, plus the foreign routes inside them.
  // shortcut: an Iranian route inside a foreign one keeps the whole foreign one Iranian, fix if RIPE shows such cases.
  const routes = parseRoutes(routesIpv6, 16, 48);
  const cidr = ({ address, prefix }) => `${address}/${prefix}`;
  const iranian = new Set([
    ...registered.filter(({ type }) => type === "ipv6").map(({ start, value }) => `${start}/${value}`),
    ...routes.filter((route) => route.iranian).map(cidr),
  ]);
  const iranianList = toBlockList(iranian);
  const iranianRoutes = routes.filter((route) => route.iranian);
  const ipv6Foreign = routes
    .filter((route) => !route.iranian && iranianList.check(route.address, "ipv6"))
    .filter((route) => {
      const list = toBlockList([cidr(route)]);
      return !iranianRoutes.some(({ address, prefix }) => prefix >= route.prefix && list.check(address, "ipv6"));
    })
    .map(cidr);

  return { ipv4, ipv6: [...iranian], ipv6Foreign };
}
