/**
 * app/api/editor/[slug]/route.ts
 * GET  /api/editor/:slug?k=TOKEN  → { state, sections, ctx meta }
 * POST /api/editor/:slug?k=TOKEN  { ops: Op[] } → { state, sections }
 *
 * Both require the edit token (k query param).
 * A wrong or missing k answers 404, never 401.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkEditToken } from "@/lib/editor/token";
import { loadContext } from "@/lib/editor/context";
import { loadState, saveState } from "@/lib/editor/store";
import { parseClientOps, versionNote } from "@/lib/editor/ops";
import {
  initialState,
  applyOps,
  describe as describeState,
  bake,
  buildSlotData,
} from "@/lib/editor/doc";
import { pageDocument, PAGE_SANDBOX } from "@/lib/couldbe/html";
import type { Op } from "@/lib/editor/doc";

// ---------------------------------------------------------------------------
// Response helpers
// ---------------------------------------------------------------------------

function notFound(msg = "Not found"): NextResponse {
  return NextResponse.json({ error: msg }, { status: 404 });
}

function badRequest(msg: string): NextResponse {
  return NextResponse.json({ error: msg }, { status: 400 });
}

// ---------------------------------------------------------------------------
// Validation helpers (no zod dependency)
// ---------------------------------------------------------------------------

interface ParsedPostBody {
  ops: { op: string; [k: string]: unknown }[];
  note: string;
}

function parsePostBody(
  raw: unknown
): { ok: true; data: ParsedPostBody } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Body must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.ops)) return { ok: false, error: "ops must be an array." };
  if (obj.ops.length > 100) return { ok: false, error: "ops may not exceed 100 items." };
  for (const op of obj.ops) {
    if (!op || typeof op !== "object" || typeof (op as Record<string, unknown>).op !== "string") {
      return { ok: false, error: "Each op must have an op string field." };
    }
    if (((op as Record<string, unknown>).op as string).length > 50) {
      return { ok: false, error: "op name too long (max 50 chars)." };
    }
  }
  // A note from the browser is ignored: the server writes the version's note from the checked edits.
  return { ok: true, data: { ops: obj.ops as ParsedPostBody["ops"], note: "" } };
}

// ---------------------------------------------------------------------------
// GET
// ---------------------------------------------------------------------------

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await params;
  const k = req.nextUrl.searchParams.get("k");

  if (!checkEditToken(slug, k)) return notFound();

  const ctx = await loadContext(slug);
  if (!ctx) return notFound("Design not found for this slug.");

  // Load saved state or fall back to initial
  let state = await loadState(slug);
  if (!state) {
    state = initialState(ctx.published);
  }

  const sections = describeState(state);
  const tpl = bake(state);
  const slotData = buildSlotData(state, ctx.slots);
  const preview = pageDocument(tpl, slotData);

  return NextResponse.json({
    state,
    sections,
    preview,
    pageSandbox: PAGE_SANDBOX,
    slots: ctx.slots,
    images: ctx.images,
    concepts: ctx.concepts,
    chosen: ctx.chosen,
    spec: ctx.published,
    description: ctx.description,
  });
}

// ---------------------------------------------------------------------------
// POST – apply ops
// ---------------------------------------------------------------------------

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

  const parsed = parsePostBody(rawBody);
  if (!parsed.ok) {
    return badRequest(parsed.error);
  }

  const { ops: rawOps } = parsed.data;

  // Load current state
  let state = await loadState(slug);
  if (!state) {
    state = initialState(ctx.published);
  }

  // Only the edits the editor makes, each checked against this page and this business (lib/editor/ops.ts).
  // A redoSection (HTML) is never accepted from the browser.
  const checked = parseClientOps(rawOps, state, { imageKeys: ctx.images.map((img) => img.key), conceptCount: ctx.concepts.length });
  if (!checked.ok) return badRequest(checked.error);

  // Apply ops (pass concepts so setPalette/setType update CSS)
  let newState = state;
  try {
    newState = applyOps(state, checked.ops, ctx.concepts);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return badRequest(`Op error: ${msg}`);
  }

  // The note is built here from the validated op names only ("edit:setText,hide"), so no client text can
  // look like a "restore:N" row or anything else the history reads.
  const note = versionNote(checked.ops);
  const n = await saveState(slug, newState, note);

  const sections = describeState(newState);
  const tpl = bake(newState);
  const slotData = buildSlotData(newState, ctx.slots);
  const preview = pageDocument(tpl, slotData);

  return NextResponse.json({ state: newState, sections, preview, n });
}
