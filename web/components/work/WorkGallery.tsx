"use client";
// The /work gallery: per business its name, the first fault Frontage found and a link to its proof page,
// beside today's site and the redesign. A redesign built for tablet and desktop too gets the kit's device
// switch, which swaps both windows; under 1024 px a Today / Could be switch shows one window at a time.
//
// Built with Shelled (app.shelled.ai, signed-in session). Changed on import, and why:
// - the device switch also carries the wk-devices class so it takes its place in the 12-column grid
//   (Shelled put it in the grid without a position, so the pair would drop under the text);
// - today's phone no longer scrolls: it is one captured screen, and the rings are placed on it; the wide
//   could-be screen scrolls, as on the proof page, so the whole redesign can be read;
// - accessible names say the real device ("on a tablet" / "on a desktop") instead of always "desktop".
import { useState } from "react";
import type { WorkItem } from "@/app/work/data";
import { CouldBe } from "@/components/ui/CouldBe";
import { CaptureScreen } from "@/components/ui/Capture";
import { Phone, Screen, Fascia } from "@/components/ui/Phone";
import { Switch } from "@/components/ui/Switch";
import { TextLink } from "@/components/ui/Button";

export default function WorkGallery({ items }: { items: WorkItem[] }) {
  if (!items.length)
    return (
      <div>
        <p className="ft-title">No redesigns to show right now</p>
        <TextLink href="/">Back to Frontage</TextLink>
      </div>
    );
  return (
    <div className="wk-gallery">
      {items.map((item, index) => (
        <WorkArticle item={item} index={index} key={item.slug} />
      ))}
    </div>
  );
}

function WorkArticle({ item, index }: { item: WorkItem; index: number }) {
  const [device, setDevice] = useState<"phone" | "tablet" | "desktop">("phone");
  const [mobileView, setMobileView] = useState<0 | 1>(0);
  const isPhone = device === "phone";
  const todayWide = device === "tablet" ? item.todayWide.tablet : item.todayWide.desktop;
  return (
    <article className="wk-item" data-device={device}>
      <div className="wk-item__info">
        <h2 className="ft-sign-m">{item.name}</h2>
        <p className="ft-label ft-quiet">{item.host}</p>
        {item.finding && (
          <>
            <h3 className="ft-title">{item.finding.title}</h3>
            <p className="ft-body ft-quiet">{item.finding.fact}</p>
          </>
        )}
        <TextLink href={`/p/${item.slug}`}>
          Open the proof page <span className="wk-sr"> for {item.name}</span>
        </TextLink>
      </div>
      {item.devices && (
        <div className="ft-devices wk-devices" role="group" aria-label="Which screen to compare on" data-value={device === "phone" ? 0 : device === "tablet" ? 1 : 2}>
          <span className="ft-devices__plate" aria-hidden="true" />
          {(["phone", "tablet", "desktop"] as const).map((name) => (
            <button type="button" key={name} aria-pressed={device === name} onClick={() => setDevice(name)}>
              {name[0].toUpperCase() + name.slice(1)}
            </button>
          ))}
        </div>
      )}
      <div className="wk-switch-mobile">
        <Switch options={["Today", "Could be"]} value={mobileView} onChange={(value) => setMobileView(value)} label="Which version to show" />
      </div>
      <div className="wk-item__pair">
        <div className={`wk-window ${mobileView === 0 ? "is-active" : ""}`}>
          <Fascia>Today</Fascia>
          {isPhone ? (
            <Phone light="dim" scale={index === 0 ? 0.7 : 0.6} label={`${item.name} website today, on a phone`}>
              <CaptureScreen state={item.today} snags={item.snags} />
            </Phone>
          ) : (
            <Screen device={device} light="dim" label={`${item.name} website today, on a ${device}`}>
              {todayWide ? <img className="ft-screen__today" src={todayWide} alt={`${item.name} website today, on a ${device}`} /> : <CaptureScreen state={item.today} snags={[]} />}
            </Screen>
          )}
        </div>
        <div className={`wk-window ${mobileView === 1 ? "is-active" : ""}`}>
          <Fascia lit>Could be</Fascia>
          {isPhone ? (
            <Phone light="lit" scale={index === 0 ? 0.7 : 0.6} scroll label={`${item.name} rebuilt, on a phone`}>
              <CouldBe data={item.couldBe} spec={item.spec} width={390} />
            </Phone>
          ) : (
            <Screen device={device} light="lit" scroll label={`${item.name} rebuilt, on a ${device}`}>
              <CouldBe data={item.couldBe} spec={item.spec} width={device === "tablet" ? 768 : 1440} />
            </Screen>
          )}
        </div>
      </div>
    </article>
  );
}
