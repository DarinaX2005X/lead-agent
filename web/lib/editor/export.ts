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

/** Server: fetch one picture with a timeout and a size cap; null when it cannot be had. */
async function fetchImage(url: string): Promise<SiteImage | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "follow" });
    const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!r.ok || !type.startsWith("image/")) return null;
    const len = Number(r.headers.get("content-length") ?? 0);
    if (len > MAX_IMAGE) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.byteLength > MAX_IMAGE ? null : { bytes, type };
  } catch {
    return null;
  }
}

/** Server: the site of the newest version, pictures included. */
export async function exportZip(state: EditorState, ctx: EditorContext): Promise<Uint8Array> {
  const page = bake(state);
  const slots = buildSlotData(state, ctx.slots);
  const urls = imageUrlsOf(renderPage(page, slots).body).slice(0, 40);
  const fetched = await Promise.all(urls.map(async (u) => [u, await fetchImage(u)] as const));
  const images = new Map(fetched.filter((e): e is readonly [string, SiteImage] => Boolean(e[1])));
  return buildSiteZip({ page, slots, title: ctx.title || ctx.name, description: ctx.description, images });
}

export function zipFilename(name: string): string {
  const safe = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "site";
  return `${safe}-site.zip`;
}
