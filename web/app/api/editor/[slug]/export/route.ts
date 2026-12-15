/**
 * app/api/editor/[slug]/export/route.ts
 * GET /api/editor/:slug/export?k=TOKEN
 *
 * Returns a zip download of the finished site.
 * Uses exportZip from lib/editor/export.ts (fflate).
 */

import { NextRequest, NextResponse } from "next/server";
import { checkEditToken } from "@/lib/editor/token";
import { loadContext } from "@/lib/editor/context";
import { loadState } from "@/lib/editor/store";
import { initialState } from "@/lib/editor/doc";
import { exportZip, zipFilename } from "@/lib/editor/export";
import { fetchImage } from "@/lib/safe-fetch";

function notFound(msg = "Not found"): NextResponse {
  return NextResponse.json({ error: msg }, { status: 404 });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await params;
  const k = req.nextUrl.searchParams.get("k");

  if (!checkEditToken(slug, k)) return notFound();

  const ctx = await loadContext(slug, { fresh: true });
  if (!ctx) return notFound("Design not found for this slug.");

  // Load latest state
  let state = await loadState(slug);
  if (!state) {
    state = initialState(ctx.published);
  }

  // Build zip
  let zipBytes: Uint8Array;
  try {
    zipBytes = await exportZip(state, ctx, (url, o) => fetchImage(url, o));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log("editor export failed", slug, msg);
    return NextResponse.json({ error: "Could not build the site files. Try again." }, { status: 500 });
  }

  const filename = zipFilename(ctx.name);

  return new NextResponse(Buffer.from(zipBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(zipBytes.byteLength),
      "Cache-Control": "no-store",
    },
  });
}
