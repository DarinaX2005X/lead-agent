// The capture server's egress guard: every address Chrome would reach (the first page, each redirect,
// every subresource, websockets) goes through this proxy, which resolves the name itself and refuses
// loopback, private, link-local, CGNAT, ULA and other non-public addresses, v4 and v6.
// Run from app/sandbox: `npm test`
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { isPublicIp, assertPublicUrl, startEgressProxy } from "../capture-server.mjs";

describe("isPublicIp", () => {
  it("refuses every non-public range", () => {
    for (const ip of [
      "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "255.255.255.255", "224.0.0.1", "198.18.0.1",
      "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001::1", "ff02::1",
    ])
      assert.equal(isPublicIp(ip), false, ip);
  });
  it("accepts public unicast", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) assert.equal(isPublicIp(ip), true, ip);
  });
});

describe("assertPublicUrl", () => {
  it("refuses literals, schemes and names that resolve to private addresses", async () => {
    for (const u of ["http://127.0.0.1/", "http://[::1]/", "http://0x7f000001/", "http://2130706433/", "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd", "ftp://example.com/", "http://localhost/"])
      await assert.rejects(assertPublicUrl(u), u);
  });
});

describe("egress proxy (what Chrome's every request goes through)", () => {
  let proxy, port, target, targetPort;
  before(async () => {
    // a listener on loopback that must never be reached through the proxy
    target = http.createServer((_q, r) => r.end("SECRET")).listen(0, "127.0.0.1");
    await new Promise((r) => target.once("listening", r));
    targetPort = target.address().port;
    proxy = startEgressProxy(0);
    await new Promise((r) => proxy.once("listening", r));
    port = proxy.address().port;
  });
  after(() => {
    proxy.close();
    target.close();
  });
  const viaProxy = (url) =>
    new Promise((resolve) => {
      const req = http.request({ host: "127.0.0.1", port, method: "GET", path: url, headers: { host: new URL(url).host } }, (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => resolve({ status: res.statusCode, body: b }));
      });
      req.on("error", () => resolve({ status: 0, body: "" }));
      req.end();
    });
  const connect = (hostport) =>
    new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1", () => s.write(`CONNECT ${hostport} HTTP/1.1\r\nHost: ${hostport}\r\n\r\n`));
      let b = "";
      s.on("data", (c) => {
        b += c;
        if (b.includes("\r\n\r\n")) {
          s.destroy();
          resolve(b.split("\r\n")[0]);
        }
      });
      s.on("error", () => resolve("error"));
      s.on("close", () => resolve(b.split("\r\n")[0] || "closed"));
    });

  it("refuses plain HTTP to loopback, private and metadata addresses", async () => {
    for (const u of [`http://127.0.0.1:${targetPort}/`, "http://127.0.0.1/", "http://10.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/"]) {
      const r = await viaProxy(u);
      assert.notEqual(r.body, "SECRET", u);
      assert.ok(r.status === 403 || r.status === 0, `${u} -> ${r.status}`);
    }
  });
  it("refuses CONNECT (HTTPS, websockets) to non-public addresses and odd ports", async () => {
    for (const hp of ["127.0.0.1:443", "[::1]:443", "10.0.0.1:443", "192.168.0.1:8443", "169.254.169.254:80", "100.64.0.1:443", "[fd00::1]:443", "8.8.8.8:22"]) {
      const line = await connect(hp);
      assert.match(line, /403|closed|error/, `${hp} -> ${line}`);
    }
  });
});
