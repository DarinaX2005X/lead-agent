// A business's brand as measured from what it really shows (its site's first screen, header and logo, or
// its phone capture, or its listing photos), and the checks that keep a redesign true to it and apart
// from the other pages the studio made lately. Pure.
import type { Palette } from "@/lib/site/inventory";

export type Brand = {
  source: "site" | "capture" | "photos" | "none";
  light: number | null; // how light their page is, 0 (black) to 1 (white)
  field: string | null;
  colours: { c: string; share: number; from: string }[]; // saturated colours they paint with, most used first
};

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
export function hsl(h: string): { h: number; s: number; l: number } {
  const [r, g, b] = rgb(h);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let hue = 0;
  if (d) hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (hue * 60 + 360) % 360, s, l };
}
const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
// a colour that reads as a hue (not a grey, not near black or white)
const chromatic = (c: string) => {
  const x = hsl(c);
  return x.s > 0.25 && x.l > 0.12 && x.l < 0.9;
};
// the same brand colour, for a designer's eye: close hue, both clearly coloured
export const sameHue = (a: string, b: string) => chromatic(a) && chromatic(b) && hueGap(hsl(a).h, hsl(b).h) <= 24;

export function brandFrom(site: { page: Palette; header: Palette; logo: Palette | null } | null, capture: Palette | null, photos: (Palette | null)[]): Brand {
  const add = (out: Brand["colours"], p: Palette | null | undefined, from: string, weight = 1) => {
    for (const s of p?.saturated ?? []) {
      if (!isHex(s.c) || !chromatic(s.c)) continue;
      const near = out.find((x) => sameHue(x.c, s.c) && Math.abs(hsl(x.c).l - hsl(s.c).l) < 0.2);
      if (near) near.share += s.share * weight;
      else out.push({ c: s.c, share: s.share * weight, from });
    }
  };
  const colours: Brand["colours"] = [];
  if (site) {
    add(colours, site.logo, "logo", 4);
    add(colours, site.header, "header", 2);
    add(colours, site.page, "first screen");
    return { source: "site", light: site.page.light, field: site.page.field, colours: colours.sort((a, b) => b.share - a.share).slice(0, 5) };
  }
  if (capture) {
    add(colours, capture, "their site on a phone");
    return { source: "capture", light: capture.light, field: capture.field, colours: colours.sort((a, b) => b.share - a.share).slice(0, 5) };
  }
  photos.forEach((p) => add(colours, p, "their listing photos"));
  return { source: colours.length ? "photos" : "none", light: null, field: null, colours: colours.sort((a, b) => b.share - a.share).slice(0, 4) };
}

// The brand as facts for a model.
export function brandText(b: Brand | null): string {
  if (!b || b.source === "none") return "Their brand colours could not be measured; take them from their logo and photos as you see them.";
  const light = b.light == null ? "" : b.light >= 0.75 ? `Their site is light (lightness ${b.light}, field ${b.field}). ` : b.light <= 0.35 ? `Their site is dark (lightness ${b.light}, field ${b.field}). ` : `Their site is mid-toned (lightness ${b.light}, field ${b.field}). `;
  const cols = b.colours.length ? `The colours their brand paints with, measured from ${b.source === "site" ? "their logo, header and first screen" : b.source === "capture" ? "their site on a phone" : "their listing photos"}: ${b.colours.map((c) => `${c.c} (${c.from})`).join(", ")}.` : "Their brand shows no strong colour of its own: it is carried by neutrals and their photographs.";
  return `${light}${cols}`;
}

export type Gamut = { field?: string; surface?: string; ink?: string; accent?: string; on_accent?: string };

// Does the chosen palette keep their brand? Their lightness (a light site stays light unless the brand is
// dark), and at least one of their brand colours carried as a field, surface or accent.
export function brandFaults(b: Brand | null, g: Gamut): string[] {
  if (!b || b.source === "none") return [];
  const out: string[] = [];
  const field = isHex(g.field) ? hsl(g.field).l : null;
  const brandDark = b.colours.length > 0 && b.colours.every((c) => hsl(c.c).l < 0.35);
  if (b.light != null && field != null && b.light >= 0.75 && field < 0.35 && !brandDark)
    out.push(`their site is light (lightness ${b.light}) and their brand colours are bright, but the new field ${g.field} is dark: a light, colourful brand turned into a dark page is no longer theirs. Keep a light field, or use one of their own colours as the field`);
  // the warm cream field is the generator's default; it belongs only to a warm brand
  if (isHex(g.field)) {
    const f = hsl(g.field);
    const cream = f.l > 0.85 && f.h >= 28 && f.h <= 58 && f.s > 0.2;
    const warmBrand = b.colours.some((c) => chromatic(c.c) && (hsl(c.c).h <= 60 || hsl(c.c).h >= 330));
    if (cream && !warmBrand) out.push(`the field ${g.field} is a warm cream, the default of generated pages, and nothing in their brand is warm: use a clean white or a faint tint of their own colour (${b.colours[0]?.c ?? "their main colour"})`);
  }
  const kept = [g.field, g.surface, g.accent].filter(isHex);
  const strong = b.colours.filter((c) => c.share >= 0.01 || c.from === "logo").slice(0, 3);
  if (strong.length && !strong.some((c) => kept.some((k) => sameHue(k, c.c))))
    out.push(`none of their brand colours (${strong.map((c) => `${c.c} from their ${c.from}`).join(", ")}) is kept as the field, a surface or the accent: carry at least one of them, lifted if it needs it`);
  return out;
}

export type LookSig = { field: string; accent: string; display: string; hero?: string };

// How close a new look is to the pages made lately: same lightness of field, same field hue, same accent
// hue, the same display face, or the same first-screen arrangement.
export function tooClose(look: LookSig, recent: LookSig[]): string | null {
  if (!isHex(look.field) || !isHex(look.accent)) return null;
  const f = hsl(look.field), a = hsl(look.accent);
  const cls = (l: number) => (l < 0.35 ? "dark" : l > 0.75 ? "light" : "mid");
  for (const r of recent.slice(0, 12)) {
    if (!isHex(r.field) || !isHex(r.accent)) continue;
    const rf = hsl(r.field), ra = hsl(r.accent);
    const fieldSame = cls(f.l) === cls(rf.l) && (f.s < 0.15 && rf.s < 0.15 ? true : hueGap(f.h, rf.h) <= 28);
    const accentSame = hueGap(a.h, ra.h) <= 28 && a.s > 0.2 && ra.s > 0.2;
    if (fieldSame && accentSame) return `it repeats a page the studio made lately: a ${cls(f.l)} field ${r.field} with the accent ${r.accent}${r.display ? ` and ${r.display} lettering` : ""}`;
    if (r.display && look.display && r.display.toLowerCase() === look.display.toLowerCase() && fieldSame) return `it repeats a recent page's lettering (${r.display}) on the same kind of field`;
  }
  return null;
}

// The rendered page, measured: does any of their brand colours appear on the first screens?
export function brandOnPage(b: Brand | null, palettes: (Palette | null | undefined)[]): string | null {
  if (!b || b.source === "none" || !b.colours.length) return null;
  const seen = palettes.flatMap((p) => [...(p?.saturated ?? []), ...(p?.top ?? [])].map((x) => x.c)).filter(isHex);
  const strong = b.colours.slice(0, 3);
  return strong.some((c) => seen.some((s) => sameHue(s, c.c))) ? null : `none of their brand colours (${strong.map((c) => c.c).join(", ")}) appears on the rendered first screens`;
}
