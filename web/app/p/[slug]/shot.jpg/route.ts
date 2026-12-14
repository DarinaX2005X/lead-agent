// Today's phone screen of the business's site, exactly as Chrome in the Luxor sandbox captured it.
import { getShot } from "@/lib/pitch/store";

export const preferredRegion = "iad1";

export async function GET(_req: Request, ctx: RouteContext<"/p/[slug]/shot.jpg">) {
  const { slug } = await ctx.params;
  const shot = await getShot(slug).catch(() => null);
  if (!shot) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(shot.bytes), {
    headers: {
      "content-type": shot.mime,
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
