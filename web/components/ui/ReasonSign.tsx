import type { ReactNode } from "react";
import styles from "./ReasonSign.module.css";

export type Reason =
  | "no-site"
  | "outdated"
  | "not-mobile"
  | "slow"
  | "no-booking"
  | "low-rating"
  | "no-https"
  | "small-text"
  | "tap-targets";

/* One family of signs for the reasons a business needs help, drawn for this
   product: 24 grid, 1.75 stroke, square caps. A fault carries one red tick at
   its top right, the tape's red mark. */
const PATHS: Record<Reason, ReactNode> = {
  // an empty signboard hanging on two lines
  "no-site": (
    <>
      <path d="M8 3v5M16 3v5" />
      <rect x="3.5" y="8" width="17" height="10" />
      <path d="M8 13h8" strokeDasharray="2 2" />
    </>
  ),
  // the copyright sign from an old footer
  outdated: (
    <>
      <circle cx="12" cy="12.5" r="8.5" />
      <path d="M14.8 10.2a3.6 3.6 0 1 0 0 4.6" />
    </>
  ),
  // a phone with a line of the page running past its edge
  "not-mobile": (
    <>
      <rect x="6" y="3" width="10" height="18" />
      <path d="M9 9h13M9 13h5M10 18h2" />
    </>
  ),
  // the tape: case and blade
  slow: (
    <>
      <rect x="3" y="8" width="10" height="10" />
      <circle cx="8" cy="13" r="2" />
      <path d="M13 15.5h7.5M20.5 13v5" />
    </>
  ),
  // a calendar with no day taken
  "no-booking": (
    <>
      <rect x="3.5" y="6" width="17" height="14.5" />
      <path d="M3.5 10.5h17M8 3.5v4M16 3.5v4" />
    </>
  ),
  // a star, outlined
  "low-rating": <path d="m12 3.5 2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6-4.5-4.1 6-.7Z" />,
  // an open padlock
  "no-https": (
    <>
      <rect x="5" y="11" width="14" height="9.5" />
      <path d="M8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2" />
    </>
  ),
  // a magnifier over lines of text
  "small-text": (
    <>
      <circle cx="10" cy="10" r="6" />
      <path d="m14.5 14.5 6 6M7.5 9h5M7.5 11.5h3.5" />
    </>
  ),
  // two buttons too close for a fingertip
  "tap-targets": (
    <>
      <rect x="3.5" y="6" width="7.5" height="5" />
      <rect x="13" y="6" width="7.5" height="5" />
      <circle cx="12" cy="15" r="4.5" />
    </>
  ),
};

export function ReasonSign({
  reason,
  fault = true,
  size = 24,
  className,
}: {
  reason: Reason;
  fault?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`${styles.sign} ${className ?? ""}`}
      aria-hidden
    >
      <g className={styles.lines}>{PATHS[reason]}</g>
      {fault ? <rect className={styles.tick} x="21" y="0" width="2.5" height="6" rx="0.5" /> : null}
    </svg>
  );
}
