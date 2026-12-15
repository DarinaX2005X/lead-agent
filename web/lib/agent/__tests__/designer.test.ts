// The designer's profile is checked before it is stored, the send kit says one story per channel with an
// opt-out line, and the CSV cannot carry a spreadsheet formula.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkPatch, httpsUrl, parseProfileText, priceUsd } from "../profile";
import { buildKit, followUpFor, type KitInput } from "../kit";
import { cell } from "../pipeline";
import { stageOf } from "../pipeline-store";

describe("designer profile", () => {
  it("keeps only https addresses with a public host, and whole-dollar prices", () => {
    assert.equal(httpsUrl("dana.studio"), "https://dana.studio/");
    assert.equal(httpsUrl("javascript:alert(1)"), null);
    assert.equal(httpsUrl("http://dana.studio"), null);
    assert.equal(httpsUrl("https://user:pw@dana.studio"), null);
    assert.equal(httpsUrl("https://localhost/x"), null);
    assert.equal(httpsUrl("https://127.0.0.1/x"), null);
    assert.equal(httpsUrl("https://" + "a".repeat(400) + ".com"), null);
    assert.equal(priceUsd("$1,500"), 1500);
    assert.equal(priceUsd("1.5k"), 1500);
    assert.equal(priceUsd("-5"), null);
    assert.equal(priceUsd("free"), null);
    const { patch, rejected } = checkPatch({ name: "Dana <b>Reyes</b>", portfolio: "javascript:alert(1)", price: "900", payment: "https://buy.stripe.com/abc" });
    assert.equal(patch.name, "Dana bReyes/b");
    assert.equal(patch.priceFromUsd, 900);
    assert.equal(patch.paymentUrl, "https://buy.stripe.com/abc");
    assert.equal(rejected.length, 1);
  });
  it("reads changes said in a sentence", () => {
    assert.deepEqual(parseProfileText("set my price to $900")?.patch, { price: "900" });
    assert.equal(parseProfileText("my timeline is 2-3 weeks")?.patch.timeline, "2-3 weeks");
    assert.equal(parseProfileText("my portfolio is dana.studio")?.patch.portfolio, "dana.studio");
    assert.equal(parseProfileText("my payment link is https://buy.stripe.com/x1")?.patch.payment, "https://buy.stripe.com/x1");
    assert.deepEqual(parseProfileText("remove my logo")?.clear, ["logoUrl"]);
    assert.equal(parseProfileText("redesign my site example.com"), null);
    assert.equal(parseProfileText("find plumbers in Phoenix"), null);
  });
});

const BASE: KitInput = {
  slug: "abcdefghijkl",
  name: "Ocean Plumbing",
  firstName: null,
  city: "Phoenix",
  noSite: false,
  readings: [
    { id: "stale_copyright", title: "The footer still says © 2019", fact: "The newest year anywhere on the page is 2019.", meaning: "", at: null, weight: 0.7 },
    { id: "phone_not_tappable", title: "The phone number can't be tapped", fact: "(602) 555-0100 is plain text on the page, not a call link.", meaning: "", at: null, weight: 0.68 },
    { id: "no_https", title: "Marked “Not secure”", fact: "The site loads over plain http, without encryption.", meaning: "", at: null, weight: 0.6 },
  ],
  channels: [
    { kind: "email", value: "office@ocean.example", url: "mailto:office@ocean.example" },
    { kind: "form", value: "Contact form", url: "https://ocean.example/contact" },
    { kind: "instagram", value: "@oceanplumbing", url: "https://instagram.com/oceanplumbing" },
    { kind: "phone", value: "602 555-0100", url: "tel:6025550100" },
  ],
  profile: { name: "Dana Reyes", portfolioUrl: "https://dana.studio/", priceFromUsd: 1500, timeline: "2 weeks" },
  signer: null,
};

describe("send kit", () => {
  it("writes a message for every channel from one story, gift first", () => {
    const k = buildKit(BASE);
    assert.equal(k.story?.id, "phone_not_tappable"); // what customers lose, not the footer year
    assert.deepEqual(k.messages.map((m) => m.channel), ["email", "form", "instagram"]);
    const email = k.messages[0];
    assert.match(email.subject!, /free redesign/i);
    assert.match(email.text, /I made a free redesign of Ocean Plumbing's website/);
    assert.match(email.text, /can't be tapped/);
    assert.match(email.text, /reply "no thanks"/);
    assert.match(email.text, /Dana Reyes/);
    assert.doesNotMatch(email.text, /© 2019|optimi[sz]e/);
    assert.match(k.callScript!, /Don't text the number/);
    assert.equal(k.flyer, null);
    assert.ok(buildKit({ ...BASE, noSite: true }).flyer?.includes("/api/agent/flyer/abcdefghijkl?k="));
  });
  it("follows up with a new angle on day 3 and a short last note on day 7", () => {
    const d3 = followUpFor(BASE, 3)!;
    const d7 = followUpFor(BASE, 7)!;
    assert.notEqual(d3.text, d7.text);
    assert.match(d3.text, /one more thing/i);
    assert.match(d3.text, /Not secure/); // the second story, not the first again
    assert.match(d7.text, /last note/i);
    assert.match(d3.subject!, /^Re:/);
  });
});

describe("pipeline", () => {
  it("puts each pitch in one stage", () => {
    const base = { removed_at: null, won_at: null, response: null, opens: 0, sent_at: null };
    assert.equal(stageOf(base), "not_sent");
    assert.equal(stageOf({ ...base, sent_at: "2026-12-01" }), "sent");
    assert.equal(stageOf({ ...base, sent_at: "2026-12-01", opens: 2 }), "opened");
    assert.equal(stageOf({ ...base, opens: 2, response: "not_interested" }), "replied");
    assert.equal(stageOf({ ...base, response: "want" }), "wants_it");
    assert.equal(stageOf({ ...base, response: "want", won_at: "2026-12-02" }), "won");
  });
  it("never lets a CSV cell run as a formula", () => {
    assert.equal(cell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
    assert.equal(cell("@cmd"), `"'@cmd"`);
    assert.equal(cell("Ocean, Plumbing"), `"Ocean, Plumbing"`);
  });
});
