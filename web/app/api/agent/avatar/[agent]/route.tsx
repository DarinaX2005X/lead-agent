// Profile pictures for the specialist agents on Agentverse: the Frontage mark with a badge for the job
// (scout: a magnifier, auditor: a gauge, studio: a pen, closer: a check). Frontage itself uses /brand/avatar-512.png.
import { ImageResponse } from "next/og";
import { BRAND_HEX as C, MARK_PATHS } from "@/components/ui/Mark";

const BADGES: Record<string, { bg: string; glyph: React.ReactNode }> = {
  scout: {
    bg: C.yellow,
    glyph: (
      <>
        <circle cx="13" cy="13" r="7" fill="none" stroke={C.ink} strokeWidth="3.2" />
        <path d="M18.5 18.5L26 26" stroke={C.ink} strokeWidth="3.6" strokeLinecap="round" />
      </>
    ),
  },
  auditor: {
    bg: C.red,
    glyph: (
      <>
        <path d="M5 22A11 11 0 0 1 27 22" fill="none" stroke={C.paper} strokeWidth="3.2" strokeLinecap="round" />
        <path d="M16 22L22 12" stroke={C.paper} strokeWidth="3.2" strokeLinecap="round" />
      </>
    ),
  },
  studio: {
    bg: C.paper,
    glyph: (
      <>
        <path d="M7 25L9 18L21 6L26 11L14 23Z" fill="none" stroke={C.ink} strokeWidth="2.8" strokeLinejoin="round" />
        <path d="M18 9L23 14" stroke={C.ink} strokeWidth="2.8" />
      </>
    ),
  },
  // Frontage Closer: the proposal the owner accepted, a check
  closer: {
    bg: C.quiet,
    glyph: <path d="M7 16.5L13.5 23L25 9.5" fill="none" stroke={C.ink} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />,
  },
};

export async function GET(_req: Request, ctx: RouteContext<"/api/agent/avatar/[agent]">) {
  const { agent } = await ctx.params;
  const b = BADGES[agent.replace(/\.png$/, "")];
  if (!b) return new Response("Not found", { status: 404 });
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: `radial-gradient(circle at 0% 0%, #2a4fd0 0%, ${C.field} 55%, ${C.fieldDeep} 100%)` }}>
        <svg width="400" height="400" viewBox="0 0 32 32" style={{ position: "absolute", left: 32, top: 32 }}>
          <path d={MARK_PATHS.today} fill={C.paper} fillRule="evenodd" />
          <path d={MARK_PATHS.could} fill={C.yellow} fillRule="evenodd" />
        </svg>
        <div style={{ position: "absolute", right: 26, bottom: 26, width: 190, height: 190, borderRadius: 95, background: b.bg, border: `10px solid ${C.fieldDeep}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="112" height="112" viewBox="0 0 32 32">
            {b.glyph}
          </svg>
        </div>
      </div>
    ),
    { width: 512, height: 512, headers: { "cache-control": "public, max-age=86400" } },
  );
}
