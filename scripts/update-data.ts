// Downloads the IP databases into data/. Run: npm run update:data, then restart the server.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { Reader } from "maxmind";
import { download } from "./download.ts";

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
async function database(name: string) {
  const now = new Date();
  const url = (monthsAgo: number) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo)).toISOString().slice(0, 7);
    return `https://download.db-ip.com/free/dbip-${name}-lite-${month}.mmdb.gz`;
  };
  const file = gunzipSync(await download(url(0)).catch(() => download(url(1))));
  new Reader(file); // throws on a broken database
  return file;
}

async function list(path: string, minLines: number) {
  const file = await download(`${LISTS}/${path}`);
  const lines = file.toString().split("\n").filter((line) => /^[\da-f.:]+\/\d+$/i.test(line.trim())).length;
  if (lines < minLines) throw new Error(`${path} has only ${lines} ranges; data not updated`);
  return file;
}

/** Official ranges of every crawler. A list that fails keeps its previous ranges. */
async function crawlers() {
  const previous: Record<string, string[]> = await readFile(new URL("crawlers.json", DATA), "utf8").then(JSON.parse, () => ({}));
  const entries = await Promise.all(
    Object.entries(CRAWLERS).map(async ([name, url]) => {
      try {
        const { prefixes } = JSON.parse((await download(url)).toString()) as {
          prefixes: { ipv4Prefix?: string; ipv6Prefix?: string }[];
        };
        const ranges = prefixes.map((prefix) => prefix.ipv4Prefix ?? prefix.ipv6Prefix).filter((range) => range !== undefined);
        if (!ranges.length) throw new Error(`${url} is empty`);
        return [name, ranges];
      } catch (error) {
        console.warn(`${name}: ${(error as Error).message}; ${previous[name] ? "kept the previous ranges" : "no ranges"}`);
        return [name, previous[name] ?? []];
      }
    }),
  );
  return JSON.stringify(Object.fromEntries(entries));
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
  }).map(async ([name, file]) => [name, await file] as const),
);

await mkdir(DATA, { recursive: true });
for (const [name, file] of files) {
  await writeFile(new URL(`${name}.tmp`, DATA), file);
  await rename(new URL(`${name}.tmp`, DATA), new URL(name, DATA));
}
console.log(`Updated ${files.length} files`);
