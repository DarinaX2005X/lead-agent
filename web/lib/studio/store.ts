// The studio's working record per pitch, in Neon (lib/studio/schema.sql). Every step is saved as it
// finishes, so the proof page shows real progress and a worker that dies is resumed where it stopped.
import "server-only";
import { db } from "@/lib/db";
import { KIT_SPECS } from "@/app/kit/specs";
import type { CouldBeSpec } from "@/lib/couldbe/spec";
import type { AuditNumbers, Finding } from "./audit";
import { studioView, type StudioStep, type StudioView } from "./progress";

export type Direction = Pick<CouldBeSpec, "palette" | "type" | "hero" | "lead" | "sections" | "voice"> & { by: "model" | "fallback" };

export type Draft = {
  n: number;
  spec: CouldBeSpec;
  by: "model" | "fallback" | "critic";
  changed: string[]; // what this draft changed from the one before (field names)
  numbers?: AuditNumbers; // measured in the Luxor Chrome
  findings?: Omit<Finding, "detail">[];
  score?: number;
  verdict?: "publish" | "revise";
  rendered?: boolean;
};

export type StudioState = {
  steps: StudioStep[];
  direction?: Direction;
  drafts: Draft[];
  final?: { n: number; source: "model" | "fallback"; rendered: boolean; checks: number; at: string };
  shotDraft?: number; // the draft whose rendered first screen is in `shot`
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

export type Look = { palette: string; type: string; hero: string };

// The looks already taken, so two businesses of one trade are not dressed alike: the kit's examples
// (what people have already seen on the landing and kit), the pages being designed right now, and the
// pages published lately. Newest first.
export async function takenLooks(exceptSlug: string, limit = 30): Promise<Look[]> {
  const [live, published] = await Promise.all([
    db()`
      select coalesce(d->'spec'->>'palette', state->'direction'->>'palette') as palette,
        coalesce(d->'spec'->>'type', state->'direction'->>'type') as type,
        coalesce(d->'spec'->>'hero', state->'direction'->>'hero') as hero
      from studio_runs left join lateral (select x as d from jsonb_array_elements(state->'drafts') x order by (x->>'n')::int desc limit 1) l on true
      where slug <> ${exceptSlug} and state->'final' is null and updated_at > now() - interval '5 minutes'
      order by updated_at desc limit 10`.catch(() => []),
    db()`
      select couldbe->>'palette' as palette, couldbe->>'type' as type, couldbe->>'hero' as hero
      from pitches where couldbe_status = 'ready' and couldbe is not null and slug <> ${exceptSlug}
      order by updated_at desc limit ${limit}`.catch(() => []),
  ]);
  const kit: Look[] = Object.values(KIT_SPECS).map((s) => ({ palette: s.palette, type: s.type, hero: s.hero }));
  return [...(live as Look[]), ...kit, ...(published as Look[])].filter((r) => r.palette && r.type && r.hero);
}

// Palettes the studio has itself measured failing contrast on a rendered page lately: not offered again.
export async function failingPalettes(): Promise<Set<string>> {
  const rows = (await db()`
    select distinct d->'spec'->>'palette' as palette
    from studio_runs, jsonb_array_elements(state->'drafts') d
    where coalesce((d->'numbers'->>'contrastFails')::int, 0) > 0 and updated_at > now() - interval '14 days'`.catch(() => [])) as { palette: string }[];
  return new Set(rows.map((r) => r.palette).filter(Boolean));
}

// What the proof page shows: the real steps while the studio works, and the line under the result.
export async function studioProgress(slug: string): Promise<{ view: StudioView; note: string | null } | null> {
  const run = await getRun(slug).catch(() => null);
  if (!run) return null;
  const f = run.state.final;
  return { view: studioView(run.state.steps, Boolean(f)), note: f ? studioNote(f) : null };
}

export function studioNote(f: NonNullable<StudioState["final"]>): string | null {
  if (!f.rendered) return null;
  const times = f.checks === 1 ? "once" : f.checks === 2 ? "twice" : `${f.checks} times`;
  return `Drafted from your own details, then rendered in Chrome at phone size on a real computer and checked ${times} for contrast, layout and button sizes before it was shown here.`;
}
