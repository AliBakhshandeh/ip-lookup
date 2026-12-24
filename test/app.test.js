import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { toCrawlers } from "../src/lookup.js";
import { getClientIp, toBlockList, toIranCheck } from "../src/ip.js";

const geo = {
  continent: { code: "EU", names: { en: "Europe" } },
  country: { iso_code: "DE", is_in_european_union: true, names: { en: "Germany" } },
  city: { names: { en: "Berlin" } },
};
const data = {
  city: { get: (ip) => (ip === "5.5.5.5" ? geo : null) },
  asn: { get: () => ({ autonomous_system_number: 64500, autonomous_system_organization: "Test Net" }) },
  vpn: toBlockList(["5.5.5.0/24", "2a00::/32"]),
  datacenter: toBlockList(["8.8.8.0/24"]),
  tor: toBlockList(["9.9.9.9/32"]),
  iran: toIranCheck({ ipv4: [["2.144.0.0", "2.147.255.255"]], ipv6: ["2a01:5ec0::/32"], ipv6Foreign: ["2a01:5ec0:9::/48"] }),
  crawlers: toCrawlers({ Googlebot: ["66.249.64.0/27"], Bingbot: ["157.55.39.0/24"] }),
};
const server = createApp(data);
const get = async (path, options) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
  return { status: res.status, body: await res.json() };
};
before(() => new Promise((resolve) => server.listen(0, "127.0.0.1", resolve)));
after(() => server.close());

test("describes a requested IP", async () => {
  const { body } = await get("/5.5.5.5");
  assert.equal(body.country_code, "DE");
  assert.equal(body.flag.emoji, "🇩🇪");
  assert.equal(body.is_eu, true);
  assert.equal(body.connection.asn, 64500);
  assert.deepEqual(body.security, { vpn: true, tor: false, datacenter: false, anonymous: true });
});

test("describes the caller, using the address the gateway saw", async () => {
  const { body } = await get("/", { headers: { "x-forwarded-for": "1.1.1.1, 9.9.9.9, 10.0.0.5" } });
  assert.equal(body.ip, "9.9.9.9");
  assert.equal(body.security.tor, true);
});

test("a datacenter IP alone is not called anonymous, and missing geo data is null", async () => {
  const { body } = await get("/8.8.8.8");
  assert.deepEqual(body.security, { vpn: false, tor: false, datacenter: true, anonymous: false });
  assert.equal(body.country, null);
});

test("verifies crawlers by IP and reports a User-Agent claim as unverified", async () => {
  assert.deepEqual((await get("/66.249.64.1")).body.crawler, { detected: true, name: "Googlebot", verified: true });
  assert.deepEqual((await get("/157.55.39.1")).body.crawler, { detected: true, name: "Bingbot", verified: true });

  const claim = async (userAgent) =>
    (await get("/", { headers: { "x-forwarded-for": "5.5.5.5", "user-agent": userAgent } })).body.crawler;
  const none = { detected: false, name: null, verified: false };
  for (const [userAgent, name] of [
    ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Googlebot"],
    ["Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)", "YandexBot"],
    ["facebookexternalhit/1.1", "facebookexternalhit"],
  ]) assert.deepEqual(await claim(userAgent), { detected: true, name, verified: false });
  assert.deepEqual(await claim("Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/120.0 Mobile Safari/537.36"), none);

  // A looked-up IP must not inherit the User-Agent of whoever asks.
  assert.deepEqual((await get("/5.5.5.5", { headers: { "user-agent": "Googlebot/2.1" } })).body.crawler, none);
});

test("is_iran covers the first and last address of a range, and nothing after it", async () => {
  for (const ip of ["2.144.0.0", "2.147.255.255", "::ffff:2.144.0.1", "2a01:5ec0::1"]) {
    assert.equal((await get(`/${ip}`)).body.is_iran, true, ip);
  }
  for (const ip of ["2.143.255.255", "2.148.0.0", "2a01:5ec1::1", "2a01:5ec0:9::1"]) {
    assert.equal((await get(`/${ip}`)).body.is_iran, false, ip);
  }
});

test("supports IPv6, also percent-encoded", async () => {
  for (const path of ["/2a00::1", "/2a00%3A%3A1"]) {
    const { body } = await get(path);
    assert.equal(body.type, "IPv6");
    assert.equal(body.security.vpn, true);
  }
});

test("rejects invalid and reserved addresses", async () => {
  assert.equal((await get("/not-an-ip")).status, 400);
  assert.equal((await get("/%E0%A4%A")).status, 400);
  assert.equal((await get("/192.168.1.1")).body.message, "Reserved range");
  assert.equal((await get("/", { method: "POST" })).status, 405);
});

test("ignores forwarded headers from a direct public connection", () => {
  assert.equal(getClientIp("::ffff:5.5.5.5", { "x-forwarded-for": "1.1.1.1" }), "5.5.5.5");
});
