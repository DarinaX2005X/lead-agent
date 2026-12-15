import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareSites, comparisonSites } from "../compare";
import { parseSiteRef } from "@/lib/pitch/chat";
import type { AuditResult } from "../jobs";

describe("comparing a designer's shortlist without Maps", () => {
  it("keeps only distinct homepages, including regional domains", () => {
    assert.deepEqual(comparisonSites("Сравни: https://a.kz/a?token=private, www.a.kz и b.uz"), ["https://a.kz/", "https://b.uz/"]);
    assert.equal(comparisonSites("audit example.kz"), null);
    assert.equal(parseSiteRef("score example.kz"), "example.kz");
    assert.equal(parseSiteRef("audit shop.example.com"), "shop.example.com");
    assert.equal(parseSiteRef("my email is joe@example.kz"), null);
  });
  it("rejects malformed, private or oversized lists before doing any work", () => {
    for (const s of ["a.com", "localhost a.com", "x:y@a.com b.net", "a.com 127.0.0.1", "a.com b.org c.ca d.us e.kz f.fr"]) {
      assert.deepEqual(comparisonSites("compare " + s), []);
    }
  });
  it("ranks only reachable sites and keeps partial results", async () => {
    const sites = comparisonSites("compare good.com down.com issue.com failed.com")!;
    const answer = await compareSites(sites, async url => {
      if (url.includes("failed")) throw Error("offline");
      const issue = url.includes("issue");
      return { kind: "audit", reachable: !url.includes("down"), score: issue ? 60 : 100,
        findings: issue ? [{ evidence: "Missing **viewport**" }] : [] } as AuditResult;
    });
    assert.ok(answer.indexOf("issue.com") < answer.indexOf("good.com"));
    assert.match(answer, /audit issue.com/);
    assert.equal(answer.split("No score.").length, 3);
    assert.ok(answer.includes("Missing \\*\\*viewport\\*\\*"));
  });
});
