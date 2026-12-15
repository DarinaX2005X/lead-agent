// "Download site": the redesign as a clean static site the designer hands over or uploads anywhere.
// index.html (the baked page filled with the business's real content, its own title and description, no
// CSP meta, no scripts, nothing of Frontage), styles.css, images/ with every picture the page shows, and
// a README with how to publish it and the photo credits Google requires.
//
// First written by Shelled as a single document zip without the pictures and with Frontage in the README;
// rewritten on import to the brief: pictures fetched on the server and linked relatively, no branding,
// credits, a document of its own (the in-app pageDocument carries a CSP that would block local images).
import { strToU8, zipSync } from "fflate";
import { esc, renderPage, type PageTemplate, type SlotData } from "@/lib/couldbe/html";
import { bake, buildSlotData, type EditorState } from "./doc";
import type { EditorContext } from "./context";

export type SiteImage = { bytes: Uint8Array; type: string };

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif", "image/svg+xml": "svg" };
const MAX_IMAGE = 5 * 1024 * 1024;

/** Every picture address the filled page shows, in order of appearance, without repeats. */
export function imageUrlsOf(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/\bsrc="(https?:\/\/[^"]+)"/g)) {
    const u = m[1].replace(/&amp;/g, "&");
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

/** The photo credits the page's listing photos require (Google attribution), without repeats. */
export function creditsOf(slots: SlotData): string[] {
  return [...new Set(Object.entries(slots).filter(([k, v]) => /(^photo_credit$|\.credit$)/.test(k) && typeof v === "string" && v.trim()).map(([, v]) => (v as string).trim()))];
}

/** The finished document: filled, sanitized body; pictures pointing at images/ when they were saved. */
export function siteDocument(args: { page: PageTemplate; slots: SlotData; title: string; description: string; paths: Map<string, string> }): { html: string; css: string } {
  const p = renderPage(args.page, args.slots);
  let body = p.body;
  for (const [url, path] of args.paths) {
    const attr = esc(url);
    body = body.split(`src="${attr}"`).join(`src="${path}"`).split(`src="${url}"`).join(`src="${path}"`);
  }
  const fonts = p.fonts.map((f) => `<link rel="stylesheet" href="${esc(f)}">`).join("\n    ");
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(args.title)}</title>
    <meta name="description" content="${esc(args.description)}">
    ${fonts}
    <link rel="stylesheet" href="styles.css">
  </head>
  <body>
${body}
  </body>
</html>
`;
  return { html, css: `html,body{margin:0}img{max-width:100%}\n${p.css}` };
}

function readme(title: string, credits: string[], saved: number, total: number): string {
  return [
    title,
    "",
    "This folder is the complete website: index.html, styles.css and the pictures in images/.",
    "Open index.html in a browser to see it. To publish it, upload the whole folder as it is to any static host,",
    "for example Netlify Drop (drag the folder onto app.netlify.com/drop), Cloudflare Pages, GitHub Pages or an S3 bucket.",
    "The fonts load from Google Fonts.",
    total > saved ? `\n${total - saved} picture(s) could not be downloaded and still load from their original address.` : "",
    credits.length ? "\nPhoto credits (keep these with the photos when you publish):" : "",
    ...credits.map((c) => `  ${c}`),
    "",
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");
}

/** Pure: the zip of the site, given the pictures already fetched (keyed by their address). */
export function buildSiteZip(args: { page: PageTemplate; slots: SlotData; title: string; description: string; images: Map<string, SiteImage> }): Uint8Array {
  const first = renderPage(args.page, args.slots).body;
  const urls = imageUrlsOf(first);
  const paths = new Map<string, string>();
  const files: Record<string, Uint8Array> = {};
  urls.forEach((u, i) => {
    const img = args.images.get(u);
    if (!img) return;
    const name = `images/picture-${String(i + 1).padStart(2, "0")}.${EXT[img.type] ?? "jpg"}`;
    paths.set(u, name);
    files[name] = img.bytes;
  });
  const { html, css } = siteDocument({ page: args.page, slots: args.slots, title: args.title, description: args.description, paths });
  files["index.html"] = strToU8(html);
  files["styles.css"] = strToU8(css);
  files["README.txt"] = strToU8(readme(args.title, creditsOf(args.slots), paths.size, urls.length));
  return zipSync(files, { level: 6 });
}

// ---------- downloading the pictures (changed after the security review) ----------
// Only pictures of this business are fetched: the values of the page's image slots. A picture of their own
// site (our /p/<slug>/img/m<N> proxy address) is fetched from its original address in the inventory, the
// way the proxy itself does; a listing photo from its Google address. Every fetch goes through the
// SSRF-safe fetcher of lib/safe-fetch (each hop checked, names resolved and refused if not public, the
// body streamed with a running byte count), at most 4 at a time, at most 40 pictures and 25 MB in all.
export type FetchedAsset = { ok: true; type: string; bytes: Uint8Array } | { ok: false; error: string };
export type ImageFetcher = (url: string, opts: { timeoutMs: number; maxBytes: number }) => Promise<FetchedAsset>;
export const EXPORT_LIMITS = { perImage: MAX_IMAGE, total: 25 * 1024 * 1024, concurrency: 4, count: 40, timeoutMs: 8000 };

const IMAGE_SLOT = /^(photo|g\d+|m\d+|i\d+\.img)$/;

/** Page address of each picture to the address it is fetched from; anything else is never fetched. */
export function imageSources(urls: string[], ctx: Pick<EditorContext, "slug" | "slots" | "imageSources">): Map<string, string> {
  const owned = new Set(Object.entries(ctx.slots).filter(([k, v]) => IMAGE_SLOT.test(k) && typeof v === "string").map(([, v]) => v as string));
  const out = new Map<string, string>();
  for (const u of urls) {
    if (!owned.has(u)) continue;
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      continue;
    }
    const own = new RegExp(`^/p/${ctx.slug.replace(/[^\w-]/g, "")}/img/(m\\d{1,3})$`).exec(url.pathname);
    if (own) {
      const src = ctx.imageSources[own[1]];
      if (src) out.set(u, src);
    } else out.set(u, u);
  }
  return out;
}

/** Downloads with a small pool and a running total; a picture that fails or does not fit is left out. */
export async function downloadImages(sources: Map<string, string>, fetcher: ImageFetcher, limits = EXPORT_LIMITS): Promise<Map<string, SiteImage>> {
  const jobs = [...sources].slice(0, limits.count);
  const got = new Map<string, SiteImage>();
  let total = 0;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [pageUrl, src] = jobs[next++];
      const left = limits.total - total;
      if (left <= 0) return;
      const r = await fetcher(src, { timeoutMs: limits.timeoutMs, maxBytes: Math.min(limits.perImage, left) }).catch(() => ({ ok: false as const, error: "unreachable" }));
      if (!r.ok || r.bytes.byteLength > limits.perImage || total + r.bytes.byteLength > limits.total) continue;
      total += r.bytes.byteLength;
      got.set(pageUrl, { bytes: r.bytes, type: r.type });
    }
  };
  await Promise.all(Array.from({ length: Math.min(limits.concurrency, jobs.length) }, worker));
  return got;
}

/** Server: the site of the newest version, pictures included (the fetcher is lib/safe-fetch's fetchImage). */
export async function exportZip(state: EditorState, ctx: EditorContext, fetcher: ImageFetcher): Promise<Uint8Array> {
  const page = bake(state);
  const slots = buildSlotData(state, ctx.slots);
  const urls = imageUrlsOf(renderPage(page, slots).body);
  const images = await downloadImages(imageSources(urls, ctx), fetcher);
  return buildSiteZip({ page, slots, title: ctx.title || ctx.name, description: ctx.description, images });
}

export function zipFilename(name: string): string {
  const safe = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "site";
  return `${safe}-site.zip`;
}
