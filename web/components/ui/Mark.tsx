// The Frontage mark: a shop front, half repainted. Seen straight on, as a sign-writer sees it from the kerb:
// the sign board on top, the shop window and the door below. A seam splits it down the middle: the left half is
// the front as it is today (paper), the right half as it could be (process yellow), and the door is on the new side.
// One idea in geometry on a 32 grid: a 20 x 20 front, a 5-unit sign board, 1.2-unit gaps, outer corners of 2.
// Works from 16 px, in one colour (the seam, the window and the door carry it) and reversed.

type MarkProps = {
  size?: number;
  tone?: "colour" | "mono";
  title?: string;
  className?: string;
};

// Left half (today) and right half (could be), each with its part of the window (and the door) cut out (even-odd).
const TODAY =
  "M15.5 6L8 6Q6 6 6 8L6 10.2Q6 11 6.8 11L15.5 11ZM15.5 12.2L6.8 12.2Q6 12.2 6 13L6 24Q6 26 8 26L15.5 26ZM9 15.8Q9 15 9.8 15L15.5 15L15.5 23.2L9.8 23.2Q9 23.2 9 22.4Z";
const COULD =
  "M16.5 6L16.5 11L25.2 11Q26 11 26 10.2L26 8Q26 6 24 6ZM16.5 12.2L16.5 26L21 26L21 15.8Q21 15 21.8 15L22.6 15Q23.4 15 23.4 15.8L23.4 26L24 26Q26 26 26 24L26 13Q26 12.2 25.2 12.2ZM16.5 15L16.5 23.2L18.6 23.2Q19.4 23.2 19.4 22.4L19.4 15.8Q19.4 15 18.6 15Z";

// Path data for places that cannot read CSS (link-preview images): fill `today` with paper and `could` with
// yellow on the blue field, both with fill-rule evenodd. Same files: public/brand/mark.svg, avatar.svg.
export const MARK_PATHS = { today: TODAY, could: COULD };
export const BRAND_HEX = { field: "#0b1c7c", fieldDeep: "#06125a", surface: "#1430a0", paper: "#f8f3e6", ink: "#0d1a52", yellow: "#fbeb31", red: "#fa4c2f", quiet: "#b9c8ea" };

function Halves({ today, could }: { today: string; could: string }) {
  return (
    <>
      <path d={TODAY} fill={today} fillRule="evenodd" />
      <path d={COULD} fill={could} fillRule="evenodd" />
    </>
  );
}

export function Mark({ size = 32, tone = "colour", title, className }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={["ft-mark", className ?? ""].filter(Boolean).join(" ")}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <Halves today="currentColor" could={tone === "colour" ? "var(--mark-could, var(--yellow))" : "currentColor"} />
    </svg>
  );
}

// Horizontal lockup: the mark and the wordmark in the display voice; the front stands on the baseline.
export function Logo({ size = 28, tone = "colour" }: { size?: number; tone?: "colour" | "mono" }) {
  return (
    <span className="ft-logo" style={{ fontSize: `${size}px` }}>
      <Mark size={Math.round(size * 1.3)} tone={tone} />
      <span className="ft-logo__word">Frontage</span>
    </span>
  );
}

// The ASI:One avatar and app icon: the front on a tile of the blue field, lit softly from the top left.
export function Avatar({ size = 96, title = "Frontage" }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title}>
      <defs>
        <radialGradient id="ft-av-key" cx="0.2" cy="0" r="1">
          <stop offset="0" stopColor="#2a4fd0" />
          <stop offset="0.75" stopColor={BRAND_HEX.field} />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#ft-av-key)" />
      <g transform="translate(1.6 1.6) scale(1.9)">
        <Halves today={BRAND_HEX.paper} could={BRAND_HEX.yellow} />
      </g>
    </svg>
  );
}
