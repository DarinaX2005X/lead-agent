// Reads what the Luxor Chrome measured on a rendered could-be draft (sandbox/capture-server.mjs
// render()) and turns it into findings with weights. Pure, no I/O. A lower score is a better page.
// Stored findings never quote page text (it can hold Google content); `detail` is for the critic only.

export type ContrastPair = { fg: string; bg: string; ratio: number; need: number; minSize: number; chars: number; sample: string; where: string };
type Rect = { top: number; bottom: number; height: number } | null;

export type RenderAudit = {
  ok: true;
  width?: number;
  palette?: import("@/lib/site/inventory").Palette | null; // the first screen's colours, measured
  views?: Record<string, RenderAudit>; // the same audit at the tablet and desktop widths
  status: number;
  viewport: { width: number; height: number };
  pageHeight: number;
  pageWidth: number;
  fold: { words: number; things: number; text: string; call: Rect; action: Rect; name: Rect; proof: Rect; headlineLines: number | null; nameLines?: number | null };
  pageWords: number;
  overflow: { tag: string; cls: string; px: number; text: string }[];
  offscreen?: { tag: string; cls: string; px: number; text: string }[];
  overlaps?: { a: string; b: string; y: number }[]; // texts of different elements drawn over each other
  squeezed?: { text: string; words: number; lines: number; y: number }[]; // a short label wrapped one word per line
  edge?: { text: string; side: string; px: number; y: number }[]; // text within 8 px of the screen's side // text cut by the screen edge under a hidden overflow
  clipped: { tag: string; cls: string; text: string }[];
  clamped: number;
  brokenWords: { word: string; in: string }[];
  taps: { count: number; small: { text: string; w: number; h: number }[]; smallCount: number };
  images: { count: number; broken: string[] };
  emptySections: number;
  distinct: { sizes: number; colors: number; backgrounds: number; families: string[]; sizeList: number[] };
  pageText: string;
  contrast: { pairs: ContrastPair[]; pairCount: number; failing: ContrastPair[]; photoText: number; photo?: ContrastPair[]; minRatio: number | null };
  consoleErrors: number;
  loadedMs: number;
  screenshot: { type: "image/jpeg"; width: number; height: number; base64: string };
  full?: { width: number; height: number; base64: string } | null; // the whole page at 1x, for the critic's eye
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
  actionAboveFold: boolean | null; // null when there is no main action
  height: number;
  heights: Record<string, number>; // page height at each rendered width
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
const part = (w: string) => (w.endsWith(":photo") ? `${PART[w.split(":")[0]] ?? "a text"} laid over a photo` : (PART[w] ?? PART[w.split(":")[0]] ?? "a text"));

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
    actionAboveFold: a.fold.action ? a.fold.action.top >= 0 && a.fold.action.bottom <= H : null,
    height: a.pageHeight,
    heights: Object.fromEntries([[String(a.width ?? 390), a.pageHeight], ...Object.entries(a.views ?? {}).map(([w, v]) => [w, v.pageHeight])]),
    headlineLines: a.fold.headlineLines,
    screens: Math.round((a.pageHeight / H) * 10) / 10,
    renderMs: a.elapsedMs,
  };
}

// A marked action must be visible in full at the actual breakpoint, not just start above the fold.
export function actionFindings(view: Pick<RenderAudit, "viewport"> & { fold: Pick<RenderAudit["fold"], "action"> }): Finding[] {
  const { width, height } = view.viewport;
  const box = view.fold.action;
  const id = width === 390 ? "action" : `w${width}:action`;
  const issue = (text: string, detail: string): Finding[] => [{
    id, level: box && box.top >= height ? "block" : "fix", weight: box && box.top >= height ? 8 : 4, text: `At ${width} px: ${text}`, detail: `At ${width} px: ${detail}`,
  }];
  if (!box) return issue("The main action is hidden", "make the data-primary link visible at this width");
  if (box.top < 0 || box.bottom > height) {
    return issue("The main action is outside the first screen", `the action runs from ${box.top} to ${box.bottom} px. Keep it fully within the first ${height} px by tightening the header, crop or spacing without shrinking its label`);
  }
  if (width <= 768 && box.height < 44) {
    return issue("The main action is too small to tap", `the action is ${box.height} px high. Give the link itself at least 44 px of tap height`);
  }
  return [];
}

export function headlineFindings(view: { viewport: { width: number }; fold: { headlineLines: number | null; nameLines?: number | null } }): Finding[] {
  const width = view.viewport.width;
  const lines = view.fold.headlineLines ?? view.fold.nameLines ?? 0;
  const limit = width < 768 ? 5 : 4;
  if (lines <= limit) return [];
  const severe = lines >= limit + 2;
  return [{
    id: (width === 390 ? "" : "w" + width + ":") + "headline-long",
    level: severe ? "block" : "fix", weight: severe ? 12 : 5,
    text: `At ${width} px the opening headline wraps to ${lines} lines`,
    detail: `At ${width} px the main message spans ${lines} lines. Widen the text column, remove narrow ch caps or use a shorter source heading with the full copy beneath. Keep the action visible and aim for at most ${limit} lines. Never clip or hide words.`,
  }];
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
  if (a.edge?.length)
    f.push({ id: "edge", level: "block", weight: 6, text: "Text touches the edge of the screen", detail: `text with no side margin at 390 px: ${a.edge.map((e) => `"${e.text}" ${e.px}px from the ${e.side} edge at ${e.y}px`).join("; ")}; give every text block side padding (at least 16 to 24 px on a phone)` });
  if (a.squeezed?.length)
    f.push({ id: "squeeze", level: "block", weight: 6, text: "A label is squeezed one word per line", detail: `labels in a column too narrow for them at 390 px: ${a.squeezed.map((s) => `"${s.text}" on ${s.lines} lines`).join("; ")}; give the label room to sit on one or two lines (a wider column, fewer columns, or stack them)` });
  if (a.overlaps?.length)
    f.push({ id: "overlap", level: "block", weight: 10, text: "Texts run into each other", detail: `texts drawn over each other at 390 px: ${a.overlaps.map((o) => `"${o.a}" and "${o.b}" at ${o.y}px`).join("; ")}; give each its own space (scale large type with clamp(), let it wrap, or move it)` });
  if (a.offscreen?.length)
    f.push({ id: "offscreen", level: "block", weight: 10, text: "Some text runs off the edge of the screen", detail: `text cut by the screen edge: ${a.offscreen.map((o) => `"${o.text}" in ${o.tag}.${o.cls} by ${o.px}px`).join("; ")}; make it fit (a smaller size, wrapping or a narrower element), do not hide the overflow` });
  for (const b of a.brokenWords.slice(0, 3))
    f.push({ id: `broken:${b.in}`, level: "fix", weight: 5, text: `A word in ${b.in === "h1" ? "the name or headline" : `a ${b.in}`} breaks across two lines`, detail: `"${b.word}" breaks across two lines in <${b.in}>` });
  for (const c of a.clipped.slice(0, 3)) f.push({ id: `clipped:${c.cls || c.tag}`, level: "fix", weight: 4, text: "Some text is cut off by its box", detail: `"${c.text}" is cut off (${c.tag}.${c.cls})` });
  if (a.images.broken.length) f.push({ id: "images", level: "block", weight: 8 * a.images.broken.length, text: `${a.images.broken.length} image${a.images.broken.length > 1 ? "s do" : " does"} not load`, detail: a.images.broken.join(", ") });
  if (a.emptySections) f.push({ id: "empty", level: "fix", weight: 3 * a.emptySections, text: `${a.emptySections} empty block${a.emptySections > 1 ? "s" : ""}`, detail: "a section or list renders with nothing in it" });
  if (!a.fold.name || a.fold.name.top >= H) f.push({ id: "h1-below", level: "block", weight: 10, text: "The main heading is not on the first screen", detail: a.fold.name ? `<h1> starts at ${a.fold.name.top}px, below the first screen` : "the <h1> is hidden or missing at 390 px" });
  f.push(...headlineFindings(a));
  if (a.fold.words > 80)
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

// The tablet and desktop renders: what breaks there (contrast, overflow, cut text, broken words, images,
// tiny text, small taps on a tablet), named with the width.
export function viewFindings(a: RenderAudit): Finding[] {
  const f: Finding[] = [];
  for (const [w, v] of Object.entries(a.views ?? {})) {
    const at = `At ${w} px: `;
    f.push(...headlineFindings(v));
    // the first screen at every width says whose site it is: the main heading is visible there
    if (!v.fold.name || v.fold.name.top >= v.viewport.height) f.push({ id: `w${w}:h1`, level: "block", weight: 10, text: `${at}the main heading is not on the first screen`, detail: `${at}the <h1> is ${v.fold.name ? `${v.fold.name.top}px down, below the first screen` : "hidden or missing"}; the first screen at every width shows the name or the main heading` });
    for (const p of v.contrast.failing.slice(0, 3))
      f.push({ id: `w${w}:contrast:${p.where}`, level: "block", weight: 8, text: `${at}text in ${part(p.where)} is ${p.ratio}:1 against its background, below ${p.need}:1`, detail: `${at}"${p.sample}" (${p.fg} on ${p.bg}, ${p.minSize}px): ${p.ratio}:1, needs ${p.need}:1` });
    const wide = Math.max(0, v.pageWidth - v.viewport.width, ...v.overflow.map((o) => o.px));
    if (wide > 1) f.push({ id: `w${w}:overflow`, level: "block", weight: 8, text: `${at}the page is ${wide}px wider than the screen`, detail: `${at}overflowing: ${v.overflow.map((o) => `${o.tag}.${o.cls} by ${o.px}px`).join("; ")}` });
    if (v.edge?.length) f.push({ id: `w${w}:edge`, level: "block", weight: 6, text: `${at}text touches the edge of the screen`, detail: `${at}text with no side margin: ${v.edge.map((e) => `"${e.text}" ${e.px}px from the ${e.side} edge`).join("; ")}` });
    if (v.squeezed?.length) f.push({ id: `w${w}:squeeze`, level: "block", weight: 6, text: `${at}a label is squeezed one word per line`, detail: `${at}labels in a column too narrow for them: ${v.squeezed.map((s) => `"${s.text}" on ${s.lines} lines`).join("; ")}; give them room to sit on one or two lines` });
    if (v.overlaps?.length) f.push({ id: `w${w}:overlap`, level: "block", weight: 10, text: `${at}texts run into each other`, detail: `${at}texts drawn over each other: ${v.overlaps.map((o) => `"${o.a}" and "${o.b}" at ${o.y}px`).join("; ")}` });
    if (v.offscreen?.length) f.push({ id: `w${w}:offscreen`, level: "block", weight: 8, text: `${at}some text runs off the edge of the screen`, detail: `${at}text cut by the screen edge: ${v.offscreen.map((o) => `"${o.text}" in ${o.tag}.${o.cls} by ${o.px}px`).join("; ")}` });
    for (const b of v.brokenWords.slice(0, 2)) f.push({ id: `w${w}:broken:${b.in}`, level: "fix", weight: 4, text: `${at}a word breaks across two lines`, detail: `${at}"${b.word}" breaks across two lines in <${b.in}>` });
    for (const c of v.clipped.slice(0, 2)) f.push({ id: `w${w}:clipped:${c.cls || c.tag}`, level: "fix", weight: 3, text: `${at}some text is cut off`, detail: `${at}"${c.text}" is cut off (${c.tag}.${c.cls})` });
    if (v.images.broken.length) f.push({ id: `w${w}:images`, level: "fix", weight: 4, text: `${at}${v.images.broken.length} image(s) do not load`, detail: `${at}${v.images.broken.join(", ")}` });
    if (w === "768" && v.taps.smallCount) f.push({ id: `w${w}:taps`, level: "note", weight: 1, text: `${at}${v.taps.smallCount} tap targets under 44px`, detail: `${at}${v.taps.small.map((t) => `"${t.text}" ${t.w}x${t.h}`).join(", ")}` });
    if (v.distinct.sizeList.some((px) => px < 13)) f.push({ id: `w${w}:small-text`, level: "fix", weight: 2, text: `${at}some text is under 13 px`, detail: `${at}text set at ${v.distinct.sizeList.filter((px) => px < 14).join(", ")} px` });
  }
  return f;
}

export const scoreOf = (f: Finding[]) => f.reduce((s, x) => s + x.weight, 0);
export const blocking = (f: Finding[]) => f.filter((x) => x.level !== "note");
