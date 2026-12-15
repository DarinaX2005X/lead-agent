// A Google listing whose website is a directory or social profile has no site of its own.
// Run from app/web: `npx tsx --test lib/leads/__tests__/directories.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { directoryOf } from "../directories";

describe("directoryOf", () => {
  it("names directory and social profiles", () => {
    assert.equal(directoryOf("https://www.homeadvisor.com/rated.RdrRoofing.123.html"), "HomeAdvisor");
    assert.equal(directoryOf("https://m.yelp.com/biz/acme-plumbing-phoenix"), "Yelp");
    assert.equal(directoryOf("https://www.facebook.com/acmeplumbing"), "Facebook");
    assert.equal(directoryOf("http://instagram.com/acme"), "Instagram");
    assert.equal(directoryOf("https://linktr.ee/acme"), "Linktree");
  });
  it("leaves the business's own site alone", () => {
    assert.equal(directoryOf("https://acmeplumbing.com"), null);
    assert.equal(directoryOf("https://yelpingdogs.com"), null);
    assert.equal(directoryOf("https://notfacebook.com"), null);
    assert.equal(directoryOf(null), null);
    assert.equal(directoryOf("not a url"), null);
  });
});
