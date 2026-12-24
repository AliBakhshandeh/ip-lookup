import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIranRanges } from "../scripts/iran-ranges.js";
import { toIranCheck } from "../src/ip.js";

const registry = [
  "ripencc|IR|asn|100|2|2010|allocated",
  "ripencc|IR|ipv4|2.0.0.0|65536|2010|allocated",
  "ripencc|IR|ipv6|2a01:1::|32|2010|allocated",
  "ripencc|DE|ipv4|3.0.0.0|65536|2010|allocated",
].join("\n");
const isIran = toIranCheck(
  buildIranRanges(
    registry,
    [
      "999\t2.0.1.0/24\t300", // leased abroad
      "999\t2.0.4.0/22\t300", // leased abroad, but one part is used in Iran
      "101\t2.0.5.0/24\t300",
      "999\t2.0.8.0/24\t300", // announced by both
      "100\t2.0.8.0/24\t300",
      "999\t2.0.9.0/24\t2", // too few peers: a leak
      "100\t5.160.0.0/16\t300", // registered elsewhere, used in Iran
    ].join("\n"),
    "999\t2a01:1:5::/48\t300\n100\t2a02:7::/32\t300",
  ),
);

test("the announcing network decides, the registry only fills the gaps", () => {
  for (const ip of ["2.0.0.1", "2.0.5.1", "2.0.8.1", "2.0.9.1", "2.0.255.255", "5.160.0.1", "2a01:1::1", "2a02:7::1"]) {
    assert.equal(isIran(ip), true, ip);
  }
  for (const ip of ["2.0.1.1", "2.0.4.1", "2.0.7.255", "2.1.0.0", "3.0.0.1", "2a01:1:5::1"]) {
    assert.equal(isIran(ip), false, ip);
  }
});
