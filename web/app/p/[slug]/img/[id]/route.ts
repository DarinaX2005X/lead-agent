// One image of a business's own website, for its could-be page: only an image the studio found on that
// site and stored in the pitch's inventory (never an address from the request), fetched through the
// SSRF-safe path and served from our origin, so the generated page's CSP allows one image host.
// An SVG is served under a CSP that sandboxes it, so opened on its own it cannot run anything.
import { getPitch } from "@/lib/pitch/store";
import { parseInventory } from "@/lib/site/inventory";
import { fetchImage } from "@/lib/safe-fetch";

export const preferredRegion = "iad1";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=300", "x-robots-tag": "noindex" } });

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await ctx.params;
  if (!/^m\d{1,3}$/.test(id)) return NOT_FOUND();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return NOT_FOUND();
  const src = parseInventory(p.inventory)?.images.find((i) => i.id === id)?.src;
  if (!src) return NOT_FOUND();
  const r = await fetchImage(src);
  if (!r.ok) return NOT_FOUND();
  return new Response(new Uint8Array(r.bytes), {
    headers: {
      "content-type": r.type,
      "cache-control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "cross-origin-resource-policy": "cross-origin",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
    },
  });
}
