/**
 * app/api/editor/[slug]/undo/route.ts
 * POST /api/editor/:slug/undo?k=TOKEN
 *
 * Loads the second-most-recent version and returns it as the current state.
 * Does NOT delete the latest version (non-destructive).
 * Returns { state, sections, preview, n } where n is the version being restored,
 * or 404 if there's nothing to undo.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkEditToken } from "@/lib/editor/token";
import { loadContext } from "@/lib/editor/context";
import { listVersions, loadVersion } from "@/lib/editor/store";
import { initialState, describe as describeState, bake, buildSlotData } from "@/lib/editor/doc";
import { pageDocument, PAGE_SANDBOX } from "@/lib/couldbe/html";

function notFound(msg = "Not found"): NextResponse {
  return NextResponse.json({ error: msg }, { status: 404 });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await params;
  const k = req.nextUrl.searchParams.get("k");

  if (!checkEditToken(slug, k)) return notFound();

  const ctx = await loadContext(slug);
  if (!ctx) return notFound("Design not found for this slug.");

  // List versions newest first
  const versions = await listVersions(slug);

  // Need at least 2 versions to undo (current + previous),
  // or 1 version to undo to initial state.
  if (versions.length === 0) {
    return notFound("Nothing to undo — no saved versions.");
  }

  let targetState;
  let targetN: number;

  if (versions.length >= 2) {
    // Skip cap/redo-only rows (state has _cap: true)
    // Find the second real version
    let found: (typeof versions)[0] | undefined;
    for (let i = 1; i < versions.length; i++) {
      const v = versions[i];
      const s = await loadVersion(slug, v.n);
      if (s && !(s as unknown as Record<string, unknown>)._cap) {
        found = v;
        targetState = s;
        break;
      }
    }
    if (!found || !targetState) {
      // Fall back to initial
      targetState = initialState(ctx.published);
      targetN = 0;
    } else {
      targetN = found.n;
    }
  } else {
    // Only one version — undo to initial
    targetState = initialState(ctx.published);
    targetN = 0;
  }

  const sections = describeState(targetState);
  const tpl = bake(targetState);
  const slotData = buildSlotData(targetState, ctx.slots);
  const preview = pageDocument(tpl, slotData);

  return NextResponse.json({
    state: targetState,
    sections,
    preview,
    pageSandbox: PAGE_SANDBOX,
    n: targetN,
  });
}
