import type { CSSProperties } from "react";
import { Mark } from "./Mark";
import styles from "./Logo.module.css";

/* Horizontal lockup: the mark at cap height, the wordmark in the fascia voice.
   size sets the cap height in px. Colour follows the text colour. */
export function Logo({
  size = 22,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`${styles.logo} ${className ?? ""}`}
      style={{ "--cap": `${size}px` } as CSSProperties}
    >
      <Mark size={size < 24 ? "sm" : "md"} title={null} className={styles.mark} />
      <span className={styles.word}>Frontage</span>
    </span>
  );
}
