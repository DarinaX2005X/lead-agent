/**
 * lib/editor/store.ts
 * Persistent editor state: table editor_versions.
 *
 * Table (created lazily, once per process):
 *   editor_versions(
 *     slug text,
 *     n    int,
 *     state jsonb,          -- EditorState JSON
 *     note  text,           -- built on the server from the edit (never from the browser)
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
 *   redoCount(slug)              → number  (today's redo calls, table editor_redo_counts)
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
    WHERE slug = ${slug} AND NOT (state ? '_cap')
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
// ---------------------------------------------------------------------------
// Redo cap: 20 Studio redos per pitch per day, counted in its own table with one atomic upsert
// (changed on import after review: the count used to live in note-only rows of editor_versions, which a
// crafted note could forge and which the version history had to skip).
// ---------------------------------------------------------------------------

export const REDO_CAP = 20;
let capTableCreated = false;

async function ensureCapTable(): Promise<void> {
  if (capTableCreated) return;
  await db()`
    CREATE TABLE IF NOT EXISTS editor_redo_counts (
      slug  text NOT NULL,
      day   date NOT NULL DEFAULT current_date,
      count int  NOT NULL DEFAULT 0,
      PRIMARY KEY (slug, day)
    )
  `;
  capTableCreated = true;
}

/** Today's Studio redos for this pitch. */
export async function redoCount(slug: string): Promise<number> {
  await ensureCapTable();
  const rows = (await db()`select count from editor_redo_counts where slug = ${slug} and day = current_date`) as Row[];
  return rows.length ? Number(rows[0].count) : 0;
}

/** Takes one redo from today's allowance atomically; throws "redo-cap-exceeded" when none is left. */
export async function bumpRedoCount(slug: string): Promise<number> {
  await ensureCapTable();
  const rows = (await db()`
    insert into editor_redo_counts (slug, day, count) values (${slug}, current_date, 1)
    on conflict (slug, day) do update set count = editor_redo_counts.count + 1
    where editor_redo_counts.count < ${REDO_CAP}
    returning count
  `) as Row[];
  if (!rows.length) throw new Error("redo-cap-exceeded");
  return Number(rows[0].count);
}
