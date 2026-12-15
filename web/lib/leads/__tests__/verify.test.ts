// Finding a business's real site and reading free-form search requests.
// Run from app/web: `npx tsx --conditions=react-server --env-file=.env.local --test lib/leads/__tests__/verify.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { candidates, placeWords, namesBusiness, nameWords, stems } from "../verify";
import { fallbackPlan, needsPlan, splitPlaces } from "../plan";
import type { PageFetch } from "@/lib/safe-fetch";

const page = (html: string, status = 200): PageFetch => ({ url: "https://x.example", finalUrl: "https://x.example", status, html, error: null, ms: 10 });

describe("the business's real site", () => {
  it("tries the listed domain's name and the business name on other domains", () => {
    assert.deepEqual(stems("http://acme.kz/", "Acme Research"), ["acme", "acmeresearch", "acme-research"]);
    const c = candidates("http://acme.kz/", "Acme Research");
    assert.ok(c.includes("https://acme.ai") && c.includes("https://acme.com") && c.includes("https://acmeresearch.com"));
    assert.ok(!c.includes("https://acme.kz")); // not the address that failed
    assert.equal(stems("https://joes-plumbing.co.uk", "Joe's Plumbing")[0], "joes-plumbing"); // a second-level country domain
  });
  it("accepts a page only when it names the business", () => {
    assert.equal(namesBusiness(page("<title>Acme Research — AI lab</title><p>Acme Research builds…</p>"), "Acme Research"), true);
    assert.equal(namesBusiness(page("<title>OpenAI</title><p>research</p>"), "Open Technologies Group"), false); // one shared word is not enough
    assert.equal(namesBusiness(page("<title>Global</title>"), "S&P Global"), false); // a vague one-word name is never matched
    assert.equal(namesBusiness(page("<title>Acme Research</title>", 404), "Acme Research"), false);
    assert.deepEqual(nameWords('ТОО "Twin Tech"'), ["twin", "tech"]);
  });
  it("reads Cyrillic names in Latin for domains, and matches pages in either script", () => {
    assert.deepEqual(nameWords('ТОО "Арман Строй"'), ["arman", "stroy"]);
    assert.deepEqual(nameWords("Қазақ Телеком"), ["kazak", "telekom"]);
    assert.ok(stems("", 'ТОО "Арман Строй"').includes("armanstroy"));
    assert.equal(namesBusiness(page("<title>Арман Строй — строительная компания</title><p>Арман Строй строит</p>"), 'ТОО "Арман Строй"'), true);
    assert.equal(namesBusiness(page("<title>Arman Stroy</title><p>arman stroy builds</p>"), 'ТОО "Арман Строй"'), true);
    assert.equal(namesBusiness(page("<title>Другая компания</title>"), 'ТОО "Арман Строй"'), false);
    assert.equal(candidates("", "СтроимДом", "kz")[0], "https://stroimdom.kz");
    assert.deepEqual(placeWords("ул. Абая 10, Astana 010000, Kazakhstan"), ["astan"]);
    assert.deepEqual(placeWords("3110 E Thomas Rd, Phoenix, AZ 85016, USA"), ["phoen"]);
  });
});

describe("free-form requests", () => {
  it("knows which requests need a plan", () => {
    assert.equal(needsPlan("plumbers", "Phoenix, AZ"), false); // one city with its state is one search
    assert.equal(needsPlan("plumbers", "Phoenix, AZ and Mesa, AZ"), true);
    assert.equal(needsPlan("any, prefer tech, ai, modern startups", "Astana, Almaty"), true);
    assert.equal(needsPlan("dentists", "Austin"), false);
  });
  it("splits lists without the model", () => {
    assert.deepEqual(splitPlaces("Astana, Almaty"), ["Astana", "Almaty"]);
    assert.deepEqual(splitPlaces("Austin and Denver"), ["Austin", "Denver"]);
    const p = fallbackPlan("any, prefer tech, ai, modern startups", "Astana, Almaty");
    assert.deepEqual(p.cities, ["Astana", "Almaty"]);
    assert.deepEqual(p.kinds.map((k) => k.label), ["tech", "ai", "modern startups"]);
  });
});
