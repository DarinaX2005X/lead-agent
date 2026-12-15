// The published redesign on its own, full screen, so the owner can scroll it on their phone like a real
// site. Only the live published page of a page that is still up; the same document and the same CSP
// sandbox as the studio's own render (no scripts, no same-origin access, only this business's photos and
// Google Fonts), never indexed and never framed. Google Places content is fetched live, never stored.
import { getPitch, getSigner } from "@/lib/pitch/store";
import { placeDetails } from "@/lib/pitch/place";
import { baseUrl } from "@/lib/pitch/run";
import { parseCouldBeSpec } from "@/lib/couldbe/validate";
import { PAGE_SANDBOX, pageCsp, pageDocument } from "@/lib/couldbe/html";
import { pageDataFor } from "@/lib/studio/data";

export const preferredRegion = "iad1";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return NOT_FOUND();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at || p.couldbe_status !== "ready") return NOT_FOUND();
  const spec = parseCouldBeSpec(p.couldbe);
  if (!spec?.page) return NOT_FOUND();
  const [place, signer] = await Promise.all([placeDetails(p.place_id).catch(() => null), getSigner(p.sender_id).catch(() => null)]);
  const slots = (await pageDataFor(p, place, signer?.name ?? null, baseUrl())).slots ?? {};
  return new Response(pageDocument(spec.page, slots), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `sandbox ${PAGE_SANDBOX}; ${pageCsp(slots)}; frame-ancestors 'none'`,
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff",
    },
  });
}
