// Google Places stays inside the free monthly usage: the month's cap and how a day's share is spread.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dayCap, monthCap } from "@/lib/places-budget";

describe("places budget", () => {
  it("keeps 90% of each SKU's free calls", () => {
    assert.equal(monthCap("text_enterprise"), 900);
    assert.equal(monthCap("text_pro"), 4500);
    assert.equal(monthCap("details_atmosphere"), 900);
    assert.equal(monthCap("photos"), 900);
  });
  it("spreads what is left over the days left, today included", () => {
    assert.equal(dayCap("text_pro", 0, 1, 30), 150);
    assert.equal(dayCap("text_enterprise", 871, 15, 31), 1); // 29 left over 17 days
    assert.equal(dayCap("text_enterprise", 0, 31, 31), 900);
  });
  it("gives nothing once the month is spent", () => {
    assert.equal(dayCap("details_atmosphere", 1502, 15, 31), 0);
    assert.equal(dayCap("text_enterprise", 900, 2, 31), 0);
  });
});
