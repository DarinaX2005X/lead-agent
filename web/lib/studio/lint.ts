// Checks on a generated page's code before and beside the measured render: what the rules forbid and a
// browser cannot measure (a banned face, a dot separator, a left stripe, words that are not theirs, an
// invented number, a missing photo credit, content the plan made primary left out). Pure. Findings go
// to the critic with the measured ones; none quotes Google content.
import { resolveBody, type PageTemplate, type SlotData } from "@/lib/couldbe/html";
import { actionFindings, type Finding, type RenderAudit } from "./audit";
import type { Inventory } from "@/lib/site/inventory";
import { placesIn } from "./places";
import { keywordName } from "./names";

const BANNED_FACES = /\b(bricolage|inter|roboto|open sans|lato|montserrat|poppins|arial|helvetica|playfair|instrument serif|space grotesk|dancing script|pacifico|great vibes|lobster)\b/i;
const HYPE = /\b(best|#1|number one|leading|premier|world[- ]class|unmatched|unbeatable|top[- ]rated|trusted|guarantee[ds]?|revolutionary|seamless|effortless|magic(al)?|cutting[- ]edge|state[- ]of[- ]the[- ]art|one[- ]stop|elevate|unlock|journey|look no further|second to none|experts?)\b/i;
const NUM_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|dozen)\b/gi;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();

// The text a model wrote itself: every text node with its slots taken out.
function ownText(body: string): string[] {
  return (body.replace(/<svg[\s\S]*?<\/svg>/gi, " ").match(/>([^<]+)</g) ?? [])
    .map((m) => m.slice(1, -1).replace(/\{\{[^}]+\}\}/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim())
    .filter((t) => t.length > 1 && /[a-z]/i.test(t));
}

// A sentence of the model's own: more than six words whose runs of three words are mostly not in their text.
function ownSentenceTest(source: string): (t: string) => boolean {
  const words = (t: string) => t.toLowerCase().match(/[a-z0-9$£€.%']+/g) ?? [];
  const tri = (w: string[]) => w.slice(0, -2).map((_, i) => w.slice(i, i + 3).join(" "));
  const srcTri = new Set(tri(words(source)));
  return (t: string) => {
    const w = words(t);
    if (w.length <= 6) return false;
    const g = tri(w);
    return g.filter((x) => srcTri.has(x)).length / g.length < 0.75;
  };
}

// The last guard before a page is published: any text the model wrote that is not their wording and
// longer than a label is taken out (the slots in the same text stay), so no invented sentence is shown.
export function stripOwnCopy(tpl: PageTemplate, source: string): { tpl: PageTemplate; removed: string[] } {
  const sentence = ownSentenceTest(source);
  const lower = source.toLowerCase();
  // also a short text of its own that names a place they do not
  const normSrc = lower + " " + lower.replace(/[^a-z0-9#]+/g, " ");
  // also a short text of its own that names a place they do not, or carries a number they never gave
  const invented = (t: string) =>
    (t.match(/\d[\w,.:/%]*/g) ?? []).some((n) => {
      const bare = n.replace(/[,.:]+$/, "").toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return !new RegExp(`(?<![\\w])${bare}(?![\\w])`).test(normSrc);
    });
  const notTheirs = (t: string) => sentence(t) || placesIn(t).some((pl) => !lower.includes(pl.toLowerCase())) || invented(t);
  const removed: string[] = [];
  const parts = tpl.body.split(/(<svg[\s\S]*?<\/svg>)/i);
  const body = parts
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/>([^<]+)</g, (m, text: string) => {
            const own = text.replace(/\{\{[^}]+\}\}/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
            if (!own || !notTheirs(own)) return m;
            removed.push(own);
            const slots = text.match(/\{\{[^}]+\}\}/g) ?? [];
            return `>${slots.join(" ")}<`;
          }),
    )
    .join("");
  return { tpl: { ...tpl, body }, removed };
}

export function lintPage(tpl: PageTemplate, slots: SlotData, source: string, primaryIds: string[] = [], audit?: RenderAudit): Finding[] {
  const f: Finding[] = [];
  const add = (id: string, level: Finding["level"], weight: number, text: string, detail = text) => f.push({ id, level, weight, text, detail });
  const css = tpl.css;
  const body = tpl.body;
  const families = [...tpl.fonts.join(" ").matchAll(/family=([^:&]+)/g)].map((m) => decodeURIComponent(m[1].replace(/\+/g, " ")));
  const declared = [...css.matchAll(/font-family\s*:\s*([^;}]+)/gi)].map((m) => m[1]);
  const banned = [...families, ...declared.map((d) => d.split(",")[0])].find((x) => BANNED_FACES.test(x));
  if (banned) add("lint:face", "fix", 4, `The page uses ${banned.replace(/["']/g, "").trim()}, a face that reads as default`, `font "${banned.trim()}" reads as default or generated; choose a face in the spirit of their own lettering or their world`);
  if (!families.length) add("lint:nofont", "note", 1, "No web font", "no Google Fonts link: the page falls back to the phone's system face");
  if (/border-left\s*:\s*[2-9]px|border-left-width\s*:\s*[2-9]px/i.test(css)) add("lint:stripe", "fix", 3, "A coloured stripe on the left edge of a block", "a block has a border-left stripe: drop it, separate blocks by space or value");
  if (/background-clip\s*:\s*text|-webkit-text-fill-color\s*:\s*transparent/i.test(css)) add("lint:gradient-text", "fix", 3, "Gradient text", "text filled with a gradient");
  if (/(^|[},\s])(html|body|:root|\*)\s*\{[^}]*tabular-nums/i.test(css)) add("lint:tnum", "fix", 2, "Tabular figures on the whole page", "font-variant-numeric: tabular-nums set on html/body: set it only on elements holding figures");
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const b = m[2];
    if (/text-transform\s*:\s*uppercase/i.test(b) && /letter-spacing\s*:\s*(0?\.(0[8-9]|[1-9])\d*em|[2-9](\.\d+)?px)/i.test(b) && /font-size\s*:\s*(1[0-4](\.\d+)?px|0?\.[5-8]\d*r?em)/i.test(b)) {
      add("lint:eyebrow", "fix", 3, "Small tracked capitals used as labels", `"${m[1].trim().slice(0, 40)}" sets small tracked uppercase labels: eyebrow and metadata lines read as generated`);
      break;
    }
  }
  // listing photos need their photographer's credit beside them
  if (/\{\{\s*photo\s*\}\}/.test(body) && !/\{\{\s*(photo_credit|g1\.credit)\s*\}\}/.test(body)) add("lint:credit", "block", 10, "A listing photo has no attribution", "{{photo_credit}} must be visible next to the photo: it is the photographer's required credit");
  for (const m of body.matchAll(/\{\{\s*(g\d)\s*\}\}/g)) {
    if (!new RegExp(`\\{\\{\\s*${m[1]}\\.credit\\s*\\}\\}`).test(body)) {
      add(`lint:credit:${m[1]}`, "block", 10, "A listing photo has no attribution", `{{${m[1]}.credit}} must be visible next to the photo {{${m[1]}}}`);
      break;
    }
  }
  // slots that do not exist render as nothing
  const missing = [...new Set([...body.matchAll(/\{\{\s*([a-z]\d+(?:\.[\w.]+)?)\s*\}\}/g)].map((m) => m[1]).filter((k) => !(k in slots) && !/^(review|hours)\d/.test(k)))];
  if (missing.length) add("lint:noslot", "fix", 4, "Some content slots do not exist", `these slots have no content and render empty: ${missing.slice(0, 10).join(", ")}; use ids from the inventory`);
  // the content the plan made primary must be on the page
  if (primaryIds.length) {
    const used = primaryIds.filter((id) => new RegExp(`\\{\\{\\s*[#^]?${id.replace(".", "\\.")}(\\.|\\s*\\}\\})`).test(body));
    if (used.length < Math.min(primaryIds.length, 3) * 0.67) add("lint:primary", "fix", 5, "The primary content of the site is mostly missing", `the plan makes ${primaryIds.slice(0, 12).join(", ")} the spine of the page; only ${used.length} of them are on it`);
  }
  const actions = resolveBody(tpl, slots);
  if (actions.primary && audit) {
    for (const view of [audit, ...Object.values(audit.views ?? {})]) f.push(...actionFindings(view));
  }
  if (actions.broken) {
    add("lint:dead-link", actions.brokenPrimary ? "block" : "fix", actions.brokenPrimary ? 10 : 4,
      actions.brokenPrimary ? "The main action has no usable link or label" : "A link has no usable destination or label",
      `${actions.broken} link(s) disappear or lose their button styling after filling the slots. Check every <a> for a visible label and a supplied href slot or an existing #id. A bare # does nothing. Keep the content, and remove unsupported controls.`);
  }
  if (!actions.primary && !actions.brokenPrimary && actions.links) {
    add("lint:primary-action", "fix", 3, "No main action marked", "mark the first useful, visible action link with data-primary so the browser can measure it");
  }
  if (!actions.links && !actions.broken && (slots.tel || slots.booking || slots.mailto || slots.maps)) {
    add("lint:dead-link", "block", 9, "Visitors have no way to reach the business", "use an available contact or booking slot as a visible link with data-primary");
  }
  const h1 = (body.match(/<h1[\s>]/g) ?? []).length;
  if (h1 !== 1) add("lint:h1", "block", 4, h1 ? "More than one main heading" : "No main heading", "the page needs exactly one <h1>");

  const texts = ownText(body);
  const all = texts.join(" \n ");
  const src = source + " " + norm(source);
  if (/[·•|]\s|\s[·•|]/.test(all)) add("lint:dots", "fix", 6, "Facts strung together with dots or bars", "a line joins facts with · • or |: give each fact its own place");
  // a heading as the visitor reads it: their text in a slot counts as much as words of its own
  const heads = (body.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/g) ?? []).map((h) =>
    h
      .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => String(slots[k] ?? ""))
      .replace(/<[^>]+>/g, "")
      .trim(),
  );
  const asks = heads.find((h) => /\?/.test(h));
  if (asks)
    add("lint:question", "block", 6, "A heading asks a question", `the heading "${asks.slice(0, 80)}" asks a question: say it as a statement, or if it is their own question in a slot, set that slot as body text and head the part with a statement`);
  // the main heading is never a search phrase ("Plumbers Near Me", "Best Roofer Mesa"), even when it is on their own banner
  const main = heads[(body.match(/<h[1-4][^>]*>/g) ?? []).findIndex((h) => /^<h1/i.test(h))]?.replace(/\s+/g, " ");
  if (main && keywordName(main, null, placesIn(source)))
    add("lint:search-name", "block", 6, "The main heading is a search phrase", `the <h1> "${main.slice(0, 60)}" reads as words typed into a search box, not a name or a statement: head the page with {{name}} or a plain line of what they do`);
  if (/\{\{\s*phone\s*\}\}/.test(body) && !/white-space\s*:\s*nowrap/i.test(css + body)) add("lint:phone-wrap", "fix", 4, "The phone number can break across lines", "the element holding {{phone}} needs white-space: nowrap");
  if (/!/.test(all)) add("lint:bang", "fix", 2, "An exclamation mark", "exclamation marks are not used");
  if (/\p{Extended_Pictographic}/u.test(all.replace(/[★☆✓✔©®™]/g, ""))) add("lint:emoji", "fix", 3, "Emoji in the page", "emoji used as icons or decoration");
  const hype = all.match(HYPE);
  if (hype && !norm(source).includes(norm(hype[0]))) add("lint:hype", "fix", 3, "A hype word their own site does not use", `"${hype[0]}" is not in their own text`);
  // words that are not theirs: a label of your own is short; anything longer must be their own wording
  // (its runs of three words found in their text), not their facts recombined into a new sentence
  const notTheirs = ownSentenceTest(source);
  const long = texts.filter(notTheirs);
  if (long.length) add("lint:copy", "block", 8, "Sentences on the page that are not their own words", `sentences written for the page instead of taken from their site (replace each with one of their text blocks {{tN}}, or cut it to a label of at most 5 words): ${long.slice(0, 8).map((t) => `"${t.slice(0, 100)}"`).join("; ")}`);
  // a place the page names in words of its own must be one their own text or listing names
  const srcLower = source.toLowerCase();
  const foreign = [...new Set(texts.flatMap((t) => placesIn(t)).filter((pl) => !srcLower.includes(pl.toLowerCase())))];
  if (foreign.length) add("lint:place", "block", 8, "A place their own text does not name", `places written on the page that are not in their site or listing: ${foreign.slice(0, 5).join(", ")}; name only where they are, from their own text or the listing slots`);
  const bad: string[] = [];
  for (const t of texts) {
    // a figure with what is attached to it ("2am", "24/7", "15%"), so "2" of "2 weeks" does not cover "2am"
    for (const n of t.match(/\d[\w,.:/%]*/g) ?? []) {
      const bare = n.replace(/[,.:]+$/, "");
      // a whole number of theirs, not a digit that happens to sit inside another number
      if (!new RegExp(`(?<![\\w])${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`, "i").test(src)) bad.push(bare);
    }
    for (const w of t.match(NUM_WORDS) ?? []) if (!norm(source).includes(w.toLowerCase())) bad.push(w);
  }
  if (bad.length) add("lint:invented", "block", 8, "A number their own text does not give", `numbers not found in their text or the slots: ${[...new Set(bad)].slice(0, 6).join(", ")}; use a slot or leave it out`);
  return f;
}

// How much of the original site the redesign keeps: its pages (each section of their navigation should
// still have a place), its items, its photographs and the text of its home page. A redesign that drops
// what the site had is worse than the original, however it looks.
export type Coverage = { pages: [number, number]; items: [number, number]; images: [number, number]; home: [number, number]; missingPages: string[] };

export function coverageOf(tpl: PageTemplate, inv: Inventory | null): Coverage | null {
  if (!inv) return null;
  const used = new Set([...tpl.body.matchAll(/\{\{\s*[#^]?([timx]\d+)/g)].map((m) => m[1]));
  const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
  // text that is an item's own name or description is counted with the items, not again as text
  const itemText = inv.items.map((i) => `${i.title} ${i.text}`.toLowerCase());
  const meaningful = inv.blocks.filter((b) => (/^h[1-3]$/.test(b.kind) || words(b.text) >= 8) && !itemText.some((t) => t.includes(b.text.toLowerCase().slice(0, 40))));
  const pageHas = (p: number) => [...meaningful.filter((b) => b.page === p).map((b) => b.id), ...inv.items.filter((i) => i.page === p).map((i) => i.id), ...inv.tables.filter((t) => t.page === p).map((t) => t.id)];
  const pages = inv.pages.map((_, p) => p).filter((p) => p > 0 && pageHas(p).length);
  const coveredPages = pages.filter((p) => pageHas(p).some((id) => used.has(id)));
  const itemImgs = new Set(inv.items.map((i) => i.img).filter(Boolean));
  const photos = inv.images.filter((i) => !i.logo && (i.w >= 300 || itemImgs.has(i.id)));
  const itemsUsed = inv.items.filter((i) => used.has(i.id)).length;
  const imagesUsed = photos.filter((i) => used.has(i.id) || inv.items.some((it) => it.img === i.id && used.has(it.id))).length;
  const home = meaningful.filter((b) => b.page === 0);
  return {
    pages: [coveredPages.length, pages.length],
    items: [itemsUsed, inv.items.length],
    images: [imagesUsed, photos.length],
    home: [home.filter((b) => used.has(b.id)).length, home.length],
    missingPages: pages.filter((p) => !coveredPages.includes(p)).map((p) => inv.pages[p]?.title || inv.pages[p]?.url || `page ${p}`),
  };
}

export function coverageFindings(c: Coverage | null): Finding[] {
  if (!c) return [];
  const f: Finding[] = [];
  const need = (total: number, share: number, cap: number) => Math.min(total, cap, Math.max(Math.min(total, 4), Math.ceil(total * share)));
  if (c.pages[1] && c.pages[0] < need(c.pages[1], 0.8, 99))
    f.push({ id: "coverage:pages", level: "fix", weight: 8, text: `The redesign drops ${c.pages[1] - c.pages[0]} of the site's ${c.pages[1]} pages`, detail: `content of these pages of their site is not on the redesign at all: ${c.missingPages.slice(0, 6).join("; ")}; every section of their site keeps a place (its own part, or a well made index with its key content)` });
  if (c.items[1] >= 3 && c.items[0] < need(c.items[1], 0.6, 36))
    f.push({ id: "coverage:items", level: "fix", weight: 8, text: `Only ${c.items[0]} of their ${c.items[1]} items are shown`, detail: `the site holds ${c.items[1]} items (products, dishes, rooms, projects); show at least ${need(c.items[1], 0.6, 36)} of them` });
  if (c.images[1] >= 3 && c.images[0] < need(c.images[1], 0.5, 12))
    f.push({ id: "coverage:images", level: "fix", weight: 6, text: `Only ${c.images[0]} of their ${c.images[1]} photographs are used`, detail: `their site has ${c.images[1]} real photographs; use at least ${need(c.images[1], 0.5, 12)}` });
  if (c.home[1] >= 3 && c.home[0] < need(c.home[1], 0.5, 12))
    f.push({ id: "coverage:home", level: "fix", weight: 6, text: `Most of their home page's text is gone`, detail: `${c.home[0]} of ${c.home[1]} headings and paragraphs of their home page are used; keep what tells a visitor what they do` });
  return f;
}
