/**
 * lib/editor/doc.ts
 * Edit model: EditorState, ops, describe, bake, applyOps.
 */

import { esc, toTemplate } from "@/lib/couldbe/html";
import type { PageTemplate, SlotData } from "@/lib/couldbe/html";
import type { CouldBeSpec } from "@/lib/couldbe/index";
import type { Concept } from "./context";
import { setPalette, setType } from "./palette";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SectionDesc {
  /** Section index (0-based) */
  index: number;
  /** id attribute if present */
  id: string;
  /** tag name */
  tag: string;
  /** data-role or data-lead value or first heading text */
  label: string;
  /** Whether this section is hidden in the current state */
  hidden: boolean;
  /** Slot keys referenced in this section's HTML */
  slots: string[];
  /** Raw HTML of the section */
  html: string;
}

export interface TextOverride {
  key: string;
  value: string;
}

/** The editor state: a copy of the page template with designer overrides */
export interface EditorState {
  /** Current page template (may have section HTML swapped by redo) */
  page: PageTemplate;
  /** Text slot overrides: key → literal text value */
  texts: Record<string, string>;
  /**
   * Image slot swaps: old slot key → new slot key.
   * e.g. { "g1": "m1" } means render {{m1}} where the template had {{g1}}.
   */
  imageSwaps: Record<string, string>;
  /** Hidden section ids (or indices as strings) */
  hiddenSections: string[];
  /** Section order: array of original section ids */
  sectionOrder: string[];
  /** Current palette concept index (index into EditorContext.concepts) */
  paletteConcept: number;
  /** Current type concept index (index into EditorContext.concepts) */
  typeConcept: number;
}

// ---------------------------------------------------------------------------
// Operations (sent from client, applied server-side)
// ---------------------------------------------------------------------------

export type Op =
  | { op: "setText"; key: string; value: string }
  /**
   * setImage: swap an image slot.
   *   key – the slot key already in the template (e.g. "g1")
   *   to  – the new image slot key to show instead (must be in ctx.images)
   */
  | { op: "setImage"; key: string; to: string }
  | { op: "hide"; sectionId: string }
  | { op: "show"; sectionId: string }
  | { op: "move"; sectionId: string; direction: "up" | "down" }
  | { op: "setPalette"; concept: number }
  | { op: "setType"; concept: number }
  | { op: "redoSection"; sectionId: string; html: string };

// ---------------------------------------------------------------------------
// describe: parse sections from PageTemplate body
// ---------------------------------------------------------------------------

/** Extract top-level sections from page body */
export function describe(state: EditorState): SectionDesc[] {
  return parseSections(state.page.body, state.hiddenSections);
}

function parseSections(body: string, hiddenIds: string[]): SectionDesc[] {
  const results: SectionDesc[] = [];
  // Match top-level block tags that act as sections
  const SECTION_TAGS = /^(section|header|footer|nav|main|article|aside|div)$/i;

  // Use a stack-based parser to find top-level elements
  const tagRe = /<(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)((?:\s[^>]*)?)?>/g;
  let depth = 0;
  let currentStart = -1;
  let currentTag = "";
  let currentAttrs = "";
  let match: RegExpExecArray | null;
  let index = 0;

  while ((match = tagRe.exec(body)) !== null) {
    const [full, closing, tag, attrs] = match;
    const isClosing = closing === "/";
    const isSelfClosing = full.endsWith("/>") || /^(br|hr|img|input|meta|link|wbr)$/i.test(tag);

    if (!isClosing && !isSelfClosing && SECTION_TAGS.test(tag)) {
      if (depth === 0) {
        currentStart = match.index;
        currentTag = tag;
        currentAttrs = attrs || "";
        depth = 1;
      } else {
        depth++;
      }
    } else if (isClosing && SECTION_TAGS.test(tag) && depth > 0 && tag.toLowerCase() === currentTag.toLowerCase()) {
      depth--;
      if (depth === 0) {
        const html = body.slice(currentStart, match.index + full.length);
        const id = extractAttr(currentAttrs, "id") || `section-${index}`;
        const label =
          extractAttr(currentAttrs, "data-role") ||
          extractAttr(currentAttrs, "data-lead") ||
          extractFirstHeading(html) ||
          `Section ${index + 1}`;
        const slots = extractSlots(html);
        results.push({
          index,
          id,
          tag: currentTag.toLowerCase(),
          label,
          hidden: hiddenIds.includes(id),
          slots,
          html,
        });
        index++;
        currentStart = -1;
        currentTag = "";
      }
    } else if (!isClosing && !isSelfClosing && depth > 0) {
      depth++;
    } else if (isClosing && depth > 0) {
      depth--;
    }
  }

  return results;
}

function extractAttr(attrs: string, name: string): string {
  const m = attrs.match(new RegExp(`${name}="([^"]*)"`, "i")) ||
            attrs.match(new RegExp(`${name}='([^']*)'`, "i"));
  return m ? m[1] : "";
}

function extractFirstHeading(html: string): string {
  const m = html.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
  if (!m) return "";
  // Strip tags from heading content
  return m[1].replace(/<[^>]+>/g, "").replace(/\{\{[^}]+\}\}/g, "").trim().slice(0, 60);
}

function extractSlots(html: string): string[] {
  const keys: string[] = [];
  const slotRe = /\{\{#?([a-zA-Z0-9_.]+)\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = slotRe.exec(html)) !== null) {
    if (!keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

// ---------------------------------------------------------------------------
// Slots the editor can offer for one section (read-only helpers for the UI)
// ---------------------------------------------------------------------------

const VOID_TAGS = /^(br|hr|img|input|meta|link|wbr|source|col|area|base|embed|param|track)$/i;

/**
 * textSlotsOf(html): the value slots ({{key}}) that stand in text nodes, so that a setText
 * override really changes them (bake replaces text positions only), each with the tag of the
 * element it sits in and the open tags around it (outermost first). Block markers ({{#k}}, {{/k}}, {{^k}}) and attribute values are skipped.
 */
export function textSlotsOf(html: string): { key: string; tag: string; tags: string[] }[] {
  const out: { key: string; tag: string; tags: string[] }[] = [];
  const seen = new Set<string>();
  const stack: string[] = [];
  const parts = html.split(/(<[^>]*>)/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      const m = part.match(/^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)/);
      if (!m) return;
      const name = m[2].toLowerCase();
      if (m[1] === "/") {
        const at = stack.lastIndexOf(name);
        if (at >= 0) stack.length = at;
      } else if (!VOID_TAGS.test(name) && !part.endsWith("/>")) {
        stack.push(name);
      }
      return;
    }
    const re = /\{\{([a-zA-Z0-9_.]+)\}\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(part)) !== null) {
      if (seen.has(m[1])) continue;
      seen.add(m[1]);
      out.push({ key: m[1], tag: stack[stack.length - 1] ?? "", tags: [...stack] });
    }
  });
  return out;
}

/** imageSlotsOf(html): the slot keys used as an image source (src="{{key}}"), in order. */
export function imageSlotsOf(html: string): string[] {
  const keys: string[] = [];
  const re = /src="\{\{([a-zA-Z0-9_.]+)\}\}"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (!keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

// ---------------------------------------------------------------------------
// bake: apply state overrides to the page template
//
// Rules:
//   1. Text overrides: replace {{key}} at TEXT POSITIONS (not inside attributes)
//      with the HTML-escaped literal value.
//   2. Image swaps: replace src="{{oldKey}}" → src="{{newKey}}"
//      and {{oldKey.credit}} → {{newKey.credit}} throughout the body.
//   3. Section visibility and order.
//
// All three callers (preview, publish, export) must use bake(state) so they
// all show the same page.  The publish route writes bake(state) into the spec
// so /p/SLUG sees the overrides without needing EditorState at render time.
// ---------------------------------------------------------------------------

/**
 * bake(state): produce a final PageTemplate with all overrides applied.
 * Text overrides become escaped literal text; image swaps become new slot keys.
 * Hidden sections are removed and sectionOrder is applied.
 */
export function bake(state: EditorState): PageTemplate {
  let { body } = state.page;

  // 1. Apply image swaps: replace src="{{oldKey}}" and {{oldKey.credit}}
  for (const [oldKey, newKey] of Object.entries(state.imageSwaps)) {
    // Replace src="{{oldKey}}" → src="{{newKey}}"
    body = body.split(`src="{{${oldKey}}}"`)
               .join(`src="{{${newKey}}}"`);
    // Replace {{oldKey.credit}} → {{newKey.credit}}
    body = body.split(`{{${oldKey}.credit}}`)
               .join(`{{${newKey}.credit}}`);
    // Also replace bare {{oldKey}} at text positions (not in src=):
    // only if it doesn't look like it was just handled as a src="" attribute.
    // We replace {{oldKey}} that is NOT preceded by ="
    body = body.replace(
      new RegExp(`(?<!="[^"]{0,200})\\{\\{${escapeRegex(oldKey)}\\}\\}`, "g"),
      `{{${newKey}}}`
    );
  }

  // 2. Apply text overrides: replace {{key}} at TEXT POSITIONS only.
  //    "Text position" = not inside an attribute value (heuristic: not preceded
  //    by an unquoted = or inside a tag's < ... >).
  //    We replace occurrences outside HTML tags.
  for (const [key, value] of Object.entries(state.texts)) {
    const escaped = esc(value);
    // Replace {{key}} markers that are outside of HTML tag context.
    // Strategy: split on HTML tags, replace in text nodes only.
    body = replaceInTextNodes(body, `{{${key}}}`, escaped);
  }

  // 3. Apply section visibility and order
  const sections = parseSections(body, []);

  // Build a map of id → section
  const sectionMap = new Map<string, SectionDesc>();
  for (const s of sections) sectionMap.set(s.id, s);

  // Determine order
  let orderedIds: string[];
  if (state.sectionOrder && state.sectionOrder.length > 0) {
    const all = sections.map((s) => s.id);
    orderedIds = [
      ...state.sectionOrder.filter((id) => sectionMap.has(id)),
      ...all.filter((id) => !state.sectionOrder.includes(id)),
    ];
  } else {
    orderedIds = sections.map((s) => s.id);
  }

  // Rebuild body in order, skipping hidden sections
  const newBody = orderedIds
    .filter((id) => !state.hiddenSections.includes(id))
    .map((id) => sectionMap.get(id)?.html ?? "")
    .join("\n");

  // Preserve any body content before the first section and after the last
  let bodyPrefix = "";
  let bodySuffix = "";
  if (sections.length > 0) {
    const firstSection = sections[0];
    const lastSection = sections[sections.length - 1];
    const firstIdx = body.indexOf(firstSection.html);
    const lastIdx = body.lastIndexOf(lastSection.html);
    if (firstIdx >= 0) bodyPrefix = body.slice(0, firstIdx);
    if (lastIdx >= 0) bodySuffix = body.slice(lastIdx + lastSection.html.length);
  }

  const finalBody = (bodyPrefix + newBody + bodySuffix).trim();

  return { ...state.page, body: finalBody };
}

/**
 * Replace `marker` with `replacement` only in text nodes (outside HTML tags).
 * HTML tags are defined as < ... > sequences.
 */
function replaceInTextNodes(html: string, marker: string, replacement: string): string {
  // Split the HTML into alternating text/tag segments
  const parts = html.split(/(<[^>]*>)/);
  return parts
    .map((part, i) => {
      // Even-indexed parts are text nodes; odd-indexed are tags
      if (i % 2 === 0) {
        return part.split(marker).join(replacement);
      }
      return part;
    })
    .join("");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Build SlotData from EditorState for passing to pageDocument alongside bake(). */
export function buildSlotData(
  state: EditorState,
  baseSlots: SlotData
): SlotData {
  // Since bake() now writes text overrides and image swaps directly into the
  // template body, we just return the base slots.  Any remaining {{key}}
  // markers in the baked body resolve from the business's own slot data.
  void state;
  return { ...baseSlots };
}

// ---------------------------------------------------------------------------
// applyOps: apply a list of operations to an EditorState
// ---------------------------------------------------------------------------

/**
 * applyOps: apply operations to state.
 * @param state   – current state
 * @param ops     – array of Op
 * @param concepts – the context's concept list (needed for setPalette/setType)
 *                   if omitted, setPalette/setType only record the index without
 *                   mutating page CSS (the real route always passes concepts)
 */
export function applyOps(
  state: EditorState,
  ops: Op[],
  concepts?: Concept[]
): EditorState {
  let s: EditorState = {
    ...state,
    texts: { ...state.texts },
    imageSwaps: { ...state.imageSwaps },
    hiddenSections: [...state.hiddenSections],
    sectionOrder: [...state.sectionOrder],
  };

  for (const op of ops) {
    switch (op.op) {
      case "setText": {
        const safe = sanitizeText(op.value);
        s = { ...s, texts: { ...s.texts, [op.key]: safe } };
        break;
      }
      case "setImage": {
        // "to" must be validated against ctx.images by the caller (route).
        // applyOps records the swap; validation is not repeated here.
        s = {
          ...s,
          imageSwaps: { ...s.imageSwaps, [op.key]: op.to },
        };
        break;
      }
      case "hide": {
        if (!s.hiddenSections.includes(op.sectionId)) {
          s = { ...s, hiddenSections: [...s.hiddenSections, op.sectionId] };
        }
        break;
      }
      case "show": {
        s = { ...s, hiddenSections: s.hiddenSections.filter((id) => id !== op.sectionId) };
        break;
      }
      case "move": {
        const order = [...s.sectionOrder];
        const idx = order.indexOf(op.sectionId);
        if (idx < 0) break;
        if (op.direction === "up" && idx > 0) {
          [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
        } else if (op.direction === "down" && idx < order.length - 1) {
          [order[idx], order[idx + 1]] = [order[idx + 1], order[idx]];
        }
        s = { ...s, sectionOrder: order };
        break;
      }
      case "setPalette": {
        const concept = concepts?.[op.concept];
        if (concept) {
          const page = setPalette(s.page, concept);
          s = { ...s, page, paletteConcept: op.concept };
        } else {
          s = { ...s, paletteConcept: op.concept };
        }
        break;
      }
      case "setType": {
        const concept = concepts?.[op.concept];
        if (concept) {
          const page = setType(s.page, concept);
          s = { ...s, page, typeConcept: op.concept };
        } else {
          s = { ...s, typeConcept: op.concept };
        }
        break;
      }
      case "redoSection": {
        // Replace the section's HTML in the page body
        const sections = parseSections(s.page.body, []);
        const target = sections.find((sec) => sec.id === op.sectionId);
        if (!target) break;
        // Defence in depth: whatever arrives here goes through the template sanitizer before it is
        // spliced in (only {{slot}} URLs, no scripts, handlers or foreign addresses survive).
        const clean = toTemplate(op.html).tpl.body;
        const newBody = s.page.body.replace(target.html, () => clean);
        s = { ...s, page: { ...s.page, body: newBody } };
        break;
      }
    }
  }
  return s;
}

/** Sanitize text: strip HTML tags and slot markers (they go through the slot system) */
function sanitizeText(value: string): string {
  let safe = value.replace(/<[^>]*>/g, "");
  safe = safe.replace(/\{\{[^}]*\}\}/g, "");
  return safe;
}

// ---------------------------------------------------------------------------
// initialState: build from CouldBeSpec
// ---------------------------------------------------------------------------

export function initialState(spec: CouldBeSpec): EditorState {
  if (!spec.page) throw new Error("CouldBeSpec has no page");
  const sections = parseSections(spec.page.body, []);
  return {
    page: spec.page,
    texts: {},
    imageSwaps: {},
    hiddenSections: [],
    sectionOrder: sections.map((s) => s.id),
    paletteConcept: 0,
    typeConcept: 0,
  };
}
