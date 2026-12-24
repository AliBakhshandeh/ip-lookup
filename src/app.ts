import { createServer } from "node:http";
import { getClientIp, normalizeIp } from "./ip.ts";
import { lookup, type Data } from "./lookup.ts";

/** GET / describes the caller's IP, GET /<ip> describes that IP. */
export function createApp(data: Data) {
  return createServer((req, res) => {
    const send = (status: number, body: object) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Access-Control-Allow-Origin": "*",
      });
      res.end(JSON.stringify(body));
    };

    if (req.method !== "GET") return send(405, { success: false, message: "Method not allowed" });

    const target = (req.url ?? "/").replace(/\?.*/s, "").slice(1);
    // Some clients percent-encode the colons of an IPv6 address.
    const ip = target
      ? normalizeIp(target.replace(/%3a/gi, ":"))
      : getClientIp(req.socket.remoteAddress, req.headers);
    if (!ip) return send(400, { ip: target, success: false, message: "Invalid IP address" });

    send(200, lookup(ip, data, target ? undefined : req.headers["user-agent"]));
  });
}
