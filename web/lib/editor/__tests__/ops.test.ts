// What a browser may send to the editor: only the editor's own edits, each checked against this page and
// this business, and never HTML. Run from app/web: `npx tsx --test lib/editor/__tests__/ops.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseClientOps, versionNote, type ClientOp } from "../ops";
import { isCopySlot } from "../copy-slots";
import { applyOps, bake } from "../doc";
import { makeState, FIXTURE_CTX } from "./fixture";

const ctx = { imageKeys: FIXTURE_CTX.images.map((i) => i.key), conceptCount: FIXTURE_CTX.concepts.length };
const check = (ops: unknown) => parseClientOps(ops, makeState(), ctx);

describe("parseClientOps", () => {
  it("accepts the editor's own edits", () => {
    const r = check([
      { op: "setText", key: "t5", value: "Bread at six every morning" },
      { op: "setText", key: "name", value: "Sunrise Bakery & Cafe" },
      { op: "setImage", key: "g1", to: "m1" },
      { op: "hide", sectionId: "gallery" },
      { op: "show", sectionId: "gallery" },
      { op: "move", sectionId: "about", direction: "up" },
      { op: "setPalette", concept: 1 },
      { op: "setType", concept: 0 },
    ]);
    assert.equal(r.ok, true);
  });

  it("refuses a redoSection from the browser, whatever it carries", () => {
    assert.equal(check([{ op: "redoSection", sectionId: "hero", html: "<section><script>alert(1)</script></section>" }]).ok, false);
    assert.equal(check([{ op: "redoSection", sectionId: "hero", html: "<section><h1>fine</h1></section>" }]).ok, false);
  });

  it("refuses unknown ops and extra fields", () => {
    assert.equal(check([{ op: "setHtml", html: "<img src=x onerror=alert(1)>" }]).ok, false);
    assert.equal(check([{ op: "hide", sectionId: "gallery", html: "<b>x</b>" }]).ok, false);
    assert.equal(check([{ op: "setText", key: "t5", value: "x", html: "<b>x</b>" }]).ok, false);
  });

  it("refuses malformed fields", () => {
    for (const bad of [
      [{ op: "setText", key: 5, value: "x" }],
      [{ op: "setText", key: "t5", value: { toString: "x" } }],
      [{ op: "setText", key: "{{tel}}", value: "x" }],
      [{ op: "setText", key: "t5", value: "x".repeat(601) }],
      [{ op: "move", sectionId: "about", direction: "sideways" }],
      [{ op: "setPalette", concept: "1" }],
      [{ op: "setPalette", concept: 1.5 }],
      [{ op: "setPalette", concept: -1 }],
      "not an array",
      [],
      [null],
    ]) assert.equal(check(bad).ok, false, JSON.stringify(bad));
  });

  it("refuses what is not on this page or not this business's", () => {
    assert.equal(check([{ op: "hide", sectionId: "nope" }]).ok, false);
    assert.equal(check([{ op: "setText", key: "t99", value: "x" }]).ok, false); // not a slot of this page
    assert.equal(check([{ op: "setText", key: "tel", value: "javascript:alert(1)" }]).ok, false); // an address, not text
    assert.equal(check([{ op: "setText", key: "rating", value: "5.0" }]).ok, false); // a Google fact
    assert.equal(check([{ op: "setImage", key: "g1", to: "g9" }]).ok, false); // not their image
    assert.equal(check([{ op: "setImage", key: "name", to: "m1" }]).ok, false); // not an image slot
    assert.equal(check([{ op: "setPalette", concept: 2 }]).ok, false); // only two directions proposed
  });
});

describe("applyOps sanitizes HTML before splicing (defence in depth)", () => {
  it("a malicious section reaches the page without script, handlers or foreign URLs", () => {
    const evil = `<section id="hero"><script>alert(1)</script><h1 onclick="alert(2)">Hi</h1><a href="javascript:alert(3)">x</a><img src="https://evil.example/x.png" onerror="alert(4)"><iframe src="https://evil.example"></iframe><style>body{background:url(https://evil.example/t)}</style></section>`;
    const s = applyOps(makeState(), [{ op: "redoSection", sectionId: "hero", html: evil }], FIXTURE_CTX.concepts);
    const body = bake(s).body;
    assert.ok(!/<script|onclick|onerror|javascript:|evil\.example|<iframe/i.test(body), body);
    assert.ok(body.includes("Hi"));
  });
});

describe("only the business's own words are editable (allowlist shared by screen and API)", () => {
  it("copy slots pass", () => {
    for (const k of ["name", "t5", "t123", "i3.title", "i12.text", "l2.label"]) assert.equal(isCopySlot(k), true, k);
  });
  it("reviews, ratings, hours, open state, credits, contact, prices and addresses never do", () => {
    for (const k of ["review1", "review1.text", "review2.author", "review3.stars", "review1.when", "rating", "stars", "reviews_count", "open", "open_word", "hours", "hours1", "hours2.time", "hours1.day", "photo_credit", "g1.credit", "phone", "tel", "address", "street", "maps", "booking", "mailto", "email", "photo", "g1", "m2", "i3", "i3.img", "i3.href", "i3.price", "l2", "tagline", "{{name}}", "name ", "t5.x"])
      assert.equal(isCopySlot(k), false, k);
  });
  it("the API refuses rewriting a review or a rating even when the page shows it", () => {
    const s = makeState();
    s.page = { ...s.page, body: s.page.body + "<section id=\"rv\"><p>{{review1.text}}</p><span>{{review1.author}}</span><span>{{stars}}</span><span>{{hours1.time}}</span></section>" };
    for (const key of ["review1.text", "review1.author", "stars", "hours1.time", "rating"])
      assert.equal(parseClientOps([{ op: "setText", key, value: "Best roofer ever" }], s, ctx).ok, false, key);
  });
});

describe("the version note is the server's", () => {
  it("is built from op names only", () => {
    const ops: ClientOp[] = [{ op: "setText", key: "t5", value: "restore:3" }, { op: "hide", sectionId: "gallery" }, { op: "setText", key: "name", value: "redo-cap:2026-01-01:0" }];
    const note = versionNote(ops);
    assert.equal(note, "edit:setText,hide");
    assert.ok(!/^(restore|redo-cap):/.test(note));
  });
  it("a note sent by the browser is not an accepted field of an op", () => {
    assert.equal(check([{ op: "hide", sectionId: "gallery", note: "restore:1" }]).ok, false);
  });
});
