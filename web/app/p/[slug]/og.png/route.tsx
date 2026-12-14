// The link preview for a proof page (email clients, messengers): the business's name, the page's
// promise and today's phone screen when there is one. Places name fetched live, never stored.
// Colours come from the kit's BRAND_HEX (ImageResponse cannot read CSS variables).
import { ImageResponse } from "next/og";
import { BRAND_HEX as C, MARK_PATHS } from "@/components/ui/Mark";
import { getPitch, getShot } from "@/lib/pitch/store";
import { placeDetails } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";

export const preferredRegion = "iad1";

export async function GET(_req: Request, ctx: RouteContext<"/p/[slug]/og.png">) {
  const { slug } = await ctx.params;
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return new Response("Not found", { status: 404 });
  const [place, shot] = await Promise.all([placeDetails(p.place_id).catch(() => null), p.kind === "site" ? getShot(slug).catch(() => null) : null]);
  const name = place?.name ?? p.site_title ?? hostOf(p.site_url);
  const today = p.kind === "no_site" ? "Your business on a phone," : "Your site on a phone,";
  const could = p.kind === "no_site" ? "with a site of its own" : "today and rebuilt";
  const src = shot ? `data:image/jpeg;base64,${shot.bytes.toString("base64")}` : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: `radial-gradient(circle at 0% 0%, #2a4fd0 0%, ${C.field} 55%, ${C.fieldDeep} 100%)`,
          color: C.paper,
          position: "relative",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", padding: "64px 0 0 72px", width: src ? 760 : 1100 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 700 }}>
            <svg width="42" height="42" viewBox="0 0 32 32">
              <path d={MARK_PATHS.today} fill={C.paper} fillRule="evenodd" />
              <path d={MARK_PATHS.could} fill={C.yellow} fillRule="evenodd" />
            </svg>
            Frontage
          </div>
          <div style={{ display: "flex", marginTop: 64, fontSize: 32, color: C.quiet }}>For {name}</div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 14, fontSize: 66, fontWeight: 800, lineHeight: 1.02, letterSpacing: -1.5 }}>
            <span>{today}</span>
            <span style={{ color: C.yellow }}>{could}</span>
          </div>
        </div>
        {src ? (
          <div style={{ position: "absolute", right: 96, top: 48, display: "flex", padding: 9, borderRadius: 40, background: C.ink, boxShadow: `0 0 0 2px ${C.surface}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} width={250} height={541} style={{ borderRadius: 31, objectFit: "cover", objectPosition: "top" }} alt="" />
          </div>
        ) : null}
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "private, max-age=300" } },
  );
}
