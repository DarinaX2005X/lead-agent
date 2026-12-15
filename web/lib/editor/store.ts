/**
 * lib/editor/store.ts
 * Persistent editor state: table editor_versions.
 *
 * Table (created lazily, once per process):
 *   editor_versions(
 *     slug text,
 *     n    int,
 *     state jsonb,          -- EditorState JSON
 *     note  text,           -- human label / redo-cap counter embedded here
 *     published boolean default false,
 *     created_at timestamptz default now(),
 *     primary key (slug, n)
 *   )
 *
 * API:
 *   loadState(slug)              → EditorState | null  (latest version)
 *   saveState(slug, state, note) → version number saved
 *   loadVersion(slug, n)         → EditorState | null
 *   listVersions(slug)           → VersionMeta[]
 *   markPublished(slug, n)       → void
 *   latestPublished(slug)        → { n: number; state: EditorState } | null
 *   redoCount(slug)              → number  (today's redo calls from note field)
 *   bumpRedoCount(slug)          → number  (increments and returns new total)
 */

import { db } from "@/lib/db";
import type { EditorState } from "./doc";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

let tableCreated = false;

async function ensureTable(): Promise<void> {
  if (tableCreated) return;
  const sql = db();
  await sql`
    CREATE TABLE IF NOT EXISTS editor_versions (
      slug        text        NOT NULL,
      n           int         NOT NULL,
      state       jsonb       NOT NULL,
      note        text        NOT NULL DEFAULT '',
      published   boolean     NOT NULL DEFAULT false,
      created_at  timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (slug, n)
    )
  `;
  tableCreated = true;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface VersionMeta {
  slug: string;
  n: number;
  note: string;
  published: boolean;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseState(raw: unknown): EditorState | null {
  if (!raw) return null;
  try {
    const o = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!o || typeof o !== "object") return null;
    // Minimal shape check
    if (typeof (o as Record<string, unknown>).page !== "object") return null;
    return o as EditorState;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * loadState: return the latest EditorState for a slug, or null if none saved.
 */
export async function loadState(slug: string): Promise<EditorState | null> {
  await ensureTable();
  const sql = db();
  // The redo-section counter rows hold no state: a refused Studio redo leaves one as the newest row,
  // and reading it would drop every edit back to the original design.
  const rows = (await sql`
    SELECT state FROM editor_versions
    WHERE slug = ${slug} AND note NOT LIKE 'redo-cap:%'
    ORDER BY n DESC
    LIMIT 1
  `) as Row[];
  if (rows.length === 0) return null;
  return parseState(rows[0].state);
}

/**
 * saveState: insert a new version row; returns the version number.
 * Version n is max(existing n for slug) + 1 (or 1 if none).
 */
export async function saveState(
  slug: string,
  state: EditorState,
  note = ""
): Promise<number> {
  await ensureTable();
  const sql = db();

  // Find max n
  const maxRows = (await sql`
    SELECT n FROM editor_versions
    WHERE slug = ${slug}
    ORDER BY n DESC
    LIMIT 1
  `) as Row[];
  const n = maxRows.length > 0 ? Number(maxRows[0].n) + 1 : 1;

  const stateJson = JSON.stringify(state);
  await sql`
    INSERT INTO editor_versions (slug, n, state, note, published)
    VALUES (${slug}, ${n}, ${stateJson}, ${note}, ${false})
  `;
  return n;
}

/**
 * loadVersion: load a specific version by n.
 */
export async function loadVersion(
  slug: string,
  n: number
): Promise<EditorState | null> {
  await ensureTable();
  const sql = db();
  const rows = (await sql`
    SELECT state FROM editor_versions
    WHERE slug = ${slug} AND n = ${n}
    LIMIT 1
  `) as Row[];
  if (rows.length === 0) return null;
  return parseState(rows[0].state);
}

/**
 * listVersions: return metadata for all versions, newest first.
 */
export async function listVersions(slug: string): Promise<VersionMeta[]> {
  await ensureTable();
  const sql = db();
  const rows = (await sql`
    SELECT slug, n, note, published, created_at
    FROM editor_versions
    WHERE slug = ${slug}
    ORDER BY n DESC
  `) as Row[];
  return rows.map((r) => ({
    slug: String(r.slug),
    n: Number(r.n),
    note: String(r.note ?? ""),
    published: Boolean(r.published),
    createdAt: String(r.created_at ?? ""),
  }));
}

/**
 * markPublished: set published = true for a specific version.
 */
export async function markPublished(slug: string, n: number): Promise<void> {
  await ensureTable();
  const sql = db();
  await sql`
    UPDATE editor_versions
    SET published = true
    WHERE slug = ${slug} AND n = ${n}
  `;
}

/**
 * latestPublished: return the most recently published version's state.
 */
export async function latestPublished(
  slug: string
): Promise<{ n: number; state: EditorState } | null> {
  await ensureTable();
  const sql = db();
  const rows = (await sql`
    SELECT n, state FROM editor_versions
    WHERE slug = ${slug} AND published = true
    ORDER BY n DESC
    LIMIT 1
  `) as Row[];
  if (rows.length === 0) return null;
  const state = parseState(rows[0].state);
  if (!state) return null;
  return { n: Number(rows[0].n), state };
}

// ---------------------------------------------------------------------------
// Redo cap (20 per day, stored in a note row keyed "redo-cap:<date>")
// ---------------------------------------------------------------------------

function todayKey(): string {
  return `redo-cap:${new Date().toISOString().slice(0, 10)}`;
}

/**
 * redoCount: how many redo calls have been made today for this slug.
 * Reads the note field of the special cap row; returns 0 if none.
 */
export async function redoCount(slug: string): Promise<number> {
  await ensureTable();
  const sql = db();
  const key = todayKey();
  const rows = (await sql`
    SELECT note FROM editor_versions
    WHERE slug = ${slug} AND note LIKE ${`${key}:%`}
    ORDER BY n DESC
    LIMIT 1
  `) as Row[];
  if (rows.length === 0) return 0;
  const note = String(rows[0].note);
  const m = note.match(/:(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}

/**
 * bumpRedoCount: increment redo count for today, persisting as a note-only row.
 * Returns the new total. Throws if cap reached (≥ 20).
 */
export async function bumpRedoCount(slug: string): Promise<number> {
  await ensureTable();
  const current = await redoCount(slug);
  if (current >= 20) throw new Error("redo-cap-exceeded");
  const next = current + 1;
  const key = todayKey();
  const sql = db();
  // Find max n to avoid PK collision
  const maxRows = (await sql`
    SELECT n FROM editor_versions
    WHERE slug = ${slug}
    ORDER BY n DESC
    LIMIT 1
  `) as Row[];
  const n = maxRows.length > 0 ? Number(maxRows[0].n) + 1 : 1;
  // Store a minimal state placeholder so jsonb constraint passes
  const capState = JSON.stringify({ _cap: true });
  await sql`
    INSERT INTO editor_versions (slug, n, state, note, published)
    VALUES (${slug}, ${n}, ${capState}, ${`${key}:${next}`}, ${false})
  `;
  return next;
}
