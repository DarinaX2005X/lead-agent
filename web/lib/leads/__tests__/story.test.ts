// One story per lead, a real name for every lead, and the owner's first name only when the site says it.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { byStory, customerLoss, giftLine, storyRank } from "../story";
import { cityOf, leadName, ownerFirstName, siteBrand, titleName } from "../brand";

describe("story", () => {
  it("puts what customers lose before what only dates a site", () => {
    const xs = byStory(
      [
        { id: "stale_copyright", w: 0.7 },
        { id: "phone_not_tappable", w: 0.68 },
        { id: "heavy", w: 0.4 },
        { id: "broken_link", w: 1 },
      ],
      (x) => x.w,
    );
    assert.deepEqual(xs.map((x) => x.id), ["broken_link", "phone_not_tappable", "stale_copyright", "heavy"]);
    assert.ok(storyRank("no_website") < storyRank("no_viewport_meta"));
  });
  it("opens with the gift and the customer's loss, never with trivia or a sales pitch", () => {
    const broken = giftLine({ name: "All Aloha Plumbing", reasonId: "site_unreachable" });
    assert.match(broken, /^I made a free redesign of All Aloha Plumbing's website/);
    assert.match(broken, /land on an error page/);
    assert.doesNotMatch(broken, /optimi[sz]e|speed|SEO/i);
    const dated = giftLine({ name: "Acme", reasonId: "stale_copyright", firstName: "Mike" });
    assert.match(dated, /^Hi Mike, I made/);
    assert.doesNotMatch(dated, /©|20\d\d|footer/);
    assert.equal(customerLoss("heavy"), null);
    assert.match(giftLine({ name: "Bliss", reasonId: "no_website" }), /free sample website/);
  });
});

describe("names", () => {
  it("drops listings that name nobody, unless the business's own site names it", () => {
    const addr = "1234 W Main St, Phoenix, AZ 85008, USA";
    assert.equal(cityOf(addr), "Phoenix");
    assert.equal(leadName("Plumbers Near Me, Water Heater, and Plumbing Services of Phoenix", "plumber", addr), null);
    assert.equal(leadName("Plumber in Phoenix", "plumber", addr), null);
    const site = `<html><head><meta property="og:site_name" content="Desert Pipe Co"><title>Plumber Phoenix AZ | 24/7</title></head></html>`;
    assert.equal(leadName("Plumbers Near Me, Water Heater, and Plumbing Services of Phoenix", "plumber", addr, site), "Desert Pipe Co");
    assert.equal(leadName("Ocean Plumbing LLC", "plumber", addr), "Ocean Plumbing LLC");
  });
  it("takes the brand a page title starts with", () => {
    assert.equal(siteBrand("<title>Page Pottery | Hand Thrown Dinnerware Sets</title>"), "Page Pottery");
    assert.equal(siteBrand("<title>Home - Acme Plumbing</title>"), "Acme Plumbing");
    assert.equal(titleName("Page Pottery - Hand Thrown Pottery Dinnerware Sets, Handmade North Carolina Pottery Mugs", "pagepottery.com"), "Page Pottery");
  });
  it("reads the owner's first name only when the site states it", () => {
    assert.equal(ownerFirstName("<p>Owner: Mike Ramos</p>"), "Mike");
    assert.equal(ownerFirstName("<p>Dana Reyes, owner and lead designer</p>"), "Dana");
    assert.equal(ownerFirstName("<p>Our team of licensed plumbers</p>"), null);
    assert.equal(ownerFirstName("<p>Family Owned and Operated since 1998</p>"), null);
  });
});
