// A studio page is published only after the browser has checked it. When no draft could be rendered,
// the page is not published unchecked: a page that already has a published version keeps it, and a first
// run stays "being made" and tries the browser again later, waiting longer each time. Pure.
import type { Draft } from "./store";

export type Publishable = "rendered" | "unchecked" | "fallback";

// What a finished run may publish: a rendered draft, nothing yet (drafts exist but none was checked),
// or the built-in fallback design when the studio could not build a page at all.
export function publishable(drafts: Pick<Draft, "rendered" | "spec">[]): Publishable {
  const pages = drafts.filter((d) => d.spec.page);
  if (!pages.length) return "fallback";
  return pages.some((d) => d.rendered) ? "rendered" : "unchecked";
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
