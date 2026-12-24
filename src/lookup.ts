import { readFile } from "node:fs/promises";
import type { BlockList } from "node:net";
import { open, type AsnResponse, type CityResponse, type Reader } from "maxmind";
import { family, isReserved, toBlockList } from "./ip.ts";

type Crawlers = [name: string, list: BlockList][];

export interface Data {
  city: Pick<Reader<CityResponse>, "get">;
  asn: Pick<Reader<AsnResponse>, "get">;
  vpn: BlockList;
  datacenter: BlockList;
  tor: BlockList;
  crawlers: Crawlers;
}

export type LookupResult = LookupSuccess | { ip: string; success: false; message: string };

export interface LookupSuccess {
  ip: string;
  success: true;
  type: "IPv4" | "IPv6";
  continent: string | null;
  continent_code: string | null;
  country: string | null;
  country_code: string | null;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  is_eu: boolean;
  flag: { emoji: string | null };
  connection: { asn: number | null; org: string | null };
  security: { vpn: boolean; tor: boolean; datacenter: boolean; anonymous: boolean };
  crawler: { detected: boolean; name: string | null; verified: boolean };
}

const DATA = new URL("../data/", import.meta.url);

export async function loadData(): Promise<Data> {
  const path = (name: string) => new URL(name, DATA);
  const list = async (...names: string[]) => {
    const files = await Promise.all(names.map((name) => readFile(path(name), "utf8")));
    return toBlockList(files.join("\n").split("\n"));
  };
  const [city, asn, vpn, datacenter, tor, crawlers] = await Promise.all([
    open<CityResponse>(path("city.mmdb").pathname),
    open<AsnResponse>(path("asn.mmdb").pathname),
    list("vpn-ipv4.txt", "vpn-ipv6.txt"),
    list("datacenter-ipv4.txt", "datacenter-ipv6.txt"),
    list("tor-ipv4.txt"),
    readFile(path("crawlers.json"), "utf8").then(JSON.parse),
  ]);
  return { city, asn, vpn, datacenter, tor, crawlers: toCrawlers(crawlers) };
}

/** Turns `{ name: ["address/prefix"] }` into `[name, BlockList]` pairs. */
export const toCrawlers = (ranges: Record<string, string[]>): Crawlers =>
  Object.entries(ranges).map(([name, lines]) => [name, toBlockList(lines)]);

// CUBOT is an Android phone brand, not a bot.
const CRAWLER_AGENT = /(?!cubot)\b[\w.-]*(?:bot|crawler|spider|slurp|externalhit|externalagent)\b/i;

/** `verified` means the IP is on the operator's own list; a User-Agent alone can be faked. */
function detectCrawler(listed: (list: BlockList) => boolean, crawlers: Crawlers, userAgent?: string) {
  const verified = crawlers.find(([, list]) => listed(list))?.[0];
  const name = verified ?? userAgent?.match(CRAWLER_AGENT)?.[0] ?? null;
  return { detected: name !== null, name, verified: verified !== undefined };
}

const flagEmoji = (code: string) => String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));

/** Describes a valid IP; `userAgent` is given only when the IP is the caller's. Field names follow ipwho.is; `security` and `crawler` are our additions. */
export function lookup(ip: string, data: Data, userAgent?: string): LookupResult {
  if (isReserved(ip)) return { ip, success: false, message: "Reserved range" };

  const geo = data.city.get(ip);
  const network = data.asn.get(ip);
  const listed = (list: BlockList) => list.check(ip, family(ip));
  const vpn = listed(data.vpn);
  const tor = listed(data.tor);
  const countryCode = geo?.country?.iso_code ?? null;

  return {
    ip,
    success: true,
    type: family(ip) === "ipv6" ? "IPv6" : "IPv4",
    continent: geo?.continent?.names?.en ?? null,
    continent_code: geo?.continent?.code ?? null,
    country: geo?.country?.names?.en ?? null,
    country_code: countryCode,
    region: geo?.subdivisions?.[0]?.names?.en ?? null,
    city: geo?.city?.names?.en ?? null,
    latitude: geo?.location?.latitude ?? null,
    longitude: geo?.location?.longitude ?? null,
    is_eu: geo?.country?.is_in_european_union ?? false,
    flag: { emoji: countryCode && flagEmoji(countryCode) },
    connection: {
      asn: network?.autonomous_system_number ?? null,
      org: network?.autonomous_system_organization ?? null,
    },
    // A datacenter IP is only a hint: company networks and cloud desktops use them too.
    security: { vpn, tor, datacenter: listed(data.datacenter), anonymous: vpn || tor },
    crawler: detectCrawler(listed, data.crawlers, userAgent),
  };
}
