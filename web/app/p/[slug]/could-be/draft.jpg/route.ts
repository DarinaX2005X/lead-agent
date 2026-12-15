// The latest draft of the could-be page as the Luxor Chrome rendered it (its phone first screen), shown
// while the studio is still improving it: on the proof page's waiting view and in the agent's progress
// card. Only for a page that is still up; the ?n= query only busts caches between drafts.
import { getDraftShot } from "@/lib/studio/store";

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const w = Number(new URL(req.url).searchParams.get("w")); // ?w=768 or 1440: that width's first screen
  const bytes = await getDraftShot(slug, w === 768 || w === 1440 ? w : 390).catch(() => null);
  if (!bytes) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=30", "x-robots-tag": "noindex", "x-content-type-options": "nosniff" },
  });
}
