// The first screen of the published could-be page exactly as the Luxor Chrome rendered it when the
// studio checked it (390 x 844 at 2x). Shown only once the page is published and still up.
import { getStudioShot } from "@/lib/studio/store";

export async function GET(req: Request, ctx: RouteContext<"/p/[slug]/could-be/shot.jpg">) {
  const { slug } = await ctx.params;
  const w = Number(new URL(req.url).searchParams.get("w")); // ?w=768 or 1440: that width's first screen
  const bytes = await getStudioShot(slug, w === 768 || w === 1440 ? w : 390).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" },
  });
}
