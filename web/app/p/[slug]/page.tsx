// The proof page: one business's site on a phone today, next to the same business rebuilt from its
// own data, with the owner's one-tap answer. Public, no sign-in, addressed to the owner.
// Places content (name, rating, reviews, hours, photo) is fetched live here and never stored.
import { ALTERNATIVE_SOURCE } from "@/lib/leads/alternative";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cookies, headers } from "next/headers";
import { Suspense } from "react";
import { archivo } from "@/styles/fonts";
import "@/styles/frontage.css";
import "../proof.css";
import { Street } from "@/components/ui/Street";
import { ProofStage } from "@/components/ui/ProofStage";
import { Logo, Mark } from "@/components/ui/Mark";
import { TextLink } from "@/components/ui/Button";
import type { CaptureState, Snag } from "@/components/ui/Capture";
import type { ReplyState } from "@/components/ui/Reply";
import { getPitch, getSigner, viewWidths, type PitchRow } from "@/lib/pitch/store";
import { placeDetails } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";
import { baseUrl, previewToken } from "@/lib/pitch/run";
import { VISITOR_COOKIE, sameString, visitorFromCookieHeader } from "@/lib/pitch/visitor";
import { parseCouldBeSpec } from "@/lib/couldbe";
import { studioProgress } from "@/lib/studio/store";
import { businessName, cityOf, pageDataFor } from "@/lib/studio/data";
import { parseInventory } from "@/lib/site/inventory";
import { getDesigner, priceLine } from "@/lib/pitch/designer";
import { plainReading, vagueLegacy } from "@/lib/pitch/plain";
import { listingMismatch } from "@/lib/pitch/mismatch";
import { ProofClient, RemoveControl } from "./ProofClient";

type Props = PageProps<"/p/[slug]">;

const ROLE: Record<string, string | null> = { website: "web designer", seo: "SEO consultant", booking: "web designer", reviews: "marketing consultant", other: null };

function headlineOf(p: PitchRow): string {
  if (p.kind === "no_site") return "Your business with a site of its own";
  // a redesign made for phone, tablet and desktop is compared on each; an older one on a phone only
  const page = (p.couldbe as { page?: { heights?: Record<string, number> } } | null)?.page;
  return page?.heights?.["1440"] ? "Your site today, and rebuilt" : "Your site on a phone, today and rebuilt";
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return { title: "Proof page", robots: { index: false, follow: false } };
  const place = await placeDetails(p.place_id).catch(() => null);
  const name = businessName(p, place);
  const top = p.readings?.[0];
  const title = `${name}: ${headlineOf(p).charAt(0).toLowerCase()}${headlineOf(p).slice(1)}`;
  const description = top
    ? `${top.title}. ${top.meaning || top.fact}`.slice(0, 200)
    : `How ${name} looks on a phone today, next to the same business rebuilt from its own details.`;
  const image = `/p/${slug}/og.png`;
  return {
    metadataBase: new URL(baseUrl()),
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "website", url: `/p/${slug}`, images: [{ url: image, width: 1200, height: 630, alt: `${name} on a phone, today and rebuilt` }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default function ProofPage({ params, searchParams }: Props) {
  return (
    <div className={`${archivo.variable} ft-root pf-root`}>
      <Suspense fallback={<Street pavement={140} seed={11} className="pf-street"><div className="pf-wrap pf-wait" /></Street>}>
        <Proof params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function captureState(p: PitchRow, name: string, host: string): CaptureState {
  if (p.kind === "no_site")
    return {
      kind: "none",
      title: "No website",
      reason: `Searching for ${name} on a phone finds only its Google listing: no page with its services, prices or a way to book.`,
    };
  if (p.status === "capturing") return { kind: "capturing", host, step: p.step >= 2 ? 2 : 0 };
  if (p.status === "failed") return { kind: "failed", host, reason: p.error?.split("|")[1] ?? "The browser could not open the site this time." };
  const when = new Date(p.updated_at).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return { kind: "ready", src: `/p/${p.slug}/shot.jpg`, alt: `${host} on a phone, as it looked on ${when}` };
}

async function Proof({ params, searchParams }: { params: Props["params"]; searchParams: Props["searchParams"] }) {
  const { slug } = await params;
  const p = await getPitch(slug);
  if (!p) notFound();
  // The freelancer's own browser (their preview link, or the cookie it was given): it never gets the remove action.
  const you = (await searchParams).you;
  const cookieVisitor = visitorFromCookieHeader(`${VISITOR_COOKIE}=${(await cookies()).get(VISITOR_COOKIE)?.value ?? ""}`);
  const isSender = (typeof you === "string" && sameString(you, previewToken(slug))) || Boolean(cookieVisitor && p.sender_visitor === cookieVisitor);
  const removeMode = isSender ? "sender" : p.showcase ? (p.removal_requested_at ? "requested" : "showcase") : "owner";

  if (p.removed_at) {
    return (
      <Street pavement={140} seed={11} className="pf-street">
        <div className="pf-wrap pf-gone">
          <header className="pf-bar">
            <Logo size={28} />
          </header>
          <div className="pf-gone__text">
            <h1 className="ft-sign-l">This page has been taken down</h1>
            <p className="ft-body-l ft-quiet">The business asked for it to be removed, so its preview is no longer shown.</p>
          </div>
        </div>
      </Street>
    );
  }

  const [place, signer, studio, designer, h] = await Promise.all([placeDetails(p.place_id).catch(() => null), getSigner(p.sender_id), studioProgress(p.slug).catch(() => null), getDesigner(p.sender_id), headers()]);
  const name = businessName(p, place);
  const from = designer?.name ?? signer.name;
  // a phone or a computer, from what the browser says about itself (the stage corrects it on a narrow window)
  const ua = h.get("user-agent") ?? "";
  const mobile = h.get("sec-ch-ua-mobile") === "?1" || /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  const host = hostOf(p.site_url);
  const role = ROLE[p.offer] ?? null;

  const snags: Snag[] =
    p.status === "capturing"
      ? []
      : [
          // their own site and their Google listing disagree (another office's number on the site): said first
          ...(p.kind === "site" && p.status === "ready" ? [listingMismatch(p.site_text, place ? { phone: place.phone, city: cityOf(place) } : null)].filter((m) => m != null).map((m) => ({ ...m, at: null })) : []),
          ...(p.readings ?? []),
        ]
          // a finding that does not say what was found is not shown until it is measured again
          .filter((r) => !vagueLegacy(r))
          .map((r) => ({ ...r, ...plainReading(r) }))
          .map((r, i) => ({
            n: i + 1,
            title: r.title,
            detail: [r.fact, r.meaning].filter(Boolean).join(" "),
            at: p.kind === "site" && p.status === "ready" ? r.at : null,
          }));

  const [couldBe, widths] = await Promise.all([pageDataFor(p, place, signer.name, baseUrl()), viewWidths(p.slug)]);
  const todayViews = { tablet: widths.includes(768) ? `/p/${p.slug}/shot.jpg?w=768` : null, desktop: widths.includes(1440) ? `/p/${p.slug}/shot.jpg?w=1440` : null };
  const inv = parseInventory(p.inventory);

  const contact = signer.contact;
  const contactHref = contact
    ? /@/.test(contact)
      ? `mailto:${contact}?subject=${encodeURIComponent(`About the page for ${name}`)}`
      : /^\+?[\d\s().-]{7,}$/.test(contact)
        ? `tel:${contact.replace(/[^\d+]/g, "")}`
        : /^https?:\/\//.test(contact)
          ? contact
          : `https://${contact}`
    : null;
  const replyInitial: ReplyState = p.response === "want" ? "want" : p.response === "not_interested" ? "declined" : "idle";
  const first = signer.name?.trim().split(/\s+/)[0] ?? null;
  // The could-be page is designed per business after the chat reply; until it lands the lit window
  // shows it being designed. A stored spec is validated again before it is drawn.
  const stored = p.couldbe_status === "ready" ? parseCouldBeSpec(p.couldbe) : null;
  const designing = p.couldbe_status === "building";
  const couldBeSpec = designing ? ("building" as const) : (stored ?? undefined);
  // the published page's first screens as the studio photographed them, shown while the live page loads
  const v = Date.parse(p.updated_at) || 0;
  const posters = stored?.page && studio?.note ? { "390": `/p/${p.slug}/could-be/shot.jpg?v=${v}`, "768": `/p/${p.slug}/could-be/shot.jpg?w=768&v=${v}`, "1440": `/p/${p.slug}/could-be/shot.jpg?w=1440&v=${v}` } : undefined;
  const price = designer?.priceFromUsd ? priceLine(designer.priceFromUsd) : null;
  const firstOf = from?.trim().split(/\s+/)[0] ?? null;
  const fromBlock = (
    <aside className="pf-from" aria-label="Who made this page">
      <p className="ft-label ft-quiet">Who made this page</p>
      <p className="pf-from__name">
        {from ?? (role ? `A ${role}` : "A web designer")}
        {from && role ? <span className="ft-quiet">, {role}</span> : null}
      </p>
      <ul className="pf-from__facts">
        {designer?.portfolioUrl ? (
          <li>
            <TextLink href={designer.portfolioUrl} rel="noopener noreferrer nofollow" target="_blank">
              {firstOf ? `See ${firstOf}'s other work` : "See their other work"}
            </TextLink>
          </li>
        ) : null}
        {price ? <li>{`${price} for a site like this`}</li> : null}
        {designer?.timeline ? <li>{`Usually ready in ${designer.timeline.replace(/^usually\s+(ready\s+in\s+)?/i, "")}`}</li> : null}
        <li>You keep your domain and your Google listing.</li>
      </ul>
    </aside>
  );
  const brand = designer?.logoUrl ? (
    <span className="pf-bar__brand">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/p/${p.slug}/logo`} alt={from ?? "The designer"} height={32} />
    </span>
  ) : (
    <Logo size={28} />
  );

  return (
    <>
      <Street pavement={140} seed={11} className="pf-street">
        <div className="pf-wrap">
          <header className="pf-bar">
            {brand}
            <p className="ft-label ft-quiet pf-bar__from">
              <span>
                From {from ?? (role ? `a ${role}` : "a web designer")}
                {from && role ? `, ${role}` : ""}
              </span>
              {contactHref ? (
                <TextLink href={contactHref} rel="noopener noreferrer nofollow">
                  {first ? `Write to ${first}` : "Write to them"}
                </TextLink>
              ) : null}
            </p>
          </header>
          <div className="pf-head">
            <p className="ft-body-l ft-quiet">For {name}</p>
            <h1 className="ft-sign-l">{headlineOf(p)}</h1>
          </div>
          <ProofStage
            capture={captureState(p, name, host)}
            snags={snags}
            couldBe={couldBe}
            sender={signer.name}
            contact={contact}
            replyEndpoint={`/api/p/${p.slug}/event`}
            replyInitial={replyInitial}
            couldBeSpec={couldBeSpec}
            studio={{ endpoint: `/api/p/${p.slug}/design`, initial: studio?.view ?? null, details: studio?.details ?? null, draftUrl: studio?.draftUrl ?? null }}
            couldBeNote={stored ? [studio?.note, place ? "The phone number, address and hours on the new page come from their Google listing." : null].filter(Boolean).join(" ") || null : null}
            todayViews={todayViews}
            initialDevice={mobile ? "phone" : "desktop"}
            posters={posters}
            fullScreen={stored?.page ? `/p/${p.slug}/site` : null}
            price={price}
            timeline={designer?.timeline ?? null}
            shareTitle={`${name}: their site today, and what it could be`}
            from={fromBlock}
          />
        </div>
      </Street>
      <footer className="pf-foot">
        <div className="pf-wrap pf-foot__row">
          <div className="pf-foot__print">
            {p.status === "ready" && p.kind === "site" ? (
              <p className="ft-small ft-quiet">
                Today: {host} as it looked on {new Date(p.updated_at).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}, shown
                exactly as it appeared, without any changes.
              </p>
            ) : null}
            <p className="ft-small ft-quiet">
              {p.place_id?.startsWith("alt:")
                ? "Preview based on " + host + ". Business directory: " + ALTERNATIVE_SOURCE + "."
                : inv
                ? `Could be: a preview built from ${host}, with its own words, photos and ${inv.items.length ? "items" : "pages"}${place ? ", and its Google listing. Rating, reviews, hours and listing photos: Google Maps." : "."}`
                : place
                  ? `Could be: a preview built from ${p.makeover?.services.length ? `${name}'s own website and ` : ""}its Google listing. Name, rating, reviews, hours and photos: Google Maps.`
                  : `Could be: a preview built from ${host || "their site"}.`}
            </p>
          </div>
          <div className="pf-foot__end">
            <RemoveControl slug={p.slug} mode={removeMode} />
            <span className="pf-foot__sign" data-small={designer?.logoUrl ? "" : undefined}>
              {designer?.logoUrl ? null : <Mark size={22} />}
              <TextLink href="/" className="ft-small">
                Made with Frontage
              </TextLink>
            </span>
          </div>
        </div>
      </footer>
      <ProofClient slug={p.slug} capturing={p.status === "capturing"} designing={designing} step={p.step} />
    </>
  );
}
