import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { auditRequest } from "../audit-request";

describe("Site Auditor's first message", () => {
  it("turns bare domains into explicit homepage URLs, including .kz", () => {
    assert.equal(auditRequest("  Shop.Example.KZ  "), "Audit https://shop.example.kz");
    assert.equal(auditRequest("www.example.co.uk"), "Audit https://www.example.co.uk");
  });

  it("keeps the protocol and leaves paths, private query strings and fragments out of chat", () => {
    assert.equal(auditRequest("http://example.com/path?k=private#fragment"), "Audit http://example.com");
    assert.equal(auditRequest("example.org/some-page?contact=me@example.org"), "Audit https://example.org");
  });

  it("does not prepare a message for a malformed, local or credential-bearing address", () => {
    for (const input of ["", "not a website", "joe@example.com", "https://user:pass@example.org", "127.0.0.1",
      "localhost", "shop.local", "shop..com", "-shop.com", "ftp://example.org", "javascript:alert(1)", "example.com:1234"]) {
      assert.equal(auditRequest(input), null, input);
    }
  });
});
