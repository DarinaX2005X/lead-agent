// Checks on a generated page's code before and beside the measured render: what the rules forbid and a
// browser cannot measure (a banned face, a dot separator, a left stripe, an invented number, a missing
// attribution). Pure. Findings go to the critic with the measured ones; none quotes Google content.
import type { PageTemplate, SlotData } from "@/lib/couldbe/html";
import type { Finding } from "./audit";

const BANNED_FACES = /\b(bricolage|inter|roboto|open sans|lato|montserrat|poppins|arial|helvetica|playfair|instrument serif|space grotesk|dm serif|cormorant|libre baskerville|lora|merriweather|eb garamond|bodoni|abril fatface|prata|gloock|young serif|fraunces|dancing script|pacifico|great vibes|caveat|lobster)\b/i;
const HYPE = /\b(best|#1|number one|leading|premier|world[- ]class|unmatched|unbeatable|top[- ]rated|trusted|guarantee[ds]?|revolutionary|seamless|effortless|magic(al)?|cutting[- ]edge|state[- ]of[- ]the[- ]art|one[- ]stop|elevate|unlock|journey|look no further|second to none|experts?)\b/i;
const NUM_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|dozen)\b/gi;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();
function textOf(body: string): string[] {
  return (body.replace(/<svg[\s\S]*?<\/svg>/gi, " ").match(/>([^<]+)</g) ?? [])
    .map((m) => m.slice(1, -1).replace(/\{\{[^}]+\}\}/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim())
    .filter((t) => t.length > 1);
}

export function lintPage(tpl: PageTemplate, slots: SlotData, source: string): Finding[] {
  const f: Finding[] = [];
  const add = (id: string, level: Finding["level"], weight: number, text: string, detail = text) => f.push({ id, level, weight, text, detail });
  const css = tpl.css;
  const families = [...tpl.fonts.join(" ").matchAll(/family=([^:&]+)/g)].map((m) => decodeURIComponent(m[1].replace(/\+/g, " ")));
  const declared = [...css.matchAll(/font-family\s*:\s*([^;}]+)/gi)].map((m) => m[1]);
  const banned = [...families, ...declared.map((d) => d.split(",")[0])].find((x) => BANNED_FACES.test(x));
  if (banned) add("lint:face", "fix", 4, `The page uses ${banned.replace(/["']/g, "").trim()}, a face the studio does not use`, `font "${banned.trim()}" is on the list of faces that read as default or generated; choose a face with character from the business's world`);
  if (declared.some((d) => /(^|[,\s])serif\b/i.test(d) && !/sans-serif/i.test(d.split(",").slice(-1)[0]))) add("lint:serif", "fix", 3, "A serif display face", "a heading uses a serif display face; the studio sets display type in a sans with character");
  if (!families.length) add("lint:nofont", "note", 1, "No web font", "no Google Fonts link: the page falls back to the phone's system face");
  if (/border-left\s*:\s*[2-9]px|border-left-width\s*:\s*[2-9]px/i.test(css)) add("lint:stripe", "fix", 3, "A coloured stripe on the left edge of a block", "a block has a border-left stripe: drop it, separate blocks by space or value");
  if (/background-clip\s*:\s*text|-webkit-text-fill-color\s*:\s*transparent/i.test(css)) add("lint:gradient-text", "fix", 3, "Gradient text", "text filled with a gradient");
  if (/font-variant-numeric\s*:\s*tabular-nums/i.test(css) && /(^|[},\s])(html|body|:root|\*)\s*[{,]/i.test(css.split("tabular-nums")[0].split("}").slice(-1)[0] + "{")) add("lint:tnum", "fix", 2, "Tabular figures on the whole page", "font-variant-numeric: tabular-nums set on html/body: in some faces it eats the space before a number; set it only on elements holding digits");
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const b = m[2];
    if (/text-transform\s*:\s*uppercase/i.test(b) && /letter-spacing\s*:\s*(0?\.(0[8-9]|[1-9])\d*em|[2-9](\.\d+)?px)/i.test(b) && /font-size\s*:\s*(1[0-4](\.\d+)?px|0?\.[5-8]\d*r?em)/i.test(b)) {
      add("lint:eyebrow", "fix", 3, "Small tracked capitals used as labels", `"${m[1].trim().slice(0, 40)}" sets small tracked uppercase labels: eyebrow and metadata lines read as generated`);
      break;
    }
  }
  if (/\{\{\s*photo\s*\}\}/.test(tpl.body) && !/\{\{\s*photo_credit\s*\}\}/.test(tpl.body)) add("lint:credit", "block", 10, "The photo has no attribution", "{{photo_credit}} must be visible next to the photo: it is the photographer's required credit");
  if (slots.photo && !/\{\{\s*photo\s*\}\}/.test(tpl.body)) add("lint:nophoto", "note", 2, "Their photo is not used", "they have a photo ({{photo}}) and the page does not show it");
  if (slots.tel && !tpl.body.includes('href="{{tel}}"')) add("lint:nocall", "block", 8, "No call link", 'they have a phone number and there is no link with href="{{tel}}"');
  if (slots.booking && !tpl.body.includes('href="{{booking}}"')) add("lint:nobook", "fix", 4, "No booking link", 'they take bookings online and there is no link with href="{{booking}}"');
  const h1 = (tpl.body.match(/<h1[\s>]/g) ?? []).length;
  if (h1 !== 1) add("lint:h1", "fix", 2, h1 ? "More than one main heading" : "No main heading", "the business name must be the only <h1>");

  const texts = textOf(tpl.body);
  const all = texts.join(" \n ");
  const src = source + " " + norm(source);
  if (/[·•|]\s|\s[·•|]/.test(all)) add("lint:dots", "fix", 6, "Facts strung together with dots or bars", "a line joins facts with · • or |: give each fact its own place");
  const heads = (tpl.body.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/g) ?? []).map((h) => h.replace(/<[^>]+>/g, "").trim());
  if (heads.some((h) => /\?$/.test(h))) add("lint:question", "fix", 3, "A heading asks a question", "a heading ends with a question mark: say it as a statement");
  if (/\{\{\s*phone\s*\}\}/.test(tpl.body) && !/white-space\s*:\s*nowrap/i.test(css + tpl.body)) add("lint:phone-wrap", "fix", 4, "The phone number can break across lines", "the element holding {{phone}} needs white-space: nowrap and a size at which the number fits the column");
  if (/!/.test(all)) add("lint:bang", "fix", 2, "An exclamation mark", "exclamation marks are not used");
  if (/\p{Extended_Pictographic}/u.test(all.replace(/[★☆✓✔©®™]/g, ""))) add("lint:emoji", "fix", 3, "Emoji in the page", "emoji used as icons or decoration");
  const hype = all.match(HYPE);
  if (hype && !norm(source).includes(norm(hype[0]))) add("lint:hype", "fix", 3, "A hype word their own site does not use", `"${hype[0]}" is not in their own text`);
  const bad: string[] = [];
  for (const t of texts) {
    for (const n of t.match(/\d[\d,.:]*/g) ?? []) {
      const bare = n.replace(/[,.:]+$/, "");
      if (!src.includes(bare)) bad.push(bare);
    }
    for (const w of t.match(NUM_WORDS) ?? []) if (!norm(source).includes(w.toLowerCase())) bad.push(w);
  }
  if (bad.length) add("lint:invented", "block", 8, "A number their own text does not give", `numbers not found in their text or the slots: ${[...new Set(bad)].slice(0, 6).join(", ")}; use a slot or leave it out`);
  return f;
}
