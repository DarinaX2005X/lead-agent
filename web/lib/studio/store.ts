// The studio's working record per pitch, in Neon (table studio_runs in lib/db/schema.sql). Every step is saved as it
// finishes, so the proof page shows real progress and a worker that dies is resumed where it stopped.
import "server-only";
import { db } from "@/lib/db";
import type { CouldBeSpec } from "@/lib/couldbe/spec";
import type { AuditNumbers, Finding } from "./audit";
import { studioView, type StudioStep, type StudioView } from "./progress";

// What one page looked like, kept so the next pages do not resemble it (our own words only).
export type Look = { kind: string | null; field: string; accent: string; display: string; object: string };

export type Draft = {
  n: number;
  spec: CouldBeSpec;
  by: "model" | "fallback" | "critic";
  model?: string; // the model that wrote this draft's page
  changed: string[]; // what this draft changed from the one before (field names)
  numbers?: AuditNumbers; // measured in the Luxor Chrome
  findings?: Omit<Finding, "detail">[];
  score?: number;
  verdict?: "publish" | "revise";
  critique?: { verdict: "publish" | "revise"; problems: Record<string, unknown>[] }; // the critic's list, kept so a continued run can revise
  problems?: string[];
  rendered?: boolean;
};

export type StudioState = {
  steps: StudioStep[];
  brief?: Record<string, unknown>; // the art director's brief, Google values replaced by their slots
  look?: Look;
  drafts: Draft[];
  final?: { n: number; source: "model" | "fallback"; rendered: boolean; checks: number; at: string };
  shotDraft?: number; // the draft whose rendered first screen is in `shot`
  calls?: number; // requests the run has taken so far
};

export type StudioRun = { state: StudioState; startedAt: number; updatedAt: number };

const empty = (): StudioState => ({ steps: [], drafts: [] });

function toRun(r: { state: unknown; started_at: string; updated_at: string } | undefined): StudioRun | null {
  if (!r) return null;
  const s = (r.state && typeof r.state === "object" ? r.state : {}) as Partial<StudioState>;
  return {
    state: { ...empty(), ...s, steps: Array.isArray(s.steps) ? s.steps : [], drafts: Array.isArray(s.drafts) ? s.drafts : [] },
    startedAt: new Date(r.started_at).getTime(),
    updatedAt: new Date(r.updated_at).getTime(),
  };
}

export async function openRun(slug: string): Promise<StudioRun> {
  await db()`insert into studio_runs (slug) values (${slug}) on conflict (slug) do nothing`;
  return (await getRun(slug)) ?? { state: empty(), startedAt: Date.now(), updatedAt: Date.now() };
}

export async function getRun(slug: string): Promise<StudioRun | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return null;
  const rows = (await db()`select state, started_at, updated_at from studio_runs where slug = ${slug}`) as { state: unknown; started_at: string; updated_at: string }[];
  return toRun(rows[0]);
}

export async function saveState(slug: string, state: StudioState): Promise<void> {
  await db()`update studio_runs set state = ${JSON.stringify(state)}::jsonb, updated_at = now() where slug = ${slug}`;
}

export async function saveShot(slug: string, jpeg: Buffer): Promise<void> {
  await db()`update studio_runs set shot = ${jpeg}, updated_at = now() where slug = ${slug}`;
}

// The last rendered first screen, only once the page is published and still up.
export async function getStudioShot(slug: string): Promise<Buffer | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return null;
  const rows = (await db()`
    select s.shot from studio_runs s join pitches p on p.slug = s.slug
    where s.slug = ${slug} and p.removed_at is null and p.couldbe_status = 'ready' and s.shot is not null
      and s.state->'final'->>'n' = s.state->>'shotDraft'`) as { shot: Buffer | Uint8Array | string }[];
  const b = rows[0]?.shot;
  if (!b) return null;
  return typeof b === "string" ? Buffer.from(b.replace(/^\\x/, ""), "hex") : Buffer.from(b);
}

// The looks of the pages made lately and of those being made right now, newest first.
export async function recentLooks(exceptSlug: string, limit = 8): Promise<Look[]> {
  const rows = (await db()`
    select state->'look' as look from studio_runs
    where slug <> ${exceptSlug} and state ? 'look'
    order by updated_at desc limit ${limit}`.catch(() => [])) as { look: Look | null }[];
  return rows.map((r) => r.look).filter((l): l is Look => Boolean(l && l.field && l.display));
}

// What the proof page shows: the real steps while the studio works, and the line under the result.
export async function studioProgress(slug: string): Promise<{ view: StudioView; note: string | null } | null> {
  const run = await getRun(slug).catch(() => null);
  if (!run) return null;
  const f = run.state.final;
  const d = f ? run.state.drafts.find((x) => x.n === f.n) : null;
  const wide = Boolean((d?.numbers as { heights?: Record<string, number> } | undefined)?.heights?.["1440"]);
  return { view: studioView(run.state.steps, Boolean(f)), note: f ? studioNote(f, wide) : null };
}

export function studioNote(f: NonNullable<StudioState["final"]>, wide = false): string | null {
  if (!f.rendered) return null;
  const times = f.checks === 1 ? "once" : f.checks === 2 ? "twice" : `${f.checks} times`;
  if (wide) return `Designed and built for you from your own details, then rendered in Chrome on a real computer at phone, tablet and desktop sizes and checked ${times} for contrast, layout and button sizes before it was shown here.`;
  return `Designed and built for you from your own details, then rendered in Chrome at phone size on a real computer and checked ${times} for contrast, layout and button sizes before it was shown here.`;
}
