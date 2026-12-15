// The downloaded site: a clean static folder with the business's real content and pictures, nothing of
// Frontage. Run from app/web: `npx tsx --test lib/editor/__tests__/export.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { buildSiteZip, creditsOf, downloadImages, imageSources, imageUrlsOf, zipFilename, type ImageFetcher } from "../export";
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

describe("which pictures are fetched, and from where (SSRF)", () => {
  const ctx = { slug: "sunrise-bakery", slots: { g1: "https://lh3.googleusercontent.com/p/abc=w800", m1: "https://lead-agent-mu.vercel.app/p/sunrise-bakery/img/m1", name: "x" }, imageSources: { m1: "https://sunrise-bakery.example.com/img/bread.jpg" } };
  it("only the business's image slots, never another address the page might hold", () => {
    const m = imageSources(["https://lh3.googleusercontent.com/p/abc=w800", "http://169.254.169.254/latest/meta-data", "http://127.0.0.1/x.png", "https://evil.example/x.png"], ctx);
    assert.deepEqual([...m.keys()], ["https://lh3.googleusercontent.com/p/abc=w800"]);
  });
  it("a picture of their own site is fetched from its inventory address, like the photo proxy", () => {
    const m = imageSources(["https://lead-agent-mu.vercel.app/p/sunrise-bakery/img/m1"], ctx);
    assert.equal(m.get("https://lead-agent-mu.vercel.app/p/sunrise-bakery/img/m1"), "https://sunrise-bakery.example.com/img/bread.jpg");
    assert.equal(imageSources(["https://lead-agent-mu.vercel.app/p/sunrise-bakery/img/m9"], { ...ctx, slots: { m9: "https://lead-agent-mu.vercel.app/p/sunrise-bakery/img/m9" } }).size, 0);
  });
});

describe("downloadImages: limits", () => {
  const big = (n: number) => new Uint8Array(n);
  const sources = new Map(Array.from({ length: 12 }, (_, i) => [`https://a/${i}`, `https://a/${i}`] as const));
  it("never more than 4 at a time", async () => {
    let now = 0, peak = 0;
    const f: ImageFetcher = async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 5)); now--; return { ok: true, type: "image/jpeg", bytes: big(10) }; };
    const got = await downloadImages(sources, f);
    assert.equal(got.size, 12);
    assert.ok(peak <= 4, String(peak));
  });
  it("passes the per-image cap to the fetcher and stops at the total", async () => {
    const asked: number[] = [];
    const f: ImageFetcher = async (_u, o) => { asked.push(o.maxBytes); return { ok: true, type: "image/jpeg", bytes: big(400) }; };
    const got = await downloadImages(sources, f, { perImage: 500, total: 1000, concurrency: 1, count: 40, timeoutMs: 100 });
    assert.equal(got.size, 2);
    assert.ok(asked.every((m) => m <= 500));
  });
  it("a refused fetch (private address, a redirect to one, too large) leaves the picture out", async () => {
    const f: ImageFetcher = async (u) => (u.endsWith("/1") ? { ok: false, error: "blocked" } : u.endsWith("/2") ? { ok: false, error: "too_large" } : { ok: true, type: "image/png", bytes: big(3) });
    const got = await downloadImages(new Map([["https://a/1", "https://a/1"], ["https://a/2", "https://a/2"], ["https://a/3", "https://a/3"]]), f);
    assert.deepEqual([...got.keys()], ["https://a/3"]);
  });
});
