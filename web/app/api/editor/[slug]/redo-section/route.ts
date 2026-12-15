/**
 * app/api/editor/[slug]/redo-section/route.ts
 * POST /api/editor/:slug/redo-section?k=TOKEN
 *   Body: { section: string; instruction: string }
 *     section    – sectionId to redo
 *     instruction – up to 300 chars
 *
 * Returns { op: { op:"redoSection", sectionId, html }, state, sections, preview }
 * or 422 on hard lint / timeout / cap exceeded.
 *
 * A wrong or missing k answers 404, never 401.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkEditToken } from "@/lib/editor/token";
import { loadContext } from "@/lib/editor/context";
import { loadState, saveState } from "@/lib/editor/store";
import {
  initialState,
  applyOps,
  describe as describeState,
  bake,
  buildSlotData,
} from "@/lib/editor/doc";
import { pageDocument } from "@/lib/couldbe/html";
import { redoSection, RedoError } from "@/lib/editor/redo";

function notFound(msg = "Not found"): NextResponse {
  return NextResponse.json({ error: msg }, { status: 404 });
}
function badRequest(msg: string): NextResponse {
  return NextResponse.json({ error: msg }, { status: 400 });
}
function unprocessable(msg: string): NextResponse {
  return NextResponse.json({ error: msg }, { status: 422 });
}

// Body validator (no zod)
function parseRedoBody(
  raw: unknown
): { ok: true; data: { section: string; instruction: string } } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Body must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.section !== "string" || obj.section.length === 0) {
    return { ok: false, error: "section must be a non-empty string." };
  }
  if (obj.section.length > 200) return { ok: false, error: "section too long (max 200 chars)." };
  if (typeof obj.instruction !== "string" || obj.instruction.length === 0) {
    return { ok: false, error: "instruction must be a non-empty string." };
  }
  if (obj.instruction.length > 300) return { ok: false, error: "instruction too long (max 300 chars)." };
  return { ok: true, data: { section: obj.section, instruction: obj.instruction } };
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

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const parsed = parseRedoBody(rawBody);
  if (!parsed.ok) {
    return badRequest(parsed.error);
  }

  const { section: sectionId, instruction } = parsed.data;

  // Load current state
  let state = await loadState(slug);
  if (!state) {
    state = initialState(ctx.published);
  }

  // Run the redo
  let op;
  try {
    op = await redoSection(slug, ctx, state, sectionId, instruction);
  } catch (err: unknown) {
    if (err instanceof RedoError) {
      return unprocessable(err.message);
    }
    if (err instanceof Error && err.message === "redo-cap-exceeded") {
      return unprocessable("You have reached the redo limit of 20 per day.");
    }
    const msg = err instanceof Error ? err.message : String(err);
    return unprocessable(msg);
  }

  // Apply op and save (pass concepts for any palette/type ops mixed in)
  const newState = applyOps(state, [op], ctx.concepts);
  const n = await saveState(slug, newState, `redo-section:${sectionId}`);

  const sections = describeState(newState);
  const tpl = bake(newState);
  const slotData = buildSlotData(newState, ctx.slots);
  const preview = pageDocument(tpl, slotData);

  return NextResponse.json({
    op,
    state: newState,
    sections,
    preview,
    n,
  });
}
