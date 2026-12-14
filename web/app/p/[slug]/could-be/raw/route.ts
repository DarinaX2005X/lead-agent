// A studio-built could-be page as its own document, for the Luxor Chrome that renders and measures a
// draft (and for nothing else: a short-lived signed link, lib/studio/token.ts). The page is the model's
// sanitized HTML filled with live Google facts, served under a CSP that sandboxes it (no scripts, no
// same-origin access), loads only our business's photo and Google Fonts, and cannot be framed.
import { getPitch, getSigner } from "@/lib/pitch/store";
import { photoUrl, placeDetailsForRun } from "@/lib/pitch/place";
import { parseCouldBeSpec } from "@/lib/couldbe/validate";
import { PAGE_SANDBOX, pageCsp, pageDocument } from "@/lib/couldbe/html";
import { slotsOf } from "@/lib/couldbe/slots";
import { couldBeDataFor } from "@/lib/studio/data";
import { getRun } from "@/lib/studio/store";
import { verifyDraft } from "@/lib/studio/token";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const draft = verifyDraft(slug, q.get("d") ?? undefined, q.get("e") ?? undefined, q.get("t") ?? undefined);
  if (!draft) return NOT_FOUND();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return NOT_FOUND();
  let stored: unknown = null;
  if (draft === "live") stored = p.couldbe_status === "ready" ? p.couldbe : null;
  else stored = (await getRun(slug).catch(() => null))?.state.drafts.find((x) => x.n === Number(draft))?.spec ?? null;
  const spec = parseCouldBeSpec(stored);
  if (!spec?.page) return NOT_FOUND();
  const [place, signer] = await Promise.all([placeDetailsForRun(p.place_id).catch(() => null), getSigner(p.sender_id).catch(() => null)]);
  const photo = await photoUrl(place?.photoName ?? null).catch(() => null);
  const slots = slotsOf(couldBeDataFor(p, place, photo, signer?.name ?? null));
  return new Response(pageDocument(spec.page, slots), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `sandbox ${PAGE_SANDBOX}; ${pageCsp(slots.photo)}; frame-ancestors 'none'`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
      "x-content-type-options": "nosniff",
    },
  });
}
