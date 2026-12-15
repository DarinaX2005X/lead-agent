// Generated could-be pages: the sanitizer, the slot filler and the two ways the page is shown.
// Pure and client-safe (no DOM): it runs where the studio stores a draft and where CouldBe renders one.
//
// A page is written by the studio's model as HTML + CSS with slots ({{phone}}, {{review1.text}}...) for
// every Google fact, so what is stored holds only the business's own words and our design; the facts
// are filled in live at render. Nothing the model wrote reaches the browser unless it passes here:
// an allowlist of tags and attributes re-serialised from scratch, CSS without url(), @import or
// @font-face, links only to the business's own call, map and booking addresses, one image (their
// photo), fonts only from Google Fonts. On the proof page it runs in a sandboxed iframe with a CSP.

export const FONT_CSS_HOST = "https://fonts.googleapis.com/";
export const FONT_FILE_HOST = "https://fonts.gstatic.com";
export const PHOTO_HOSTS = ["https://lh3.googleusercontent.com", "https://lh4.googleusercontent.com", "https://lh5.googleusercontent.com", "https://lh6.googleusercontent.com"];
export const MAX_TEMPLATE = 90_000; // characters

// ---------- the tokenizer ----------
type Tok = { t: "text"; v: string } | { t: "open"; name: string; attrs: [string, string][]; self: boolean } | { t: "close"; name: string } | { t: "raw"; name: string; v: string };

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", middot: "·", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", copy: "©", bull: "•", star: "★", times: "×" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function tokenize(html: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out.push({ t: "text", v: html.slice(i) });
      break;
    }
    if (lt > i) out.push({ t: "text", v: html.slice(i, lt) });
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const end = html.indexOf(">", lt);
      i = end < 0 ? n : end + 1;
      continue;
    }
    const m = /^<\/?([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt, lt + 40));
    if (!m) {
      out.push({ t: "text", v: "<" });
      i = lt + 1;
      continue;
    }
    const closing = html[lt + 1] === "/";
    const name = m[1].toLowerCase();
    // read to the end of the tag, honouring quotes
    let j = lt + m[0].length;
    const attrs: [string, string][] = [];
    let self = false;
    while (j < n && html[j] !== ">") {
      if (/\s/.test(html[j])) {
        j++;
        continue;
      }
      if (html[j] === "/") {
        self = true;
        j++;
        continue;
      }
      const am = /^([^\s"'>\/=]+)/.exec(html.slice(j, j + 200));
      if (!am) {
        j++;
        continue;
      }
      const an = am[1].toLowerCase();
      j += am[1].length;
      while (j < n && /\s/.test(html[j])) j++;
      let val = "";
      if (html[j] === "=") {
        j++;
        while (j < n && /\s/.test(html[j])) j++;
        const q = html[j];
        if (q === '"' || q === "'") {
          const end = html.indexOf(q, j + 1);
          val = html.slice(j + 1, end < 0 ? n : end);
          j = end < 0 ? n : end + 1;
        } else {
          const vm = /^[^\s>]*/.exec(html.slice(j))!;
          val = vm[0];
          j += val.length;
        }
      }
      self = false;
      attrs.push([an, decodeEntities(val)]);
    }
    i = j + 1;
    if (closing) {
      out.push({ t: "close", name });
      continue;
    }
    if (name === "style" || name === "script" || name === "textarea" || name === "title") {
      const end = html.toLowerCase().indexOf(`</${name}`, i);
      const v = html.slice(i, end < 0 ? n : end);
      out.push({ t: "raw", name, v });
      const gt = end < 0 ? n : html.indexOf(">", end);
      i = gt < 0 ? n : gt + 1;
      // keep the link of a stylesheet tag for fonts
      if (name === "style") out.push({ t: "open", name: "__style_end", attrs: [], self: true });
      continue;
    }
    out.push({ t: "open", name, attrs, self });
  }
  return out;
}

// ---------- what may pass ----------
const VOID = new Set(["br", "hr", "img", "wbr", "link", "meta", "input", "source", "track", "param", "area", "col", "embed", "keygen", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "stop", "use"]);
const HTML_TAGS = new Set(["div", "section", "header", "footer", "main", "nav", "article", "aside", "h1", "h2", "h3", "h4", "h5", "h6", "p", "span", "a", "b", "strong", "em", "i", "small", "u", "s", "mark", "sup", "sub", "ul", "ol", "li", "dl", "dt", "dd", "figure", "figcaption", "img", "blockquote", "q", "cite", "br", "hr", "wbr", "time", "address", "abbr", "table", "thead", "tbody", "tr", "th", "td", "picture"]);
const SVG_TAGS = new Set(["svg", "g", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "defs", "lineargradient", "radialgradient", "stop", "clippath", "title", "text", "tspan", "use", "symbol", "mask", "pattern"]);
const SVG_CASE: Record<string, string> = { lineargradient: "linearGradient", radialgradient: "radialGradient", clippath: "clipPath", viewbox: "viewBox", preserveaspectratio: "preserveAspectRatio", gradientunits: "gradientUnits", gradienttransform: "gradientTransform", patternunits: "patternUnits", clippathunits: "clipPathUnits", maskunits: "maskUnits", textlength: "textLength" };
const GLOBAL_ATTRS = new Set(["class", "id", "style", "title", "lang", "dir", "role", "aria-label", "aria-hidden", "aria-labelledby", "aria-describedby", "data-lead", "data-role", "datetime"]);
const SVG_ATTRS = new Set(["viewbox", "xmlns", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "stroke-opacity", "fill-opacity", "fill-rule", "clip-rule", "opacity", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "x2", "y1", "y2", "width", "height", "points", "transform", "offset", "stop-color", "stop-opacity", "preserveaspectratio", "gradientunits", "gradienttransform", "fx", "fy", "clip-path", "mask", "font-size", "font-weight", "text-anchor", "dominant-baseline", "letter-spacing", "patternunits", "clippathunits", "maskunits", "href", "focusable", "vector-effect", "textlength", "dx", "dy"]);

export type UrlRule = (kind: "href" | "src", url: string) => string | null;

// Slot-aware rule for a stored template: a link may only be one of the business's own addresses (call,
// map, booking, email, a page or action link of their own site, an item's link), an image only one of
// their photos (a listing photo, an image of their site through our photo route, an item's image).
const SRC_SLOT_RE = /^\{\{\s*(photo|g\d{1,2}|m\d{1,3}|i\d{1,3}\.img)\s*\}\}$/;
const HREF_SLOT_RE = /^\{\{\s*(tel|maps|booking|mailto|l\d{1,3}|i\d{1,3}\.href)\s*\}\}$/;
export const templateUrls: UrlRule = (kind, raw) => {
  const u = raw.trim();
  if (kind === "src") {
    const m = SRC_SLOT_RE.exec(u);
    return m ? `{{${m[1]}}}` : /\{\{\s*photo\s*\}\}/.test(u) ? "{{photo}}" : null;
  }
  const m = HREF_SLOT_RE.exec(u);
  if (m) return `{{${m[1]}}}`;
  for (const k of ["tel", "maps", "booking"]) if (u.includes(`{{${k}}}`)) return `{{${k}}}`;
  if (/^tel:/i.test(u) || u.includes("{{phone}}")) return "{{tel}}";
  if (/^mailto:/i.test(u) || u.includes("{{email}}")) return "{{mailto}}";
  if (/^#[\w-]*$/.test(u)) return u;
  return null;
};

// ---------- CSS ----------
const BAD_CSS = /expression\s*\(|behavior\s*:|-moz-binding|javascript:|vbscript:|url\s*\(|@import|image-set\s*\(|(^|[\s;{])src\s*:|@font-face|binding/i;
// CSS escapes ("u\72l(", "\40import") are decoded the way the browser decodes them, so the checks see
// what the browser will see; NUL, comments and stray quotes cannot hide a token either.
export function decodeCssEscapes(s: string): string {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([0-9a-f]{1,6})[ \t\n\r\f]?/gi, (_m, h: string) => {
      const n = parseInt(h, 16);
      return n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "�";
    })
    .replace(/\\\r?\n/g, "")
    .replace(/\\(.)/g, "$1")
    .replace(/\u0000/g, "�");
}
const unsafeCss = (s: string) => BAD_CSS.test(s) || BAD_CSS.test(decodeCssEscapes(s));
// One declaration block: drop anything that loads a URL or could run code.
export function cleanDecls(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/;(?![^(]*\))/)
    .map((d) => d.trim())
    .filter((d) => d && d.includes(":") && !unsafeCss(d))
    .join("; ")
    .replace(/</g, "\\3c ");
}

type Rule = { sel: string; body: string } | { at: string; rules: Rule[] } | { at: string; raw: string };
function parseCss(css: string): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  const s = css.replace(/\/\*[\s\S]*?\*\//g, "");
  while (i < s.length) {
    const open = s.indexOf("{", i);
    const semi = s.indexOf(";", i);
    if (open < 0) break;
    if (semi >= 0 && semi < open) {
      i = semi + 1; // a statement without a block (@import, @charset, stray text): dropped
      continue;
    }
    const head = s.slice(i, open).trim();
    // find the matching brace
    let depth = 1;
    let j = open + 1;
    while (j < s.length && depth) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}") depth--;
      j++;
    }
    const inner = s.slice(open + 1, j - 1);
    i = j;
    if (head.startsWith("@")) {
      const name = head.split(/[\s(]/)[0].toLowerCase();
      if (name === "@media" || name === "@supports" || name === "@container" || name === "@layer") out.push({ at: head, rules: parseCss(inner) });
      else if (name === "@keyframes" || name === "@-webkit-keyframes") out.push({ at: head, raw: inner });
      // @font-face, @page, @import and the rest are dropped
      continue;
    }
    if (head) out.push({ sel: head, body: inner });
  }
  return out;
}
// A selector or an at-rule head with an escape, a quote-breaking character or a URL is dropped whole.
const badHead = (h: string) => /[\\<{}]/.test(h) || unsafeCss(h);
function writeCss(rules: Rule[]): string {
  return rules
    .map((r) => {
      if ("sel" in r) {
        const body = cleanDecls(r.body);
        return body && !badHead(r.sel) ? `${r.sel}{${body}}` : "";
      }
      if (badHead(r.at)) return "";
      if ("rules" in r) return `${r.at}{${writeCss(r.rules)}}`;
      const frames = parseCss(r.raw)
        .map((f) => ("sel" in f && !badHead(f.sel) ? `${f.sel}{${cleanDecls(f.body)}}` : ""))
        .join("");
      return `${r.at}{${frames}}`;
    })
    .join("\n");
}
export function cleanCss(css: string): string {
  return writeCss(parseCss(css));
}

// ---------- the sanitizer ----------
export type Clean = { body: string; css: string; fonts: string[]; dropped: string[] };

export function sanitize(html: string, urls: UrlRule): Clean {
  const toks = tokenize(html.slice(0, MAX_TEMPLATE * 2));
  const dropped = new Set<string>();
  const css: string[] = [];
  const fonts: string[] = [];
  const out: string[] = [];
  const stack: string[] = [];
  let skip = 0; // inside a dropped element whose content must go too (svg foreign objects, select...)
  let inSvg = 0;
  for (const tk of toks) {
    if (tk.t === "raw") {
      if (tk.name === "style") css.push(tk.v);
      else dropped.add(tk.name);
      continue;
    }
    if (tk.t === "text") {
      if (!skip) out.push(esc(decodeEntities(tk.v)).replace(/&quot;/g, '"'));
      continue;
    }
    if (tk.t === "open") {
      const name = tk.name;
      if (name === "__style_end") continue;
      if (name === "link") {
        const rel = tk.attrs.find(([k]) => k === "rel")?.[1] ?? "";
        const href = tk.attrs.find(([k]) => k === "href")?.[1] ?? "";
        if (/stylesheet/i.test(rel) && href.startsWith(FONT_CSS_HOST) && /^[\w:/.?=&%+;,@\-]+$/.test(href) && fonts.length < 3) fonts.push(href);
        continue;
      }
      if (["html", "head", "body", "meta", "base", "title"].includes(name)) continue;
      if (["button", "select", "option", "form", "input", "textarea", "iframe", "object", "embed", "video", "audio", "canvas", "noscript", "template", "foreignobject", "math", "frame", "frameset", "applet", "portal", "dialog", "slot"].includes(name)) {
        dropped.add(name);
        if (!tk.self && !VOID.has(name)) skip++;
        continue;
      }
      if (skip) {
        if (!tk.self && !VOID.has(name)) skip++;
        continue;
      }
      const isSvg = inSvg > 0 || name === "svg";
      if (!(isSvg ? SVG_TAGS.has(name) : HTML_TAGS.has(name))) {
        dropped.add(name);
        continue; // unknown tag: its content stays, the tag goes
      }
      const attrs: string[] = [];
      for (const [k0, v0] of tk.attrs) {
        const k = k0.toLowerCase();
        let v = v0;
        if (k.startsWith("on") || /^xmlns:/.test(k)) continue;
        // slot markup is only ever a whole, well-formed slot: never in a name, never half-made in a value
        if (/[{}]/.test(k) || hasBadSlot(v)) {
          dropped.add("attr");
          continue;
        }
        if (k === "style") {
          v = cleanDecls(v);
          if (!v) continue;
        } else if (name === "a" && k === "data-primary") {
          // The browser audit measures the actual CTA, which may be a menu or a booking, not a call.
          v = "";
        } else if (name === "a" && k === "href") {
          const ok = urls("href", v);
          if (!ok) {
            dropped.add("href");
            continue;
          }
          v = ok;
        } else if (name === "img" && k === "src") {
          const ok = urls("src", v);
          if (!ok) {
            dropped.add("img");
            continue;
          }
          v = ok;
        } else if (name === "img" && ["alt", "width", "height", "loading", "decoding"].includes(k)) {
          // kept
        } else if (isSvg && SVG_ATTRS.has(k)) {
          if (k === "href" && !/^#[\w-]+$/.test(v)) continue;
          if (/url\s*\(\s*(?!#)/i.test(v)) continue;
        } else if (!(GLOBAL_ATTRS.has(k) || /^aria-[a-z]+$/.test(k) || (name === "time" && k === "datetime") || ((name === "td" || name === "th") && (k === "colspan" || k === "rowspan")) || (name === "ol" && (k === "start" || k === "reversed")))) {
          continue;
        }
        if (/javascript:|vbscript:|data:text/i.test(v)) continue;
        if ((k === "href" || k === "src") && /\{\{|\}\}/.test(v) && !SLOT_ONE.test(v)) continue;
        attrs.push(`${isSvg ? (SVG_CASE[k] ?? k) : k}="${esc(v)}"`);
      }
      if (name === "img") {
        if (!tk.attrs.some(([k]) => k === "src") || !attrs.some((a) => a.startsWith("src="))) continue;
        if (!attrs.some((a) => a.startsWith("alt="))) attrs.push('alt=""');
      }
      if (name === "a" && attrs.some((a) => a.startsWith("href="))) {
        const href = attrs.find((a) => a.startsWith("href="))!.slice(6, -1);
        attrs.push(/^\{\{(tel|mailto)\}\}$|^(tel|mailto):/.test(href) ? 'target="_top"' : /^#/.test(href) ? "" : 'target="_blank" rel="noopener noreferrer nofollow"');
      }
      const tag = isSvg ? (SVG_CASE[name] ?? name) : name;
      const selfClose = tk.self || VOID.has(name);
      out.push(`<${tag}${attrs.filter(Boolean).length ? " " + attrs.filter(Boolean).join(" ") : ""}${selfClose && isSvg ? "/" : ""}>`);
      if (!selfClose) {
        stack.push(name);
        if (name === "svg") inSvg++;
      }
      continue;
    }
    // close
    const name = tk.name;
    if (skip) {
      if (!VOID.has(name)) skip--;
      continue;
    }
    const at = stack.lastIndexOf(name);
    if (at < 0) continue; // a stray close tag
    while (stack.length > at) {
      const top = stack.pop()!;
      if (top === "svg") inSvg--;
      const isSvg = inSvg > 0 || top === "svg";
      out.push(`</${isSvg ? (SVG_CASE[top] ?? top) : top}>`);
    }
  }
  while (stack.length) {
    const top = stack.pop()!;
    out.push(`</${SVG_CASE[top] ?? top}>`);
  }
  return { body: out.join(""), css: cleanCss(css.join("\n")), fonts, dropped: [...dropped] };
}

// A stored template: sanitized with slot URLs, as one string ([fonts] + <style> + body).
// height: as measured in Chrome at 390 px; heights: at each rendered width ("390", "768", "1440")
export type PageTemplate = { body: string; css: string; fonts: string[]; height?: number; heights?: Record<string, number> };
export function toTemplate(html: string): { tpl: PageTemplate; dropped: string[] } {
  // malformed slot markup goes from the raw page before it is sanitized, never from sanitized markup;
  // if the sanitized body still holds any, the cleaned body is sanitized again
  const first = dropBadSlots(html);
  let c = sanitize(first.text, templateUrls);
  const bad = [...first.bad];
  for (let guard = 0; guard < 2; guard++) {
    const again = dropBadSlots(c.body);
    if (!again.bad.length) break;
    bad.push(...again.bad);
    c = { ...sanitize(again.text, templateUrls), css: c.css, fonts: c.fonts };
  }
  return { tpl: { body: c.body, css: c.css, fonts: c.fonts }, dropped: [...c.dropped, ...bad.map((b) => `malformed slot ${b.slice(0, 40)}`)] };
}

// One well-formed slot: {{key}}, {{#key}}, {{^key}} or {{/key}}.
const SLOT_ONE = /^\{\{\s*[#^/]?\s*[\w.]+\s*\}\}$/;
export const hasBadSlot = (v: string) => /\{\{|\}\}/.test(v.split(/\{\{\s*[#^/]?\s*[\w.]+\s*\}\}/).join(""));

// Slot markup that is not one well-formed slot: a slot inside a slot ("{{t{{reviews_count}}}}"), a brace
// pair around anything but a key, or a lone "{{" or "}}" with what is glued to it. Filled, it would show
// the visitor a half-made "{{t12}}", so each such construct is taken out whole. Style blocks are left as
// they are (CSS closes nested rules with "}}"). Runs only on markup that is sanitized afterwards.
export function dropBadSlots(text: string): { text: string; bad: string[] } {
  const bad: string[] = [];
  const take = (m: string) => (bad.push(m), "");
  const clean = (part: string) => {
    let s = part;
    for (let guard = 0; guard < 4; guard++) {
      const next = s.replace(/\{\{[^{}<>]*\{\{[^{}<>]*\}\}[^{}<>]*\}\}/g, take);
      if (next === s) break;
      s = next;
    }
    return s
      .split(/(\{\{\s*[#^/]?\s*[\w.]+\s*\}\})/)
      .map((p, i) => (i % 2 ? p : p.replace(/\{\{[^{}<>]*\}\}/g, take).replace(/[^\s<>"'=]*\{\{[^\s<>"']*/g, take).replace(/[^\s<>"'=]*\}\}[^\s<>"']*/g, take)))
      .join("");
  };
  const out = text
    .split(/(<style\b[\s\S]*?<\/style\s*>)/i)
    .map((p, i) => (i % 2 ? p : clean(p)))
    .join("");
  return { text: out, bad };
}
export function parseTemplate(v: unknown): PageTemplate | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.body !== "string" || typeof o.css !== "string" || !Array.isArray(o.fonts)) return null;
  if (o.body.length + o.css.length > MAX_TEMPLATE || o.body.length < 200) return null;
  const height = typeof o.height === "number" && o.height > 0 && o.height < 40000 ? Math.round(o.height) : undefined;
  const hs = o.heights && typeof o.heights === "object" ? Object.fromEntries(Object.entries(o.heights as Record<string, unknown>).filter(([k, v]) => /^(390|768|1440)$/.test(k) && typeof v === "number" && v > 0 && v < 40000).map(([k, v]) => [k, Math.round(v as number)])) : null;
  return { body: o.body, css: o.css, fonts: o.fonts.filter((f): f is string => typeof f === "string" && f.startsWith(FONT_CSS_HOST)).slice(0, 3), ...(height ? { height } : {}), ...(hs && Object.keys(hs).length ? { heights: hs } : {}) };
}

// ---------- the slots ----------
export type SlotData = Record<string, string | null | undefined>;

// Fills blocks then values. Values are escaped; a block key is true when its value is a non-empty string.
export function fill(text: string, data: SlotData): string {
  let s = dropBadSlots(text).text;
  for (let guard = 0; guard < 6; guard++) {
    const next = s.replace(/\{\{([#^])\s*([\w.]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/g, (_m, kind: string, key: string, inner: string) => {
      const has = Boolean(data[key]);
      return (kind === "#" ? has : !has) ? inner : "";
    });
    if (next === s) break;
    s = next;
  }
  // stray block markers left by a model that did not close one
  s = s.replace(/\{\{\s*[#^/]\s*[\w.]+\s*\}\}/g, "");
  return s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, key: string) => esc(data[key] ?? ""));
}

// Keys whose values are addresses a filled page may use (see lib/site/inventory.ts HREF_SLOT/SRC_SLOT).
const HREF_KEY = /^(tel|maps|booking|mailto|l\d+|i\d+\.href)$/;
const SRC_KEY = /^(photo|g\d+|m\d+|i\d+\.img)$/;
const valuesOf = (data: SlotData, re: RegExp) => new Set(Object.entries(data).filter(([k, v]) => re.test(k) && typeof v === "string" && v).map(([, v]) => v as string));

// The URL rule for a filled page: only the exact addresses of this business.
export function filledUrls(data: SlotData): UrlRule {
  const hrefs = valuesOf(data, HREF_KEY);
  const srcs = valuesOf(data, SRC_KEY);
  return (kind, raw) => {
    const u = decodeEntities(raw.trim());
    if (kind === "src") return srcs.has(u) && /^https?:\/\//.test(u) ? u : null;
    if (hrefs.has(u) && /^(https?:|tel:|mailto:)/i.test(u)) return u;
    if (/^#[\w-]*$/.test(u)) return u;
    return null;
  };
}

// A saved layout can outlive the listing details it was designed with. Keep complete claims only.
// Limit this recovery to short, self-contained rating labels. Leave other copy and nested blocks alone.
function ratingLabels(body: string, data: SlotData): string {
  if (data.rating && data.reviews_count && data.stars) return body;
  return body.replace(/<(span|small|p|strong)\b[^>]*>((?:[^<]|<(?:span|strong|b)\b[^>]*>\s*\{\{\s*(?:rating|stars|reviews_count)\s*\}\}\s*<\/(?:span|strong|b)>){1,220})<\/\1>/gi,
    (all, _tag, inner: string) => {
      const text = inner.replace(/<[^>]+>/g, "");
      const fields = [...text.matchAll(/\{\{\s*(rating|stars|reviews_count)\s*\}\}/g)];
      if (!fields.some((m) => !data[m[1]])) return all;
      const rest = text.replace(/\{\{[^}]+\}\}/g, " ").replace(/\b(?:from|on|out|of|google|maps|ratings?|reviews?|based|stars?|5)\b/gi, "");
      return /[\p{L}\p{N}]/u.test(rest) || fields.length !== (text.match(/\{\{/g) ?? []).length ? all : "";
    });
}

// Evaluate links after conditionals, escaping and the URL allowlist. Studio checks this same result,
// including on a draft where a missing listing or a hidden section made an intended action unusable.
export function resolveBody(tpl: PageTemplate, data: SlotData) {
  const filled = sanitize(fill(ratingLabels(tpl.body, data), data), filledUrls(data)).body;
  const ids = new Set([...filled.matchAll(/<[^>]+?\sid="([\w-]+)"/g)].map((m) => m[1]));
  let links = 0, primary = 0, broken = 0, brokenPrimary = 0;
  const body = filled.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/g, (all, attrs: string, inner: string) => {
    const href = /\shref="([^"]+)"/.exec(attrs)?.[1];
    const marked = /\sdata-primary=/.test(attrs);
    const text = inner.replace(/<[^>]+>/g, "").trim();
    const hasImage = /<img\b/.test(inner);
    const hasIcon = /<svg\b/.test(inner);
    if (href && (!href.startsWith("#") || ids.has(href.slice(1))) && (text || hasImage || hasIcon)) {
      links++;
      if (marked) primary++;
      return all;
    }
    broken++;
    if (marked) brokenPrimary++;
    // Never leave an empty painted button. Keep useful content such as an unlinked product or logo.
    if (!hasImage && (!text || /^(call|book|schedule|order|email|contact|buy)(?:\s+(?:us|now|your|an|a|the|today|online|appointment|class|stay|visit|here|team|office)){0,4}[.,!]?$/i.test(text))) return "";
    return inner;
  });
  return { body, links, primary, broken, brokenPrimary };
}

// The page as the browser gets it: filled, then sanitized again against the real addresses.
export function renderPage(tpl: PageTemplate, data: SlotData): { body: string; css: string; fonts: string[] } {
  const filled = resolveBody(tpl, data);
  return { body: filled.body, css: cleanCss(tpl.css), fonts: tpl.fonts };
}

// The sandbox a generated page runs in: never allow-scripts or allow-same-origin. Links leave it: tel:
// as a top-level custom-protocol navigation, the map and booking pages in a new tab.
export const PAGE_SANDBOX = "allow-popups allow-popups-to-escape-sandbox allow-top-navigation-to-custom-protocols";

// Images load only from the origins of this page's own image slots (listing photos, our photo route).
export function pageCsp(data: SlotData | string | null | undefined): string {
  const srcs = typeof data === "string" ? [data] : data ? [...valuesOf(data, SRC_KEY)] : [];
  const origins = new Set<string>();
  for (const s of srcs) {
    try {
      const u = new URL(s);
      if (u.protocol === "https:" || u.protocol === "http:") origins.add(u.origin);
    } catch {}
  }
  const img = origins.size ? [...origins].join(" ") : "'none'";
  return `default-src 'none'; style-src 'unsafe-inline' ${FONT_CSS_HOST}; font-src ${FONT_FILE_HOST}; img-src ${img}; base-uri 'none'; form-action 'none'`;
}

// The whole document of a generated page: in the iframe's srcdoc on the proof page, and served on its
// own (with the same CSP as a header, plus sandbox) to the Luxor Chrome that renders and measures it.
// Viewport units pinned to a device's real screen height: the proof page shows a generated page in a frame
// as tall as the whole page, where 100vh would otherwise mean thousands of pixels.
export function pinViewportUnits(css: string, screenH: number): string {
  return css.replace(/(-?\d*\.?\d+)(?:s|l|d)?vh\b/gi, (_m, n: string) => `${Math.round(Number(n) * screenH) / 100}px`);
}

export function pageDocument(tpl: PageTemplate, data: SlotData, opts: { screenH?: number } = {}): string {
  const p = renderPage(tpl, data);
  if (opts.screenH) p.css = pinViewportUnits(p.css, opts.screenH);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${esc(pageCsp(data))}"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">${p.fonts.map((f) => `<link rel="stylesheet" href="${esc(f)}">`).join("")}<style>html,body{margin:0}body{-webkit-text-size-adjust:100%}img{max-width:100%;filter:none!important;mix-blend-mode:normal!important;opacity:1!important}\n${p.css}</style></head><body class="ft-cb">${p.body}</body></html>`;
}
