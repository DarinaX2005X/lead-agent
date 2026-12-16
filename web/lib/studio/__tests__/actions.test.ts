import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pageDocument, renderPage, toTemplate } from "@/lib/couldbe/html";
import { lintPage } from "../lint";
import { actionFindings } from "../audit";
import { bestDraft, finalSpec } from "../checked";
import { siteBlock } from "../prompts";
import type { Draft } from "../store";

describe("the action a visitor actually gets", () => {
  const html = `<h1>{{name}}</h1><a class="callbtn" data-primary href="{{tel}}"><span class="num">{{phone}}</span></a>
    <p class="factline"><span>{{rating}} ★ from {{reviews_count}} Google reviews</span><span>{{t1}}</span></p>
    <span class="count">from&nbsp;<span class="num">{{reviews_count}}</span> reviews on Google</span>
    <a href="{{l1}}">{{l1.label}}</a>`;
  const tpl = toTemplate(html).tpl;
  const base = { name: "Dental practice", t1: "Family dentistry", l1: "https://example.com/schedule", "l1.label": "Schedule online" };
  it("keeps site content and a real backup action when the listing is unavailable", () => {
    const out = renderPage(tpl, base).body;
    assert.doesNotMatch(out, /callbtn|Google|★|from|data-primary/);
    assert.match(out, /Family dentistry/);
    assert.match(out, /href="https:\/\/example.com\/schedule"/);
    assert.equal(lintPage(tpl, base, "").find((f) => f.id === "lint:dead-link")?.level, "block");
  });
  it("keeps the measurable primary link and complete rating when available", () => {
    const data = { ...base, tel: "tel:1234567", phone: "123 4567", rating: "4.5", reviews_count: "35" };
    const out = pageDocument(tpl, data);
    assert.match(out, /data-primary="" href="tel:1234567"/);
    assert.match(out, /4.5 ★ from 35 Google reviews/);
    assert.ok(!lintPage(tpl, data, "").some((f) => ["lint:dead-link", "lint:primary-action"].includes(f.id)));
  });
  it("checks targets after conditionals and distinguishes dead controls from a real section", () => {
    const page = toTemplate(`<h1>Studio</h1>
      <a data-primary href="#times">Schedule</a>{{#t1}}<section id="times">{{t1}}</section>{{/t1}}
      <a href="#">Book</a><a href="{{booking}}">Book Your Appointment</a>
      <a href="{{maps}}" class="button"><svg><path d="M0 0"/></svg></a>
      <a href="{{l1}}"><img src="{{m1}}" alt="Studio"></a>`).tpl;
    const out = renderPage(page, { m1: "https://example.org/logo.jpg" }).body;
    assert.doesNotMatch(out, /<a\b|Book|button|svg/);
    assert.match(out, /<img/);
    assert.match(renderPage(page, { t1: "Open today" }).body, /data-primary="" href="#times"/);
  });
  it("preserves the alternate path specified by the designer", () => {
    const page = toTemplate(`<h1>Studio</h1>{{#booking}}<a data-primary href="{{booking}}">Book</a>{{/booking}}{{^booking}}<a data-primary href="{{l1}}">See the schedule</a>{{/booking}}`).tpl;
    assert.match(renderPage(page, base).body, /See the schedule/);
    assert.doesNotMatch(renderPage(page, { ...base, booking: "https://example.org/book" }).body, /See the schedule/);
    assert.ok(!lintPage(page, base, "").some((f) => f.id === "lint:dead-link"));
  });
  it("does not invent a phone option and shows a site-only booking slot to the designer", () => {
    const brief = siteBlock({ name: "Studio", url: null, inventory: null, siteText: null, listingType: null, city: null, photos: 0, slots: { booking: "https://example.org/book" } });
    assert.match(brief, /\{\{booking\}\} exists/);
    assert.doesNotMatch(brief, /Google lists them|by phone/);
  });
});

describe("composition at each width", () => {
  it("reapplies the copy guard and measured heights when resuming a saved winner", () => {
    const draft = {
      spec: { page: toTemplate("<h1>{{name}}</h1><p>Open 24/7</p><p>{{t1}}</p>").tpl } as Draft["spec"],
      numbers: { height: 970, heights: { "390": 970, "1440": 800 } },
    };
    const out = finalSpec(draft, "The shop sells bowls and plates. Call for pickup hours.");
    assert.doesNotMatch(out.page!.body, /24\/7/);
    assert.match(out.page!.body, /\{\{t1\}\}/);
    assert.equal(out.page!.heights?.["1440"], 800);
    assert.match(draft.spec.page!.body, /24\/7/);
  });
  const check = (width: number, top: number, height: number) =>
    actionFindings({ viewport: { width, height: 840 }, fold: { action: { top, bottom: top + height, height } } });
  it("catches a partially cut off action, a small touch target and a hidden desktop action", () => {
    assert.equal(check(390, 1220, 48)[0].level, "block");
    assert.equal(check(390, 810, 48)[0].level, "fix");
    assert.equal(check(768, 30, 32)[0].id, "w768:action");
    assert.equal(actionFindings({ viewport: { width: 1440, height: 900 }, fold: { action: null } })[0].id, "w1440:action");
    assert.deepEqual(check(390, 790, 50), []);
    assert.deepEqual(check(1440, 30, 32), []);
  });
  it("keeps the reachable version over a dead action or an unchecked revision", () => {
    const draft = (n: number, level: "fix" | "block", weight: number, rendered = true): Draft => ({
      n, spec: { page: toTemplate("<h1>Studio</h1>").tpl } as Draft["spec"], by: "model", changed: [], rendered,
      findings: [{ id: "example", level, weight, text: "example" }], score: weight,
    });
    assert.equal(bestDraft([draft(1, "fix", 12), draft(2, "block", 10), draft(3, "fix", 0, false)]).n, 1);
    assert.equal(bestDraft([draft(1, "fix", 2), draft(2, "fix", 2)]).n, 2);
  });
});
