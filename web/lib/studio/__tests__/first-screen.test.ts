import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareOpening } from "../first-screen";
import { headlineFindings } from "../audit";
import { pageDocument, toTemplate } from "@/lib/couldbe/html";

test("measure the proposition, not the linked wordmark in the header", () => {
  const tpl = toTemplate('<header><h1><a href="{{l1}}">Studio</a></h1></header><section><h2 class="title">{{t2}}</h2></section>').tpl;
  const slots = { l1: "https://example.org", t2: "Find the local businesses that need your work, and show each owner what their site could be" };
  const result = prepareOpening(tpl, slots);
  assert.match(pageDocument(result, slots), /<h2 class="ft-cb__headline title">Find the local businesses/);
  assert.match(result.css, /text-wrap:balance/);
  assert.deepEqual(prepareOpening(result, slots), result);
});

test("a short headline keeps the original scale and escaped content", () => {
  const tpl = toTemplate("<main><h1>{{t1}}</h1></main>").tpl;
  const slots = { t1: "<script>test</script>" };
  const result = prepareOpening(tpl, slots);
  assert.equal(result.css, tpl.css);
  assert.doesNotMatch(pageDocument(result, slots), /<script>/);
});

test("a tall desktop heading counts even when the header wordmark fits", () => {
  const measure = (width: number, headlineLines: number) =>
    headlineFindings({ viewport: { width }, fold: { headlineLines, nameLines: 1 } });
  assert.deepEqual(measure(390, 5), []);
  assert.deepEqual(measure(1440, 4), []);
  assert.equal(measure(768, 5)[0].level, "fix");
  assert.equal(measure(1440, 8)[0].level, "block");
  assert.equal(measure(1440, 8)[0].id, "w1440:headline-long");
});

test("measure a repeated primary action in the hero and preserve both links", () => {
  const link = '<a href="{{l1}}" data-primary="">Start</a>';
  const tpl = toTemplate('<header>' + link + '</header><section><h1>Hello</h1><img width="760" height="1688" src="{{m1}}" alt="Preview">' + link + '</section>').tpl;
  const result = prepareOpening(tpl, {});
  assert.equal(result.body.match(/href=/g)?.length, 2);
  assert.equal(result.body.match(/data-primary=/g)?.length, 1);
  assert.match(result.body, /<section>.*data-primary/);
  assert.match(result.css, /^img\{height:auto\}/);
  assert.deepEqual(prepareOpening(result, {}), result);
});
