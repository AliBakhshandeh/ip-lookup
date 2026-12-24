# ip-lookup

A self-hosted IP lookup service in the style of [ipwho.is](https://ipwho.is). It returns the location and network
of an IP, and tells whether it is Iranian, a known VPN, a Tor exit, a datacenter or a crawler.

It runs on Node.js with one dependency (`maxmind`). All data is kept in memory, so no database server is needed
and no visitor IP is sent to a third party.

## Run

Needs Node.js 22 or later.

```bash
npm install
npm run update:data   # downloads about 90 MB into data/
npm start             # PORT, default 4000
```

With Docker (the data is copied into the image, so download it first):

```bash
npm run update:data
docker build -t ip-lookup .
docker run --rm -p 4000:4000 ip-lookup
```

Use `--build-arg NODE_IMAGE=...` to take the Node.js image from another registry.

## API

- `GET /` describes the caller's IP
- `GET /<ip>` describes the given IPv4 or IPv6 address

`GET /66.249.66.1`:

```json
{
  "ip": "66.249.66.1",
  "success": true,
  "type": "IPv4",
  "is_iran": false,
  "continent": "North America",
  "continent_code": "NA",
  "country": "United States",
  "country_code": "US",
  "region": "California",
  "city": "Mountain View",
  "latitude": 37.4225,
  "longitude": -122.085,
  "is_eu": false,
  "flag": {
    "emoji": "🇺🇸"
  },
  "connection": {
    "asn": 15169,
    "org": "Google LLC"
  },
  "security": {
    "vpn": false,
    "tor": false,
    "datacenter": true,
    "anonymous": false
  },
  "crawler": {
    "detected": true,
    "name": "Googlebot",
    "verified": true
  }
}
```

| Field | Meaning |
| --- | --- |
| `is_iran` | Announced on the internet by an Iranian network, or registered to Iran and announced by nobody. It can differ from `country_code`; for Iran, use `is_iran`. |
| `security.vpn` | In a known VPN network. `false` means "not on the list", not "no VPN". |
| `security.tor` | A Tor exit node (IPv4 only). |
| `security.datacenter` | In a hosting network. Only a hint: companies and cloud desktops use these too. |
| `security.anonymous` | `vpn` or `tor`. |
| `crawler.verified` | `true`: the IP is on the list the crawler's operator publishes. `false`: only the User-Agent of a `GET /` caller claims it, and anyone can fake that. |

An invalid address returns status 400. A private or reserved address returns `"success": false`.

### Limits

- VPNs on residential IPs or on unlisted servers are not detected.
- An Iranian user behind a foreign VPN has `is_iran: false`.
- City and coordinates are approximate.
- There is no rate limit. Put the service behind a gateway that has one.

### Behind a proxy

`X-Forwarded-For` and `X-Real-IP` are trusted only when the connection comes from an internal address. The
rightmost public address is used. A CDN with public IPs must be unwrapped by your proxy first, or the CDN's own IP
is reported.

## Data

The data is not in this repository: it changes often, and it belongs to its publishers. `npm run update:data`
downloads everything into `data/`:

| File | Used for | Source | Changes |
| --- | --- | --- | --- |
| `city.mmdb` | country, region, city, coordinates | [DB-IP City Lite](https://db-ip.com/db/download/ip-to-city-lite) | monthly |
| `asn.mmdb` | `connection` | [DB-IP ASN Lite](https://db-ip.com/db/download/ip-to-asn-lite) | monthly |
| `iran.json` | `is_iran` | RIPE NCC [registry](https://ftp.ripe.net/pub/stats/ripencc/) and [routing dumps](https://www.ris.ripe.net/dumps/) | daily |
| `vpn-ipv4.txt`, `vpn-ipv6.txt` | `security.vpn` | [X4BNet/lists_vpn](https://github.com/X4BNet/lists_vpn) | often |
| `datacenter-ipv4.txt`, `datacenter-ipv6.txt` | `security.datacenter` | [X4BNet/lists_vpn](https://github.com/X4BNet/lists_vpn) | often |
| `tor-ipv4.txt` | `security.tor` | [X4BNet/lists_torexit](https://github.com/X4BNet/lists_torexit) | often |
| `crawlers.json` | `crawler` | Lists published by Google, Bing, DuckDuckGo, Apple, OpenAI, Anthropic, Perplexity, Mistral and Ahrefs. The URLs are in [`scripts/update-data.js`](scripts/update-data.js). | often |

Run the update daily, then restart the service. Every file is checked before any is replaced, so a failed download
keeps the old data. A crawler list that fails keeps only its own previous ranges.

### Attribution

[IP Geolocation by DB-IP](https://db-ip.com), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Pages that show results from this service must carry this
link. The other sources have their own terms; check them before you redistribute the data or an image that contains it.

## Test

```bash
npm test
```
