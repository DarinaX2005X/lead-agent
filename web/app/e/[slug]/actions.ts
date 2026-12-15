"use server";
// Undo and redo for the editor: going back or forward to a saved version writes that version's state
// again as the newest row (note "restore:N"), so the next edit, the export and Publish all start from
// what the designer sees. The undo route only returns an older state without saving it, so it cannot
// carry an edit made after it; the version rows themselves are never changed or deleted.
import { checkEditToken } from "@/lib/editor/token";
import { loadVersion, saveState } from "@/lib/editor/store";
import { initialState, type EditorState } from "@/lib/editor/doc";
import { getPitch } from "@/lib/pitch/store";
import { parseCouldBeSpec } from "@/lib/couldbe";

export type RestoreResult = { ok: true; state: EditorState; n: number } | { ok: false; error: string };

export async function restoreVersion(slug: string, k: string, n: number): Promise<RestoreResult> {
  if (typeof slug !== "string" || !checkEditToken(slug, k)) return { ok: false, error: "This edit link is not valid." };
  if (!Number.isInteger(n) || n < 0) return { ok: false, error: "There is no such version." };
  let state: EditorState | null = null;
  if (n === 0) {
    // version 0 is the page as the designer first got it: the design stored for the pitch
    const p = await getPitch(slug).catch(() => null);
    const spec = p && !p.removed_at && p.couldbe_status === "ready" ? parseCouldBeSpec(p.couldbe) : null;
    if (spec?.page) state = initialState(spec);
  } else {
    state = await loadVersion(slug, n);
    if (state && (state as unknown as Record<string, unknown>)._cap) state = null;
  }
  if (!state) return { ok: false, error: "There is no such version." };
  const saved = await saveState(slug, state, `restore:${n}`);
  return { ok: true, state, n: saved };
}
