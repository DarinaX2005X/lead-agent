// The logo of the designer who sent a proof page, from their profile, fetched through the SSRF-safe path
// and served from our origin (never an address from the request), so the owner's browser never calls the
// designer's server and an SVG cannot run anything.
import { getPitch } from "@/lib/pitch/store";
import { getDesigner } from "@/lib/pitch/designer";
import { fetchImage } from "@/lib/safe-fetch";

export const preferredRegion = "iad1";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=300", "x-robots-tag": "noindex" } });

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return NOT_FOUND();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return NOT_FOUND();
  const src = (await getDesigner(p.sender_id))?.logoUrl;
  if (!src) return NOT_FOUND();
  const r = await fetchImage(src, { maxBytes: 1_500_000 });
  if (!r.ok) return NOT_FOUND();
  return new Response(new Uint8Array(r.bytes), {
    headers: {
      "content-type": r.type,
      "cache-control": "public, max-age=3600, s-maxage=86400",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "cross-origin-resource-policy": "same-origin",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
    },
  });
}
