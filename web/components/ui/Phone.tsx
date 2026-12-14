import type { CSSProperties, ReactNode } from "react";
import styles from "./Phone.module.css";

export type PhoneMark = {
  /* position on the screen, 0..1 of the screen's width and of the captured
     page's visible height */
  x: number;
  y: number;
  /* a few words, e.g. "Text 11 px" */
  label: string;
};

export type PhoneState = "ready" | "capturing" | "failed" | "no-site";

/* The phone the business's site is seen on. Its screen is 390 CSS px wide,
   as captured; the whole device is scaled to `width`.
   - kind "capture": today's screenshot, with faults marked by red ticks whose
     labels stand outside the right edge (inside the screen on phones);
   - kind "live": a real page (children) that scrolls inside the screen.
   States: capturing (the stage in words, ticks travel), failed (the site did
   not open: said plainly), no-site (the listing's empty website field). */
export function Phone({
  kind = "capture",
  state = "ready",
  src,
  alt,
  marks = [],
  stage,
  failure,
  listing,
  width = 320,
  children,
  className,
}: {
  kind?: "capture" | "live";
  state?: PhoneState;
  src?: string;
  alt?: string;
  marks?: PhoneMark[];
  stage?: string;
  failure?: string;
  listing?: { name: string; rating?: number; reviews?: number; category?: string; phone?: string };
  width?: number;
  children?: ReactNode;
  className?: string;
}) {
  const scale = width / 414;
  return (
    <div
      className={`${styles.wrap} ${className ?? ""}`}
      data-kind={kind}
      data-state={state}
      style={{ "--scale": scale, "--w": `${width}px` } as CSSProperties}
    >
      <div className={styles.device}>
        <div className={styles.screen}>
          {kind === "live" ? (
            <div className={styles.live} tabIndex={0} aria-label="Scrollable page">
              {children}
            </div>
          ) : state === "ready" && src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.shot} src={src} alt={alt ?? ""} />
          ) : state === "capturing" ? (
            <div className={styles.empty}>
              <div className={styles.runner} aria-hidden />
              <p className={styles.emptyLine} role="status">
                {stage ?? "Opening the site"}
              </p>
            </div>
          ) : state === "failed" ? (
            <div className={styles.empty}>
              <p className={styles.emptyLine}>{failure ?? "The site did not open within 20 seconds"}</p>
            </div>
          ) : state === "no-site" && listing ? (
            <div className={styles.listing}>
              <p className={styles.listingName}>{listing.name}</p>
              {listing.category ? <p className={styles.listingMeta}>{listing.category}</p> : null}
              {listing.rating ? (
                <p className={styles.listingMeta}>
                  {listing.rating.toFixed(1)} stars from {listing.reviews} reviews
                </p>
              ) : null}
              <dl className={styles.listingRows}>
                {listing.phone ? (
                  <div>
                    <dt>Phone</dt>
                    <dd>{listing.phone}</dd>
                  </div>
                ) : null}
                <div data-missing>
                  <dt>Website</dt>
                  <dd>Not listed</dd>
                </div>
              </dl>
            </div>
          ) : null}
        </div>
        <span className={styles.island} aria-hidden />
      </div>

      {kind === "capture" && state === "ready" && marks.length ? (
        <ol className={styles.marks} aria-label="Faults marked on the capture">
          {marks.map((m, i) => (
            <li
              key={i}
              className={styles.mark}
              style={{ "--x": m.x, "--y": m.y } as CSSProperties}
              tabIndex={0}
            >
              <span className={styles.leader} aria-hidden />
              <span className={styles.tag}>{m.label}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
