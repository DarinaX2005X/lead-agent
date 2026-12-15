// The downloaded site: a clean static folder with the business's real content and pictures, nothing of
// Frontage. Run from app/web: `npx tsx --test lib/editor/__tests__/export.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { buildSiteZip, creditsOf, imageUrlsOf, zipFilename } from "../export";
import { bake, buildSlotData, applyOps } from "../doc";
import { makeState, FIXTURE_CTX, FIXTURE_SLOTS } from "./fixture";
import { renderPage } from "@/lib/couldbe/html";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function zipOf(state = makeState(), withImages = true) {
  const page = bake(state);
  const slots = buildSlotData(state, FIXTURE_SLOTS);
  const urls = imageUrlsOf(renderPage(page, slots).body);
  const images = new Map(withImages ? urls.map((u) => [u, { bytes: JPEG, type: "image/jpeg" }] as const) : []);
  const files = unzipSync(buildSiteZip({ page, slots, title: FIXTURE_CTX.name, description: FIXTURE_CTX.description, images }));
  return { files, urls };
}

describe("buildSiteZip", () => {
  it("has index.html, styles.css, README.txt and the pictures", () => {
    const { files, urls } = zipOf();
    assert.ok(files["index.html"] && files["styles.css"] && files["README.txt"]);
    assert.ok(urls.length > 0, "the fixture shows at least one picture");
    const pics = Object.keys(files).filter((f) => f.startsWith("images/"));
    assert.equal(pics.length, urls.length);
    assert.deepEqual(files[pics[0]], JPEG);
  });

  it("links the pictures relatively and the stylesheet", () => {
    const html = strFromU8(zipOf().files["index.html"]);
    assert.ok(/src="images\/picture-01\.jpg"/.test(html));
    assert.ok(!/src="https?:/.test(html), "no picture left at a remote address when it was saved");
    assert.ok(html.includes('href="styles.css"'));
  });

  it("carries the business, never Frontage, a script, a slot or a CSP", () => {
    const html = strFromU8(zipOf().files["index.html"]);
    const readme = strFromU8(zipOf().files["README.txt"]);
    assert.ok(html.includes(FIXTURE_CTX.name));
    for (const s of [html, readme]) assert.ok(!/frontage/i.test(s), s.slice(0, 200));
    assert.ok(!/<script|\{\{|Content-Security-Policy/i.test(html));
  });

  it("keeps a picture that could not be fetched at its address and says so", () => {
    const { files } = zipOf(makeState(), false);
    const html = strFromU8(files["index.html"]);
    assert.ok(/src="https:\/\//.test(html));
    assert.ok(/could not be downloaded/.test(strFromU8(files["README.txt"])));
  });

  it("puts the designer's edits in the site", () => {
    const s = applyOps(makeState(), [{ op: "setText", key: "t5", value: "Open at six" }], FIXTURE_CTX.concepts);
    assert.ok(strFromU8(zipOf(s).files["index.html"]).includes("Open at six"));
  });

  it("lists the photo credits", () => {
    const credits = creditsOf(FIXTURE_SLOTS);
    const readme = strFromU8(zipOf().files["README.txt"]);
    for (const c of credits) assert.ok(readme.includes(c));
  });
});

describe("zipFilename", () => {
  it("is the business name as a file name", () => {
    assert.equal(zipFilename("Prime Roofing"), "prime-roofing-site.zip");
    assert.equal(zipFilename("All Aloha Plumbing, LLC"), "all-aloha-plumbing-llc-site.zip");
    assert.equal(zipFilename(""), "site-site.zip");
  });
});
