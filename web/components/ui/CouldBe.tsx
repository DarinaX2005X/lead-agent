// The could-be page: one local business rebuilt as a mobile site.
// Facts come from `data` (Google Places at render + their own site); the design comes from `spec`
// (lib/couldbe, chosen per business by the model or the fallback). Every block is optional except the name:
// a missing fact leaves its block out, never a placeholder.
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "./Icon";
import { GenFrame } from "./GenFrame";
import { PALETTES, TYPES, type CouldBeSpec, type CouldBeSpecInput, type LeadId, type SectionId, type Trade } from "@/lib/couldbe/spec";
import { fallbackCouldBeSpec, fitToData } from "@/lib/couldbe/validate";
import { readable } from "@/lib/couldbe/color";
import { PAGE_SANDBOX, pageDocument, type PageTemplate } from "@/lib/couldbe/html";
import { slotsOf } from "@/lib/couldbe/slots";
import type { SlotData } from "@/lib/couldbe/html";

export type { Trade };

export type CouldBeData = {
  name: string;
  trade: Trade;
  tagline?: string | null; // from their own site
  open?: { now: boolean; text: string } | null; // "Open today until 6 pm" / "Closed now, opens 7 am"
  rating?: number | null;
  reviewCount?: number | null;
  phone?: string | null; // as dialled: "(602) 555-0143"
  bookingUrl?: string | null;
  bookLabel?: string | null; // their own call to action
  mapsUrl?: string | null;
  address?: string | null;
  services?: string[];
  reviews?: { author: string; when: string; rating: number; text: string }[];
  hours?: { day: string; time: string; today?: boolean }[];
  photo?: { src: string; credit: string } | null; // first Google photo with its author attribution
  photos?: { src: string; credit: string }[]; // more photos, same attribution rule
  preparedBy?: string | null; // the freelancer, shown only in the foot
  slots?: SlotData; // every slot of a studio-built page, made on the server (listing + their own site's content)
};

// Google Places primaryType -> trade
const TRADE_TYPES: Record<Exclude<Trade, "other">, string[]> = {
  trades: ["plumber", "electrician", "roofing_contractor", "hvac_contractor", "locksmith", "painter", "moving_company", "car_repair", "general_contractor", "landscaper", "cleaning_service", "pest_control"],
  health: ["dentist", "dental_clinic", "doctor", "physiotherapist", "chiropractor", "veterinary_care", "pharmacy", "medical_clinic", "optometrist"],
  beauty: ["hair_salon", "beauty_salon", "barber_shop", "nail_salon", "spa", "hair_care", "tattoo_parlor"],
  food: ["restaurant", "cafe", "bakery", "bar", "meal_takeaway", "pizza_restaurant", "coffee_shop", "food_truck"],
};
export function tradeOf(primaryType: string | null | undefined): Trade {
  if (!primaryType) return "other";
  for (const [trade, types] of Object.entries(TRADE_TYPES)) {
    if (types.some((t) => primaryType === t || primaryType.includes(t))) return trade as Trade;
  }
  return "other";
}

// Every URL from business data passes here: only absolute http(s) survives.
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}
// Images may also come from our own server (a same-origin path such as /api/photo/...).
function safeImg(src: string | null | undefined): string | null {
  if (!src) return null;
  if (/^\/(?!\/)/.test(src)) return src;
  return safeUrl(src);
}
const telHref = (phone: string) => {
  const digits = phone.replace(/[^\d+]/g, "");
  return digits.length >= 3 ? "tel:" + digits : null;
};

// The spec input the data implies (also what the fallback and fitToData check against).
export function specInputFromData(d: CouldBeData): CouldBeSpecInput {
  return {
    name: d.name,
    primaryType: null,
    trade: d.trade,
    siteText: null,
    siteTitle: null,
    tagline: d.tagline ?? null,
    services: d.services ?? [],
    cta: d.bookLabel ?? null,
    has: {
      phone: Boolean(d.phone),
      booking: Boolean(safeUrl(d.bookingUrl)),
      maps: Boolean(safeUrl(d.mapsUrl)),
      address: Boolean(d.address),
      rating: d.rating != null,
      reviews: d.reviews?.length ?? 0,
      hours: Boolean(d.hours?.length),
      photo: Boolean(d.photo && safeImg(d.photo.src)) || Boolean(d.photos?.some((p) => safeImg(p.src))),
      open: Boolean(d.open),
    },
  };
}

export function Stars({ value }: { value: number }) {
  return (
    <span className="ft-cb__stars" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, value - i));
        const id = `st-${i}-${Math.round(fill * 10)}`;
        return (
          <svg key={i} viewBox="0 0 24 24">
            <defs>
              <linearGradient id={id}>
                <stop offset={fill} stopColor="currentColor" />
                <stop offset={fill} stopColor="currentColor" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id})`} d="m12 3.2 2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7Z" />
          </svg>
        );
      })}
    </span>
  );
}

function nameLength(name: string): "s" | "m" | "l" {
  if (name.length <= 12) return "s";
  if (name.length <= 22) return "m";
  return "l";
}

// A page the studio designed and built for this business, shown only in a sandboxed iframe: no scripts,
// no same-origin access, a CSP of its own (their images and Google Fonts only), so nothing it holds can
// reach the page around it. The frame is as tall as the page measured in Chrome, so the page scrolls with
// the phone's own screen instead of inside a frame of its own.
function Generated({ data, page, width = 390, poster }: { data: CouldBeData; page: PageTemplate; width?: number; poster?: string }) {
  const slots = data.slots ?? slotsOf({ ...data, photo: data.photo ?? data.photos?.[0] ?? null });
  const measured = page.heights?.[String(width)] ?? (width === 390 ? page.height : undefined);
  const height = measured && measured >= 600 ? Math.min(measured, 20000) : 844;
  const doc = pageDocument(page, slots, measured ? { screenH: SCREEN_H[width] ?? 844 } : {});
  if (poster)
    return (
      <article className="ft-cb" data-gen="true" style={{ width }}>
        <GenFrame title={`${data.name}, rebuilt`} srcDoc={doc} sandbox={PAGE_SANDBOX} width={width} height={height} scrolling={measured ? "no" : undefined} poster={poster} />
      </article>
    );
  return (
    <article className="ft-cb" data-gen="true" style={{ width }}>
      <iframe className="ft-cb__genframe" title={`${data.name}, rebuilt`} srcDoc={doc} sandbox={PAGE_SANDBOX} referrerPolicy="no-referrer" style={{ height, width }} scrolling={measured ? "no" : undefined} />
    </article>
  );
}

const SCREEN_H: Record<number, number> = { 390: 844, 768: 1024, 1440: 900 };

// A could-be page that was designed for tablets and desktops too.
export const responsive = (spec: CouldBeSpec | null | undefined): boolean => Boolean(spec?.page?.heights?.["1440"] && spec.page.heights["768"]);

export function CouldBe({ data, spec, force, width, poster }: { data: CouldBeData; spec?: CouldBeSpec | null; force?: "hover"; width?: number; poster?: string }) {
  if (spec?.page) return <Generated data={data} page={spec.page} width={width} poster={poster} />;
  const input = specInputFromData(data);
  // Fit again at render: Places data can change after the spec was made (a photo removed, hours missing).
  const s = fitToData(structuredClone(spec ?? fallbackCouldBeSpec(input)), input);
  const pal = PALETTES[s.palette];
  const typ = TYPES[s.type];
  const style = {
    "--cb-paint": pal.paint,
    "--cb-on-paint": pal.onPaint,
    "--cb-paper": pal.paper,
    "--cb-plate": pal.plate,
    "--cb-ink": pal.ink,
    "--cb-quiet": pal.quiet,
    "--cb-line": pal.line,
    "--cb-star": pal.star,
    "--cb-paint-text": ("paintText" in pal ? pal.paintText : undefined) ?? pal.paint,
    // the call plate on their paint is their on-paint colour: its text is chosen to read on it
    "--cb-inverse-text": readable(pal.onPaint, [pal.paint, ("paintText" in pal ? pal.paintText : undefined) ?? pal.paint, pal.ink, pal.paper]),
    "--cb-display": typ.display,
    "--cb-body": typ.body,
    "--cb-weight": typ.weight,
    "--cb-wdth": "wdth" in typ ? typ.wdth : 100,
    "--cb-case": typ.upper ? "uppercase" : "none",
    "--cb-tracking": typ.tracking,
    "--cb-scale": typ.scale,
  } as CSSProperties;

  const d = {
    ...data,
    bookingUrl: safeUrl(data.bookingUrl),
    mapsUrl: safeUrl(data.mapsUrl),
    photos: [data.photo, ...(data.photos ?? [])]
      .filter((p): p is { src: string; credit: string } => Boolean(p && safeImg(p.src)))
      .map((p) => ({ ...p, src: safeImg(p.src)! })),
  };
  const tel = d.phone ? telHref(d.phone) : null;
  const line = s.copy.headline && s.copy.headline.toLowerCase() !== d.name.toLowerCase() ? s.copy.headline : (d.tagline ?? null);
  const bookLabel = s.copy.cta || d.bookLabel || "Book online";
  const hoverCls = force === "hover" ? " is-hover" : "";

  const callBtn = (inverse?: boolean) =>
    tel ? (
      <a className={"ft-cb__btn" + hoverCls} data-kind={inverse ? "call-inverse" : "call"} href={tel}>
        <Icon name="phone" />
        Call {d.phone}
      </a>
    ) : null;
  const secondary = (inverse?: boolean) =>
    d.bookingUrl || d.mapsUrl ? (
      <div className="ft-cb__row">
        {d.bookingUrl ? (
          <a className="ft-cb__btn" data-kind={inverse ? "other-inverse" : "other"} href={d.bookingUrl} rel="noopener noreferrer nofollow">
            {bookLabel}
          </a>
        ) : null}
        {d.mapsUrl ? (
          <a className="ft-cb__btn" data-kind={inverse ? "other-inverse" : "other"} href={d.mapsUrl} rel="noopener noreferrer nofollow">
            Directions
          </a>
        ) : null}
      </div>
    ) : null;

  const openLine = d.open ? (
    <p className="ft-cb__open" data-open={d.open.now ? "true" : "false"}>
      <Icon name={d.open.now ? "door" : "clock"} />
      {d.open.text}
    </p>
  ) : null;

  const proof = (lead: LeadId, size: "hero" | "strip"): ReactNode => {
    const f = s.siteFacts;
    if ((lead === "rating" || lead === "reviews") && d.rating != null) {
      const top = d.reviews?.find((r) => r.rating >= 4 && r.text.length < 180);
      return (
        <div className="ft-cb__proof" data-size={size} data-lead="rating">
          <div className="ft-cb__rating">
            <b>{d.rating.toFixed(1)}</b>
            <div>
              <Stars value={d.rating} />
              <span className="ft-cb__count">
                out of 5
                {d.reviewCount ? (
                  <>
                    {" from "}
                    <span className="ft-cb__num">{d.reviewCount.toLocaleString("en-US")}</span>
                    {" Google reviews"}
                  </>
                ) : (
                  " on Google"
                )}
              </span>
            </div>
          </div>
          {size === "hero" && top ? (
            <figure className="ft-cb__quote">
              <blockquote>{top.text}</blockquote>
              <figcaption>{top.author}</figcaption>
            </figure>
          ) : null}
        </div>
      );
    }
    const fact = lead === "since" ? f.since : lead === "licence" ? f.licence : lead === "promise" ? f.promise : null;
    if (fact) {
      return (
        <div className="ft-cb__proof" data-size={size} data-lead={lead}>
          <p className="ft-cb__fact">
            {size === "strip" ? <Icon name={lead === "promise" ? "clock" : lead === "licence" ? "check" : "calendar"} /> : null}
            {fact}
          </p>
        </div>
      );
    }
    return null;
  };

  // ---------- hero ----------
  let hero: ReactNode;
  if (s.hero === "statement") {
    hero = (
      <header className="ft-cb__statement">
        <p className="ft-cb__sign">{d.name}</p>
        <h1 className="ft-cb__headline">{line ?? d.name}</h1>
        {s.copy.sub ? <p className="ft-cb__sub">{s.copy.sub}</p> : null}
        <div className="ft-cb__hero-actions">
          {callBtn(true)}
          {secondary(true)}
        </div>
      </header>
    );
  } else if (s.hero === "window" && d.photos[0]) {
    hero = (
      <header className="ft-cb__window">
        <figure className="ft-cb__shopwindow">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={d.photos[0].src} alt="" />
          <figcaption>{d.photos[0].credit}</figcaption>
        </figure>
        <div className="ft-cb__fascia" data-overlap>
          <h1 className="ft-cb__name" data-len={nameLength(d.name)}>
            {d.name}
          </h1>
          {line ? <p className="ft-cb__tagline">{line}</p> : null}
        </div>
      </header>
    );
  } else if (s.hero === "proof") {
    hero = (
      <header className="ft-cb__proofhero">
        <h1 className="ft-cb__sign">{d.name}</h1>
        {proof(s.lead, "hero")}
        {line ? <p className="ft-cb__line">{line}</p> : null}
      </header>
    );
  } else {
    hero = (
      <header>
        <div className="ft-cb__fascia">
          <h1 className="ft-cb__name" data-len={nameLength(d.name)}>
            {d.name}
          </h1>
          {line ? <p className="ft-cb__tagline">{line}</p> : null}
        </div>
      </header>
    );
  }

  // ---------- sections ----------
  const noteFor = (svc: string) => s.copy.serviceNotes.find((n) => n.name.toLowerCase() === svc.toLowerCase())?.note;
  const section = (id: SectionId): ReactNode => {
    switch (id) {
      case "services":
        return d.services?.length ? (
          <section className="ft-cb__section" key={id}>
            <h2 className="ft-cb__h">{s.copy.servicesTitle ?? "What we do"}</h2>
            <ul className="ft-cb__plate ft-cb__services">
              {d.services.slice(0, 8).map((x) => (
                <li key={x}>
                  <b>{x}</b>
                  {noteFor(x) ? <span>{noteFor(x)}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      case "reviews":
        return d.reviews?.length ? (
          <section className="ft-cb__section" key={id}>
            <h2 className="ft-cb__h">{s.copy.reviewsTitle ?? "What customers say"}</h2>
            <div className="ft-cb__reviews">
              {d.reviews.slice(0, 5).map((r) => (
                <figure className="ft-cb__review" key={r.author + r.when}>
                  <Stars value={r.rating} />
                  <blockquote>{r.text}</blockquote>
                  <figcaption>
                    {r.author}
                    <span>{r.when}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null;
      case "photos": {
        const rest = s.hero === "window" ? d.photos.slice(1) : d.photos;
        return rest.length ? (
          <section className="ft-cb__section" key={id}>
            <div className="ft-cb__gallery">
              {rest.slice(0, 6).map((p) => (
                <figure key={p.src}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.src} alt="" loading="lazy" />
                  <figcaption>{p.credit}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null;
      }
      case "about": {
        const f = s.siteFacts;
        const facts = (
          [
            ["calendar", f.since],
            ["check", f.licence],
            ["clock", f.promise],
          ] as const
        ).filter(([, v]) => v && !(s.hero === "proof" && v === (s.lead === "since" ? f.since : s.lead === "licence" ? f.licence : s.lead === "promise" ? f.promise : null)));
        const sub = s.hero === "statement" ? null : s.copy.sub;
        return facts.length || sub ? (
          <section className="ft-cb__section" key={id}>
            <h2 className="ft-cb__h">About {d.name}</h2>
            <div className="ft-cb__plate ft-cb__about">
              {sub ? <p>{sub}</p> : null}
              {facts.map(([icon, v]) => (
                <p key={v} className="ft-cb__fact">
                  <Icon name={icon} />
                  {v}
                </p>
              ))}
            </div>
          </section>
        ) : null;
      }
      case "hours":
        return d.hours?.length ? (
          <section className="ft-cb__section" key={id}>
            <h2 className="ft-cb__h">Hours</h2>
            <ul className="ft-cb__plate ft-cb__hours">
              {d.hours.map((h) => (
                <li key={h.day} data-today={h.today ? "true" : undefined}>
                  <span>{h.day}</span>
                  <span>{h.time}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      case "area":
        return d.address || d.mapsUrl ? (
          <section className="ft-cb__section" key={id}>
            <h2 className="ft-cb__h">Find us</h2>
            <div className="ft-cb__plate ft-cb__where">
              {d.address ? <p>{d.address}</p> : null}
              {d.mapsUrl ? (
                <a href={d.mapsUrl} rel="noopener noreferrer nofollow">
                  Open in Google Maps
                </a>
              ) : null}
            </div>
          </section>
        ) : null;
    }
  };

  return (
    <article className="ft-cb" data-hero={s.hero} data-dark={pal.dark ? "true" : undefined} style={style}>
      {hero}
      {s.hero !== "statement" ? (
        <>
          {openLine}
          {s.hero !== "proof" ? proof(s.lead, "strip") : null}
          {tel || d.bookingUrl || d.mapsUrl ? (
            <div className="ft-cb__actions">
              {callBtn()}
              {secondary()}
            </div>
          ) : null}
        </>
      ) : (
        <>
          {openLine}
          {proof(s.lead, "strip")}
        </>
      )}
      {s.sections.map(section)}
      {tel || d.bookingUrl ? (
        <section className="ft-cb__band">
          <p className="ft-cb__band-name">{d.name}</p>
          {d.open ? <p className="ft-cb__band-open">{d.open.text}</p> : null}
          <div className="ft-cb__hero-actions">
            {callBtn(true)}
            {d.bookingUrl ? (
              <a className="ft-cb__btn" data-kind="other-inverse" href={d.bookingUrl} rel="noopener noreferrer nofollow">
                {bookLabel}
              </a>
            ) : null}
          </div>
        </section>
      ) : null}
      <footer className="ft-cb__foot">
        <span>{d.preparedBy ? `A preview made for ${d.name} by ${d.preparedBy}` : `A preview made for ${d.name}`}</span>
      </footer>
    </article>
  );
}
