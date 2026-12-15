/**
 * lib/editor/index.ts
 * Public API for the editor feature: links, token check, handoff.
 *
 * The designer editor (/e/<slug>?k=, app/api/editor/**, lib/editor/**) was built with Shelled
 * (app.shelled.ai, signed-in session, project "Designer Editor And Handoff For", Deep / reasoning mode,
 * claude-sonnet-4-6) from three messages carrying the repo interfaces, a real page fixture and the tests,
 * plus one review batch; Shelled ran typecheck, tests and build in its sandbox. Changed on import, and why:
 * - context.ts: the real loadContext (pitch, Google listing, slots, the studio's proposed directions);
 * - store.ts, redo.ts, fixture: the real neon client and lint signatures (Shelled's stand-ins differed);
 * - ops.ts (new): the browser may send only the editor's own edits, each checked against the page and the
 *   business; redoSection (HTML) is produced only on the server, and applyOps sanitizes any HTML again;
 * - page.tsx: 404 instead of a redirect for a bad token, noindex, Suspense for cacheComponents;
 * - the editor screen (EditorClient.tsx, editor.css) reworked onto the Frontage kit, Shelled never saw it;
 * - palette.ts: the font family is parsed from the studio's type notes, not the whole note.
 */

import { editLink, exportLink, checkEditToken } from "./token";
export { editLink, exportLink, checkEditToken };

/** handoffFor(slug): links for the agent's "I want this" notification */
export function handoffFor(slug: string): { editLink: string; exportLink: string } {
  return { editLink: editLink(slug), exportLink: exportLink(slug) };
}
