// No sentence the model wrote itself reaches a published page: their own wording and short labels stay,
// slots stay, an invented sentence goes. Run from app/web: `npx tsx --test lib/studio/__tests__/copy.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lintPage, stripOwnCopy } from "../lint";

const source = "Shearer Hill Farm B&B is a small working farm and Vermont bed and breakfast that's off the beaten path. We serve baked apples with maple syrup for breakfast.";
const tpl = {
  css: "",
  fonts: [],
  body: `<h1>{{name}}</h1><h2>The rooms</h2><p>A cosy retreat where every guest feels like family and memories are made.</p><p>{{t3}}</p><p>We serve baked apples with maple syrup for breakfast.</p><a href="{{tel}}">Call us today for the warmest welcome in Vermont {{phone}}</a><svg><text>a long drawn caption inside an svg stays as it is drawn</text></svg>`,
};

describe("own copy", () => {
  it("is a blocking finding", () => {
    const f = lintPage(tpl, { name: "x", t3: "y", phone: "1", tel: "tel:1" }, source).find((x) => x.id === "lint:copy");
    assert.equal(f?.level, "block");
  });
  it("is taken out before publishing, keeping their words, labels and slots", () => {
    const { tpl: out, removed } = stripOwnCopy(tpl, source);
    assert.equal(removed.length, 2, removed.join(" | "));
    assert.doesNotMatch(out.body, /cosy retreat|warmest welcome/);
    assert.match(out.body, /<h2>The rooms<\/h2>/);
    assert.match(out.body, /\{\{t3\}\}/);
    assert.match(out.body, /We serve baked apples with maple syrup/);
    assert.match(out.body, /<a href="\{\{tel\}\}">\{\{phone\}\}<\/a>/);
    assert.match(out.body, /long drawn caption inside an svg/);
  });
});

describe("places", () => {
  it("blocks a city the business never names", () => {
    const page = { css: "", fonts: [], body: "<h1>{{name}}</h1><h2>San Diego plumbing</h2><p>{{t1}}</p>" };
    const f = lintPage(page, { name: "All Aloha", t1: "x" }, "All Aloha Plumbing in Phoenix, Arizona. Same-day appointments.").find((x) => x.id === "lint:place");
    assert.equal(f?.level, "block");
    assert.match(f!.detail, /San Diego/);
  });
  it("is taken out before publishing", () => {
    const page = { css: "", fonts: [], body: "<h1>{{name}}</h1><h2>San Diego plumbing</h2><h2>Phoenix plumbing</h2>" };
    const out = stripOwnCopy(page, "All Aloha Plumbing in Phoenix, Arizona.");
    assert.doesNotMatch(out.tpl.body, /San Diego/);
    assert.match(out.tpl.body, /Phoenix plumbing/);
  });
  it("flags an invented number even when its digit appears inside another number", () => {
    const page = { css: "", fonts: [], body: "<h1>{{name}}</h1><h2>Burst pipe at 2am?</h2>" };
    assert.equal(lintPage(page, { name: "x" }, "Open 24/7 for emergencies. Reviewed 2 weeks ago.").find((f) => f.id === "lint:invented")?.level, "block");
  });
  it("takes out a short text of its own with an invented number", () => {
    const page = { css: "", fonts: [], body: "<h1>{{name}}</h1><h2>Burst pipe at 2am?</h2><h2>Open 24/7</h2>" };
    const out = stripOwnCopy(page, "All Aloha Plumbing. Open 24/7 for emergencies. Reviewed 2 weeks ago.");
    assert.doesNotMatch(out.tpl.body, /2am/);
    assert.match(out.tpl.body, /Open 24\/7/);
  });
  it("lets a page name where they are", () => {
    const page = { css: "", fonts: [], body: "<h1>{{name}}</h1><h2>Phoenix plumbing</h2>" };
    assert.equal(lintPage(page, { name: "All Aloha" }, "All Aloha Plumbing in Phoenix, Arizona.").find((x) => x.id === "lint:place"), undefined);
  });
  it("reads a question heading through its slot: their own question in a heading is still a question", () => {
    const page = { css: "", fonts: [], body: "<h1>{{name}}</h1><h2>{{t51}}</h2><p>{{t52}}</p>" };
    const f = lintPage(page, { name: "Prime Roofing", t51: "What condition is your roof in?", t52: "We inspect." }, "Prime Roofing. What condition is your roof in? We inspect.");
    assert.ok(f.find((x) => x.id === "lint:question"));
    const ok = lintPage({ ...page, body: "<h1>{{name}}</h1><h2>Roof checks</h2><p>{{t51}}</p>" }, { name: "Prime Roofing", t51: "What condition is your roof in?" }, "Prime Roofing. What condition is your roof in?");
    assert.equal(ok.find((x) => x.id === "lint:question"), undefined);
  });
  it("blocks a question anywhere in a heading, and a search phrase as the main heading", () => {
    const q = lintPage({ css: "", fonts: [], body: "<h1>Burst pipe? <span>The plumbers are.</span></h1>" }, {}, "the plumbers are.");
    assert.equal(q.find((x) => x.id === "lint:question")?.level, "block");
    const seo = lintPage({ css: "", fonts: [], body: "<header><b>{{name}}</b></header><h1>Plumbers Near Me</h1><h2>Water heaters</h2>" }, { name: "Plumber in Phoenix" }, "Plumbers Near Me. Water heaters in Phoenix.");
    assert.equal(seo.find((x) => x.id === "lint:search-name")?.level, "block");
    const named = lintPage({ css: "", fonts: [], body: "<h2>Water heaters</h2><h1>{{name}}</h1>" }, { name: "All Aloha Plumbing" }, "All Aloha Plumbing. Water heaters.");
    assert.equal(named.find((x) => x.id === "lint:search-name"), undefined);
  });
});

