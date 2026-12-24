// Downloads the IP databases into data/. Run: npm run update:data, then restart the server.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { Reader } from "maxmind";
import { download } from "./download.js";
import { buildIranRanges } from "./iran-ranges.js";

const DATA = new URL("../data/", import.meta.url);
const LISTS = "https://raw.githubusercontent.com/X4BNet";
const GOOGLE = "https://developers.google.com/static/crawling/ipranges";
const CRAWLERS = {
  Googlebot: `${GOOGLE}/common-crawlers.json`,
  "Google special crawler": `${GOOGLE}/special-crawlers.json`,
  // Not user-triggered-fetchers.json: that one covers fetchers run by Google's customers.
  "Google user-triggered fetcher": `${GOOGLE}/user-triggered-fetchers-google.json`,
  Bingbot: "https://www.bing.com/toolbox/bingbot.json",
  DuckDuckBot: "https://duckduckgo.com/duckduckbot.json",
  Applebot: "https://search.developer.apple.com/applebot.json",
  GPTBot: "https://openai.com/gptbot.json",
  "OAI-SearchBot": "https://openai.com/searchbot.json",
  "ChatGPT-User": "https://openai.com/chatgpt-user.json",
  ClaudeBot: "https://claude.com/crawling/bots.json",
  PerplexityBot: "https://www.perplexity.ai/perplexitybot.json",
  "MistralAI-User": "https://mistral.ai/mistralai-user-ips.json",
  AhrefsBot: "https://api.ahrefs.com/v3/public/crawler-ip-ranges",
};

/** DB-IP publishes monthly; early in a month only the previous file exists. */
async function database(name) {
  const now = new Date();
  const url = (monthsAgo) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo)).toISOString().slice(0, 7);
    return `https://download.db-ip.com/free/dbip-${name}-lite-${month}.mmdb.gz`;
  };
  const file = gunzipSync(await download(url(0)).catch(() => download(url(1))));
  new Reader(file); // throws on a broken database
  return file;
}

async function list(path, minLines) {
  const file = await download(`${LISTS}/${path}`);
  const lines = file.toString().split("\n").filter((line) => /^[\da-f.:]+\/\d+$/i.test(line.trim())).length;
  if (lines < minLines) throw new Error(`${path} has only ${lines} ranges; data not updated`);
  return file;
}

/** Official ranges of every crawler. A list that fails keeps its previous ranges. */
async function crawlers() {
  const previous = await readFile(new URL("crawlers.json", DATA), "utf8").then(JSON.parse, () => ({}));
  const entries = await Promise.all(
    Object.entries(CRAWLERS).map(async ([name, url]) => {
      try {
        const { prefixes } = JSON.parse(await download(url));
        const ranges = prefixes.map((prefix) => prefix.ipv4Prefix ?? prefix.ipv6Prefix).filter(Boolean);
        if (!ranges.length) throw new Error(`${url} is empty`);
        return [name, ranges];
      } catch (error) {
        console.warn(`${name}: ${error.message}; ${previous[name] ? "kept the previous ranges" : "no ranges"}`);
        return [name, previous[name] ?? []];
      }
    }),
  );
  return JSON.stringify(Object.fromEntries(entries));
}

/** Iranian ranges, built from the RIPE NCC registry and routing dumps. */
async function iran() {
  const [registry, routesIpv4, routesIpv6] = await Promise.all([
    download("https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest"),
    download("https://www.ris.ripe.net/dumps/riswhoisdump.IPv4.gz").then(gunzipSync),
    download("https://www.ris.ripe.net/dumps/riswhoisdump.IPv6.gz").then(gunzipSync),
  ]);
  const ranges = buildIranRanges(registry.toString(), routesIpv4.toString(), routesIpv6.toString());

  // A truncated download would report Iranian users as foreign.
  const toNumber = (ip) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
  const total = ranges.ipv4.reduce((sum, [first, last]) => sum + toNumber(last) - toNumber(first) + 1, 0);
  if (total < 10_000_000 || ranges.ipv6.length < 400) {
    throw new Error(`Only ${total} IPv4 addresses and ${ranges.ipv6.length} IPv6 ranges for Iran; data not updated`);
  }
  return JSON.stringify(ranges);
}

// Everything is checked before anything is written, so a bad download keeps the old data.
const files = await Promise.all(
  Object.entries({
    "city.mmdb": database("city"),
    "asn.mmdb": database("asn"),
    "vpn-ipv4.txt": list("lists_vpn/main/output/vpn/ipv4.txt", 1000),
    "vpn-ipv6.txt": list("lists_vpn/main/output/vpn/ipv6.txt", 100),
    "datacenter-ipv4.txt": list("lists_vpn/main/output/datacenter/ipv4.txt", 10_000),
    "datacenter-ipv6.txt": list("lists_vpn/main/output/datacenter/ipv6.txt", 1000),
    "tor-ipv4.txt": list("lists_torexit/main/ipv4.txt", 100),
    "crawlers.json": crawlers(),
    "iran.json": iran(),
  }).map(async ([name, file]) => [name, await file]),
);

await mkdir(DATA, { recursive: true });
for (const [name, file] of files) {
  await writeFile(new URL(`${name}.tmp`, DATA), file);
  await rename(new URL(`${name}.tmp`, DATA), new URL(name, DATA));
}
console.log(`Updated ${files.length} files`);
