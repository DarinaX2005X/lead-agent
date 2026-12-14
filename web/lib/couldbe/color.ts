// Contrast arithmetic for the could-be palettes (WCAG 2.x relative luminance). Pure and client-safe:
// CouldBe derives every text colour it puts on a field from here, so no pair it draws is under 4.5:1.

function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)) as [number, number, number];
}

export function luminance(hex: string): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// The first candidate that reads on `bg` at `need`, else the one that reads best.
export function readable(bg: string, candidates: string[], need = 4.5): string {
  for (const c of candidates) if (contrast(c, bg) >= need) return c;
  return candidates.reduce((a, b) => (contrast(b, bg) > contrast(a, bg) ? b : a));
}

// Mix two hex colours (t = share of b), for surfaces derived from the palette.
export function mix(a: string, b: string, t: number): string {
  const p = rgb(a);
  const q = rgb(b);
  return "#" + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
