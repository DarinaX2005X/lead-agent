// Reads what the Luxor Chrome measured on a rendered could-be draft (sandbox/capture-server.mjs
// render()) and turns it into findings with weights. Pure, no I/O. A lower score is a better page.
// Stored findings never quote page text (it can hold Google content); `detail` is for the critic only.

export type ContrastPair = { fg: string; bg: string; ratio: number; need: number; minSize: number; chars: number; sample: string; where: string };
type Rect = { top: number; bottom: number; height: number } | null;

export type RenderAudit = {
  ok: true;
  status: number;
  viewport: { width: number; height: number };
  pageHeight: number;
  pageWidth: number;
  fold: { words: number; things: number; text: string; call: Rect; action: Rect; name: Rect; proof: Rect; headlineLines: number | null; nameLines?: number | null };
  pageWords: number;
  overflow: { tag: string; cls: string; px: number; text: string }[];
  clipped: { tag: string; cls: string; text: string }[];
  clamped: number;
  brokenWords: { word: string; in: string }[];
  taps: { count: number; small: { text: string; w: number; h: number }[]; smallCount: number };
  images: { count: number; broken: string[] };
  emptySections: number;
  distinct: { sizes: number; colors: number; backgrounds: number; families: string[]; sizeList: number[] };
  pageText: string;
  contrast: { pairs: ContrastPair[]; pairCount: number; failing: ContrastPair[]; photoText: number; minRatio: number | null };
  consoleErrors: number;
  loadedMs: number;
  screenshot: { type: "image/jpeg"; width: number; height: number; base64: string };
  browser: string;
  renderedAt: string;
  elapsedMs: number;
};

export type Finding = { id: string; level: "block" | "fix" | "note"; weight: number; text: string; detail: string };

// The numbers kept per draft and shown in reports: what was measured, not a grade.
export type AuditNumbers = {
  contrastFails: number;
  minContrast: number | null;
  overflowPx: number;
  clipped: number;
  brokenWords: number;
  brokenImages: number;
  emptySections: number;
  smallTaps: number;
  sizes: number;
  colors: number;
  foldWords: number;
  foldThings: number;
  callAboveFold: boolean | null; // null when there is no call button at all
  proofAboveFold: boolean | null;
  headlineLines: number | null;
  screens: number;
  renderMs: number;
};

// Where a text sits, in words a designer would use.
const PART: Record<string, string> = {
  fascia: "the name board",
  name: "the name",
  tagline: "the line under the name",
  statement: "the first screen",
  headline: "the headline",
  sub: "the line under the headline",
  sign: "the name sign",
  band: "the closing call band",
  "band-name": "the closing call band",
  "band-open": "the closing call band",
  btn: "a button",
  "btn:call": "the call button",
  "btn:call-inverse": "the call button on the paint",
  "btn:other": "a second button",
  "btn:other-inverse": "a second button on the paint",
  open: "the open-now line",
  proof: "the proof",
  rating: "the rating",
  count: "the review count",
  quote: "the quoted review",
  fact: "a fact line",
  services: "the services list",
  review: "a review card",
  hours: "the hours",
  where: "the address",
  about: "the about block",
  h: "a section title",
  foot: "the footer",
};
const part = (w: string) => PART[w] ?? PART[w.split(":")[0]] ?? "a text";

export function numbersOf(a: RenderAudit): AuditNumbers {
  const H = a.viewport.height;
  return {
    contrastFails: a.contrast.failing.length,
    minContrast: a.contrast.minRatio,
    overflowPx: Math.max(0, a.pageWidth - a.viewport.width, ...a.overflow.map((o) => o.px)),
    clipped: a.clipped.length,
    brokenWords: a.brokenWords.length,
    brokenImages: a.images.broken.length,
    emptySections: a.emptySections,
    smallTaps: a.taps.smallCount,
    sizes: a.distinct.sizes,
    colors: a.distinct.colors,
    foldWords: a.fold.words,
    foldThings: a.fold.things,
    callAboveFold: a.fold.call ? a.fold.call.bottom <= H : null,
    proofAboveFold: a.fold.proof ? a.fold.proof.top < H - 40 : null,
    headlineLines: a.fold.headlineLines,
    screens: Math.round((a.pageHeight / H) * 10) / 10,
    renderMs: a.elapsedMs,
  };
}

export function findingsOf(a: RenderAudit): Finding[] {
  const f: Finding[] = [];
  const H = a.viewport.height;
  for (const p of a.contrast.failing.slice(0, 4)) {
    f.push({
      id: `contrast:${p.where}`,
      level: "block",
      weight: 10,
      text: `Text in ${part(p.where)} is ${p.ratio}:1 against its background, below the ${p.need}:1 it needs`,
      detail: `"${p.sample}" (${p.fg} on ${p.bg}, ${p.minSize}px) in ${part(p.where)}: ${p.ratio}:1, needs ${p.need}:1`,
    });
  }
  const wide = Math.max(0, a.pageWidth - a.viewport.width, ...a.overflow.map((o) => o.px));
  if (wide > 1) f.push({ id: "overflow", level: "block", weight: 10, text: `The page is ${wide}px wider than the phone`, detail: `overflowing: ${a.overflow.map((o) => `${o.tag}.${o.cls} by ${o.px}px`).join("; ")}` });
  for (const b of a.brokenWords.slice(0, 3))
    f.push({ id: `broken:${b.in}`, level: "fix", weight: 5, text: `A word in ${b.in === "h1" ? "the name or headline" : `a ${b.in}`} breaks across two lines`, detail: `"${b.word}" breaks across two lines in <${b.in}>` });
  for (const c of a.clipped.slice(0, 3)) f.push({ id: `clipped:${c.cls || c.tag}`, level: "fix", weight: 4, text: "Some text is cut off by its box", detail: `"${c.text}" is cut off (${c.tag}.${c.cls})` });
  if (a.images.broken.length) f.push({ id: "images", level: "block", weight: 8 * a.images.broken.length, text: `${a.images.broken.length} image${a.images.broken.length > 1 ? "s do" : " does"} not load`, detail: a.images.broken.join(", ") });
  if (a.emptySections) f.push({ id: "empty", level: "fix", weight: 3 * a.emptySections, text: `${a.emptySections} empty block${a.emptySections > 1 ? "s" : ""}`, detail: "a section or list renders with nothing in it" });
  if (a.fold.call && a.fold.call.bottom > H)
    f.push({ id: "call-below", level: "fix", weight: 6, text: `The call button starts ${a.fold.call.top}px down, below the first screen`, detail: `call button top ${a.fold.call.top}px, first screen ends at ${H}px` });
  else if (!a.fold.call && a.fold.action && a.fold.action.bottom > H)
    f.push({ id: "action-below", level: "fix", weight: 5, text: "The main button is below the first screen", detail: `first button top ${a.fold.action.top}px, screen ${H}px` });
  if (a.fold.proof && a.fold.proof.top >= H - 40)
    f.push({ id: "proof-below", level: "fix", weight: 3, text: "The proof that they are good is below the first screen", detail: `proof top ${a.fold.proof.top}px` });
  if ((a.fold.headlineLines ?? 0) > 4)
    f.push({ id: "headline-long", level: "fix", weight: 3, text: `The headline runs to ${a.fold.headlineLines} lines`, detail: `<h1> wraps to ${a.fold.headlineLines} lines at its size` });
  if (a.fold.words > 70)
    f.push({ id: "fold-dense", level: "fix", weight: 3, text: `${a.fold.words} words on the first screen, more than a glance takes in`, detail: `first screen holds ${a.fold.words} words in ${a.fold.things} elements` });
  else if (a.fold.words < 8) f.push({ id: "fold-thin", level: "note", weight: 1, text: "The first screen says very little", detail: `only ${a.fold.words} words on the first screen` });
  if (a.taps.smallCount)
    f.push({ id: "taps", level: "note", weight: Math.min(3, a.taps.smallCount), text: `${a.taps.smallCount} tap target${a.taps.smallCount > 1 ? "s are" : " is"} under 44px`, detail: a.taps.small.map((t) => `"${t.text}" ${t.w}x${t.h}`).join(", ") });
  const tiny = a.distinct.sizeList.filter((px) => px < 14);
  if (tiny.some((px) => px < 13)) f.push({ id: "small-text", level: "fix", weight: 3, text: "Some text is smaller than a phone reads comfortably", detail: `text set at ${tiny.join(", ")} px: nothing a customer needs under 14 px, a photo credit no smaller than 13 px` });
  else if (tiny.length) f.push({ id: "small-text", level: "note", weight: 1, text: "Some text is set at 13 px", detail: "text at 13 px: keep it to the photo credit and the foot" });
  if (a.distinct.sizes > 11) f.push({ id: "sizes", level: "note", weight: 1, text: `${a.distinct.sizes} different text sizes`, detail: `sizes: ${a.distinct.sizeList.join(", ")}` });
  if (a.distinct.colors > 8) f.push({ id: "colors", level: "note", weight: 1, text: `${a.distinct.colors} different text colours`, detail: "" });
  return f;
}

export const scoreOf = (f: Finding[]) => f.reduce((s, x) => s + x.weight, 0);
export const blocking = (f: Finding[]) => f.filter((x) => x.level !== "note");
