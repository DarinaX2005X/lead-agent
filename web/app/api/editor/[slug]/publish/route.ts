/**
 * app/api/editor/[slug]/publish/route.ts
 * POST /api/editor/:slug/publish?k=TOKEN  { n?: number }
 *
 * Marks the given version (or latest) as published, then calls
 * updateDesign to write the baked PageTemplate back to the CouldBeSpec.
 * Returns { n, published: true }.
 *
 * A wrong or missing k answers 404, never 401.
 * Body is validated with zod.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkEditToken } from "@/lib/editor/token";
import { loadContext, forgetContext } from "@/lib/editor/context";
import { loadState, loadVersion, markPublished, listVersions, saveState } from "@/lib/editor/store";
import { initialState, bake } from "@/lib/editor/doc";
import { updateDesign } from "@/lib/pitch/store";

function notFound(msg = "Not found"): NextResponse {
  return NextResponse.json({ error: msg }, { status: 404 });
}
function badRequest(msg: string): NextResponse {
  return NextResponse.json({ error: msg }, { status: 400 });
}

// Body validator (no zod)
function parsePublishBody(
  raw: unknown
): { ok: true; data: { n?: number } } | { ok: false; error: string } {
  if (raw !== null && typeof raw !== "object") {
    return { ok: false, error: "Body must be a JSON object or empty." };
  }
  if (!raw) return { ok: true, data: {} };
  const obj = raw as Record<string, unknown>;
  if (obj.n !== undefined) {
    if (typeof obj.n !== "number" || !Number.isInteger(obj.n) || obj.n < 0) {
      return { ok: false, error: "n must be a non-negative integer." };
    }
  }
  return { ok: true, data: { n: obj.n as number | undefined } };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await params;
  const k = req.nextUrl.searchParams.get("k");

  if (!checkEditToken(slug, k)) return notFound();

  const ctx = await loadContext(slug, { fresh: true });
  if (!ctx) return notFound("Design not found for this slug.");

  let rawBody: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) rawBody = JSON.parse(text);
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const parsed = parsePublishBody(rawBody);
  if (!parsed.ok) {
    return badRequest(parsed.error);
  }

  const { n: requestedN } = parsed.data;

  // Resolve version number and state
  let n: number;
  let state;

  if (typeof requestedN === "number") {
    n = requestedN;
    state = await loadVersion(slug, n);
    if (!state) return notFound(`Version ${n} not found.`);
  } else {
    // Use latest
    state = await loadState(slug);
    if (!state) {
      state = initialState(ctx.published);
    }
    // Find the latest n
    const versions = await listVersions(slug);
    n = versions.length > 0 ? versions[0].n : 0;
    if (n === 0) {
      // No saved version yet — save now
      n = await saveState(slug, state, "publish");
    }
  }

  // Mark published
  await markPublished(slug, n);

  // bake(state) writes all text overrides and image swaps into the template,
  // then write that baked page into the design store so /p/SLUG sees the edits.
  const bakedPage = bake(state);
  const updatedSpec = { ...ctx.published, page: bakedPage };
  await updateDesign(slug, updatedSpec);
  forgetContext(slug);

  return NextResponse.json({ n, published: true });
}
