// The generated-page sanitizer: nothing a model writes may load a foreign URL or run code.
// Run from app/web: `npx tsx --test lib/couldbe/__tests__/html.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanCss, cleanDecls, dropBadSlots, fill, pageCsp, pageDocument, pinViewportUnits, renderPage, toTemplate } from "../html";

const FOREIGN = /evil\.example|url\s*\(|@import|image-set|expression|javascript:/i;

describe("css", () => {
  it("strips url() and @import written with CSS escapes", () => {
    const css = [
      "a{background:u\\72l(https://evil.example/a.png)}",
      "b{background:\\75\\72\\6c(https://evil.example/b.png)}",
      "c{background-image:\\000075rl(https://evil.example/c.png)}",
      "d{background:image-s\\65t(url(https://evil.example/d.png) 1x)}",
      "@\\69mport url(https://evil.example/e.css);",
      "\\40import url(https://evil.example/f.css);",
      "@import 'https://evil.example/g.css';",
      "e{color:red;background:url(https://evil.example/h.png)}",
      "f{width:expr\\65ssion(alert(1))}",
      "@font-face{font-family:x;src:url(https://evil.example/i.woff)}",
      "g{background:u/**/rl(https://evil.example/j.png)}",
      ".ok{color:#123456}",
    ].join("\n");
    const out = cleanCss(css);
    assert.doesNotMatch(out, FOREIGN, out);
    assert.match(out, /\.ok\{color:#123456\}/);
    assert.match(out, /e\{color:red\}/);
  });
  it("cleans style attributes the same way", () => {
    assert.equal(cleanDecls("color:red; background:u\\72l(https://evil.example/x.png)"), "color:red");
    assert.equal(cleanDecls("background:url(https://evil.example/x.png)"), "");
  });
  it("cannot close the style element", () => {
    assert.doesNotMatch(cleanCss("a{content:'</style><script>alert(1)</script>'}"), /<\/style|<script/i);
  });
});

describe("html", () => {
  const evil = `<!doctype html><html><head>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&display=swap">
    <link rel="stylesheet" href="https://evil.example/x.css">
    <style>@\\69mport url(https://evil.example/s.css); h1{color:blue}</style>
    <script>alert(1)</script></head>
    <body onload="alert(1)"><h1 onclick="x()" style="background:u\\72l(https://evil.example/q.png);color:green">{{name}}</h1>
    <a href="javascript:alert(1)">bad</a><a href="{{tel}}">Call {{phone}}</a><a href="https://evil.example">e</a>
    <img src="https://evil.example/x.png"><img src="{{photo}}" onerror="x()">
    <iframe src="https://evil.example"></iframe><form><input name="q"></form><p>after</p>
    <svg viewBox="0 0 10 10"><foreignObject><div>x</div></foreignObject><use href="https://evil.example#x"/></svg>
    </body></html>`;

  it("keeps only allowed tags, attributes, links and the photo slot", () => {
    const { tpl } = toTemplate(evil);
    const all = tpl.body + tpl.css + tpl.fonts.join(" ");
    assert.doesNotMatch(all, /evil\.example|<script|onload|onclick|onerror|javascript:|<iframe|<form|<input|foreignobject/i, all);
    assert.deepEqual(tpl.fonts, ["https://fonts.googleapis.com/css2?family=Archivo+Black&display=swap"]);
    assert.match(tpl.body, /<a href="\{\{tel\}\}" target="_top">/);
    assert.match(tpl.body, /<img src="\{\{photo\}\}" alt="">/);
    assert.match(tpl.body, /<p>after<\/p>/);
  });

  it("escapes slot values and allows only this business's addresses after filling", () => {
    const { tpl } = toTemplate(evil);
    const data = { name: "Joe <script>alert(1)</script>", tel: "tel:6025550143", phone: "(602) <b>", photo: "https://lh3.googleusercontent.com/p/abc?x=1&y=2" };
    const page = renderPage(tpl, data);
    assert.doesNotMatch(page.body, /<script|<b>/);
    assert.match(page.body, /href="tel:6025550143"/);
    const doc = pageDocument(tpl, data);
    assert.match(doc, /img-src https:\/\/lh3\.googleusercontent\.com;/);
    assert.match(pageCsp(null), /img-src 'none'/);
  });

  it("fills blocks by presence", () => {
    assert.equal(fill("{{#photo}}A{{/photo}}{{^photo}}B{{/photo}}", { photo: "" }), "B");
    assert.equal(fill("{{#review1}}{{review1.text}}{{/review1}}", { review1: "yes", "review1.text": "<i>hi</i>" }), "&lt;i&gt;hi&lt;/i&gt;");
  });

  it("takes the site's own images and links only through their slots", () => {
    const html = `<h1>{{name}}</h1>
      <img src="{{m3}}"><img src="{{i2.img}}"><img src="{{g1}}"><img src="{{m3}}x"><img src="https://evil.example/{{m3}}">
      <a href="{{l4}}">Menu</a><a href="{{i2.href}}">Item</a><a href="{{mailto}}">Email</a><a href="mailto:x@evil.example">M</a>
      <a href="{{l4}}/../x">bad</a><a href="javascript:{{l4}}">bad</a>`;
    const { tpl } = toTemplate(html);
    assert.match(tpl.body, /<img src="\{\{m3\}\}" alt="">/);
    assert.match(tpl.body, /<img src="\{\{i2\.img\}\}" alt="">/);
    assert.match(tpl.body, /<img src="\{\{g1\}\}" alt="">/);
    assert.equal((tpl.body.match(/<img/g) ?? []).length, 3, tpl.body);
    assert.match(tpl.body, /<a href="\{\{l4\}\}" target="_blank" rel="noopener noreferrer nofollow">Menu<\/a>/);
    assert.match(tpl.body, /<a href="\{\{i2\.href\}\}"/);
    assert.match(tpl.body, /<a href="\{\{mailto\}\}" target="_top">Email<\/a>/);
    // a literal mailto becomes the business's own email slot, never a foreign address
    assert.doesNotMatch(tpl.body, /evil\.example|javascript/);
    assert.equal((tpl.body.match(/href=/g) ?? []).length, 4, tpl.body);
  });

  it("fills site slots with our photo route and their own links, and the CSP names only those image hosts", () => {
    const { tpl } = toTemplate(`<h1>{{name}}</h1><img src="{{m3}}"><img src="{{g1}}"><a href="{{l4}}">{{l4.label}}</a><p>{{t2}}</p>`);
    const data = {
      name: "Page Pottery",
      m3: "https://lead-agent-mu.vercel.app/p/abcdefghijkl/img/m3",
      g1: "https://lh3.googleusercontent.com/p/x",
      l4: "https://pagepottery.com/shop?a=1&b=2",
      "l4.label": "Shop <b>now</b>",
      t2: "We turn mud to stone. <script>x</script>",
    };
    const page = renderPage(tpl, data);
    assert.match(page.body, /src="https:\/\/lead-agent-mu\.vercel\.app\/p\/abcdefghijkl\/img\/m3"/);
    assert.match(page.body, /href="https:\/\/pagepottery\.com\/shop\?a=1&amp;b=2"/);
    assert.doesNotMatch(page.body, /<script|<b>/);
    const csp = pageCsp(data);
    assert.match(csp, /img-src (https:\/\/lead-agent-mu\.vercel\.app https:\/\/lh3\.googleusercontent\.com|https:\/\/lh3\.googleusercontent\.com https:\/\/lead-agent-mu\.vercel\.app);/);
    // a value that is not one of the address slots never becomes a link or an image
    const sneaky = renderPage(toTemplate(`<h1>x</h1><a href="{{l4}}">a</a>`).tpl, { l4: "javascript:alert(1)" });
    assert.doesNotMatch(sneaky.body, /href=/);
    const foreign = renderPage(toTemplate(`<h1>x</h1><img src="{{m1}}">`).tpl, { m1: "data:image/svg+xml,<svg onload=alert(1)>" });
    assert.doesNotMatch(foreign.body, /<img/);
  });

  it("pins viewport units to the device's screen height when the frame is as tall as the page", () => {
    assert.equal(pinViewportUnits(".h{min-height:100vh;height:calc(80svh - 2rem);top:-5dvh}", 900), ".h{min-height:900px;height:calc(720px - 2rem);top:-45px}");
  });
});

describe("slot syntax", () => {
  it("takes a slot inside a slot out of the template, so the visitor never sees a half-filled {{t12}}", () => {
    const html = `<main><h1>{{name}}</h1><p class="lead">{{t{{reviews_count}}}}</p><p>{{t3}}</p>${"<p>x</p>".repeat(60)}</main>`;
    const { tpl, dropped } = toTemplate(html);
    assert.doesNotMatch(tpl.body, /\{\{t\{\{|reviews_count/);
    assert.match(tpl.body, /\{\{t3\}\}/);
    assert.ok(dropped.some((d) => /malformed slot/.test(d)));
  });
  it("fills an old template with a nested slot without showing braces", () => {
    const out = fill(`<p>{{t{{reviews_count}}}}</p><p>{{t3}}</p>`, { reviews_count: "12", t3: "Roof repair", t12: "secret" });
    assert.equal(out, "<p></p><p>Roof repair</p>");
    assert.doesNotMatch(out, /secret|\{|\}/);
  });
  it("takes a stray brace construct out whole and keeps well-formed slots and blocks", () => {
    const { text, bad } = dropBadSlots("<p>{{ name }} {{#tel}}<a>{{phone}}</a>{{/tel}} {{oops</p><p>{{ not a key }} x}}y</p>");
    assert.equal(text, "<p>{{ name }} {{#tel}}<a>{{phone}}</a>{{/tel}} </p><p> </p>");
    assert.equal(bad.length, 3);
  });
  it("leaves CSS braces in a style block alone", () => {
    const css = "<style>@media (min-width:768px){.a{color:red}}</style>";
    assert.equal(dropBadSlots(css + "<p>{{t1}}</p>").text, css + "<p>{{t1}}</p>");
    const { tpl } = toTemplate(`${css}<main><h1>{{name}}</h1>${"<p>x</p>".repeat(60)}</main>`);
    assert.match(tpl.css, /@media/);
  });
  it("never lets a crafted slot inside an attribute through", () => {
    const html = [
      `<main><h1>{{name}}</h1>`,
      `<a href="{{t{{tel}}}}">a</a>`,
      `<a href="{{tel}}{{maps}}">b</a>`,
      `<a href="{{maps}}}}" class="m">c</a>`,
      `<p title="{{a{{b}}}}" class="k">t</p>`,
      `<p title="x}}&quot; onmouseover=&quot;alert(1)">u</p>`,
      `<p {{x}}="1" data-role="r">v</p>`,
      `<img src="{{g1}}}}" alt="{{i{{n}}.title}}">`,
      `<img src="{{g2}}" alt="{{i2.title}}">`,
      "<p>x</p>".repeat(60),
      `</main>`,
    ].join("");
    const { tpl } = toTemplate(html);
    assert.doesNotMatch(tpl.body, /\{\{[^}]*\{\{|\}\}\}|\{\{x\}\}=/);
    for (const m of tpl.body.matchAll(/\s([\w-]+)="([^"]*)"/g)) {
      assert.doesNotMatch(m[1], /[{}]|^on/);
      if (/\{\{|\}\}/.test(m[2])) assert.match(m[2], /^(\{\{\s*[\w.]+\s*\}\}|[^{}]*)+$/, m[0]);
      if (m[1] === "href" || m[1] === "src") assert.ok(!/\{\{|\}\}/.test(m[2]) || /^\{\{[\w.]+\}\}$/.test(m[2]), m[0]);
    }
    assert.match(tpl.body, /<img src="\{\{g2\}\}" alt="\{\{i2\.title\}\}">/);
    // filled, a crafted value from the data cannot open markup either
    const filled = renderPage(tpl, { name: "N", g2: "https://img.example/a.jpg", "i2.title": '"><script>alert(1)</script>', tel: "tel:1" });
    assert.doesNotMatch(filled.body, /<script/i);
    for (const m of filled.body.matchAll(/\s([\w-]+)="[^"]*"/g)) assert.doesNotMatch(m[1], /^on/);
  });
});
