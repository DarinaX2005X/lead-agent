// The slot values of a generated could-be page: Google facts filled in live at render (never stored),
// and the scrub that turns any Google value a model typed literally back into its slot before a draft
// is stored. Pure and client-safe.
import type { SlotData } from "./html";

export type SlotSource = {
  name: string;
  phone?: string | null;
  bookingUrl?: string | null;
  mapsUrl?: string | null;
  address?: string | null;
  open?: { now: boolean; text: string } | null;
  rating?: number | null;
  reviewCount?: number | null;
  reviews?: { author: string; when: string; rating: number; text: string }[];
  hours?: { day: string; time: string; today?: boolean }[];
  photo?: { src: string; credit: string } | null;
  photos?: { src: string; credit: string }[]; // listing photos, the first is also {{photo}}
};

const httpUrl = (u: string | null | undefined): string | null => {
  if (!u) return null;
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x.href : null;
  } catch {
    return null;
  }
};
const stars = (r: number) => {
  const n = Math.max(0, Math.min(5, Math.round(r)));
  return "★".repeat(n) + "☆".repeat(5 - n);
};

export function slotsOf(d: SlotSource): SlotData {
  const digits = (d.phone ?? "").replace(/[^\d+]/g, "");
  const photos = (d.photos?.length ? d.photos : d.photo ? [d.photo] : []).filter((p) => p.src.startsWith("https://"));
  const photo = photos[0] ?? null;
  const out: SlotData = {
    name: d.name,
    phone: digits.length >= 3 ? d.phone : null,
    tel: digits.length >= 3 ? "tel:" + digits : null,
    address: d.address ?? null,
    street: d.address ? d.address.split(",")[0] : null,
    maps: httpUrl(d.mapsUrl),
    booking: httpUrl(d.bookingUrl),
    open: d.open?.text ?? null,
    open_word: d.open ? (d.open.now ? "Open" : "Closed") : null,
    rating: d.rating != null ? d.rating.toFixed(1) : null,
    stars: d.rating != null ? stars(d.rating) : null,
    reviews_count: d.reviewCount ? d.reviewCount.toLocaleString("en-US") : null,
    photo: photo?.src ?? null,
    photo_credit: photo?.credit ?? null,
    hours: d.hours?.length ? "yes" : null,
  };
  photos.slice(0, 6).forEach((p, i) => {
    out[`g${i + 1}`] = p.src;
    out[`g${i + 1}.credit`] = p.credit;
  });
  (d.reviews ?? []).slice(0, 3).forEach((r, i) => {
    const k = `review${i + 1}`;
    out[k] = "yes";
    out[`${k}.text`] = r.text;
    out[`${k}.author`] = r.author;
    out[`${k}.when`] = r.when;
    out[`${k}.stars`] = stars(r.rating);
  });
  (d.hours ?? []).slice(0, 7).forEach((h, i) => {
    const k = `hours${i + 1}`;
    out[k] = "yes";
    out[`${k}.day`] = h.day;
    out[`${k}.time`] = h.time;
    out[`${k}.today`] = h.today ? "today" : "";
  });
  return out;
}

// What the models are shown: every slot with its current value, so they design to real lengths.
export function slotList(s: SlotData): string {
  const q = (k: string) => (s[k] ? `"${String(s[k]).replace(/\s+/g, " ")}"` : "none (wrap what uses it in {{#" + k.split(".")[0] + "}})");
  const lines = [
    `{{name}} = ${q("name")}`,
    `{{phone}} = ${q("phone")}; {{tel}} ${s.tel ? "exists" : "none"}`,
    `{{address}} = ${q("address")}; {{street}} = ${q("street")}; {{maps}} ${s.maps ? "exists" : "none"}`,
    `{{booking}} ${s.booking ? "exists: they take bookings online" : "none: omit the booking link unless their website supplies one"}`,
    `{{open}} = ${q("open")}`,
    `{{rating}} = ${q("rating")}; {{reviews_count}} = ${q("reviews_count")}`,
  ];
  for (let i = 1; i <= 6; i++) if (s[`g${i}`]) lines.push(`{{g${i}}} a listing photo; {{g${i}.credit}} = ${q(`g${i}.credit`)}`);
  for (let i = 1; i <= 3; i++) if (s[`review${i}`]) lines.push(`review${i}: ${s[`review${i}.stars`]} ${s[`review${i}.when`]}, by ${s[`review${i}.author`]}: "${s[`review${i}.text`]}" (${String(s[`review${i}.text`]).length} characters)`);
  for (let i = 1; i <= 7; i++) if (s[`hours${i}`]) lines.push(`hours${i}: ${s[`hours${i}.day`]} / ${s[`hours${i}.time`]}${s[`hours${i}.today`] ? " (today)" : ""}`);
  return lines.join("\n");
}

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

// Google values a model typed literally become their slots again (phone, address, counts, review
// texts and authors, hours, open state), so no stored draft holds Places content.
export function scrubPlaces(html: string, s: SlotData): { html: string; replaced: number } {
  let out = html;
  let replaced = 0;
  const swap = (value: string | null | undefined, slot: string, minLen = 4) => {
    if (!value || value.length < minLen) return;
    const re = new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "gi");
    out = out.replace(re, () => (replaced++, `{{${slot}}}`));
  };
  // long values first so a review is swapped whole before its author or a number inside it
  for (let i = 1; i <= 3; i++) {
    const t = s[`review${i}.text`];
    if (!t) continue;
    swap(t, `review${i}.text`, 20);
    // a quote cut or rephrased: any 40-character run of the review gives the whole text node away
    const n = norm(t);
    out = out.replace(/>([^<]{40,})</g, (m, text: string) => {
      const tn = norm(text);
      for (let k = 0; k + 40 <= n.length; k += 20) if (tn.includes(n.slice(k, k + 40))) return replaced++, `>{{review${i}.text}}<`;
      return m;
    });
  }
  for (let i = 1; i <= 7; i++) swap(s[`hours${i}.time`] !== "Closed" ? s[`hours${i}.time`] : null, `hours${i}.time`, 6);
  swap(s.address, "address", 8);
  swap(s.street, "street", 8);
  swap(s.open, "open", 8);
  swap(s.phone, "phone", 7);
  const digits = (s.phone ?? "").replace(/\D/g, "");
  if (digits.length >= 7) out = out.replace(new RegExp(digits.split("").join("[\\s().-]*"), "g"), () => (replaced++, "{{phone}}"));
  for (let i = 1; i <= 3; i++) swap(s[`review${i}.author`], `review${i}.author`, 4);
  // numbers only in visible text, never in an SVG path or a style
  const inText = (re: RegExp, slot: string) => {
    out = out.replace(/>([^<]+)</g, (_m, t: string) => ">" + t.replace(re, () => (replaced++, `{{${slot}}}`)) + "<");
  };
  if (s.reviews_count && s.reviews_count.length >= 2) inText(new RegExp(`(?<![\\d,.])${s.reviews_count.replace(/,/g, ",?")}(?![\\d,])`, "g"), "reviews_count");
  if (s.rating) inText(new RegExp(`(?<![\\d.])${s.rating.replace(".", "\\.")}(?![\\d])`, "g"), "rating");
  return { html: out, replaced };
}
