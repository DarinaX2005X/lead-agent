// Today's phone screen of the business's site, exactly as Chrome in the Luxor sandbox captured it.
import { getShot, getView } from "@/lib/pitch/store";

export const preferredRegion = "iad1";

export async function GET(req: Request, ctx: RouteContext<"/p/[slug]/shot.jpg">) {
  const { slug } = await ctx.params;
  // ?w=768 or ?w=1440: today's first screen on a tablet or a desktop (the studio's reading of the site)
  const w = Number(new URL(req.url).searchParams.get("w"));
  if (w === 768 || w === 1440) {
    const bytes = await getView(slug, w).catch(() => null);
    if (!bytes) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" } });
  }
  const shot = await getShot(slug).catch(() => null);
  if (!shot) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(shot.bytes), {
    headers: {
      "content-type": shot.mime,
      // browser cache only and short: a page the owner removed stops showing its screen everywhere
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
