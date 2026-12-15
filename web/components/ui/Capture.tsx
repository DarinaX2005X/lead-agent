// Today's capture: the business's real site on a phone screen, exactly as the browser saw it.
// It is never retouched. Faults are marked the way a proofreader marks a proof: a red ring at the place,
// with its number, and the same number in the margin list beside it in plain words.
import { Icon } from "./Icon";

export type Snag = {
  n: number;
  title: string; // the fault in plain words: "Text too small to read"
  detail: string; // the measured fact and what it means for a visitor
  at?: { x: number; y: number } | null; // 0..1 of the screen, when the fault has a place
};

export type CaptureState =
  | { kind: "ready"; src: string; alt: string }
  | { kind: "capturing"; host: string; step: 0 | 1 | 2 }
  | { kind: "failed"; host: string; reason: string }
  // The business has no website: an empty window. Not a failure; says what a customer finds instead.
  | { kind: "none"; title: string; reason: string };

const STEPS = (host: string) => [`Opening ${host}`, "Looking at it on a phone screen", "Checking text, buttons and speed"];

export function CaptureScreen({ state, snags = [] }: { state: CaptureState; snags?: Snag[] }) {
  if (state.kind === "capturing") {
    return (
      <div className="ft-capture" data-kind="capturing" role="status" aria-live="polite">
        <div className="ft-capture__work">
          <span className="ft-capture__scan" aria-hidden="true" />
          <ol className="ft-steps">
            {STEPS(state.host).map((s, i) => (
              <li key={s} data-step={i < state.step ? "done" : i === state.step ? "now" : "next"}>
                {i < state.step ? <Icon name="check" /> : <span className="ft-steps__dot" />}
                {s}
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }
  if (state.kind === "failed") {
    return (
      <div className="ft-capture" data-kind="failed" role="status">
        <div className="ft-capture__work">
          <span className="ft-capture__blank" data-failed aria-hidden="true">
            <Icon name="alert" />
          </span>
          <div className="ft-capture__text">
            <h3>{state.host} did not open</h3>
            <p>{state.reason}</p>
          </div>
        </div>
      </div>
    );
  }
  if (state.kind === "none") {
    return (
      <div className="ft-capture" data-kind="none" role="status">
        <div className="ft-capture__none">
          <span className="ft-capture__blank" aria-hidden="true" />
          <div className="ft-capture__text">
            <h3>{state.title}</h3>
            <p>{state.reason}</p>
          </div>
        </div>
      </div>
    );
  }
  // Only our own path, https, or an inline JPEG/PNG from the capture server is shown.
  const src = /^\/(?!\/)/.test(state.src) || /^https:\/\//.test(state.src) || /^data:image\/(jpeg|png);base64,/.test(state.src) ? state.src : null;
  return (
    <div className="ft-capture" data-kind="ready">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={state.alt} fetchPriority="high" decoding="async" /> : null}
      {snags
        .filter((s) => s.at)
        .map((s) => (
          <span key={s.n} className="ft-ring" style={{ left: `${s.at!.x * 100}%`, top: `${s.at!.y * 100}%` }} aria-hidden="true">
            <span className="ft-tag">{s.n}</span>
          </span>
        ))}
    </div>
  );
}

export function SnagList({ snags }: { snags: Snag[] }) {
  return (
    <ol className="ft-snags">
      {snags.map((s) => (
        <li key={s.n}>
          <span className="ft-tag" aria-hidden="true">
            {s.n}
          </span>
          <div>
            <h3>{s.title}</h3>
            <p>{s.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
