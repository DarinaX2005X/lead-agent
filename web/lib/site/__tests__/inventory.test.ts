// A site's inventory: ids that match the image sheet, their words reached only through slots, images only
// through our photo route, links only http(s). Run from app/web:
// `npx tsx --conditions=react-server --test lib/site/__tests__/inventory.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { composeInventory, expandIds, inventorySlots, inventoryText, type GatherResult } from "../inventory";
import { parseSiteRef } from "@/lib/pitch/chat";

const raw = {
  title: "Page Pottery | Handmade mugs",
  lang: "en",
  meta: { description: "Hand thrown pottery", siteName: "Page Pottery" },
  blocks: [{ kind: "h1", text: "Turning mud to stone" }, { kind: "p", text: "Made on the wheel in Burnsville." }, { kind: "p", text: "Made on the wheel in Burnsville." }],
  items: [{ group: "Mugs", title: "Lichen mug", text: "Stoneware", price: "$48.00", img: "https://pagepottery.com/m.jpg", href: "https://pagepottery.com/mug" }],
  tables: [{ heading: "", rows: [["Size", "Price"], ["Small", "$5"]] }],
  images: [{ src: "https://pagepottery.com/logo.png", alt: "Page Pottery", w: 200, h: 60, logo: true, context: "" }],
  links: [{ label: "Shop", href: "https://pagepottery.com/shop", kind: "nav" }, { label: "Evil", href: "javascript:alert(1)", kind: "page" }],
  footer: ["© 2016 Page Pottery"],
  colors: { background: [{ c: "rgb(254, 98, 0)", share: 0.3 }], text: [{ c: "rgb(0, 0, 0)" }], buttons: [] },
  fonts: [{ family: "Times New Roman", role: "text" }],
  contact: { tel: ["8283676606"], email: ["page@example.com"] },
  social: [],
};
const g = { ok: true, home: { url: "https://pagepottery.com/", inv: raw }, pages: [], images: raw.images, screenshot: null, sheet: null } as unknown as GatherResult;

describe("inventory", () => {
  const inv = composeInventory(g)!;
  it("numbers images in the sheet's order and gives item images their own ids", () => {
    assert.equal(inv.images[0].id, "m1");
    assert.equal(inv.items[0].img, "m2");
    assert.equal(inv.blocks.length, 2, "a repeated block is kept once");
  });
  it("keeps only http(s) links and the business's own name", () => {
    assert.ok(inv.links.every((l) => /^https?:/.test(l.href)));
    assert.equal(inv.name, "Page Pottery");
  });
  it("fills slots with their words verbatim, images through our route", () => {
    const s = inventorySlots(inv, (id) => `https://example.test/p/x/img/${id}`);
    assert.equal(s.t1, "Turning mud to stone");
    assert.equal(s["i1.price"], "$48.00");
    assert.equal(s["i1.img"], "https://example.test/p/x/img/m2");
    assert.equal(s["x1.r2.c2"], "$5");
    assert.equal(s.mailto, "mailto:page@example.com");
    assert.match(inventoryText(inv), /i1: Lichen mug \| price \$48\.00/);
  });
  it("expands id ranges", () => {
    assert.deepEqual(expandIds(["i1-i3", "t7", "nope"]), ["i1", "i2", "i3", "t7"]);
  });
});

describe("parseSiteRef", () => {
  it("finds the site a message asks for", () => {
    assert.equal(parseSiteRef("redesign https://joesplumbing.com/about"), "https://joesplumbing.com/about");
    assert.equal(parseSiteRef("pitch bakery-on-main.co.uk"), "bakery-on-main.co.uk");
    assert.equal(parseSiteRef("www.example.org"), "www.example.org");
  });
  it("ignores emails, signatures and plain chat", () => {
    assert.equal(parseSiteRef("I'm Dana Reyes, dana@reyes.studio"), null);
    assert.equal(parseSiteRef("my site is dana.studio"), null);
    assert.equal(parseSiteRef("find plumbers in Phoenix"), null);
  });
});
