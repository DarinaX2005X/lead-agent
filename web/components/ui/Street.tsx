// The field a proof is laid on: the press-blue table, lit softly from the top left, with fine grain,
// and a deeper floor under the objects. Nothing else is drawn on it: the objects on it are the picture.
// Kept under its old name and props (pitch builder's stage wrapper). `pavement` is the height of that floor
// (exposed as --pavement); `seed` is accepted and unused.
import type { CSSProperties, ReactNode } from "react";

export function Street({
  pavement = 120,
  seed = 0,
  children,
  className,
  style,
}: {
  pavement?: number;
  seed?: number;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <section
      className={["ft-field", className ?? ""].filter(Boolean).join(" ")}
      data-seed={seed}
      style={{ "--pavement": `${pavement}px`, ...style } as CSSProperties}
    >
      <div className="ft-field__floor" aria-hidden="true" />
      {children}
    </section>
  );
}

// The same field without the floor, for any section that only needs the table.
export const Field = Street;
