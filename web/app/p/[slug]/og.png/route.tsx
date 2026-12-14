// The link preview for a proof page (email clients, messengers): the business's name, the page's
// promise and today's phone screen when there is one. Places name fetched live, never stored.
import { ImageResponse } from "next/og";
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
  const line = p.kind === "no_site" ? "Your business on a phone, today and with a site of its own" : "Your site on a phone, today and rebuilt";
  const src = shot ? `data:image/jpeg;base64,${shot.bytes.toString("base64")}` : null;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "linear-gradient(180deg, #0e1f24 0%, #0a171b 55%, #142b31 100%)", color: "#f4eddf", position: "relative" }}>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 110, display: "flex", background: "linear-gradient(180deg, #34322b, #262622 50%, #0e1f24)" }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 104, height: 6, display: "flex", background: "#4a463c" }} />
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "flex-start", padding: "64px 0 0 72px", width: src ? 720 : 1100 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 28, fontWeight: 800 }}>
            <svg width="40" height="40" viewBox="0 0 32 32">
              <path d="M7.5 4h4.6v24H9a1.5 1.5 0 0 1-1.5-1.5Z" fill="#f4eddf" />
              <path d="M9 4h16.5A1.5 1.5 0 0 1 27 5.5v4A1.5 1.5 0 0 1 25.5 11H7.5V5.5A1.5 1.5 0 0 1 9 4Z" fill="#f4eddf" />
              <path d="M12.1 13.4 23.4 17a1.5 1.5 0 0 1 1 1.4v3.2a1 1 0 0 1-1.3 1L12.1 19Z" fill="#ff6b4a" />
            </svg>
            Frontage
          </div>
          <div style={{ display: "flex", marginTop: 56, fontSize: 32, color: "rgba(244,237,223,0.75)" }}>For {name}</div>
          <div style={{ display: "flex", marginTop: 14, fontSize: 64, fontWeight: 800, lineHeight: 1.02, letterSpacing: -1 }}>{line}</div>
        </div>
        {src ? (
          <div style={{ position: "absolute", right: 96, top: 48, display: "flex", padding: 9, borderRadius: 40, background: "#0b1416", boxShadow: "0 0 0 1px rgba(255,216,163,0.25)" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} width={250} height={541} style={{ borderRadius: 31, objectFit: "cover", objectPosition: "top" }} alt="" />
          </div>
        ) : null}
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=3600" } },
  );
}
