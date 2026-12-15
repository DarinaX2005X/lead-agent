// The owner's answer: only a real email or phone is taken as a way to reach them, and what they type is
// stored as plain text. Run from app/web: `npx tsx --test lib/pitch/__tests__/reply.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanText, takesThePage, validContact } from "../reply";

describe("validContact", () => {
  it("takes plain emails and phone numbers", () => {
    for (const c of ["owner@example.com", "a.b+c@shop.co.uk", "first_last@x.io", "+44 20 7946 0958", "602-555-0143"]) assert.equal(validContact(c), c, c);
    assert.equal(validContact("(602) 555-0143"), "602 555-0143", "brackets typed in a phone become spaces");
    assert.equal(validContact("602.555.0143"), "602 555 0143");
  });
  it("refuses anything Markdown, HTML or a link could use", () => {
    for (const c of ["", "not a contact", "123", "owner@", "@example.com", "call me maybe 555", "<script>@x.com", "1234567890123456789", "[me](http://evil.example)@x.com", "a__b@x.com", "`x`@x.com", "*x*@x.com", "x@http://evil.example", "http://evil.example", "x@evil..com", "555-0143 [link](x)"])
      assert.equal(validContact(c), null, c);
  });
});

describe("cleanText", () => {
  it("keeps plain text and drops markup and control characters", () => {
    assert.equal(cleanText("Can we talk <b>next</b> week?\u0000\n\n", 200), "Can we talk b next /b week?");
    assert.equal(cleanText("   ", 10), null);
    assert.equal(cleanText("x".repeat(50), 10), "xxxxxxxxxx");
  });
});

describe("takesThePage", () => {
  it("keeps the first answer against other browsers", () => {
    assert.equal(takesThePage(null, "want", "v1"), true);
    assert.equal(takesThePage({ type: "want", visitor: "v1" }, "want", "v2"), false, "a stranger cannot replace the owner's contact");
    assert.equal(takesThePage({ type: "want", visitor: "v1" }, "not_interested", "v2"), false);
  });
  it("lets a browser change its own answer, and a want replace another's no", () => {
    assert.equal(takesThePage({ type: "want", visitor: "v1" }, "not_interested", "v1"), true);
    assert.equal(takesThePage({ type: "not_interested", visitor: "v1" }, "want", "v2"), true);
    assert.equal(takesThePage({ type: "not_interested", visitor: "v1" }, "not_interested", "v2"), false);
  });
});
