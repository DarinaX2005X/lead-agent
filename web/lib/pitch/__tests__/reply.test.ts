// The owner's answer: only a real email or phone is taken as a way to reach them, and what they type is
// stored as plain text. Run from app/web: `npx tsx --test lib/pitch/__tests__/reply.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanText, validContact } from "../reply";

describe("validContact", () => {
  it("takes emails and phone numbers", () => {
    for (const c of ["owner@example.com", "a.b+c@shop.co.uk", "(602) 555-0143", "+44 20 7946 0958", "602.555.0143"]) assert.equal(validContact(c), c, c);
  });
  it("refuses anything else", () => {
    for (const c of ["", "not a contact", "123", "owner@", "@example.com", "call me maybe 555", "<script>@x.com", "1234567890123456789"]) assert.equal(validContact(c), null, c);
  });
});

describe("cleanText", () => {
  it("keeps plain text and drops markup and control characters", () => {
    assert.equal(cleanText("Can we talk <b>next</b> week?\u0000\n\n", 200), "Can we talk b next /b week?");
    assert.equal(cleanText("   ", 10), null);
    assert.equal(cleanText("x".repeat(50), 10), "xxxxxxxxxx");
  });
});
