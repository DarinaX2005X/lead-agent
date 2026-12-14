import { Logo } from "@/components/ui/Logo";
import { Mark } from "@/components/ui/Mark";
import { Button, ButtonLink, TextLink } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Tape } from "@/components/ui/Tape";
import { Phone } from "@/components/ui/Phone";
import { CouldBe } from "@/components/ui/CouldBe";
import { Reading, Finding } from "@/components/ui/Reading";
import { ReasonSign, type Reason } from "@/components/ui/ReasonSign";
import { LeadRow } from "@/components/ui/LeadRow";
import { Sender } from "@/components/ui/Sender";
import { arcadiaDental, casaVerde, dana, leads, saguaro, saguaroMarks } from "./samples";
import s from "./kit.module.css";

const COLOURS: { token: string; value: string; use: string; contrast?: string; night?: boolean }[] = [
  { token: "--field", value: "#EEE9DF", use: "Page plaster" },
  { token: "--paper", value: "#F8F5EE", use: "Sheets and panels" },
  { token: "--inset", value: "#E3DDD0", use: "Pressed fills, grouped controls" },
  { token: "--ink", value: "#1D1C19", use: "Text, the primary plate", contrast: "14.1 on field" },
  { token: "--ink-2", value: "#57534A", use: "Quiet text", contrast: "6.3 on field" },
  { token: "--ink-3", value: "#6B665C", use: "Hints and times", contrast: "4.7 on field" },
  { token: "--blade", value: "#F4C20D", use: "Only what was measured", contrast: "ink on it 10.2" },
  { token: "--fault", value: "#B3261A", use: "A fault and its word", contrast: "5.4 on field" },
  { token: "--good", value: "#2C6646", use: "Within the normal range", contrast: "5.6 on field" },
  { token: "--night", value: "#1A1917", use: "Landing street, footer case", night: true },
  { token: "--on-night", value: "#F2EEE5", use: "Text on the dark field", contrast: "15.2 on night", night: true },
  { token: "--on-night-2", value: "#ADA79B", use: "Quiet text on dark", contrast: "7.3 on night", night: true },
];

const REASONS: { reason: Reason; words: string }[] = [
  { reason: "no-site", words: "No website" },
  { reason: "outdated", words: "Out of date" },
  { reason: "not-mobile", words: "Does not fit a phone" },
  { reason: "slow", words: "Slow to show" },
  { reason: "no-booking", words: "No online booking" },
  { reason: "low-rating", words: "Low rating" },
  { reason: "no-https", words: "Not secure" },
  { reason: "small-text", words: "Text too small" },
  { reason: "tap-targets", words: "Buttons too close" },
];

export function Sheet() {
  return (
    <main className={s.page}>
      <header className={s.top}>
        <div className={`frame ${s.topInner}`}>
          <a href="/kit" aria-label="Kit index" style={{ color: "inherit" }}>
            <Logo size={20} />
          </a>
          <nav className={s.nav} aria-label="Kit">
            <a href="#brand">Brand</a>
            <a href="#type">Type</a>
            <a href="#colour">Colour</a>
            <a href="#controls">Controls</a>
            <a href="#tape">Tape</a>
            <a href="#phone">Phone</a>
            <a href="#could-be">Could be</a>
            <a href="#leads">Leads</a>
            <a href="#sender">Sender</a>
          </nav>
        </div>
      </header>

      <div className="frame">
        <section id="brand" className={s.section}>
          <div className={s.sectionHead}>
            <h1 className="t-title">Parts and tokens</h1>
            <p className="t-body quiet">
              The parts the composed screens are made of, each in its states. A new value is a new token in
              styles/tokens.css, decided in DESIGN.md.
            </p>
          </div>
          <div className={s.board}>
            <div className={`${s.boardCell} ${s.boardLight}`}>
              <Logo size={56} />
            </div>
            <div className={`${s.boardCell} ${s.boardBlade}`}>
              <Mark style={{ width: 128, height: 128 }} />
            </div>
            <div className={`${s.boardCell} on-night grain`}>
              <Mark style={{ width: 128, height: 128, color: "var(--blade)" }} />
            </div>
          </div>
          <div className={s.grid2}>
            <div className={s.spec}>
              <div className={`${s.plate} ${s.marks}`}>
                <Mark size="sm" style={{ width: 16, height: 16 }} />
                <Mark size="sm" style={{ width: 24, height: 24 }} />
                <Mark style={{ width: 48, height: 48 }} />
                <Mark style={{ width: 96, height: 96 }} />
              </div>
              <p className={s.state}>The mark at 16, 24, 48 and 96 px; under 24 px the short ticks drop</p>
            </div>
            <div className={s.spec}>
              <div className={`${s.plate} ${s.marks}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/avatar.svg" alt="Frontage agent avatar" width={96} height={96} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/avatar.svg" alt="" width={48} height={48} style={{ borderRadius: 24 }} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/avatar.svg" alt="" width={32} height={32} style={{ borderRadius: 16 }} />
              </div>
              <p className={s.state}>Agent avatar on Agentverse and ASI:One, square and cropped round</p>
            </div>
          </div>
        </section>

        <section id="type" className={s.section}>
          <h2 className="t-title">Type: one family, the width is the voice</h2>
          <div>
            <div className={s.typeRow}>
              <span className={s.state}>fascia, wdth 118</span>
              <span className="t-fascia">Saguaro Pipe</span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>headline 48</span>
              <span className="t-headline">Here is how your site looks on a phone today</span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>title 28</span>
              <span className="t-title">What a customer sees first</span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>name 21, wdth 112</span>
              <span className="t-name">Arcadia Family Dental</span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>body 17</span>
              <span className="t-body" style={{ maxWidth: "64ch" }}>
                The page opened in Chrome on a screen 390 pixels wide, the size of a common phone. Nothing appeared for
                6.4 seconds, and the menu runs past the right edge.
              </span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>small 14, label 14</span>
              <span>
                <span className="t-small quiet">Measured on 14 December 2026 at 10:42 </span>
                <span className="t-label">Website</span>
              </span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>reading 64, wdth 72</span>
              <span className="t-reading">6.4 s 0123456789</span>
            </div>
            <div className={s.typeRow}>
              <span className={s.state}>tick 13, wdth 68</span>
              <span className="t-tick">1 2 3 4 5 6 7 8 9 10 s</span>
            </div>
          </div>
        </section>

        <section id="colour" className={s.section}>
          <h2 className="t-title">Colour roles</h2>
          <div className={s.swatches}>
            {COLOURS.map((c) => (
              <div key={c.token} className={s.swatch}>
                <div className={s.swatchColor} style={{ background: c.value }} />
                <div className={s.swatchText}>
                  <span className="t-label">{c.token}</span>
                  <span className="t-small quiet">
                    {c.value}, {c.use}
                  </span>
                  {c.contrast ? <span className="t-small hint">Contrast {c.contrast}</span> : null}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="controls" className={s.section}>
          <h2 className="t-title">Controls in their states</h2>
          <div className={s.grid2}>
            <div className={`${s.plate} ${s.spec}`}>
              <div className={s.row}>
                <Button>I want this</Button>
                <Button variant="secondary">Not interested</Button>
                <Button pending pendingLabel="Sending">
                  I want this
                </Button>
                <Button disabled>Answered</Button>
              </div>
              <p className={s.state}>Primary, secondary, pending, disabled. Hover draws ticks along the foot; press drops 1 px</p>
              <div className={s.row}>
                <Button size="sm">Copy link</Button>
                <Button size="sm" variant="secondary">
                  Open the page
                </Button>
                <TextLink href="#controls">Ask to remove this page</TextLink>
              </div>
              <p className={s.state}>Small size and a text link</p>
            </div>
            <div className={`on-night grain ${s.nightPlate} ${s.spec}`}>
              <div className={s.row}>
                <ButtonLink href="#controls">Open Frontage in ASI:One</ButtonLink>
                <ButtonLink href="#controls" variant="secondary">
                  See a proof page
                </ButtonLink>
              </div>
              <p className={s.state}>On the dark field the plate turns paper; yellow is never a button</p>
              <div className={s.row}>
                <TextLink href="#controls">How Frontage measures a site</TextLink>
              </div>
            </div>
          </div>
          <div className={s.grid3}>
            <div className={`${s.plate}`}>
              <Field label="Your email" type="email" placeholder="you@business.com" hint="Only used to confirm the page is gone" />
            </div>
            <div className={`${s.plate}`}>
              <Field label="Your email" type="email" defaultValue="owner@saguaropipe.com" />
            </div>
            <div className={`${s.plate}`}>
              <Field
                label="Your email"
                type="email"
                defaultValue="owner@saguaropipe"
                error="This address has no ending like .com. Check it and send again."
              />
            </div>
          </div>
        </section>

        <section id="signs" className={s.section}>
          <h2 className="t-title">Reasons, one family of signs</h2>
          <div className={s.signs}>
            {REASONS.map((r) => (
              <div key={r.reason} className={s.sign}>
                <ReasonSign reason={r.reason} size={32} />
                <span className="t-label">{r.words}</span>
              </div>
            ))}
          </div>
        </section>

        <section id="tape" className={s.section}>
          <div className={s.sectionHead}>
            <h2 className="t-title">The tape</h2>
            <p className="t-body quiet">
              The product&apos;s instrument. The blade is pulled out to the measured value and the hook marks the reading.
              It is the only yellow in the product.
            </p>
          </div>
          <div className={s.grid2}>
            <div className={s.spec}>
              <Tape value={6.4} label="First thing visible" rangeSource="Google's guidance for page speed" />
              <p className={s.state}>Measured, slow</p>
            </div>
            <div className={s.spec}>
              <Tape value={1.8} label="First thing visible" />
              <p className={s.state}>Measured, within the good range</p>
            </div>
            <div className={s.spec}>
              <Tape state="running" label="First thing visible" stage="Opening saguaropipe.com" />
              <p className={s.state}>Running: the stage in words, no progress claimed</p>
            </div>
            <div className={s.spec}>
              <Tape state="timeout" max={20} goodUntil={2.5} slowFrom={4} label="First thing visible" />
              <p className={s.state}>Timeout: the blade runs out to the 20 s limit</p>
            </div>
          </div>
          <div className={s.grid3}>
            <Reading
              label="First thing visible"
              value="6.4"
              unit="s"
              tone="fault"
              meaning={
                <>
                  <strong>Slow.</strong> Google counts under 2.5 seconds as good. Many people on a phone leave before 3.
                </>
              }
            />
            <Reading
              label="Text on the screen"
              value="5"
              unit="px"
              tone="fault"
              meaning={
                <>
                  <strong>Too small to read</strong> without zooming in. Phones are built around 16 px.
                </>
              }
            />
            <Reading
              label="Last update in the footer"
              value="2016"
              tone="plain"
              meaning="Customers take an old date as a sign the business may have closed."
            />
          </div>
          <div className={s.grid2}>
            <Finding
              reason="not-mobile"
              fact="The menu runs off the right edge"
              meaning="Contact Us is cut in half, so a customer cannot reach it without zooming and dragging."
            />
            <Finding
              reason="no-booking"
              fact="No way to book or ask for a quote online"
              meaning="The only form is too small to fill in on a phone."
            />
          </div>
        </section>

        <section id="phone" className={s.section}>
          <div className={s.sectionHead}>
            <h2 className="t-title">The phone: today</h2>
            <p className="t-body quiet">Their site as captured on a 390 px screen, faults marked with the tape&apos;s red.</p>
          </div>
          <div className={s.phonesWide}>
            <div className={s.spec}>
              <Phone
                src="/brand/sample/capture-saguaro.png"
                alt="saguaropipe.com on a phone: a desktop page shrunk to fit, the menu cut off"
                marks={saguaroMarks}
                width={300}
              />
              <p className={s.state}>Captured, with four faults</p>
            </div>
            <div className={s.spec}>
              <Phone state="capturing" stage="Opening saguaropipe.com" width={300} />
              <p className={s.state}>Capturing</p>
            </div>
          </div>
          <div className={s.phones}>
            <div className={s.spec}>
              <Phone state="failed" failure="saguaropipe.com did not open within 20 seconds" width={300} />
              <p className={s.state}>The site did not open</p>
            </div>
            <div className={s.spec}>
              <Phone
                state="no-site"
                listing={{ name: "Ocotillo Rooter", category: "Plumber in Mesa", rating: 4.7, reviews: 96, phone: "(480) 555-0122" }}
                width={300}
              />
              <p className={s.state}>No website: what a customer finds instead</p>
            </div>
          </div>
        </section>

        <section id="could-be" className={s.section}>
          <div className={s.sectionHead}>
            <h2 className="t-title">The phone: could be</h2>
            <p className="t-body quiet">
              The same business rebuilt as a live mobile page from its own listing, reviews and site. Colour from the
              niche; a missing field drops its section. Scroll inside each phone.
            </p>
          </div>
          <div className={s.phones}>
            <div className={s.spec}>
              <Phone kind="live" width={300}>
                <CouldBe biz={saguaro} />
              </Phone>
              <p className={s.state}>Trades: call first, services, reviews</p>
            </div>
            <div className={s.spec}>
              <Phone kind="live" width={300}>
                <CouldBe biz={arcadiaDental} />
              </Phone>
              <p className={s.state}>Dental: online booking found on their listing</p>
            </div>
            <div className={s.spec}>
              <Phone kind="live" width={300}>
                <CouldBe biz={casaVerde} />
              </Phone>
              <p className={s.state}>Restaurant with no services and one review: sections drop</p>
            </div>
          </div>
        </section>

        <section id="leads" className={s.section}>
          <div className={s.sectionHead}>
            <h2 className="t-title">Found leads</h2>
            <p className="t-body quiet">For the landing&apos;s scenes. The niche and the city are said once, above the rows.</p>
          </div>
          <div className={s.grid2}>
            <div>
              <p className="t-name" style={{ padding: "0 24px 8px" }}>
                Plumbers in Phoenix who could use a better website
              </p>
              {leads.map((l, i) => (
                <LeadRow key={l.name} lead={l} selected={i === 0} />
              ))}
            </div>
            <div className={s.reply}>
              <p className="t-label quiet">A lead list as the agent writes it in ASI:One (markdown, not styled by us)</p>
              <p>
                <strong>Plumbers in Phoenix who could use a better website</strong>
              </p>
              <ol>
                <li>
                  <strong>Saguaro Pipe &amp; Drain</strong>, <TextLink href="#leads">saguaropipe.com</TextLink>
                  <br />
                  The site does not fit a phone, and the footer still says © 2016.
                  <blockquote>Hi, I opened saguaropipe.com on my phone and the menu runs off the screen…</blockquote>
                </li>
                <li>
                  <strong>Ocotillo Rooter</strong>, no website
                  <br />
                  4.7 stars from 96 reviews and nothing to tap.
                  <blockquote>Hi, people who find Ocotillo Rooter on Google have no website to tap…</blockquote>
                </li>
              </ol>
              <p>
                Say <em>pitch 1</em> to measure a site and get a page to send.
              </p>
            </div>
          </div>
        </section>

        <section id="sender" className={s.section}>
          <div className={s.sectionHead}>
            <h2 className="t-title">The sender and the owner&apos;s answer</h2>
          </div>
          <div className={s.grid3}>
            <div className={s.spec}>
              <Sender sender={dana} business="Saguaro Pipe & Drain" />
              <p className={s.state}>Open</p>
            </div>
            <div className={s.spec}>
              <Sender sender={dana} business="Saguaro Pipe & Drain" state="sending-yes" />
              <p className={s.state}>Sending the answer</p>
            </div>
            <div className={s.spec}>
              <Sender sender={dana} business="Saguaro Pipe & Drain" state="failed" />
              <p className={s.state}>The answer did not arrive</p>
            </div>
            <div className={s.spec}>
              <Sender sender={dana} business="Saguaro Pipe & Drain" state="yes" />
              <p className={s.state}>Answered: I want this</p>
            </div>
            <div className={s.spec}>
              <Sender sender={dana} business="Saguaro Pipe & Drain" state="no" />
              <p className={s.state}>Answered: not interested</p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
