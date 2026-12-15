// The real fetcher the export uses (lib/safe-fetch fetchImage): an inside address is refused before any
// connection, a redirect to one is refused at that hop, and a body without content-length is cut off by
// the running count. The local server stands in for "the inside"; the redirect and size cases need a public
// test host and are skipped when the network is not there.
// Run from app/web: `npx tsx --conditions=react-server --test lib/editor/__tests__/export-fetch.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fetchImage } from "@/lib/safe-fetch";

describe("the export's image fetcher refuses the inside", () => {
  it("a private or metadata address, before connecting", async () => {
    for (const u of ["http://127.0.0.1/x.png", "http://10.0.0.5/x.png", "http://169.254.169.254/latest/meta-data", "http://[::1]/x.png", "http://localhost/x.png"]) {
      const r = await fetchImage(u, { timeoutMs: 2000 });
      assert.equal(r.ok, false, u);
      if (!r.ok) assert.equal(r.error, "blocked", u);
    }
  });
  it("a real local server is never reached", async () => {
    let hits = 0;
    const srv = http.createServer((_q, s) => { hits++; s.writeHead(200, { "content-type": "image/png" }); s.end("x"); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as { port: number }).port;
    const r = await fetchImage(`http://127.0.0.1:${port}/x.png`, { timeoutMs: 2000 });
    srv.close();
    assert.equal(r.ok, false);
    assert.equal(hits, 0);
  });
  it("a public-looking name that resolves to loopback is refused at connect time (the same guard runs on every redirect hop)", async (t) => {
    const r = await fetchImage("http://localtest.me/x.png", { timeoutMs: 4000 });
    if (!r.ok && r.error === "timeout") return t.skip("no DNS");
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, "blocked");
  });
  it("a redirect to a private address is refused at that hop", async (t) => {
    const r = await fetchImage("https://httpbin.org/redirect-to?url=http%3A%2F%2F169.254.169.254%2Flatest%2Fmeta-data&status_code=302", { timeoutMs: 6000 });
    if (!r.ok && (r.error === "timeout" || r.error === "unreachable" || r.error === "http_error")) return t.skip(`the public test host did not redirect (${r.error})`);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, "blocked");
  });
  it("a body larger than the cap without content-length is cut off", async (t) => {
    // httpbin streams this PNG-typed body chunked (no content-length)
    const r = await fetchImage("https://httpbin.org/image/png", { timeoutMs: 6000, maxBytes: 1000 });
    if (!r.ok && (r.error === "timeout" || r.error === "unreachable")) return t.skip("no network to the public test host");
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error, "too_large");
  });
});
