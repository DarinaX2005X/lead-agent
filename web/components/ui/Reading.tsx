import type { ReactNode } from "react";
import { ReasonSign, type Reason } from "./ReasonSign";
import styles from "./Reading.module.css";

/* A measured figure: what was measured, the value in the tape's condensed
   voice with its unit small beside it, and what it means for the reader in
   one plain sentence. tone says how it reads against the normal range; the
   sentence always says it too, colour never carries it alone. */
export function Reading({
  label,
  value,
  unit,
  meaning,
  tone = "plain",
  size = "lg",
}: {
  label: string;
  value: string;
  unit?: string;
  meaning?: ReactNode;
  tone?: "fault" | "good" | "plain";
  size?: "lg" | "md";
}) {
  return (
    <div className={styles.reading} data-tone={tone} data-size={size}>
      <p className={styles.label}>{label}</p>
      <p className={styles.value}>
        <span className={styles.figure}>{value}</span>
        {unit ? <span className={styles.unit}>{unit}</span> : null}
      </p>
      {meaning ? <p className={styles.meaning}>{meaning}</p> : null}
    </div>
  );
}

/* One fault found on the site: its sign, the fact, and what it costs the
   business in plain words. Used beside the capture and in lists. */
export function Finding({
  reason,
  fact,
  meaning,
  fault = true,
}: {
  reason: Reason;
  fact: ReactNode;
  meaning?: ReactNode;
  fault?: boolean;
}) {
  return (
    <div className={styles.finding}>
      <ReasonSign reason={reason} fault={fault} size={28} />
      <div className={styles.findingText}>
        <p className={styles.fact}>{fact}</p>
        {meaning ? <p className={styles.findingMeaning}>{meaning}</p> : null}
      </div>
    </div>
  );
}
