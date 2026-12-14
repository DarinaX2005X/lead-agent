import type { CSSProperties } from "react";
import styles from "./Tape.module.css";

export type TapeState = "measured" | "running" | "timeout";

/* The tape measure, laid along a scale of seconds. The yellow blade is pulled
   out from 0 to the measured value and the steel hook marks the reading.
   Under the scale: the published good range in green and the slow range in
   red, each with its words. Running: the blade's ticks travel and the stage
   is said in words; no invented progress. Timeout: the blade runs out to the
   time limit. */
export function Tape({
  value,
  state = "measured",
  max = 10,
  goodUntil = 2.5,
  slowFrom = 4,
  unit = "s",
  label,
  stage,
  rangeSource,
  pull = true,
  ranges = true,
  printed = true,
}: {
  /* show the scale printed on the field beyond the blade */
  printed?: boolean;
  /* show the good and slow ranges under the scale */
  ranges?: boolean;
  /* measured seconds; ignored while running */
  value?: number | null;
  state?: TapeState;
  /* the scale's end in seconds; for a timeout, the time limit */
  max?: number;
  goodUntil?: number;
  slowFrom?: number;
  unit?: string;
  /* what was measured, said for screen readers and under the hook */
  label: string;
  /* the running stage in words, e.g. "Opening joesplumbing.com" */
  stage?: string;
  /* where the ranges come from, e.g. "Google's guidance for page speed" */
  rangeSource?: string;
  /* draw the blade out once when it appears */
  pull?: boolean;
}) {
  const shown = state === "timeout" ? max : state === "running" ? null : Math.min(value ?? 0, max);
  const pct = shown === null ? 0 : (shown / max) * 100;
  const quarters = Math.round(max * 4);
  const ticks = Array.from({ length: quarters + 1 }, (_, i) => i);
  const step = max > 12 ? 2 : 1;
  const seconds = Array.from({ length: Math.floor(max) + 1 }, (_, i) => i).filter(
    (s) => s > 0 && s < max - step / 2 && s % step === 0,
  );

  const scale = (
    <svg className={styles.ticks} viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden>
      {ticks.map((i) => {
        const x = (i / quarters) * 1000;
        const h = i % 4 === 0 ? 17 : i % 2 === 0 ? 11 : 6;
        return <line key={i} x1={x} x2={x} y1={0} y2={h} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
  );
  const numerals = (
    <div className={styles.numerals} aria-hidden>
      {seconds.map((s) => (
        <span key={s} style={{ left: `${(s / max) * 100}%` }} className="t-tick">
          {s}
        </span>
      ))}
    </div>
  );

  const spoken =
    state === "running"
      ? `${stage ?? "Measuring"}`
      : state === "timeout"
        ? `${label}: did not happen within ${max} ${unit === "s" ? "seconds" : unit}.`
        : `${label}: ${value} ${unit === "s" ? "seconds" : unit}. Good is under ${goodUntil} seconds.`;

  return (
    <figure
      className={styles.tape}
      data-state={state}
      data-pull={pull || undefined}
      style={{ "--pct": `${pct}%` } as CSSProperties}
      aria-label={spoken}
      role="img"
    >
      <div className={styles.track}>
        {printed ? (
          <div className={styles.printed}>
            {scale}
            {numerals}
          </div>
        ) : null}
        {state === "running" ? (
          <div className={styles.runner}>
            <div className={styles.blade}>
              <div className={styles.bladeInner}>{scale}</div>
            </div>
            <div className={styles.hook} />
          </div>
        ) : (
          <div className={styles.pulled}>
            <div className={styles.blade}>
              <div className={styles.bladeInner}>
                {scale}
                {numerals}
              </div>
            </div>
            <div className={styles.hook} />
          </div>
        )}
        {printed || state === "timeout" ? (
          <span className={styles.end + " t-tick"} aria-hidden>
            {max} {unit}
          </span>
        ) : null}
      </div>

      {ranges ? (
        <div className={styles.ranges} aria-hidden>
          <span className={styles.good} style={{ width: `${(goodUntil / max) * 100}%` }}>
            <span className="t-small">Good under {goodUntil} {unit}</span>
          </span>
          {slowFrom < max ? (
            <span className={styles.slow} style={{ left: `${(slowFrom / max) * 100}%` }}>
              <span className="t-small">Slow after {slowFrom} {unit}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      {state === "running" && stage ? <figcaption className={styles.stage}>{stage}</figcaption> : null}
      {rangeSource && state !== "running" ? (
        <figcaption className={`${styles.source} t-small hint`}>Ranges from {rangeSource}</figcaption>
      ) : null}
    </figure>
  );
}
