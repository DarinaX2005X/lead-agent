// The picture on a lead or audit card: the business's site on a phone-sized screen from a public
// screenshot service (redirect, so the image loads straight from it), or a plain tile when the business
// has no website. Public: card images load in the user's browser without our token.
import { ImageResponse } from "next/og";
import { allowedUrl } from "@/lib/safe-fetch";
import { BRAND_HEX as C, MARK_PATHS } from "@/components/ui/Mark";

export const preferredRegion = "iad1";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const raw = q.get("u");
  if (raw) {
    try {
      const u = new URL(raw);
      if ((u.protocol === "https:" || u.protocol === "http:") && allowedUrl(u) && /\.[a-z]{2,}$/i.test(u.hostname))
        return Response.redirect(`https://image.thum.io/get/width/600/crop/1100/viewportWidth/390/noanimate/${u.href}`, 302);
    } catch {
      // fall through to the tile
    }
  }
  const name = (q.get("name") ?? "This business").slice(0, 60);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: 56, background: `radial-gradient(circle at 0% 0%, #2a4fd0 0%, ${C.field} 55%, ${C.fieldDeep} 100%)`, color: C.paper }}>
        <svg width="72" height="72" viewBox="0 0 32 32">
          <path d={MARK_PATHS.today} fill={C.paper} fillRule="evenodd" />
          <path d={MARK_PATHS.could} fill={C.yellow} fillRule="evenodd" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", marginTop: "auto", marginBottom: "auto" }}>
          <div style={{ fontSize: 54, fontWeight: 700, lineHeight: 1.1 }}>{name}</div>
          <div style={{ display: "flex", marginTop: 32 }}>
            <div style={{ fontSize: 30, fontWeight: 700, padding: "12px 22px", borderRadius: 14, background: C.yellow, color: C.ink }}>{q.get("why") === "down" ? "Site down" : "No website"}</div>
          </div>
          <div style={{ fontSize: 28, marginTop: 24, color: C.quiet }}>{q.get("why") === "down" ? "Its website did not open when checked." : "Its Google listing has no site to open."}</div>
        </div>
      </div>
    ),
    { width: 600, height: 1100, headers: { "cache-control": "public, max-age=86400" } },
  );
}
