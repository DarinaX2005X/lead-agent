import { useId } from "react";
import styles from "./CouldBe.module.css";

export type Niche = "trades" | "dental" | "salon" | "restaurant" | "other";

/* Everything here comes from the business's own public data: the listing,
   their reviews, their photos and the services named on their current site.
   A missing field drops its section; nothing is filled in. */
export type CouldBeBusiness = {
  name: string;
  niche: Niche;
  /* the listing's category, as a customer would say it: "Plumber" */
  kind: string;
  /* city or neighbourhood: "Phoenix" */
  area: string;
  /* one line from their own site, if it has one */
  summary?: string;
  phone?: string;
  address?: string;
  mapsUrl?: string;
  bookingUrl?: string;
  hours?: { days: string; time: string }[];
  rating?: number;
  reviewCount?: number;
  reviews?: { author: string; text: string; rating: number; when?: string }[];
  services?: string[];
  photos?: { src: string; credit: string }[];
  /* year the business started, only when stated on their site or listing */
  since?: number;
};

const ACTIONS: Record<Niche, { book: string; call: string }> = {
  trades: { book: "Get a quote", call: "Call" },
  dental: { book: "Book a visit", call: "Call to book" },
  salon: { book: "Book online", call: "Call to book" },
  restaurant: { book: "Reserve a table", call: "Call to reserve" },
  other: { book: "Book online", call: "Call" },
};

function Stars({ value }: { value: number }) {
  const id = useId();
  const w = Math.max(0, Math.min(5, value)) * 20;
  const star = "m10 1.8 2.5 5.4 5.9.6-4.4 4 1.3 5.8L10 14.7l-5.3 2.9L6 11.8 1.6 7.8l5.9-.6Z";
  return (
    <svg viewBox="0 0 100 20" width="96" height="19" className={styles.stars} aria-hidden>
      <defs>
        <clipPath id={id}>
          <rect x="0" y="0" width={w} height="20" />
        </clipPath>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={`o${i}`} d={star} transform={`translate(${i * 20} 0)`} className={styles.starEmpty} />
      ))}
      <g clipPath={`url(#${id})`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={`f${i}`} d={star} transform={`translate(${i * 20} 0)`} className={styles.starFull} />
        ))}
      </g>
    </svg>
  );
}

function tel(phone: string) {
  return `tel:${phone.replace(/[^+\d]/g, "")}`;
}

/* The business rebuilt as a mobile page, 390 px wide, in their own niche
   colour. Shown live inside <Phone kind="live">, and on its own address so
   the owner can open it on their phone. */
export function CouldBe({ biz, standalone }: { biz: CouldBeBusiness; standalone?: boolean }) {
  const actions = ACTIONS[biz.niche];
  const initial = biz.name.replace(/^the\s+/i, "").charAt(0).toUpperCase();
  const photo = biz.photos?.[0];
  return (
    <div className={styles.site} data-niche={biz.niche} data-standalone={standalone || undefined}>
      <header className={styles.bar}>
        <span className={styles.barName}>{biz.name}</span>
        {biz.phone ? (
          <a className={styles.barCall} href={tel(biz.phone)} aria-label={`Call ${biz.name}`}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <path d="M6.6 3.5h3l1.6 4.3-2.2 1.5a11 11 0 0 0 5.7 5.7l1.5-2.2 4.3 1.6v3c0 1-.8 1.8-1.8 1.8A16.7 16.7 0 0 1 4.8 5.3c0-1 .8-1.8 1.8-1.8Z" />
            </svg>
          </a>
        ) : null}
      </header>

      <section className={styles.hero} data-photo={photo ? true : undefined}>
        {photo ? (
          <figure className={styles.photo}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.src} alt="" />
            <figcaption>{photo.credit}</figcaption>
          </figure>
        ) : (
          <span className={styles.initial} aria-hidden>
            {initial}
          </span>
        )}
        <div className={styles.heroText}>
          <h1 className={styles.name}>{biz.name}</h1>
          <p className={styles.kind}>
            {biz.kind} in {biz.area}
          </p>
          {biz.summary ? <p className={styles.summary}>{biz.summary}</p> : null}
          {biz.rating ? (
            <p className={styles.rating}>
              <Stars value={biz.rating} />
              <span className={styles.ratingValue}>{biz.rating.toFixed(1)}</span>
              {biz.reviewCount ? <span className={styles.ratingCount}>{biz.reviewCount} Google reviews</span> : null}
            </p>
          ) : null}
        </div>
      </section>

      {biz.services?.length ? (
        <section className={styles.section}>
          <h2 className={styles.h2}>What we do</h2>
          <ul className={styles.services}>
            {biz.services.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {biz.reviews?.length ? (
        <section className={styles.section}>
          <h2 className={styles.h2}>What customers say</h2>
          <div className={styles.reviews}>
            {biz.reviews.slice(0, 3).map((r) => (
              <figure key={r.author + r.text.slice(0, 12)} className={styles.review}>
                <Stars value={r.rating} />
                <blockquote>{r.text}</blockquote>
                <figcaption>
                  <span>{r.author}</span>
                  {r.when ? <span className={styles.when}>{r.when}</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      {biz.hours?.length || biz.address ? (
        <section className={styles.section}>
          <h2 className={styles.h2}>Find us</h2>
          {biz.address ? (
            <p className={styles.address}>
              {biz.mapsUrl ? <a href={biz.mapsUrl}>{biz.address}</a> : biz.address}
            </p>
          ) : null}
          {biz.hours?.length ? (
            <dl className={styles.hours}>
              {biz.hours.map((h) => (
                <div key={h.days}>
                  <dt>{h.days}</dt>
                  <dd>{h.time}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      ) : null}

      <footer className={styles.foot}>
        <p className={styles.footName}>{biz.name}</p>
        {biz.since ? <p>Serving {biz.area} since {biz.since}</p> : null}
        <p className={styles.credit}>Reviews and photos from Google</p>
      </footer>

      {biz.phone || biz.bookingUrl ? (
        <nav className={styles.actions} aria-label="Contact">
          {biz.phone ? (
            <a className={styles.primary} href={tel(biz.phone)}>
              <span>{actions.call}</span>
              <span className={styles.phone}>{biz.phone}</span>
            </a>
          ) : null}
          {biz.bookingUrl ? (
            <a className={biz.phone ? styles.secondary : styles.primary} href={biz.bookingUrl}>
              {actions.book}
            </a>
          ) : biz.mapsUrl ? (
            <a className={styles.secondary} href={biz.mapsUrl}>
              Directions
            </a>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
