// The could-be studio: a small agent loop that designs and builds one business's page after the chat
// reply. A design brief from the business's own world (asi1) -> the page written as HTML and CSS with
// slots for every Google fact (asi1) -> sanitized, checked and stored -> rendered in the real Chrome
// inside the Luxor sandbox and measured -> the critic reads the measurements, the rendered words and the
// page, and revises it (asi1) -> rendered and measured again; up to three drafts, then the draft with the
// fewest measured faults is published. Bounded by a deadline; every step is saved as it happens, so the
// proof page shows honest progress and a dead worker is resumed. Never throws: if no page could be built,
// the safe page drawn by CouldBe's own renderer is published.
import "server-only";
import { parseJsonLoose } from "@/lib/llm";
import { fallbackCouldBeSpec } from "@/lib/couldbe/validate";
import type { CouldBeSpec, CouldBeSpecInput } from "@/lib/couldbe/spec";
import { toTemplate, type PageTemplate, type SlotData } from "@/lib/couldbe/html";
import { scrubPlaces, slotsOf } from "@/lib/couldbe/slots";
import { getPitch, getSigner } from "@/lib/pitch/store";
import { photoUrl, placeDetailsForRun } from "@/lib/pitch/place";
import { blocking, findingsOf, numbersOf, scoreOf, type Finding } from "./audit";
import { couldBeDataFor } from "./data";
import { lintPage } from "./lint";
import { chatText, htmlOf } from "./llm";
import { briefUser, buildUser, reviseUser } from "./prompts";
import { renderDraft } from "./render";
import { BRIEF_SYSTEM, BUILD_SYSTEM, REVISE_SYSTEM } from "./rules";
import { draftPath, rawDraftPath } from "./token";
import { openRun, recentLooks, saveShot, saveState, type Draft, type Look, type StudioRun } from "./store";
import type { StudioStage, StudioStep } from "./progress";

export const STUDIO_BUDGET_MS = 86_000; // inside the 100 s design lease (claimDesign)
const MAX_DRAFTS = 3;
const RUN_MAX_AGE_MS = 4 * 60_000; // a run older than this is finished with what it has
// asi1 at low reasoning effort does the judgement and the writing; asi1-mini answers alongside as the
// backup, so a slow asi1 never leaves a step without an answer.
const MODEL = { think: "asi1", quick: "asi1-mini" };

type Ctx = {
  slug: string;
  input: CouldBeSpecInput;
  base: string;
  deadline: number;
  run: StudioRun;
  slots: SlotData;
  source: string; // their own words, for the lint's grounding check
  lastFindings: Finding[];
  lastText: { fold: string; page: string } | null;
  shots: Map<number, Buffer>;
  looks: Look[];
};

const left = (c: Ctx) => c.deadline - Date.now();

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

// asi1 and asi1-mini both answer; asi1's answer is taken when it arrives in time and is usable.
async function ask<T>(c: Ctx, s: StudioStep, system: string, user: string, opts: { capMs: number; reserveMs: number; maxTokens: number; parse: (text: string) => T | null }): Promise<{ value: T; model: string } | null> {
  const budget = Math.min(opts.capMs, left(c) - opts.reserveMs);
  if (budget < 3000) return null;
  const run = (model: string, ms: number) =>
    chatText({ system, user, model, maxTokens: opts.maxTokens, timeoutMs: ms })
      .then((t) => {
        const v = opts.parse(t);
        if (v == null) console.log("studio", c.slug, s.stage, model, "unusable answer", t.length);
        return v;
      })
      .catch((e) => {
        console.log("studio", c.slug, s.stage, model, (e as Error).message);
        return null;
      });
  const quick = run(MODEL.quick, Math.max(3000, Math.min(budget, 30_000)));
  const think = await run(MODEL.think, budget);
  if (think != null) return { value: think, model: MODEL.think };
  const q = await quick;
  return q != null ? { value: q, model: MODEL.quick } : null;
}

const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : d);
function rgbDist(a: string, b: string): number {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0));
}
const fontName = (v: unknown) => (typeof v === "string" ? v.replace(/\b(\d{3}|bold|regular|black|extra|semi|medium|light|italic|weight|variable)\b.*$/i, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim() : "");

// Google values the brief repeats are replaced by their slots before it is stored.
function scrubDeep(v: unknown, slots: SlotData): unknown {
  if (typeof v === "string") return scrubPlaces(`>${v}<`, slots).html.slice(1, -1);
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, slots));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x, slots)]));
  return v;
}

function lookOf(c: Ctx, brief: Record<string, unknown>): Look {
  const g = (brief.gamut ?? {}) as Record<string, unknown>;
  const t = (brief.type ?? {}) as Record<string, unknown>;
  const object = typeof brief.object === "string" ? brief.object : typeof brief.first_screen === "string" ? brief.first_screen : "";
  return {
    kind: c.input.primaryType?.replace(/_/g, " ") ?? null,
    field: hex(g.field, "#ffffff"),
    accent: hex(g.accent, "#000000"),
    display: fontName(t.display) || "unknown",
    object: object.replace(/\s+/g, " ").slice(0, 160),
  };
}
// A brief that repeats a recent page's lettering and colours is sent back once.
function repeats(look: Look, looks: Look[]): Look | null {
  return (
    looks.slice(0, 6).find((l) => l.display.toLowerCase() === look.display.toLowerCase() && (rgbDist(l.accent, look.accent) < 70 || rgbDist(l.field, look.field) < 50)) ??
    looks.slice(0, 3).find((l) => rgbDist(l.field, look.field) < 45 && rgbDist(l.accent, look.accent) < 90) ??
    null
  );
}

// ---------- 1. the design brief ----------
async function brief(c: Ctx): Promise<Record<string, unknown> | null> {
  const parse = (t: string) => {
    try {
      const o = parseJsonLoose<Record<string, unknown>>(t);
      return o && typeof o === "object" && o.gamut && o.type ? o : null;
    } catch {
      return null;
    }
  };
  return step<Record<string, unknown>>(
    c,
    "direct",
    0,
    "Writing a design brief from their world",
    async (s) => {
      let r = await ask(c, s, BRIEF_SYSTEM, briefUser(c.input, c.slots, c.looks), { capMs: 20_000, reserveMs: 55_000, maxTokens: 2500, parse });
      if (!r) return null;
      const same = repeats(lookOf(c, r.value), c.looks);
      if (same && left(c) > 70_000) {
        const again = await ask(c, s, BRIEF_SYSTEM, briefUser(c.input, c.slots, c.looks, `Your first brief repeated a recent page (lettering ${same.display}, field ${same.field}, accent ${same.accent}). Decide again from this business's own world: another field colour, another accent and other lettering.`), { capMs: 15_000, reserveMs: 55_000, maxTokens: 2500, parse });
        if (again) r = again;
      }
      s.model = r.model;
      const b = scrubDeep(r.value, c.slots) as Record<string, unknown>;
      c.run.state.look = lookOf(c, b);
      return { value: b, done: `Wrote the design brief: ${c.run.state.look.display} lettering and colours from their world` };
    },
    "The brief did not arrive in time; the page is built from their details alone",
  );
}

// ---------- 2. the page ----------
function templateFrom(c: Ctx, text: string): { tpl: PageTemplate; scrubbed: number; dropped: string[] } | null {
  const html = htmlOf(text);
  if (!html) return null;
  const scrub = scrubPlaces(html, c.slots);
  const { tpl, dropped } = toTemplate(scrub.html);
  // a dash used as punctuation in visible text becomes a comma (ranges like 9–5 stay)
  tpl.body = tpl.body.replace(/>([^<]+)</g, (_m, t: string) => ">" + t.replace(/\s+[–—]\s+/g, ", ").replace(/\s+-\s+/g, ", ") + "<");
  // a short label before an inline element keeps its space inside a flex button ("Call <span>" -> "Call(480)")
  tpl.body = tpl.body.replace(/>(\s*[\w’']{1,14}) <(span|b|strong|em|small)\b/g, ">$1&nbsp;<$2");
  if (tpl.body.length < 400 || !/<h1[\s>]/.test(tpl.body)) return null;
  if (tpl.body.length + tpl.css.length > 60_000) return null;
  return { tpl, scrubbed: scrub.replaced, dropped };
}

function draftSpec(c: Ctx, tpl: PageTemplate): CouldBeSpec {
  return { ...fallbackCouldBeSpec(c.input), page: tpl };
}

async function build(c: Ctx, b: Record<string, unknown> | null): Promise<Draft | null> {
  return step<Draft>(
    c,
    "copy",
    1,
    "Building the page from the brief",
    async (s) => {
      const r = await ask(c, s, BUILD_SYSTEM, buildUser(c.input, c.slots, b ?? { note: "no brief: decide the world, the colours and the lettering yourself, from this business" }), {
        capMs: 34_000,
        reserveMs: 24_000,
        maxTokens: 9000,
        parse: (t) => templateFrom(c, t),
      });
      if (!r) return null;
      s.model = r.model;
      if (r.value.dropped.length) console.log("studio sanitized", c.slug, r.value.dropped.join(","));
      const draft: Draft = { n: 1, spec: draftSpec(c, r.value.tpl), by: "model", model: r.model, changed: [] };
      return { value: draft, done: "Built the page from the brief, in their own words" };
    },
    "The page could not be built in time; showing the safe page",
  );
}

// ---------- 3. render in the Luxor Chrome + measured audit + the code checks ----------
async function renderAndAudit(c: Ctx, draft: Draft): Promise<boolean> {
  const ok = await step<true>(
    c,
    "render",
    draft.n,
    `Rendering draft ${draft.n} in Chrome on a phone`,
    async () => {
      const path = draft.spec.page ? rawDraftPath(c.slug, String(draft.n)) : draftPath(c.slug, String(draft.n));
      const r = await renderDraft(c.base + path, Math.min(25_000, left(c) - 2500));
      if (!r.ok) {
        console.log("studio render failed", c.slug, draft.n, r.error, "detail" in r ? r.detail : "");
        return null;
      }
      const findings = [...findingsOf(r), ...(draft.spec.page ? lintPage(draft.spec.page, c.slots, c.source) : [])];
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

// ---------- 4. the critic revises ----------
async function review(c: Ctx, draft: Draft): Promise<Draft | null> {
  const must = blocking(c.lastFindings);
  const measured = must.length ? `${must.length} thing${must.length > 1 ? "s" : ""} to fix` : "passes every measured check";
  if (!draft.spec.page) return null;
  let next: Draft | null = null;
  await step<true>(
    c,
    "review",
    draft.n,
    `Checking draft ${draft.n}: contrast, layout, buttons and the rules`,
    async (s) => {
      const user = reviseUser({
        input: c.input,
        slots: c.slots,
        brief: c.run.state.brief ?? null,
        n: draft.n,
        numbers: draft.numbers,
        must: must.map((f) => f.detail),
        notes: c.lastFindings.filter((f) => f.level === "note").map((f) => f.detail),
        fold: c.lastText?.fold ?? "",
        page: c.lastText?.page ?? "",
        tpl: draft.spec.page!,
      });
      const r = await ask(c, s, REVISE_SYSTEM, user, {
        capMs: 34_000,
        reserveMs: 12_000,
        maxTokens: 9000,
        parse: (t) => (/^\s*PUBLISH\b/.test(t) && !/<h1/i.test(t) ? ("publish" as const) : templateFrom(c, t)),
      });
      if (!r) return null;
      s.model = r.model;
      if (r.value === "publish") {
        draft.verdict = "publish";
        if (!must.length) return { value: true, done: `Draft ${draft.n} ${measured}; the critic would publish it` };
        return { value: true, done: `Draft ${draft.n} ${measured}; the critic kept it` };
      }
      draft.verdict = "revise";
      next = { n: draft.n + 1, spec: draftSpec(c, r.value.tpl), by: "critic", model: r.model, changed: ["page"] };
      return { value: true, done: `Draft ${draft.n} ${measured}; the critic revised the page` };
    },
    `Draft ${draft.n} ${measured}; the critic did not answer in time`,
  );
  return next;
}

// ---------- 5. publish the best measured draft ----------
function best(drafts: Draft[]): Draft {
  const pages = drafts.filter((d) => d.spec.page);
  const measured = pages.filter((d) => d.rendered && typeof d.score === "number");
  if (!measured.length) return pages[pages.length - 1] ?? drafts[drafts.length - 1];
  // measured faults decide; notes (one more text size, a small link) do not outweigh a revision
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
  const source = pick.spec.page ? "model" : "fallback";
  st.final = { n: pick.n, source, rendered: Boolean(pick.rendered), checks, at: new Date().toISOString() };
  st.steps.push({
    stage: "publish",
    round: pick.n,
    label: pick.rendered ? `Showing draft ${pick.n}, the one that measured best` : "Showing the page",
    state: "done",
    at: new Date().toISOString(),
  });
  await save(c);
  return { spec: structuredClone(pick.spec), source };
}

// Their own words the page may quote: the lint checks every number on the page against these.
function sourceOf(input: CouldBeSpecInput): string {
  return [input.siteText, input.siteTitle, input.tagline, input.cta, input.services.join(" . "), input.name].filter(Boolean).join(" . ");
}

export async function runStudio(args: { slug: string; input: CouldBeSpecInput; listing?: string; base: string; host?: string | null; budgetMs?: number }): Promise<{ spec: CouldBeSpec; source: "model" | "fallback" }> {
  const started = Date.now();
  const c: Ctx = {
    slug: args.slug,
    input: args.input,
    base: args.base,
    deadline: started + (args.budgetMs ?? STUDIO_BUDGET_MS),
    run: { state: { steps: [], drafts: [] }, startedAt: started, updatedAt: started },
    slots: { name: args.input.name },
    source: sourceOf(args.input),
    lastFindings: [],
    lastText: null,
    shots: new Map(),
    looks: [],
  };
  try {
    const p = await getPitch(args.slug).catch(() => null);
    const place = p ? await placeDetailsForRun(p.place_id).catch(() => null) : null;
    const [photo, signer] = await Promise.all([photoUrl(place?.photoName ?? null).catch(() => null), p ? getSigner(p.sender_id).catch(() => null) : null]);
    if (p) c.slots = slotsOf(couldBeDataFor(p, place, photo, signer?.name ?? null));
    [c.run, c.looks] = await Promise.all([openRun(args.slug), recentLooks(args.slug).catch(() => [])]);
    const st = c.run.state;
    // a step a dead worker left running is done again
    st.steps = st.steps.filter((s) => s.state !== "now");
    if (st.final) {
      const d = st.drafts.find((x) => x.n === st.final!.n) ?? st.drafts[st.drafts.length - 1];
      if (d) return { spec: structuredClone(d.spec), source: st.final.source };
    }
    if (Date.now() - c.run.startedAt > RUN_MAX_AGE_MS) return await publish(c);

    if (!st.brief) {
      const b = await brief(c);
      if (b) st.brief = b;
      await save(c);
    }
    if (!st.drafts.length) {
      const d = await build(c, st.brief ?? null);
      if (!d) return await publish(c);
      st.drafts.push(d);
      await save(c);
    }
    for (;;) {
      const d = st.drafts[st.drafts.length - 1];
      if (!d.rendered) {
        if (left(c) < 9000) break;
        if (!(await renderAndAudit(c, d))) break;
      }
      if (st.drafts.length >= MAX_DRAFTS || left(c) < 24_000) break;
      if (!c.lastText) break; // resumed after a render: no rendered text in memory to judge, publish what is measured
      if (d.verdict === "publish") break;
      const next = await review(c, d);
      if (!next) break;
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
