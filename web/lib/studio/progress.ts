// What the could-be studio has done for one pitch, as the proof page shows it. Pure and client-safe:
// the stored steps hold only our own words (no Google Places content), so they can be shown as they are.

export type StudioStage = "read" | "understand" | "moodboard" | "concept" | "layout" | "system" | "direct" | "copy" | "render" | "review" | "revise" | "check" | "publish";

export type StudioStep = {
  stage: StudioStage;
  round: number; // the draft this step belongs to (1-based); 0 for the art direction
  label: string; // what the phone shows while it runs and after
  state: "now" | "done" | "failed";
  ms?: number;
  model?: string;
  at: string;
};

// The list the could-be phone shows: real steps, the current one, and the ones still ahead.
export type StudioView = {
  done: boolean;
  steps: { key: string; label: string; state: "done" | "now" | "next" | "failed" }[];
};

const AHEAD: { stage: StudioStage; label: string }[] = [
  { stage: "read", label: "Reading their site: its pages, photos and what it holds" },
  { stage: "understand", label: "Working out what their site is for and what it holds" },
  { stage: "moodboard", label: "Studying the studio's reference library for what fits them" },
  { stage: "concept", label: "Three art directors sketch directions at once" },
  { stage: "layout", label: "Choosing a direction and laying it out for three screens" },
  { stage: "system", label: "Choosing their colours, type and photo treatment" },
  { stage: "copy", label: "Building the page with their own words and photos" },
  { stage: "render", label: "Rendering it in Chrome on three screens" },
  { stage: "review", label: "Three critics compare it with their site" },
];

export function studioView(steps: StudioStep[] | null | undefined, done: boolean, max = 5): StudioView {
  const list = steps ?? [];
  const shown: StudioView["steps"] = list.map((s, i) => ({ key: `${i}-${s.stage}`, label: s.label, state: s.state }));
  if (!done) {
    // the standard path still ahead, so the owner sees where it is going
    const seen = new Set(list.map((s) => s.stage));
    for (const a of AHEAD) if (!seen.has(a.stage)) shown.push({ key: `next-${a.stage}`, label: a.label, state: shown.length ? "next" : "now" });
  }
  // keep the current step in view: the last few done steps, the current one and what comes next
  if (shown.length <= max) return { done, steps: shown };
  const at = shown.findIndex((s) => s.state === "now");
  const now = at >= 0 ? at : shown.length - 1;
  const start = Math.max(0, Math.min(now - 2, shown.length - max));
  return { done, steps: shown.slice(start, start + max) };
}
