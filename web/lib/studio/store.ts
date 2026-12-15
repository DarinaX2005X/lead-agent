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
  brand?: import("./brand").Brand; // their brand as measured: lightness and colours
  siteBlocked?: boolean; // the address on file opened a not-found or firewall page: no text of it is used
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

// Each draft's rendered first screen at each width, kept per draft (the published one may be earlier).
export async function saveDraftShots(slug: string, draft: number, shots: Record<number, Buffer>): Promise<void> {
  for (const [w, bytes] of Object.entries(shots)) {
    await db()`insert into studio_shots (slug, draft, width, bytes) values (${slug}, ${draft}, ${Number(w)}, ${bytes})
      on conflict (slug, draft, width) do update set bytes = excluded.bytes`;
  }
}

const bytesOf = (b: Buffer | Uint8Array | string | undefined | null): Buffer | null =>
  !b ? null : typeof b === "string" ? Buffer.from(b.replace(/^\\x/, ""), "hex") : Buffer.from(b);

// Which stored draft picture a route shows: the published draft's when there is one, else the latest
// rendered draft's; at the asked width, falling back to the phone's. Pure.
export function shotFor(rows: { draft: number; width: number }[], final: number | null, width: number): { draft: number; width: number } | null {
  const drafts = final != null ? [final] : [...new Set(rows.map((r) => r.draft))].sort((a, b) => b - a).slice(0, 1);
  for (const d of drafts) {
    const hit = rows.find((r) => r.draft === d && r.width === width) ?? rows.find((r) => r.draft === d && r.width === 390);
    if (hit) return hit;
  }
  return null;
}

async function shotOf(slug: string, published: boolean, width: number): Promise<Buffer | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return null;
  const meta = (await db()`
    select s.state->'final'->>'n' as final, p.couldbe_status from studio_runs s join pitches p on p.slug = s.slug
    where s.slug = ${slug} and p.removed_at is null`) as { final: string | null; couldbe_status: string }[];
  if (!meta.length) return null;
  const final = meta[0].final != null ? Number(meta[0].final) : null;
  if (published && (final == null || meta[0].couldbe_status !== "ready")) return null;
  const rows = (await db()`select draft, width from studio_shots where slug = ${slug}`) as { draft: number; width: number }[];
  const pick = shotFor(rows, published ? final : null, width);
  if (pick) {
    const r = (await db()`select bytes from studio_shots where slug = ${slug} and draft = ${pick.draft} and width = ${pick.width}`) as { bytes: Buffer | Uint8Array | string }[];
    return bytesOf(r[0]?.bytes);
  }
  // a run from before per-draft pictures: the one picture it kept, if it is the published draft's
  const old = (await db()`
    select shot from studio_runs where slug = ${slug} and shot is not null
      and (${!published} or state->'final'->>'n' = state->>'shotDraft')`) as { shot: Buffer | Uint8Array | string }[];
  return bytesOf(old[0]?.shot);
}

// The published draft's first screen (shown once the page is published and still up), at a width.
export const getStudioShot = (slug: string, width = 390) => shotOf(slug, true, width);
// The latest rendered draft's first screen while the studio works (and after), at a width.
export const getDraftShot = (slug: string, width = 390) => shotOf(slug, false, width);

// The looks of the pages made lately and of those being made right now, newest first.
export async function recentLooks(exceptSlug: string, limit = 8): Promise<Look[]> {
  const rows = (await db()`
    select state->'look' as look from studio_runs
    where slug <> ${exceptSlug} and state ? 'look'
    order by updated_at desc limit ${limit}`.catch(() => [])) as { look: Look | null }[];
  return rows.map((r) => r.look).filter((l): l is Look => Boolean(l && l.field && l.display));
}

// What the studio has decided so far, in our own words, for the waiting view and the agent's progress
// messages: what it read on the site, the job it decided the site has, the chosen direction with its
// colours and type, and the latest rendered draft.
export type StudioDetails = {
  read: string | null;
  purpose: string | null;
  concept: { idea: string; colours: string[]; display: string | null; body: string | null } | null;
  draft: number | null; // the latest rendered draft
};

export type StudioProgress = { view: StudioView; note: string | null; draftUrl: string | null; details: StudioDetails };

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
export function studioDetails(st: StudioState): StudioDetails {
  const plan = (st.brief ?? {}) as { understand?: Record<string, unknown>; concept?: Record<string, unknown> };
  const read = [...st.steps].reverse().find((x) => x.stage === "read" && x.state === "done" && /^Read /.test(x.label))?.label ?? null;
  const u = plan.understand ?? {};
  const purpose = str(((u.primary ?? {}) as Record<string, unknown>).what, 200) || str(u.purpose, 200) || null;
  const cc = plan.concept && Object.keys(plan.concept).length ? plan.concept : null;
  const g = ((cc?.gamut ?? {}) as Record<string, unknown>);
  const t = ((cc?.type ?? {}) as Record<string, unknown>);
  const colours = ["field", "surface", "ink", "accent"].map((k) => g[k]).filter((v): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v));
  const rendered = st.drafts.filter((d) => d.rendered).map((d) => d.n);
  return {
    read,
    purpose,
    concept: cc ? { idea: str(cc.idea, 220), colours, display: str(t.display, 80).split(/\s[—–-]\s|,/)[0].trim() || null, body: str(t.body, 80).split(/\s[—–-]\s|,/)[0].trim() || null } : null,
    draft: rendered.length ? Math.max(...rendered) : null,
  };
}

// What the proof page and the agent show: the real steps while the studio works, what it decided, the
// first rendered draft as soon as it exists, and the line under the result.
export async function studioProgress(slug: string): Promise<StudioProgress | null> {
  const run = await getRun(slug).catch(() => null);
  if (!run) return null;
  const f = run.state.final;
  const d = f ? run.state.drafts.find((x) => x.n === f.n) : null;
  const wide = Boolean((d?.numbers as { heights?: Record<string, number> } | undefined)?.heights?.["1440"]);
  const details = studioDetails(run.state);
  const shot = run.state.shotDraft;
  return {
    view: studioView(run.state.steps, Boolean(f)),
    note: f ? studioNote(f, wide) : null,
    draftUrl: shot ? `/p/${slug}/could-be/draft.jpg?n=${shot}` : null,
    details,
  };
}


export function studioNote(f: NonNullable<StudioState["final"]>, wide = false): string | null {
  if (!f.rendered) return null;
  const times = f.checks === 1 ? "once" : f.checks === 2 ? "twice" : `${f.checks} times`;
  if (wide) return `Designed and built for you from your own details, then rendered in Chrome on a real computer at phone, tablet and desktop sizes and checked ${times} for contrast, layout and button sizes before it was shown here.`;
  return `Designed and built for you from your own details, then rendered in Chrome at phone size on a real computer and checked ${times} for contrast, layout and button sizes before it was shown here.`;
}

// A page a designer has published from the editor holds their words and choices: the studio's checks
// and repairs leave it alone. A missing table means no one has edited yet; any other error is treated
// as edited, so a database hiccup never lets a repair overwrite a designer's page.
export async function designerPublished(slug: string): Promise<boolean> {
  try {
    const rows = (await db()`select 1 from editor_versions where slug = ${slug} and published = true limit 1`) as unknown[];
    return rows.length > 0;
  } catch (e) {
    return !/does not exist/i.test((e as Error).message);
  }
}
