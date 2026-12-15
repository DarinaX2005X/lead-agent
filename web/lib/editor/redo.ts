/**
 * lib/editor/redo.ts
 * Redo one section with Studio (asi1 model).
 *
 * redoSection(slug, ctx, state, sectionId, instruction) → Op
 *
 * Flow:
 *  1. Acquire an in-memory per-slug lock (one redo at a time).
 *  2. Check the 20/day redo cap (via store.bumpRedoCount).
 *  3. Find the section in ctx's current state.
 *  4. Build system + user prompt.
 *  5. Call chatText({ model: "asi1", maxTokens: 6000, timeoutMs: 60000, temperature: 0.4 }).
 *  6. htmlOf → scrubPlaces → toTemplate → stripOwnCopy → lintPage.
 *  7. On hard finding / timeout / empty: throw RedoError with message text.
 *  8. On success: return { op: "redoSection", sectionId, html } to caller;
 *     caller saves state like any other op.
 */

import { BUILD_SYSTEM, K_WIDTHS } from "@/lib/studio/rules";
import { chatText, htmlOf } from "@/lib/studio/llm";
import { lintPage, stripOwnCopy } from "@/lib/studio/lint";
import { toTemplate } from "@/lib/couldbe/html";
import { scrubPlaces } from "@/lib/couldbe/slots";
import type { Op } from "./doc";
import { describe as describeState } from "./doc";
import type { EditorState } from "./doc";
import type { EditorContext } from "./context";
import { bumpRedoCount } from "./store";

// ---------------------------------------------------------------------------
// In-memory lock (one redo at a time per slug)
// ---------------------------------------------------------------------------

const redoLocks = new Set<string>();

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

export class RedoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RedoError";
  }
}

// ---------------------------------------------------------------------------
// redoSection
// ---------------------------------------------------------------------------

/**
 * redoSection(slug, ctx, state, sectionId, instruction):
 *   calls asi1 to rebuild one section, returns a redoSection Op.
 *   Throws RedoError on hard lint findings, timeout, empty result, or cap exceeded.
 */
export async function redoSection(
  slug: string,
  ctx: EditorContext,
  state: EditorState,
  sectionId: string,
  instruction: string
): Promise<Op> {
  // ---- Input validation ----
  const trimmed = instruction.trim();
  if (trimmed.length === 0) throw new RedoError("Instruction must not be empty.");
  if (trimmed.length > 300)
    throw new RedoError("Instruction must be 300 characters or fewer.");

  // ---- Lock ----
  if (redoLocks.has(slug)) {
    throw new RedoError("A redo is already in progress for this page. Please wait.");
  }
  redoLocks.add(slug);

  try {
    // ---- Cap ----
    await bumpRedoCount(slug); // throws "redo-cap-exceeded" if ≥ 20

    // ---- Find section ----
    const sections = describeState(state);
    const section = sections.find((s) => s.id === sectionId);
    if (!section) {
      throw new RedoError(`Section "${sectionId}" not found in current state.`);
    }

    // ---- Build slot summary (keys + values truncated to 80 chars) ----
    const slotLines = Object.entries(ctx.slots)
      .filter(([, v]) => v != null)
      .map(([k, v]) => `  {{${k}}}: ${String(v).slice(0, 80)}`)
      .join("\n");

    // ---- Prompts ----
    const systemPrompt = [
      BUILD_SYSTEM,
      "",
      K_WIDTHS,
      "",
      "TASK: Rebuild only the one section shown below.",
      "Keep its opening tag name, its id attribute, and its data-role / data-lead if present.",
      "Reuse the page's existing CSS classes wherever possible.",
      "If you need new CSS for this section only, add a <style> block",
      "with all new rules scoped under a new unique class you place on the section element.",
      "Mobile-first CSS with min-width: 768px and min-width: 1100px media queries like the rest.",
      "Every fact and every word of the business stays a {{slot}} marker from the list below.",
      "Never type a phone number, address, rating or name literally.",
      "Reply with the section HTML ONLY — no prose, no code fences, no explanation.",
    ].join("\n");

    const userPrompt = [
      `INSTRUCTION: ${trimmed}`,
      "",
      "CURRENT SECTION HTML:",
      section.html,
      "",
      "PAGE CSS (do not repeat this in your reply; reuse existing classes):",
      state.page.css,
      "",
      "AVAILABLE SLOT KEYS AND VALUES:",
      slotLines,
    ].join("\n");

    // ---- Call asi1 ----
    let replyText: string;
    try {
      replyText = await chatText({
        model: "asi1",
        maxTokens: 6000,
        timeoutMs: 60_000,
        temperature: 0.4,
        system: systemPrompt,
        user: userPrompt,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new RedoError(`Studio call failed: ${msg}`);
    }

    // ---- Extract HTML ----
    const rawHtml = htmlOf(replyText);
    if (!rawHtml || rawHtml.trim().length === 0) {
      throw new RedoError(
        "The studio returned an empty result. Try a different instruction."
      );
    }

    // ---- scrubPlaces: restore slot markers that the model typed literally ----
    const { html: scrubbed } = scrubPlaces(rawHtml, ctx.slots);

    // ---- toTemplate: sanitize ----
    const { tpl: sectionTpl } = toTemplate(scrubbed);
    const sectionHtml = sectionTpl.body;

    // ---- stripOwnCopy ----
    // stripOwnCopy(tpl: PageTemplate, source): { tpl: PageTemplate; removed: string[] }
    const { tpl: strippedTpl } = stripOwnCopy(sectionTpl, ctx.source);
    const stripped = strippedTpl.body;

    // ---- lintPage: insert section into full page and lint ----
    // lintPage(tpl: PageTemplate, slots, source): Finding[]
    const testBody = state.page.body.replace(section.html, stripped);
    const testTpl = { ...state.page, body: testBody };
    const findings = lintPage(testTpl, ctx.slots, ctx.source);
    const hardFindings = findings.filter((f) => f.level === "block" && /overflow|offscreen|overlap|edge|contrast|h1|images|lint:copy|lint:place/.test(f.id));
    if (hardFindings.length > 0) {
      const messages = hardFindings.map((f) => f.text).join("; ");
      throw new RedoError(
        `The studio result failed review: ${messages}. Try a different instruction.`
      );
    }

    void sectionHtml; // kept for future reference; we use stripped

    // ---- Return op ----
    const op: Op = { op: "redoSection", sectionId, html: stripped };
    return op;
  } finally {
    redoLocks.delete(slug);
  }
}
