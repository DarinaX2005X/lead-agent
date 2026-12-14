import type { SVGProps } from "react";

/* The F built from a tape measure: the stem is the blade's edge, the arms are
   tick marks (long, short, medium, short) and the top arm ends in the hook.
   size "sm" drops the short ticks for 16–24 px. Colour is currentColor. */
export function Mark({
  size = "md",
  title = "Frontage",
  ...props
}: { size?: "sm" | "md"; title?: string | null } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <path d={size === "sm" ? MARK_SM : MARK} />
    </svg>
  );
}

/* stem 6..10 × 4..28; long arm to 25 with the hook down to 11.5;
   short ticks at 10.5 and 21.5 (2 high); medium arm 15..19 to x 21.
   Gaps between ticks are all 2.5. */
export const MARK =
  "M6 4h19v7.5h-3.5V8H10v2.5h5v2h-5V15h11v4H10v2.5h5v2h-5V28H6Z";
export const MARK_SM = "M6 4h19v7.5h-3.5V8H10v7h11v4H10v9H6Z";
