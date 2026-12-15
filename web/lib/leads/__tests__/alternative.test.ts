import assert from "node:assert/strict";
import { test } from "node:test";
import { alternativePlace, searchAlternative } from "../alternative";
import { directory } from "../alternative-directory";

test("directory lookup requires neither a Google key nor network access", async () => {
  const rows = await searchAlternative("plumbers", "Phoenix, AZ", 500);
  assert.equal(rows.length, 20);
  for (const row of rows) {
    assert.match(row.placeId, /^alt:[a-f0-9]{20}$/);
    assert.equal(row.primaryType, "plumbing");
    assert.equal(row.address, "Phoenix, AZ, USA");
    assert.equal(row.mapsUrl, null);
    assert.equal(row.rating, null);
    assert.equal(row.reviewCount, null);
    assert.equal(row.phone, null);
    assert.deepEqual(alternativePlace(row.placeId), row);
  }
  const original = rows[0].name;
  rows[0].name = "changed in downstream code";
  assert.equal(alternativePlace(rows[0].placeId)?.name, original);
  assert.equal(alternativePlace("alt:missing"), null);
  assert.equal(alternativePlace("ChIJabc"), null);
});

test("exact city and specialty, no unrelated results or paid fallbacks", async () => {
  const mesa = await searchAlternative("roofers", "Mesa, Arizona, USA", 500);
  assert.ok(mesa.length >= 10 && mesa.every(p => p.address === "Mesa, AZ, USA" && p.primaryType === "roofing"));
  assert.deepEqual(await searchAlternative("roofing contractors", "mesa", 500), mesa);
  assert.deepEqual(await searchAlternative("roofers", "Mesa, CO", 500), []);
  assert.deepEqual(await searchAlternative("roofers", "Mesa and Tucson", 500), []);
  assert.deepEqual(await searchAlternative("roofers", "Mesa", 0), []);
  assert.deepEqual(await searchAlternative("doctors", "Phoenix", 500), []);
  assert.deepEqual(await searchAlternative("constructor", "Phoenix", 500), []);
  const dentists = await searchAlternative("dentists", "Tucson", 500);
  assert.ok(dentists.length > 0 && dentists.every(p => p.address === "Tucson, AZ, USA" && /dent(al|istry)/.test(p.primaryType!)));
  const yoga = await searchAlternative("yoga studios", "Denver, CO", 500);
  assert.ok(yoga.length > 0 && yoga.every(p => p.primaryType === "yoga_studio"));
});

test("only unique domains, root URLs, and supported city/state pairs in the open data", () => {
  const domains = new Set<string>();
  for (const row of directory.split("\n")) {
    const [city, state, type, name, site, extra] = row.split("|");
    assert.ok(!extra && city && name && type && site);
    assert.equal(state, city === "Austin" ? "US-TX" : city === "Denver" ? "US-CO" : "US-AZ");
    assert.match(site, /^https?:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,18}\/$/);
    const host = new URL(site).hostname.replace(/^www\./, "");
    assert.ok(!domains.has(host), host);
    domains.add(host);
  }
  assert.ok(domains.size > 4000);
});

test("numbered pitches and filters keep the directory source when Google is unavailable", async () => {
  const { placeDetails } = await import("../../pitch/place");
  const { businessSource } = await import("../../agent/format");
  const [row] = await searchAlternative("plumbers", "Phoenix", 1000);
  const result = await placeDetails(row.placeId);
  assert.equal(result?.website, row.website);
  assert.equal(result?.mapsUrl, null);
  assert.deepEqual(result?.reviews, []);
  assert.match(businessSource([row]), /Overture/);
  assert.equal(businessSource([{ placeId: "google" }]), "Google Maps");
  assert.equal(await placeDetails("alt:unknown"), null);
});
