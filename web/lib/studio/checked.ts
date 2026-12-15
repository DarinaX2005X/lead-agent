// A studio page is published only after the browser has checked it. When no draft could be rendered,
// the page is not published unchecked: a page that already has a published version keeps it, and a first
// run stays "being made" and tries the browser again later, waiting longer each time. Pure.
import type { Draft } from "./store";
import { stripOwnCopy } from "./lint";

export type Publishable = "rendered" | "unchecked" | "fallback";

// What a finished run may publish: a rendered draft, nothing yet (drafts exist but none was checked),
// or the built-in fallback design when the studio could not build a page at all.
export function publishable(drafts: Pick<Draft, "rendered" | "spec">[]): Publishable {
  const pages = drafts.filter((d) => d.spec.page);
  if (!pages.length) return "fallback";
  return pages.some((d) => d.rendered) ? "rendered" : "unchecked";
}

// Called after publishable(). A dead primary link must not win over a working version just
// because the latter has several cosmetic findings. A later revision wins otherwise equal scores.
export function bestDraft(drafts: Draft[]): Draft {
  const rendered = drafts.filter((d) => d.spec.page && d.rendered);
  if (!rendered.length) return drafts[drafts.length - 1]; // built-in fallback
  const penalty = (d: Draft, level: "block" | "fix") =>
    (d.findings ?? []).reduce((sum, f) => sum + (f.level === level ? f.weight : 0), 0);
  return rendered.reduce((a, b) => {
    const diff = penalty(b, "block") - penalty(a, "block") || penalty(b, "fix") - penalty(a, "fix");
    return diff <= 0 ? b : a;
  });
}

// A retry can resume after Studio saved the winning draft but before the pitch saved its page.
// Apply the same copy and viewport decisions on both paths without changing the measured draft.
type MeasuredPage = Pick<Draft, "spec"> & { numbers?: Pick<NonNullable<Draft["numbers"]>, "height" | "heights"> };
export function finalSpec(draft: MeasuredPage, source: string) {
  const spec = structuredClone(draft.spec);
  if (spec.page) {
    if (source.length > 40) spec.page = stripOwnCopy(spec.page, source).tpl;
    if (draft.numbers?.height) spec.page.height = draft.numbers.height;
    if (draft.numbers?.heights) spec.page.heights = { ...draft.numbers.heights };
  }
  return spec;
}

const WAIT_MIN = [1, 2, 4, 8, 15, 30];

// The next try of the browser check: one, two, four, eight, fifteen minutes, then every half hour.
export function nextCheck(tries: number, now: number): { tries: number; nextAt: string; label: string } {
  const n = tries + 1;
  const min = WAIT_MIN[Math.min(n - 1, WAIT_MIN.length - 1)];
  return {
    tries: n,
    nextAt: new Date(now + min * 60_000).toISOString(),
    label: `The page is built but has not been checked in the browser yet, so it is not shown. Trying again in ${min === 1 ? "a minute" : `${min} minutes`}`,
  };
}
