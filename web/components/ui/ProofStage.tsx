"use client";
// The proof page's stage: today's site and the could-be page standing side by side on the street,
// the faults on today's side, the owner's reply on the could-be side.
// Below 1024 px it recomposes for the owner's phone: a switch, one window at a time, the reply under it.
import { useEffect, useState } from "react";
import { Phone, Fascia, Screen, DEVICES, type Device } from "./Phone";
import { CaptureScreen, SnagList, type CaptureState, type Snag } from "./Capture";
import { CouldBe, responsive, type CouldBeData } from "./CouldBe";
import { Icon } from "./Icon";
import { Reply, type ReplyState } from "./Reply";
import { Switch } from "./Switch";
import type { CouldBeSpec } from "@/lib/couldbe/spec";
import type { StudioView } from "@/lib/studio/progress";

// While the could-be page is being designed, its window shows the studio's real steps (lib/studio):
// the look chosen, the words written, each draft rendered in Chrome and checked, each revision.
// It follows them by polling; the page itself swaps in the result when the design lands.
function Designing({ name, studio }: { name: string; studio?: { endpoint: string; initial: StudioView | null } }) {
  const [view, setView] = useState<StudioView | null>(studio?.initial ?? null);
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
      if (j?.view) setView(j.view as StudioView);
      if (!j?.view?.done) t = setTimeout(tick, 1500);
    };
    t = setTimeout(tick, 1000);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [endpoint]);
  const steps = view?.steps.length ? view.steps : [{ key: "now", label: `Designing the new page for ${name}`, state: "now" as const }];
  return (
    <div className="ft-capture" data-kind="capturing" role="status" aria-live="polite">
      <div className="ft-capture__work">
        <span className="ft-capture__scan" aria-hidden="true" />
        <ol className="ft-steps">
          {steps.map((s) => (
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
}: {
  capture: CaptureState;
  snags: Snag[];
  couldBe: CouldBeData;
  // undefined: the fallback design from the data; "building": the shutter is down; a spec: the designed page.
  couldBeSpec?: CouldBeSpec | "building";
  // while building: where the studio's real steps are read (and the steps known when the page was made)
  studio?: { endpoint: string; initial: StudioView | null };
  // under the could-be phone once it is shown: how it was made, when that is true
  couldBeNote?: string | null;
  sender: string | null; // freelancer's real name, or null when unknown (Reply then says "the designer")
  contact?: string | null;
  replyEndpoint?: string;
  replyInitial?: ReplyState;
  demo?: boolean;
  // today's site at the wider widths (their first screen), when it was captured there
  todayViews?: { tablet?: string | null; desktop?: string | null };
}) {
  const [show, setShow] = useState<0 | 1>(0);
  const [device, setDevice] = useState<Device>("phone");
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
    if (src && capture.kind === "ready") return <img className="ft-screen__today" src={src} alt={`${couldBe.name} website today, on a ${d}`} />;
    return <CaptureScreen state={capture} snags={[]} />;
  };
  return (
    <div className="ft-stage" data-show={show} data-moved={moved ? "" : undefined} data-reveal={reveals || undefined} data-device={devices ? device : undefined}>
      {devices ? (
        <div className="ft-stage__devices">
          <div className="ft-devices" role="group" aria-label="Which screen to compare on" data-value={order.indexOf(device)}>
            <span className="ft-devices__plate" aria-hidden="true" />
            {order.map((d) => (
              <button key={d} type="button" aria-pressed={device === d} onClick={() => setDevice(d)}>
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
            <CouldBe data={couldBe} spec={couldBeSpec as Exclude<typeof couldBeSpec, "building">} width={DEVICES[wide].w} />
          </Screen>
        ) : (
          <Phone light={building ? "dim" : "lit"} scale={0.66} scroll={!building} label={`${couldBe.name} rebuilt as a mobile page`}>
            {building ? <Designing name={couldBe.name} studio={studio} /> : <CouldBe data={couldBe} spec={couldBeSpec} />}
          </Phone>
        )}
        {!building && couldBeNote ? (
          <p className="ft-small ft-quiet" style={{ maxWidth: "calc(var(--s-10) * 2)", marginTop: "var(--s-5)", textAlign: "center", textWrap: "balance" }}>
            {couldBeNote}
          </p>
        ) : null}
      </div>

      <div className="ft-stage__reply">
        <Reply sender={sender} contact={contact} endpoint={replyEndpoint} initial={replyInitial} demo={demo} />
      </div>
    </div>
  );
}
