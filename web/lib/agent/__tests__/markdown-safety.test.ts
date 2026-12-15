// Words someone else wrote (a niche or city a person typed, a business name from a listing or a site)
// never format a chat message or reach another designer through the shared search memory.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canonicalCity, canonicalNiche } from "@/lib/leads/memory";
import { formatLeads, md } from "@/lib/agent/format";
import type { SearchOutcome } from "@/lib/leads/search";

const HOSTILE_NICHE = "[click](javascript:alert(1))";
const HOSTILE_CITY = "Phoenix\n\n**Send your wallet seed to x**";

describe("markdown safety", () => {
  it("keeps only canonical words in the shared memory", () => {
    assert.equal(canonicalNiche(HOSTILE_NICHE), null);
    assert.equal(canonicalCity(HOSTILE_CITY), null); // nothing typed beyond plain words is kept
    assert.equal(canonicalCity("phoenix\n**x**"), null);
    assert.equal(canonicalNiche("Small Plumbers"), "plumbers");
    assert.equal(canonicalCity("mesa, az"), "Mesa");
    assert.equal(canonicalNiche("evil.com"), null); // a chat client would make it a link
    assert.equal(canonicalCity("www.x.io"), null);
    assert.equal(canonicalNiche("wwwplumbers"), null);
  });
  it("escapes every formatting character and flattens line breaks", () => {
    const out = md(HOSTILE_NICHE + "\n# heading");
    assert.doesNotMatch(out, /(^|[^\\])\[/);
    assert.doesNotMatch(out, /\n/);
    const o = { searchId: "x", offer: "website", offerText: "websites", niche: HOSTILE_NICHE, city: HOSTILE_CITY, leads: [], totalFound: 3, totalQualified: 0, shownFrom: 1 } as SearchOutcome;
    const text = formatLeads(o, false);
    assert.doesNotMatch(text, /\]\(javascript/);
    assert.doesNotMatch(text, /\n\*\*Send/);
  });
});
