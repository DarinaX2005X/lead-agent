// The could-be studio: a small agent loop that makes one business's redesigned page after the chat
// reply. Art direction (asi1) -> copy from their own site (asi1, grounded) -> the draft rendered in
// the real Chrome inside the Luxor sandbox -> measured audit -> critic (asi1) reads the numbers and
// the rendered words -> revision -> rendered and measured again; up to three drafts, then the best
// measured draft is published. Bounded by a deadline; every step is saved as it happens, so the proof
// page shows honest progress and a dead worker is resumed. Never throws: the safe spec is the floor.
import "server-only";
import { chatJson } from "@/lib/llm";
import { fallbackCouldBeSpec, fitToData, groundSpec } from "@/lib/couldbe/validate";
import { HEROES, LEADS, PALETTES, PALETTE_IDS, SECTIONS, TYPES, TYPE_IDS, VOICES, type CouldBeSpec, type CouldBeSpecInput, type PaletteId, type Trade, type TypeId } from "@/lib/couldbe/spec";
import { blocking, findingsOf, numbersOf, scoreOf, type Finding } from "./audit";
import { businessBlock, copySystem, criticSystem, directorSystem, recentBlock, specBlock, takenFor } from "./prompts";
import { renderDraft } from "./render";
import { draftPath } from "./token";
import { failingPalettes, openRun, saveShot, saveState, takenLooks, type Direction, type Draft, type Look, type StudioRun } from "./store";
import type { StudioStage, StudioStep } from "./progress";

export const STUDIO_BUDGET_MS = 86_000; // inside the 100 s design lease (claimDesign)
const MAX_DRAFTS = 3;
const RUN_MAX_AGE_MS = 4 * 60_000; // a run older than this is finished with what it has
// Measured from Vercel iad1 and Astana (Dec 14): asi1-mini 1.1-1.3 s, asi1 6 s (direction) to 15 s
// (copy) with its reasoning, asi1-ultra 16-22 s. asi1 does the judgement; asi1-mini is the quick retry.
const MODEL = { think: "asi1", quick: "asi1-mini" };

type Ctx = {
  slug: string;
  input: CouldBeSpecInput;
  listing: string;
  base: string;
  host: string | null;
  deadline: number;
  run: StudioRun;
  angle: string | null;
  lastFindings: Finding[]; // with details, in memory for the critic
  lastText: { fold: string; page: string } | null;
  shots: Map<number, Buffer>; // rendered first screens of this worker's drafts
  taken: Look[]; // the kit's examples, pages being made now, recent pages
  failing: Set<string>; // palettes the studio measured failing contrast lately
};

const left = (c: Ctx) => c.deadline - Date.now();

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// A palette for this business: allowed for the trade, not measured failing, not one of `avoid`,
// preferably not taken by another page of the trade and of the same lightness when asked.
function pickPalette(c: Ctx, avoid: Set<string>, dark?: boolean): PaletteId | undefined {
  const trade = c.input.trade;
  let all = forTrade(PALETTE_IDS, PALETTES, trade).filter((p) => !avoid.has(p));
  if (all.some((p) => !c.failing.has(p))) all = all.filter((p) => !c.failing.has(p));
  const takenP = new Set(takenFor(c.taken, trade).map((t) => t.palette));
  const fresh = all.filter((p) => !takenP.has(p));
  const base = fresh.length ? fresh : all;
  const same = dark === undefined ? [] : base.filter((p) => PALETTES[p].dark === dark);
  const pool = same.length ? same : base;
  return pool.length ? pool[hash(c.input.name) % pool.length] : undefined;
}

// No page leaves the studio in a look another page of its trade already wears (or the kit shows),
// and never in a palette the studio measured failing.
function distinctLook<S extends { palette: PaletteId; type: TypeId }>(c: Ctx, s: S): S {
  if (c.failing.has(s.palette)) s.palette = pickPalette(c, new Set([s.palette]), PALETTES[s.palette].dark) ?? s.palette;
  const taken = takenFor(c.taken, c.input.trade);
  if (taken.some((t) => t.palette === s.palette && t.type === s.type)) {
    const other = pickPalette(c, new Set([s.palette]), PALETTES[s.palette].dark);
    if (other && !taken.some((t) => t.palette === other && t.type === s.type)) s.palette = other;
    else {
      const types = forTrade(TYPE_IDS, TYPES, c.input.trade).filter((t) => !taken.some((x) => x.palette === s.palette && x.type === t));
      if (types.length) s.type = types[hash(c.input.name + "t") % types.length];
    }
  }
  return s;
}
const firstPart = (label: string) => label.split(",")[0].trim();

function oneOf<T extends string>(v: unknown, list: readonly T[]): T | null {
  return typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null;
}
const forTrade = <K extends string>(ids: readonly K[], table: Record<K, { trades: readonly Trade[] }>, trade: Trade) => ids.filter((k) => table[k].trades.includes(trade));

async function save(c: Ctx): Promise<void> {
  await saveState(c.slug, c.run.state).catch((e) => console.error("studio save failed", c.slug, (e as Error).message));
}

// One logged step: shown on the proof page while it runs ("now"), then its outcome.
async function step<T>(c: Ctx, stage: StudioStage, round: number, label: string, work: (s: StudioStep) => Promise<{ value: T; done: string } | null>, failed: string): Promise<T | null> {
  const s: StudioStep = { stage, round, label, state: "now", at: new Date().toISOString() };
  c.run.state.steps.push(s);
  await save(c);
  const t = Date.now();
  let out: { value: T; done: string } | null = null;
  try {
    out = await work(s);
  } catch (e) {
    console.error("studio step failed", c.slug, stage, (e as Error).message);
  }
  s.ms = Date.now() - t;
  s.state = out ? "done" : "failed";
  s.label = out ? out.done : failed;
  await save(c);
  return out ? out.value : null;
}

async function ask<T>(c: Ctx, s: StudioStep, system: string, user: string, capMs: number, reserveMs: number, quickRetry: boolean): Promise<T | null> {
  const think = Math.min(capMs, left(c) - reserveMs);
  // asi1-mini answers in about a second: it runs alongside as the backup, so a slow asi1 (its latency
  // swings from 6 to 25 s under load) never leaves a step without an answer or the loop over budget
  const quick = quickRetry
    ? chatJson<T>({ system, user, maxTokens: 1200, timeoutMs: Math.max(3000, Math.min(12_000, left(c) - reserveMs)), model: MODEL.quick }).catch((e) => {
        console.log("studio", c.slug, s.stage, MODEL.quick, (e as Error).message);
        return null;
      })
    : Promise.resolve(null);
  if (think >= 4000) {
    try {
      const out = await chatJson<T>({ system, user, maxTokens: 7000, timeoutMs: think, model: MODEL.think });
      s.model = MODEL.think;
      return out;
    } catch (e) {
      console.log("studio", c.slug, s.stage, MODEL.think, (e as Error).message);
    }
  }
  const q = await quick;
  if (q) s.model = MODEL.quick;
  return q;
}

// ---------- 1. art direction ----------
async function direct(c: Ctx): Promise<Direction> {
  const trade = c.input.trade;
  const fb = fallbackCouldBeSpec(c.input);
  const fallback: Direction = distinctLook(c, { palette: fb.palette, type: fb.type, hero: fb.hero, lead: fb.lead, sections: fb.sections, voice: fb.voice, by: "fallback" });
  const d = await step<Direction>(
    c,
    "direct",
    0,
    "Choosing colours and lettering",
    async (s) => {
      const raw = await ask<Record<string, unknown>>(c, s, directorSystem(trade, c.failing), `${businessBlock(c.input, c.listing)}\n\n${recentBlock(c.taken, trade)}`, 22_000, 58_000, true);
      if (!raw) return null;
      const palette = oneOf(raw.palette, forTrade(PALETTE_IDS, PALETTES, trade));
      const type = oneOf(raw.type, forTrade(TYPE_IDS, TYPES, trade));
      const hero = oneOf(raw.hero, HEROES);
      const lead = oneOf(raw.lead, LEADS);
      const voice = oneOf(raw.voice, VOICES);
      const sections = Array.isArray(raw.sections) ? [...new Set(raw.sections.map((x) => oneOf(x, SECTIONS)).filter((x): x is (typeof SECTIONS)[number] => Boolean(x)))] : [];
      if ([palette, type, hero, lead].filter((x) => !x).length >= 2) return null;
      c.angle = typeof raw.angle === "string" ? raw.angle.slice(0, 300) : null;
      const value: Direction = distinctLook(c, {
        palette: palette ?? fallback.palette,
        type: type ?? fallback.type,
        hero: hero ?? fallback.hero,
        lead: lead ?? fallback.lead,
        sections: sections.length ? sections : fallback.sections,
        voice: voice ?? fallback.voice,
        by: "model",
      });
      return { value, done: `Chose ${firstPart(PALETTES[value.palette].label)} with ${firstPart(TYPES[value.type].label)}` };
    },
    "Kept a safe look: the art direction did not answer in time",
  );
  return d ?? fallback;
}

// Without their own site text there is nothing of theirs to quote: only the headline (trade and city)
// stays; every other line would come from reviews or from nowhere.
function ownWordsOnly(c: Ctx, s: CouldBeSpec): CouldBeSpec {
  // the name is already the sign above the headline: "Cherry the Salon: Beauty salon in Phoenix" -> "Beauty salon in Phoenix"
  const name = c.input.name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2);
  const h = s.copy.headline;
  const colon = h.indexOf(":");
  if (colon > 0 && name.some((w) => h.slice(0, colon).toLowerCase().includes(w))) {
    const rest = h.slice(colon + 1).trim();
    if (rest.split(/\s+/).length >= 2) s.copy.headline = rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  // a line cut at its length cap must not end on a dangling word ("in Tucson and Southern")
  const cut = c.input.tagline && c.input.tagline.length > 64 && c.input.tagline.includes(s.copy.headline.replace(/^.*?:\s*/, "").slice(0, 20));
  if (cut) s.copy.headline = s.copy.headline.replace(/\s+(and|or|&)\s+\S+$/i, "").replace(/\s+(and|or|in|of|for|with|to|the|&)$/i, "");
  if (c.input.siteText) return s;
  s.copy = { ...s.copy, sub: null, cta: null, servicesTitle: null, reviewsTitle: null, serviceNotes: [] };
  s.siteFacts = { since: null, licence: null, promise: null };
  return fitToData(s, c.input);
}

// ---------- 2. copy, grounded in their own site ----------
function withDirection(spec: CouldBeSpec, d: Direction): CouldBeSpec {
  return { ...spec, palette: d.palette, type: d.type, hero: d.hero, lead: d.lead, sections: [...d.sections], voice: d.voice };
}

async function write(c: Ctx, d: Direction): Promise<Draft> {
  const source = c.host ? c.host : "their Google listing";
  const fb = withDirection(fallbackCouldBeSpec(c.input), d);
  const draft = await step<Draft>(
    c,
    "copy",
    1,
    c.input.siteText ? `Writing the page from ${source}` : "Writing the page from their Google listing",
    async (s) => {
      const user = `${businessBlock(c.input, c.listing)}\n\nArt direction: ${JSON.stringify({ palette: d.palette, type: d.type, hero: d.hero, lead: d.lead, sections: d.sections, voice: d.voice })}\nAngle: ${c.angle ?? "none given"}`;
      const raw = await ask<Record<string, unknown>>(c, s, copySystem(), user, 28_000, 34_000, true);
      if (!raw) return null;
      const g = groundSpec(
        {
          ...d,
          copy: { headline: raw.headline, sub: raw.sub, cta: raw.cta, servicesTitle: raw.servicesTitle, reviewsTitle: raw.reviewsTitle, serviceNotes: raw.serviceNotes },
          siteFacts: { since: raw.since, licence: raw.licence, promise: raw.promise },
        },
        c.input,
      );
      if (g.issues.length) console.log("studio copy issues", c.slug, g.issues.slice(0, 8).join("; "));
      if (!g.spec) return null;
      ownWordsOnly(c, g.spec);
      const notes = g.spec.copy.serviceNotes.length;
      const facts = Object.values(g.spec.siteFacts).filter(Boolean).length;
      const extra = [notes ? `${notes} service note${notes > 1 ? "s" : ""}` : null, facts ? `${facts} fact${facts > 1 ? "s" : ""} they state` : null].filter(Boolean).join(" and ");
      return { value: { n: 1, spec: g.spec, by: "model", changed: [] }, done: `Wrote the headline${extra ? ` and ${extra}` : ""} from ${source}` };
    },
    "Used their own tagline: the copywriter did not answer in time",
  );
  return draft ?? { n: 1, spec: ownWordsOnly(c, fitToData(fb, c.input)), by: d.by === "model" ? "model" : "fallback", changed: [] };
}

// ---------- 3. render in the Luxor Chrome + measured audit ----------
async function renderAndAudit(c: Ctx, draft: Draft): Promise<boolean> {
  const ok = await step<true>(
    c,
    "render",
    draft.n,
    `Rendering draft ${draft.n} in Chrome on a phone`,
    async () => {
      const r = await renderDraft(c.base + draftPath(c.slug, String(draft.n)), Math.min(25_000, left(c) - 2500));
      if (!r.ok) {
        console.log("studio render failed", c.slug, draft.n, r.error, "detail" in r ? r.detail : "");
        return null;
      }
      const findings = findingsOf(r);
      draft.numbers = numbersOf(r);
      draft.findings = findings.map(({ detail: _d, ...f }) => (void _d, f));
      draft.score = scoreOf(findings);
      draft.rendered = true;
      c.lastFindings = findings;
      c.lastText = { fold: r.fold.text, page: r.pageText };
      const jpeg = Buffer.from(r.screenshot.base64, "base64");
      c.shots.set(draft.n, jpeg);
      await saveShot(c.slug, jpeg)
        .then(() => (c.run.state.shotDraft = draft.n))
        .catch(() => {});
      return { value: true, done: `Rendered draft ${draft.n} in Chrome at 390 px in ${Math.round(r.elapsedMs / 100) / 10} s` };
    },
    `Could not open draft ${draft.n} on the phone this time`,
  );
  return Boolean(ok);
}

// ---------- 4. critic + revision ----------
const CHANGE_WORDS: Record<string, string> = {
  palette: "new colours",
  type: "new lettering",
  hero: "a new first screen",
  lead: "a different proof up top",
  sections: "a new order below",
  voice: "a new voice",
  "copy.headline": "a new headline",
  "copy.sub": "a new line under it",
  "copy.cta": "a new button label",
  "copy.servicesTitle": "new section titles",
  "copy.reviewsTitle": "new section titles",
  "copy.serviceNotes": "new service notes",
  siteFacts: "facts from their site",
};
function describe(changed: string[]): string {
  const words = [...new Set(changed.map((k) => CHANGE_WORDS[k] ?? CHANGE_WORDS[k.split(".")[0]]).filter(Boolean))];
  if (!words.length) return "small fixes";
  return words.length === 1 ? words[0] : `${words.slice(0, -1).slice(0, 2).join(", ")} and ${words[words.length - 1]}`;
}

function diff(a: CouldBeSpec, b: CouldBeSpec): string[] {
  const out: string[] = [];
  for (const k of ["palette", "type", "hero", "lead", "voice"] as const) if (a[k] !== b[k]) out.push(k);
  if (a.sections.join() !== b.sections.join()) out.push("sections");
  for (const k of ["headline", "sub", "cta", "servicesTitle", "reviewsTitle"] as const) if (a.copy[k] !== b.copy[k]) out.push(`copy.${k}`);
  if (JSON.stringify(a.copy.serviceNotes) !== JSON.stringify(b.copy.serviceNotes)) out.push("copy.serviceNotes");
  if (JSON.stringify(a.siteFacts) !== JSON.stringify(b.siteFacts)) out.push("siteFacts");
  return out;
}

// The critic's change merged onto the draft. "" removes a line; a missing field keeps it.
function merge(spec: CouldBeSpec, change: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = structuredClone(spec);
  for (const k of ["palette", "type", "hero", "lead", "voice"]) if (typeof change[k] === "string" && change[k]) out[k] = change[k];
  if (Array.isArray(change.sections) && change.sections.length) out.sections = change.sections;
  const sub = (key: "copy" | "siteFacts") => {
    const ch = change[key];
    if (!ch || typeof ch !== "object") return;
    const target = out[key] as Record<string, unknown>;
    for (const [k, v] of Object.entries(ch as Record<string, unknown>)) {
      if (!(k in target)) continue;
      if (v === "") target[k] = k === "headline" ? target[k] : null;
      else if (k === "serviceNotes" ? Array.isArray(v) && v.length > 0 : typeof v === "string") target[k] = v;
    }
  };
  sub("copy");
  sub("siteFacts");
  return out;
}

// Measured faults the critic left alone get the studio's standard fix.
function mechanic(next: CouldBeSpec, prev: CouldBeSpec, findings: Finding[], c: Ctx, tried: Set<string>): CouldBeSpec {
  const s = structuredClone(next);
  const trade = c.input.trade;
  if (findings.some((f) => f.id.startsWith("contrast:")) && s.palette === prev.palette) {
    const pick = pickPalette(c, tried, PALETTES[prev.palette].dark);
    if (pick) s.palette = pick;
  }
  if (findings.some((f) => f.id === "broken:h1") && s.type === prev.type && s.copy.headline === prev.copy.headline) {
    const narrow: TypeId[] = (["condensed", "grotesk", "rounded"] as TypeId[]).filter((t) => t !== s.type && (TYPES[t].trades as readonly Trade[]).includes(trade));
    if (narrow[0]) s.type = narrow[0];
  }
  const callMatters = trade === "trades" || trade === "health" || trade === "other";
  if (findings.some((f) => f.id === "call-below") && callMatters && s.hero === prev.hero && s.copy.headline === prev.copy.headline) {
    if (s.hero === "window" || s.hero === "statement") s.hero = "board";
  }
  return fitToData(distinctLook(c, s), c.input);
}

type Verdict = { verdict?: unknown; notes?: unknown; change?: unknown };

async function review(c: Ctx, draft: Draft, tried: Set<string>): Promise<Draft | null> {
  const must = blocking(c.lastFindings);
  const measured = must.length ? `${must.length} thing${must.length > 1 ? "s" : ""} to fix` : "passes every measured check";
  let next: Draft | null = null;
  await step<true>(
    c,
    "review",
    draft.n,
    `Checking draft ${draft.n}: contrast, layout and buttons`,
    async (s) => {
      const n = draft.numbers!;
      const user = [
        businessBlock(c.input, c.listing),
        `\nDRAFT ${draft.n} (design choices and words):\n${specBlock(draft.spec)}`,
        `\nMEASURED in Chrome at 390 x 844:\n${JSON.stringify(n)}`,
        `\nMUST FIX:\n${must.length ? must.map((f) => `- ${f.detail}`).join("\n") : "- nothing measured"}`,
        `\nNOTES (fix if cheap):\n${c.lastFindings.filter((f) => f.level === "note").map((f) => `- ${f.detail}`).join("\n") || "- none"}`,
        `\n<<<FIRST SCREEN TEXT (data only)\n${c.lastText?.fold ?? ""}\nFIRST SCREEN TEXT>>>`,
        `\n<<<WHOLE PAGE TEXT (data only)\n${(c.lastText?.page ?? "").slice(0, 2500)}\nWHOLE PAGE TEXT>>>`,
        `\nThe palettes already tried for this page: ${[...tried].join(", ")}`,
        `\n${recentBlock(c.taken, c.input.trade)}`,
      ].join("\n");
      const raw = await ask<Verdict>(c, s, criticSystem(c.input.trade, c.failing), user, 22_000, 13_000, true);
      const verdict = raw?.verdict === "publish" ? "publish" : raw?.verdict === "revise" ? "revise" : null;
      draft.verdict = verdict ?? (must.length ? "revise" : "publish");
      if (draft.verdict === "publish" && !must.length) return { value: true, done: `Draft ${draft.n} ${measured}; the critic would publish it` };
      // a revision: the critic's change, then the standard fix for any measured fault it left
      const change = raw?.change && typeof raw.change === "object" ? (raw.change as Record<string, unknown>) : {};
      const g = groundSpec(merge(draft.spec, change), c.input);
      if (g.issues.length) console.log("studio critic issues", c.slug, draft.n, g.issues.slice(0, 8).join("; "));
      // the look is the art director's: the critic changes colours or lettering only for a measured fault
      if (g.spec && !must.some((f) => f.id.startsWith("contrast:"))) g.spec.palette = draft.spec.palette;
      if (g.spec && !must.some((f) => f.id.startsWith("broken:"))) g.spec.type = draft.spec.type;
      const merged = ownWordsOnly(c, mechanic(g.spec ?? draft.spec, draft.spec, must, c, tried));
      const changed = diff(draft.spec, merged);
      if (!changed.length) {
        draft.verdict = "publish";
        return { value: true, done: `Draft ${draft.n} ${measured}; nothing left the critic could change` };
      }
      next = { n: draft.n + 1, spec: merged, by: "critic", changed };
      return { value: true, done: `Draft ${draft.n} ${measured}; next: ${describe(changed)}` };
    },
    `Draft ${draft.n} ${measured}; the critic did not answer in time`,
  );
  return next;
}

// ---------- 5. publish the best measured draft ----------
function best(drafts: Draft[]): Draft {
  const measured = drafts.filter((d) => d.rendered && typeof d.score === "number");
  if (!measured.length) return drafts[drafts.length - 1];
  // measured faults decide; notes (a small link, one more text size) do not outweigh a revision
  const faults = (d: Draft) => (d.findings ?? []).filter((f) => f.level !== "note").reduce((s, f) => s + f.weight, 0);
  return measured.reduce((a, b) => (faults(b) <= faults(a) ? b : a));
}

async function publish(c: Ctx): Promise<{ spec: CouldBeSpec; source: "model" | "fallback" }> {
  const st = c.run.state;
  if (!st.drafts.length) st.drafts.push({ n: 1, spec: fallbackCouldBeSpec(c.input), by: "fallback", changed: [] });
  const pick = best(st.drafts);
  const checks = st.drafts.filter((d) => d.rendered).length;
  const shot = c.shots.get(pick.n);
  if (shot && st.shotDraft !== pick.n) await saveShot(c.slug, shot).then(() => (st.shotDraft = pick.n)).catch(() => {});
  st.final = { n: pick.n, source: pick.by === "fallback" ? "fallback" : "model", rendered: Boolean(pick.rendered), checks, at: new Date().toISOString() };
  st.steps.push({
    stage: "publish",
    round: pick.n,
    label: pick.rendered ? `Showing draft ${pick.n}, the one that measured best` : "Showing the page",
    state: "done",
    at: new Date().toISOString(),
  });
  await save(c);
  return { spec: fitToData(structuredClone(pick.spec), c.input), source: st.final.source };
}

export async function runStudio(args: { slug: string; input: CouldBeSpecInput; listing: string; base: string; host: string | null; budgetMs?: number }): Promise<{ spec: CouldBeSpec; source: "model" | "fallback" }> {
  const started = Date.now();
  const c: Ctx = {
    ...args,
    deadline: started + (args.budgetMs ?? STUDIO_BUDGET_MS),
    run: { state: { steps: [], drafts: [] }, startedAt: started, updatedAt: started },
    angle: null,
    lastFindings: [],
    lastText: null,
    shots: new Map(),
    taken: [],
    failing: new Set(),
  };
  try {
    [c.run, c.taken, c.failing] = await Promise.all([openRun(args.slug), takenLooks(args.slug).catch(() => []), failingPalettes().catch(() => new Set<string>())]);
    const st = c.run.state;
    // a step a dead worker left running is done again
    st.steps = st.steps.filter((s) => s.state !== "now");
    if (st.final) {
      const d = st.drafts.find((x) => x.n === st.final!.n) ?? st.drafts[st.drafts.length - 1];
      if (d) return { spec: fitToData(structuredClone(d.spec), c.input), source: st.final.source };
    }
    if (Date.now() - c.run.startedAt > RUN_MAX_AGE_MS) return await publish(c);

    if (!st.direction) {
      st.direction = await direct(c);
      await save(c);
    }
    if (!st.drafts.length) {
      st.drafts.push(await write(c, st.direction));
      await save(c);
    }
    const tried = new Set<string>(st.drafts.map((d) => d.spec.palette));
    for (;;) {
      const d = st.drafts[st.drafts.length - 1];
      if (!d.rendered) {
        if (left(c) < 9000) break;
        if (!(await renderAndAudit(c, d))) break;
      }
      if (st.drafts.length >= MAX_DRAFTS || left(c) < 30_000) break;
      if (!c.lastText) break; // resumed after a render: no rendered text in memory to judge, publish what is measured
      const next = await review(c, d, tried);
      if (!next) break;
      tried.add((next as Draft).spec.palette);
      st.drafts.push(next);
      await save(c);
    }
    return await publish(c);
  } catch (e) {
    console.error("studio failed", args.slug, (e as Error).message);
    const st = c.run.state;
    if (st.drafts.length) return publish(c).catch(() => ({ spec: fallbackCouldBeSpec(args.input), source: "fallback" as const }));
    return { spec: fallbackCouldBeSpec(args.input), source: "fallback" };
  } finally {
    const st = c.run.state;
    console.log(
      "studio done",
      args.slug,
      `${Date.now() - started} ms`,
      st.steps.map((s) => `${s.stage}${s.round || ""}:${s.state}:${s.ms ?? 0}ms${s.model ? `:${s.model}` : ""}`).join(" "),
      st.drafts.map((d) => `d${d.n}=${d.score ?? "-"}`).join(" "),
    );
  }
}
