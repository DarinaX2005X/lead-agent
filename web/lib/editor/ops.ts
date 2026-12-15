// The only edits a browser may send to POST /api/editor/[slug]. Every field is checked against this page
// and this business: section ids that exist in the current state, text keys that are text slots of the
// page, image keys from the business's own images, a concept index in range. redoSection is never
// accepted from a client: it carries HTML and is produced only on the server from the studio's output
// (app/api/editor/[slug]/redo-section). Added on import after the security review.
import { z } from "zod";
import type { EditorState, Op } from "./doc";
import { describe as describeState } from "./doc";
import { isCopySlot } from "./copy-slots";

export type ClientOp = Exclude<Op, { op: "redoSection" }>;

export type OpContext = { imageKeys: Iterable<string>; conceptCount: number };

const KEY = z.string().min(1).max(40).regex(/^[A-Za-z][\w.]*$/);
const SECTION = z.string().min(1).max(80);
const CONCEPT = z.number().int().min(0).max(31);

const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("setText"), key: KEY, value: z.string().max(600) }).strict(),
  z.object({ op: z.literal("setImage"), key: KEY, to: KEY }).strict(),
  z.object({ op: z.literal("hide"), sectionId: SECTION }).strict(),
  z.object({ op: z.literal("show"), sectionId: SECTION }).strict(),
  z.object({ op: z.literal("move"), sectionId: SECTION, direction: z.enum(["up", "down"]) }).strict(),
  z.object({ op: z.literal("setPalette"), concept: CONCEPT }).strict(),
  z.object({ op: z.literal("setType"), concept: CONCEPT }).strict(),
]);


export function parseClientOps(raw: unknown, state: EditorState, ctx: OpContext): { ok: true; ops: ClientOp[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "ops must be an array." };
  if (raw.length === 0 || raw.length > 100) return { ok: false, error: "Send between 1 and 100 edits at a time." };
  const sections = describeState(state);
  const sectionIds = new Set(sections.map((s) => s.id));
  const pageSlots = new Set(sections.flatMap((s) => s.slots));
  const images = new Set(ctx.imageKeys);
  const ops: ClientOp[] = [];
  for (const item of raw) {
    const r = opSchema.safeParse(item);
    if (!r.success) return { ok: false, error: "That edit is not one the editor makes." };
    const op = r.data;
    if ((op.op === "hide" || op.op === "show" || op.op === "move") && !sectionIds.has(op.sectionId)) return { ok: false, error: "That section is not on this page." };
    if (op.op === "setText" && (!isCopySlot(op.key) || !pageSlots.has(op.key))) return { ok: false, error: "That text is not editable on this page." };
    if (op.op === "setImage" && (!pageSlots.has(op.key) || !images.has(op.to) || !/^(photo|g\d+|m\d+|i\d+\.img)$/.test(op.key))) return { ok: false, error: "Only the business's own photos can go there." };
    if ((op.op === "setPalette" || op.op === "setType") && op.concept >= ctx.conceptCount) return { ok: false, error: "That direction is not one the studio proposed." };
    ops.push(op);
  }
  return { ok: true, ops };
}

// The version's note, written by the server from the checked edits only: "edit:setText,hide". It can never
// carry browser text, so it never looks like a "restore:N" row the history reads.
export function versionNote(ops: ClientOp[]): string {
  return `edit:${[...new Set(ops.map((o) => o.op))].join(",")}`;
}
