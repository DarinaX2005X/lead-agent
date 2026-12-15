"use client";
// The proof page's stage: today's site and the could-be page standing side by side on the street,
// the faults on today's side, the owner's reply on the could-be side.
// Below 1024 px it recomposes for the owner's phone: a switch, one window at a time, the reply under it.
import { useEffect, useState, type ReactNode } from "react";
import { Phone, Fascia, Screen, DEVICES, type Device } from "./Phone";
import { CaptureScreen, SnagList, type CaptureState, type Snag } from "./Capture";
import { CouldBe, responsive, type CouldBeData } from "./CouldBe";
import { Icon } from "./Icon";
import { Reply, type ReplyState } from "./Reply";
import { Switch } from "./Switch";
import type { CouldBeSpec } from "@/lib/couldbe/spec";
import type { StudioView } from "@/lib/studio/progress";
import type { StudioDetails } from "@/lib/studio/store";

// While the could-be page is being designed, its window shows what the studio is really doing and has
// decided so far (lib/studio): what it read on their site, the job it decided the site has, the chosen
// direction with its colours and type, and the first rendered draft as soon as it exists, marked as a
// draft. It follows them by polling; the page itself swaps in the result when the design lands.
type Waiting = { view: StudioView | null; details: StudioDetails | null; draftUrl: string | null };
function Designing({ name, studio }: { name: string; studio?: { endpoint: string; initial: StudioView | null; details?: StudioDetails | null; draftUrl?: string | null } }) {
  const [w, setW] = useState<Waiting>({ view: studio?.initial ?? null, details: studio?.details ?? null, draftUrl: studio?.draftUrl ?? null });
  const endpoint = studio?.endpoint;
  useEffect(() => {
    if (!endpoint) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const j = await fetch(endpoint, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (stop) return;
      if (j?.view) setW({ view: j.view as StudioView, details: (j.details as StudioDetails) ?? null, draftUrl: (j.draftUrl as string) ?? null });
      if (!j?.view?.done) t = setTimeout(tick, 2000);
    };
    t = setTimeout(tick, 1000);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [endpoint]);
  const steps = w.view?.steps.length ? w.view.steps : [{ key: "now", label: `Designing the new page for ${name}`, state: "now" as const }];
  const now = steps.find((s) => s.state === "now");
  const d = w.details;
  if (w.draftUrl && d?.draft) {
    return (
      <div className="ft-wait" data-kind="draft" role="status" aria-live="polite">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ft-wait__draft" src={w.draftUrl} alt={`Draft ${d.draft} of the new page for ${name}`} />
        <div className="ft-wait__band">
          <p className="ft-wait__title">Draft {d.draft}, still being improved</p>
          {now ? <p className="ft-wait__now">{now.label}</p> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="ft-capture ft-wait" data-kind="capturing" role="status" aria-live="polite">
      <div className="ft-capture__work">
        <span className="ft-capture__scan" aria-hidden="true" />
        {d?.read || d?.purpose || d?.concept ? (
          <div className="ft-wait__found">
            {d.read ? <p className="ft-wait__read">{d.read}</p> : null}
            {d.purpose ? (
              <p className="ft-wait__purpose">
                <span>Their site is for</span> {d.purpose}
              </p>
            ) : null}
            {d.concept ? (
              <div className="ft-wait__concept">
                <span className="ft-wait__swatches" aria-hidden="true">
                  {d.concept.colours.map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {d.concept.display ? <p className="ft-wait__type">{[d.concept.display, d.concept.body].filter(Boolean).join(" and ")}</p> : null}
                <p className="ft-wait__idea">{d.concept.idea}</p>
              </div>
            ) : null}
          </div>
        ) : null}
        <ol className="ft-steps">
          {steps.slice(-4).map((s) => (
            <li key={s.key} data-step={s.state === "failed" ? "done" : s.state}>
              {s.state === "done" ? <Icon name="check" /> : s.state === "failed" ? <Icon name="alert" /> : <span className="ft-steps__dot" />}
              {s.label}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

// The shape of each screen, drawn at its own proportions, so the switch reads as a choice of screen.
function DeviceGlyph({ device }: { device: Device }) {
  const r = device === "phone" ? { x: 7, y: 2, w: 10, h: 20 } : device === "tablet" ? { x: 4, y: 2, w: 16, h: 20 } : { x: 2, y: 4, w: 20, h: 13 };
  return (
    <svg className="ft-devices__glyph" viewBox="0 0 24 24" aria-hidden="true">
      <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={device === "desktop" ? 1.5 : 2.5} fill="none" stroke="currentColor" strokeWidth="1.8" />
      {device === "desktop" ? <path d="M9 21h6M12 17v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /> : <path d={`M${r.x + r.w / 2 - 1.5} ${r.y + r.h - 3}h3`} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}

export function ProofStage({
  capture,
  snags,
  couldBe,
  couldBeSpec,
  sender,
  contact,
  replyEndpoint,
  replyInitial,
  demo,
  studio,
  couldBeNote,
  todayViews,
  initialDevice,
  posters,
  fullScreen,
  price,
  timeline,
  shareTitle,
  from,
}: {
  capture: CaptureState;
  snags: Snag[];
  couldBe: CouldBeData;
  // undefined: the fallback design from the data; "building": the shutter is down; a spec: the designed page.
  couldBeSpec?: CouldBeSpec | "building";
  // while building: where the studio's real steps are read (and the steps known when the page was made)
  studio?: { endpoint: string; initial: StudioView | null; details?: StudioDetails | null; draftUrl?: string | null };
  // under the could-be phone once it is shown: how it was made, when that is true
  couldBeNote?: string | null;
  sender: string | null; // freelancer's real name, or null when unknown (Reply then says "the designer")
  contact?: string | null;
  replyEndpoint?: string;
  replyInitial?: ReplyState;
  demo?: boolean;
  // today's site at the wider widths (their first screen), when it was captured there
  todayViews?: { tablet?: string | null; desktop?: string | null };
  // the screen the server guessed from the browser, so a computer starts on the desktop comparison
  // without first drawing (and loading) the phone one
  initialDevice?: Device;
  // the published page's first screen at each width, shown at once while the live page loads
  posters?: Partial<Record<"390" | "768" | "1440", string>>;
  fullScreen?: string | null; // the redesign on its own, to scroll like a real site
  price?: string | null;
  timeline?: string | null;
  shareTitle?: string;
  from?: ReactNode; // who sent the page, beside the answer
}) {
  const [show, setShow] = useState<0 | 1>(0);
  const [device, setDevice] = useState<Device>(initialDevice ?? "phone");
  // a big screen opens on the desktop comparison, a phone on the phone one; the switch changes it
  const [chose, setChose] = useState(false);
  useEffect(() => {
    if (chose) return;
    const big = window.matchMedia("(min-width: 1100px)");
    const pick = () => setDevice(big.matches ? "desktop" : "phone");
    pick();
    big.addEventListener("change", pick);
    return () => big.removeEventListener("change", pick);
  }, [chose]);
  const [moved, setMoved] = useState(false);
  const building = couldBeSpec === "building";
  // When the design lands after "building", the shutter rolls up once (state derived during render).
  const [wasBuilding, setWasBuilding] = useState(building);
  const [reveals, setReveals] = useState(0);
  if (wasBuilding !== building) {
    setWasBuilding(building);
    if (!building) setReveals((r) => r + 1);
  }
  // a page designed for three screens can be compared on each; an older phone-only page cannot
  const devices = !building && typeof couldBeSpec === "object" && responsive(couldBeSpec);
  const order: Device[] = ["phone", "tablet", "desktop"];
  const wide = device !== "phone" && devices ? device : null;
  const todayWide = (d: "tablet" | "desktop") => {
    const src = todayViews?.[d];
    if (src && capture.kind === "ready") return <img className="ft-screen__today" src={src} alt={`${couldBe.name} website today, on a ${d}`} fetchPriority="high" decoding="async" />;
    return <CaptureScreen state={capture} snags={[]} />;
  };
  return (
    <div className="ft-stage" data-show={show} data-moved={moved ? "" : undefined} data-reveal={reveals || undefined} data-device={devices ? device : undefined}>
      {devices ? (
        <div className="ft-stage__devices">
          <div className="ft-devices" role="group" aria-label="Which screen to compare on" data-value={order.indexOf(device)}>
            <span className="ft-devices__plate" aria-hidden="true" />
            {order.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={device === d}
                onClick={() => {
                  setChose(true);
                  setDevice(d);
                }}
              >
                <DeviceGlyph device={d} />
                {DEVICES[d].label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="ft-stage__switch">
        <Switch
          options={["Today", "Could be"]}
          value={show}
          onChange={(v) => {
            setMoved(true);
            setShow(v);
          }}
          label="Which version to show"
        />
      </div>

      <div className="ft-stage__notes">
        <SnagList snags={snags} />
      </div>

      <div className="ft-stage__win" data-side="today" key={`t${show}-${device}`}>
        <Fascia>Today</Fascia>
        {wide ? (
          <Screen device={wide} light="dim" label={`${couldBe.name} website today, on a ${wide}`}>
            {todayWide(wide)}
          </Screen>
        ) : (
          <Phone light="dim" scale={0.66} label={`${couldBe.name} website today, on a phone`}>
            <CaptureScreen state={capture} snags={snags} />
          </Phone>
        )}
      </div>

      <div className="ft-stage__win" data-side="could" key={`c${show}-${reveals}-${device}`}>
        <Fascia lit={!building}>Could be</Fascia>
        {wide ? (
          <Screen device={wide} light="lit" scroll label={`${couldBe.name} rebuilt, on a ${wide}`}>
            <CouldBe data={couldBe} spec={couldBeSpec as Exclude<typeof couldBeSpec, "building">} width={DEVICES[wide].w} poster={posters?.[String(DEVICES[wide].w) as "768" | "1440"]} />
          </Screen>
        ) : (
          <Phone light={building ? "dim" : "lit"} scale={0.66} scroll={!building} label={`${couldBe.name} rebuilt as a mobile page`}>
            {building ? <Designing name={couldBe.name} studio={studio} /> : <CouldBe data={couldBe} spec={couldBeSpec} poster={posters?.["390"]} />}
          </Phone>
        )}
        {!building && fullScreen ? (
          <a className="ft-stage__full ft-label" href={fullScreen} target="_blank" rel="noopener">
            <Icon name="expand" />
            Open it full screen
          </a>
        ) : null}
        {!building && couldBeNote ? (
          <p className="ft-small ft-quiet" style={{ maxWidth: "calc(var(--s-10) * 2)", marginTop: "var(--s-5)", textAlign: "center", textWrap: "balance" }}>
            {couldBeNote}
          </p>
        ) : null}
      </div>

      <div className="ft-stage__reply">
        <Reply sender={sender} contact={contact} endpoint={replyEndpoint} initial={replyInitial} demo={demo} price={price} timeline={timeline} shareTitle={shareTitle} />
        {from}
      </div>
    </div>
  );
}
