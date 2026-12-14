// The landing's link preview (1200 x 630): the name in the display voice, the slogan, and the split
// storefront large and cut by the bottom edge, on the press-blue table. Colours from the kit's BRAND_HEX
// (an image cannot read CSS variables). The display face is fetched once and cached; if it cannot be
// fetched the image still renders in the default face.
import { ImageResponse } from "next/og";
import { cacheLife } from "next/cache";
import { BRAND_HEX as C, MARK_PATHS } from "@/components/ui/Mark";

async function displayFont(): Promise<ArrayBuffer | null> {
  "use cache";
  cacheLife("max");
  try {
    const css = await fetch("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wdth,wght@96,75,800", { signal: AbortSignal.timeout(4000) }).then((r) =>
      r.text(),
    );
    const url = css.match(/src:\s*url\((https:[^)]+\.ttf)\)/)?.[1];
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export async function GET() {
  const font = await displayFont();
  const face = font ? "Bricolage" : undefined;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          overflow: "hidden",
          background: `radial-gradient(circle at 12% 0%, #2a4fd0 0%, ${C.field} 52%, ${C.fieldDeep} 100%)`,
          color: C.paper,
          fontFamily: face,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "60px 0 64px 72px", width: 780, height: "100%" }}>
          <div style={{ display: "flex", fontSize: 262, fontWeight: 800, lineHeight: 0.82, letterSpacing: -9 }}>Frontage</div>
          <div style={{ display: "flex", maxWidth: 600, fontSize: 54, fontWeight: 800, lineHeight: 1.04, letterSpacing: -1 }}>
            Find the local businesses that need your work, and show each owner what their site could be
          </div>
        </div>
        <svg width="470" height="470" viewBox="0 0 32 32" style={{ position: "absolute", right: 40, bottom: -140 }}>
          <path d={MARK_PATHS.today} fill={C.paper} fillRule="evenodd" />
          <path d={MARK_PATHS.could} fill={C.yellow} fillRule="evenodd" />
        </svg>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: font ? [{ name: "Bricolage", data: font, weight: 800, style: "normal" }] : undefined,
      headers: { "cache-control": "public, max-age=86400" },
    },
  );
}
