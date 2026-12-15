// What a business's own website holds, as the could-be studio works from it: the pages a visitor can
// open, the text in reading order, repeated items (products, dishes, rooms, projects) with their prices,
// tables (menus, price lists, timetables), images, links, contacts, and the colours and type the site
// already paints with. Built from the Luxor Chrome's reading of the site (sandbox/capture-server.mjs
// gather) and stored on the pitch: it is the business's own public content. Every piece gets an id, and
// a generated page places it only through its slot ({{t12}}, {{i3.price}}, {{m4}}), so their words reach
// the page verbatim. Pure and client-safe.

// Colours as measured from a screenshot: how light it is (0 to 1), the colours by area, the saturated ones.
export type Palette = { light: number; field: string | null; top: { c: string; share: number }[]; saturated: { c: string; share: number }[] };

export type InvBlock = { id: string; page: number; kind: string; text: string };
export type InvItem = { id: string; page: number; group: string; title: string; text: string; price: string | null; img: string | null; href: string | null };
export type InvTable = { id: string; page: number; heading: string; rows: string[][] };
export type InvImage = { id: string; src: string; alt: string; w: number; h: number; logo: boolean; page: number; context: string; broken?: boolean };
export type InvLink = { id: string; label: string; href: string; kind: string };

export type Inventory = {
  v: 1;
  url: string;
  host: string;
  name: string | null;
  lang: string | null;
  description: string | null;
  generator: string | null;
  pages: { url: string; title: string }[];
  nav: string[]; // labels of the site's own navigation, in its order
  blocks: InvBlock[];
  items: InvItem[];
  tables: InvTable[];
  images: InvImage[];
  links: InvLink[];
  footer: string[];
  contact: { tel: string[]; email: string[] };
  social: { label: string; href: string }[];
  colors: { background: { c: string; share: number }[]; text: string[]; buttons: string[] };
  fonts: { family: string; role: string }[];
  gatheredAt: string;
};

// ---------- from the gather result ----------
type RawInv = {
  title: string;
  lang: string;
  meta: { description?: string | null; siteName?: string | null; generator?: string | null };
  blocks: { kind: string; text: string }[];
  items: { group: string; title: string; text: string; price: string | null; img: string | null; href: string | null }[];
  tables: { heading: string; rows: string[][] }[];
  images: { src: string; alt: string; w: number; h: number; logo: boolean; context: string }[];
  links: { label: string; href: string; kind: string }[];
  footer: string[];
  colors: { background: { c: string; share: number }[]; text: { c: string }[]; buttons: string[] };
  fonts: { family: string; role: string }[];
  contact: { tel: string[]; email: string[] };
  social: { label: string; href: string }[];
};
export type GatherResult = {
  ok: true;
  home: { url: string; inv: RawInv | null } | null;
  pages: { url: string; inv: RawInv }[];
  images: RawInv["images"];
  screenshot: string | null;
  today?: Record<string, string | null>; // today's first screen at 1440 and 768, JPEG base64
  brand?: { page: Palette; header: Palette; logo: Palette | null } | null; // the colours their site paints with, measured
  sheet: { ids: string[]; broken: string[]; base64: string } | null;
};

const httpUrl = (u: unknown): string | null => {
  if (typeof u !== "string" || u.length > 2000) return null;
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
};
const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
export const hex = (rgb: string): string | null => {
  const m = rgb.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/);
  if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
  return "#" + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("");
};
// Button labels a card's text picks up from the old page ("Add to cart", "More info") are not its words.
const BUTTONS = /\s*\b(add to (cart|basket|bag)|buy now|shop now|read more|learn more|more info(rmation)?|view (details|product|more)|order now|quick view|select options)\b\.*\s*/gi;
export const cleanItemText = (t: string) => t.replace(BUTTONS, " ").replace(/\s+/g, " ").trim();
const BOILER = /^(skip to (main )?content|menu|search|close|toggle navigation|copyright|all rights reserved|powered by|back to top|read more|learn more|click here|home)$/i;

// A home page that came back as an error or a block page holds none of the business's content.
const ERROR_PAGE = /(temporarily unavailable|access denied|forbidden|not found|404|403|503|service unavailable|just a moment|attention required|are you a robot|captcha|site can.t be reached|account suspended|security verification|security check)/i;

// The home page came back as a firewall check or an error page, not the business's site.
export function blockedHome(g: GatherResult): boolean {
  const h = g.home?.inv;
  // a page that says it was not found is never their content, however much navigation it carries
  return !h || /page not found|\b404\b|not be found|doesn.t exist/i.test(h.title) || (ERROR_PAGE.test(h.title) && (h.blocks?.length ?? 0) < 8) || /performing security verification|verify you are human|checking your browser/i.test((h.blocks ?? []).slice(0, 6).map((b) => b.text).join(" "));
}

export function composeInventory(g: GatherResult): Inventory | null {
  const home = g.home?.inv;
  if (!home || !g.home) return null;
  if (blockedHome(g)) return null;
  // inner pages that came back as a block or error page are not their pages
  const all = [{ url: g.home.url, inv: home }, ...g.pages.filter((p) => !(ERROR_PAGE.test(p.inv.title) && (p.inv.blocks?.length ?? 0) < 8))];
  const inv: Inventory = {
    v: 1,
    url: g.home.url,
    host: new URL(g.home.url).hostname.replace(/^www\./, ""),
    name: str(home.meta.siteName, 80) || null,
    lang: str(home.lang, 12) || null,
    description: str(home.meta.description, 300) || null,
    generator: str(home.meta.generator, 60) || null,
    pages: all.map((p) => ({ url: p.url, title: str(p.inv.title, 120) })),
    nav: [],
    blocks: [],
    items: [],
    tables: [],
    images: [],
    links: [],
    footer: [],
    contact: { tel: [], email: [] },
    social: [],
    colors: {
      background: (home.colors?.background ?? []).map((b) => ({ c: hex(b.c) ?? "", share: b.share })).filter((b) => b.c).slice(0, 6),
      text: (home.colors?.text ?? []).map((t) => hex(t.c)).filter((c): c is string => Boolean(c)).slice(0, 5),
      buttons: (home.colors?.buttons ?? []).map(hex).filter((c): c is string => Boolean(c)).slice(0, 5),
    },
    fonts: (home.fonts ?? []).slice(0, 5).map((f) => ({ family: str(f.family, 60), role: str(f.role, 12) })),
    gatheredAt: new Date().toISOString(),
  };
  // images: the gather's own order, so ids match the contact sheet (m1, m2...)
  const imgId = new Map<string, string>();
  for (const i of g.images ?? []) {
    const src = httpUrl(i.src);
    if (!src || imgId.has(src)) continue;
    const id = `m${inv.images.length + 1}`;
    imgId.set(src, id);
    inv.images.push({ id, src, alt: str(i.alt, 140), w: Number(i.w) || 0, h: Number(i.h) || 0, logo: Boolean(i.logo), page: 0, context: str(i.context, 100) });
  }
  const imageFor = (src: string | null, alt: string, page: number): string | null => {
    const s = httpUrl(src);
    if (!s) return null;
    if (imgId.has(s)) return imgId.get(s)!;
    if (inv.images.length >= 90) return null;
    const id = `m${inv.images.length + 1}`;
    imgId.set(s, id);
    inv.images.push({ id, src: s, alt: str(alt, 140), w: 0, h: 0, logo: false, page, context: str(alt, 100) });
    return id;
  };
  // images that did not load on the sheet (broken on their own site) are kept out of every page
  const broken = new Set(g.sheet?.broken ?? []);
  for (const i of inv.images) if (broken.has(i.id)) i.broken = true;
  // links: by href, the site's navigation first
  const linkId = new Map<string, string>();
  const linkFor = (href: string | null, label: string, kind: string): string | null => {
    const h = httpUrl(href);
    if (!h) return null;
    const key = h.replace(/#$/, "");
    if (linkId.has(key)) return linkId.get(key)!;
    if (inv.links.length >= 120) return null;
    const id = `l${inv.links.length + 1}`;
    linkId.set(key, id);
    inv.links.push({ id, label: str(label, 60), href: h, kind });
    return id;
  };
  for (const l of home.links ?? []) if (l.kind === "nav") {
    linkFor(l.href, l.label, "nav");
    if (!inv.nav.includes(str(l.label, 40)) && inv.nav.length < 24) inv.nav.push(str(l.label, 40));
  }
  all.forEach((p) => (p.inv.links ?? []).forEach((l) => l.kind !== "nav" && l.kind !== "out" && linkFor(l.href, l.label, l.kind)));
  all.forEach((p) => (p.inv.links ?? []).forEach((l) => l.kind === "out" && linkFor(l.href, l.label, "out")));
  // text, items and tables, page by page; what repeats on every page (header, footer) is kept once
  const seen = new Set<string>();
  all.forEach((p, page) => {
    for (const b of p.inv.blocks ?? []) {
      const text = str(b.text, 900);
      const k = text.toLowerCase();
      if (text.length < 3 || seen.has(k) || BOILER.test(text)) continue;
      seen.add(k);
      if (inv.blocks.length >= 260) break;
      inv.blocks.push({ id: `t${inv.blocks.length + 1}`, page, kind: str(b.kind, 6) || "p", text });
    }
    for (const it of p.inv.items ?? []) {
      const title = cleanItemText(str(it.title, 120)).slice(0, 90);
      const text = cleanItemText(str(it.text, 300)).slice(0, 260);
      const k = `${title}|${text}|${it.price ?? ""}`.toLowerCase();
      if ((!title && !text && !it.img) || seen.has(k) || inv.items.length >= 120) continue;
      seen.add(k);
      inv.items.push({
        id: `i${inv.items.length + 1}`,
        page,
        group: str(it.group, 80),
        title,
        text,
        price: str(it.price, 24) || null,
        img: imageFor(it.img, title, page),
        href: linkFor(it.href, title, "item"),
      });
    }
    for (const t of p.inv.tables ?? []) {
      const rows = (t.rows ?? []).slice(0, 40).map((r) => r.slice(0, 8).map((c) => str(c, 80)));
      const k = JSON.stringify(rows.slice(0, 3)).toLowerCase();
      if (rows.length < 2 || seen.has(k) || inv.tables.length >= 10) continue;
      seen.add(k);
      inv.tables.push({ id: `x${inv.tables.length + 1}`, page, heading: str(t.heading, 80), rows });
    }
    for (const f of p.inv.footer ?? []) {
      const text = str(f, 300);
      if (text && !inv.footer.includes(text) && inv.footer.length < 12) inv.footer.push(text);
    }
    for (const t of p.inv.contact?.tel ?? []) if (!inv.contact.tel.includes(t) && inv.contact.tel.length < 3) inv.contact.tel.push(str(t, 20));
    for (const e of p.inv.contact?.email ?? []) if (!inv.contact.email.includes(e) && inv.contact.email.length < 3) inv.contact.email.push(str(e, 80));
    for (const s of p.inv.social ?? []) if (httpUrl(s.href) && !inv.social.some((x) => x.label === s.label) && inv.social.length < 6) inv.social.push({ label: str(s.label, 20), href: httpUrl(s.href)! });
  });
  if (!inv.name) inv.name = str(home.title.split(/\s[|\-–—:]\s/)[0], 80) || null;
  return inv;
}

export function parseInventory(v: unknown): Inventory | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Inventory;
  return o.v === 1 && Array.isArray(o.blocks) && Array.isArray(o.images) ? o : null;
}

// ---------- slots ----------
// The values a page's content slots take. Images go through our own photo route (never the site's
// address directly), links to the site's own pages and its own action links.
export function inventorySlots(inv: Inventory | null, imageUrl: (id: string) => string): Record<string, string> {
  const s: Record<string, string> = {};
  if (!inv) return s;
  for (const b of inv.blocks) s[b.id] = b.text;
  for (const i of inv.images) {
    if (i.broken) continue;
    s[i.id] = imageUrl(i.id);
    if (i.alt) s[`${i.id}.alt`] = i.alt;
  }
  const img = new Map(inv.images.filter((i) => !i.broken).map((i) => [i.id, i]));
  const link = new Map(inv.links.map((l) => [l.id, l]));
  for (const it of inv.items) {
    s[it.id] = "yes";
    const title = cleanItemText(it.title);
    const text = cleanItemText(it.text);
    if (title) s[`${it.id}.title`] = title;
    if (text) s[`${it.id}.text`] = text;
    if (it.price) s[`${it.id}.price`] = it.price;
    if (it.img && img.has(it.img)) s[`${it.id}.img`] = imageUrl(it.img);
    if (it.href && link.has(it.href)) s[`${it.id}.href`] = link.get(it.href)!.href;
  }
  for (const t of inv.tables) {
    s[t.id] = "yes";
    t.rows.forEach((r, ri) => r.forEach((c, ci) => c && (s[`${t.id}.r${ri + 1}.c${ci + 1}`] = c)));
  }
  for (const l of inv.links) {
    s[l.id] = l.href;
    if (l.label) s[`${l.id}.label`] = l.label;
  }
  if (inv.contact.email[0]) {
    s.email = inv.contact.email[0];
    s.mailto = `mailto:${inv.contact.email[0]}`;
  }
  return s;
}

// Keys whose values are addresses: what a filled page's links and images may point to.
export const HREF_SLOT = /^(tel|maps|booking|mailto|l\d+|i\d+\.href)$/;
export const SRC_SLOT = /^(photo|g\d+|m\d+|i\d+\.img)$/;

// ---------- what the models read ----------
const pageLabel = (inv: Inventory, n: number) => {
  try {
    const p = new URL(inv.pages[n]?.url ?? inv.url).pathname;
    return n === 0 ? "home" : p.length > 1 ? p.replace(/\/$/, "") : "home";
  } catch {
    return `page ${n}`;
  }
};

// Ids written as ranges ("i1-i12") in a plan, expanded.
export function expandIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const out: string[] = [];
  for (const x of ids) {
    if (typeof x !== "string") continue;
    const m = x.trim().match(/^([a-z])(\d+)\s*[-–]\s*\1?(\d+)$/i);
    if (m) for (let n = Number(m[2]); n <= Math.min(Number(m[3]), Number(m[2]) + 150); n++) out.push(`${m[1]}${n}`);
    else if (/^[a-z]\d+$/i.test(x.trim())) out.push(x.trim());
  }
  return out;
}

// The inventory as text for a model, within a character budget: what is on each page, with ids.
export function inventoryText(inv: Inventory, budget = 16000): string {
  const L: string[] = [];
  L.push(`Site: ${inv.url}${inv.generator ? ` (built with ${inv.generator})` : ""}`);
  if (inv.name) L.push(`Name it gives itself: ${inv.name}`);
  if (inv.description) L.push(`Its own description: ${inv.description}`);
  L.push(`Pages read: ${inv.pages.map((p, i) => `${pageLabel(inv, i)}${p.title ? ` ("${p.title.slice(0, 60)}")` : ""}`).join("; ")}`);
  if (inv.nav.length) L.push(`Its navigation, in order: ${inv.nav.join(" / ")}`);
  if (inv.colors.background.length) L.push(`Colours it paints with, by area: ${inv.colors.background.map((b) => `${b.c} ${Math.round(b.share * 100)}%`).join(", ")}; text ${inv.colors.text.join(", ")}${inv.colors.buttons.length ? `; buttons ${inv.colors.buttons.join(", ")}` : ""}`);
  if (inv.fonts.length) L.push(`Type it uses: ${inv.fonts.map((f) => `${f.family} (${f.role})`).join(", ")}`);
  const contact = [...inv.contact.tel.map((t) => `phone ${t}`), ...inv.contact.email.map((e) => `email ${e} ({{email}}, link {{mailto}})`)];
  if (contact.length) L.push(`Contact on the site: ${contact.join("; ")}`);
  if (inv.social.length) L.push(`Social: ${inv.social.map((s) => s.label).join(", ")}`);
  const head = L.join("\n");
  let left = budget - head.length;
  const parts: string[] = [];
  const push = (s: string) => {
    if (left - s.length < 0) return false;
    parts.push(s);
    left -= s.length + 1;
    return true;
  };
  // images (what the contact sheet shows, with what the site says about them)
  const imgs = inv.images.filter((i) => !i.broken).slice(0, 40).map((i) => `${i.id}${i.logo ? " LOGO" : ""} ${i.w && i.h ? `${i.w}x${i.h}` : ""}${i.alt ? ` alt "${i.alt.slice(0, 70)}"` : ""}${i.context && i.context !== i.alt ? ` near "${i.context.slice(0, 50)}"` : ""}`);
  push(`\nIMAGES (slot {{m<n>}} is the src; m-ids match the image sheet):\n${imgs.join("\n")}`);
  // items, grouped
  if (inv.items.length) {
    const lines: string[] = [];
    let group = "\u0000";
    for (const it of inv.items) {
      if (it.group !== group) {
        group = it.group;
        lines.push(`  [group: ${group || "untitled"} on ${pageLabel(inv, it.page)}]`);
      }
      const itImg = it.img && !inv.images.find((x) => x.id === it.img)?.broken ? it.img : null;
      lines.push(`  ${it.id}: ${it.title || "(no title)"}${it.price ? ` | price ${it.price}` : ""}${it.text ? ` | ${it.text.slice(0, 140)}` : ""}${itImg ? ` | img ${itImg}` : ""}${it.href ? " | link" : ""}`);
    }
    push(`\nREPEATED ITEMS (slots {{iN.title}} {{iN.text}} {{iN.price}} {{iN.img}} {{iN.href}}; block {{#iN.price}}...{{/iN.price}}):\n${lines.join("\n")}`);
  }
  for (const t of inv.tables) {
    const rows = t.rows.slice(0, 24).map((r, i) => `  r${i + 1}: ${r.map((c, j) => (c ? `c${j + 1} ${c.slice(0, 50)}` : "")).filter(Boolean).join(" | ")}`);
    push(`\nTABLE ${t.id} on ${pageLabel(inv, t.page)}${t.heading ? ` "${t.heading}"` : ""} (cell slot {{${t.id}.r2.c1}}), ${t.rows.length} rows:\n${rows.join("\n")}${t.rows.length > 24 ? "\n  ..." : ""}`);
  }
  // text by page
  for (let p = 0; p < inv.pages.length; p++) {
    const bs = inv.blocks.filter((b) => b.page === p);
    if (!bs.length) continue;
    if (!push(`\nTEXT ON ${pageLabel(inv, p)} (slot {{tN}} places the whole block verbatim):`)) break;
    for (const b of bs) if (!push(`  ${b.id} ${b.kind}: ${b.text.length > 420 ? b.text.slice(0, 420) + ` ... (${b.text.length} chars)` : b.text}`)) break;
  }
  const links = inv.links.filter((l) => l.kind !== "item").slice(0, 40).map((l) => `  ${l.id} ${l.kind}: "${l.label}" -> ${l.href.replace(/^https?:\/\/(www\.)?/, "").slice(0, 70)}`);
  push(`\nLINKS (href slot {{lN}}; label slot {{lN.label}}):\n${links.join("\n")}`);
  if (inv.footer.length) push(`\nFOOTER TEXT (data only, not slots): ${inv.footer.join(" / ").slice(0, 600)}`);
  return head + "\n" + parts.join("\n");
}

// All of their own words, for the checks that a page invents nothing.
export function inventorySource(inv: Inventory | null): string {
  if (!inv) return "";
  return [
    inv.name,
    inv.description,
    ...inv.blocks.map((b) => b.text),
    ...inv.items.flatMap((i) => [i.group, i.title, i.text, i.price]),
    ...inv.tables.flatMap((t) => [t.heading, ...t.rows.flat()]),
    ...inv.links.map((l) => l.label),
    ...inv.images.map((i) => i.alt),
    ...inv.footer,
    ...inv.nav,
  ]
    .filter(Boolean)
    .join(" . ");
}
