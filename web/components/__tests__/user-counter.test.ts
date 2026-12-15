// The counter never loads where the address carries something private.
// Run from app/web: `npx tsx --test components/__tests__/user-counter.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { privateAddress } from "../UserCounter";

describe("privateAddress", () => {
  it("public pages load the counter", () => {
    for (const [p, q] of [["/", []], ["/work", []], ["/p/woV17CtJxMUU", []], ["/p/woV17CtJxMUU", [["utm_source", "x"]]]] as [string, [string, string][]][])
      assert.equal(privateAddress(p, q), false, p);
  });
  it("private addresses never do", () => {
    assert.equal(privateAddress("/e/abc", []), true);
    assert.equal(privateAddress("/p/abc/could-be", []), true);
    assert.equal(privateAddress("/p/abc", [["you", "x"]]), true);
    assert.equal(privateAddress("/p/abc", [["k", "x"]]), true);
    assert.equal(privateAddress("/p/abc", [["ref", "IOVmuFhKhuH-AxlS0OKGnQw0oaut"]]), true);
  });
});
