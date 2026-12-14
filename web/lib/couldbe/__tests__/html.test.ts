// The generated-page sanitizer: nothing a model writes may load a foreign URL or run code.
// Run from app/web: `npx tsx --test lib/couldbe/__tests__/html.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cleanCss, cleanDecls, fill, pageCsp, pageDocument, renderPage, toTemplate } from "../html";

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
});
