// The Frontage kit, laid out the way the proof world lays things out: the brand on the press-blue table,
// the companion at work, the agent's reply in ASI:One, the proof itself, the could-be family on a yellow field,
// the parts in every state, and the inks along the foot of the sheet like a printer's colour bar.
// The system is described in .vibemachina/DESIGN.md, not here.
import { Street } from "@/components/ui/Street";
import { Logo, Mark, Avatar } from "@/components/ui/Mark";
import { Button, ButtonLink, TextLink } from "@/components/ui/Button";
import { Phone } from "@/components/ui/Phone";
import { CaptureScreen } from "@/components/ui/Capture";
import { CouldBe } from "@/components/ui/CouldBe";
import { ProofStage } from "@/components/ui/ProofStage";
import { Reply } from "@/components/ui/Reply";
import { LeadRow } from "@/components/ui/Lead";
import { Icon } from "@/components/ui/Icon";
import { KitSwitches } from "./KitSwitches";
import { SAGUARO, SNAGS, LEADS, SENDER, CONTACT } from "./samples";
import { KIT_BUSINESSES } from "./site-texts";
import { KIT_SPECS } from "./specs";

const INKS = [
  { name: "Field", hex: "#0b1c7c", role: "--field", w: 34, ink: "paper" },
  { name: "Deep", hex: "#06125a", role: "--field-deep", w: 10, ink: "paper" },
  { name: "Surface", hex: "#1430a0", role: "--surface", w: 10, ink: "paper" },
  { name: "Raised", hex: "#2347b8", role: "--surface-raised", w: 7, ink: "paper" },
  { name: "Quiet", hex: "#b9c8ea", role: "--text-quiet", w: 7, ink: "ink" },
  { name: "Paper", hex: "#f8f3e6", role: "--sheet", w: 16, ink: "ink" },
  { name: "Yellow", hex: "#fbeb31", role: "--action", w: 9, ink: "ink" },
  { name: "Red", hex: "#d02e1e", role: "--fault", w: 4, ink: "paper" },
  { name: "Ink", hex: "#0d1a52", role: "--text-on-sheet", w: 3, ink: "paper" },
];

const TYPE = [
  { cls: "ft-display", role: "Display", spec: "800, width 75, 88 to 232", sample: "Frontage" },
  { cls: "ft-sign-xl", role: "Sign XL", spec: "800, width 82, 56 to 104", sample: "Your site, rebuilt" },
  { cls: "ft-sign-l", role: "Sign L", spec: "800, width 82, 38 to 64", sample: "Today and rebuilt" },
  { cls: "ft-sign-m", role: "Sign M", spec: "800, width 88, 28 to 36", sample: "Would you like a site like this?" },
  { cls: "ft-title", role: "Title", spec: "600, 22 / 1.25", sample: "The phone number can't be tapped" },
  { cls: "ft-body-l", role: "Body L", spec: "400, 19 / 1.5", sample: "Most words show about 5 px tall on a phone." },
  { cls: "ft-body", role: "Body", spec: "400, 16 / 1.55", sample: "It is plain text in the header, so a caller has to copy it by hand." },
  { cls: "ft-label", role: "Label", spec: "600, 14 / 1.3", sample: "Prepared by Dana Reyes, web designer" },
  { cls: "ft-small", role: "Small", spec: "400, 13 / 1.45", sample: "Dana Reyes sees when this page is opened and what you answer." },
];

function ButtonsOn({ surface }: { surface: "field" | "sheet" | "yellow" }) {
  return (
    <div className={`kit-buttons ${surface === "sheet" ? "ft-sheet" : surface === "yellow" ? "ft-yellow" : ""}`} data-surface={surface}>
      <div className="kit-buttons__row">
        <Button>I want this</Button>
        <Button force="hover">I want this</Button>
        <Button force="active">I want this</Button>
        <Button force="focus">I want this</Button>
        <Button pending>Sending to Dana</Button>
        <Button disabled>I want this</Button>
      </div>
      <div className="kit-buttons__row">
        <Button variant="plain">Not interested</Button>
        <Button variant="plain" force="hover">Not interested</Button>
        <Button variant="plain" force="active">Not interested</Button>
        <Button variant="plain" force="focus">Not interested</Button>
        <Button variant="plain" size="s" pending>
          Removing
        </Button>
        <Button variant="quiet" size="s">
          Change my answer
        </Button>
      </div>
    </div>
  );
}

export default function Kit() {
  return (
    <main className="kit">
      {/* ---------- the brand on the table ---------- */}
      <Street pavement={0} seed={0} className="kit-open">
        <div className="kit-wrap kit-open__bar">
          <Logo size={30} />
          <ButtonLink href="#proof" variant="plain" size="s">
            See a proof page
          </ButtonLink>
        </div>
        <div className="kit-wrap kit-open__stage">
          <h1 className="ft-display kit-open__name">Frontage</h1>
          <div className="kit-open__words">
            <p className="ft-sign-m kit-open__line">Find the local businesses that need your work, and show each owner what their site could be</p>
            <div className="kit-open__actions">
              <ButtonLink href="#chat">Open in ASI:One</ButtonLink>
            </div>
          </div>
          <div className="kit-open__pair" aria-label="A business site on a phone today, and the same business rebuilt">
            <div className="kit-open__today">
              <Phone light="dim" scale={0.6} label="saguaroplumbing.com today">
                <CaptureScreen state={{ kind: "ready", src: "/brand/sample-today.jpg", alt: "saguaroplumbing.com on a phone today" }} snags={SNAGS} />
              </Phone>
            </div>
            <div className="kit-open__could">
              <Phone light="lit" scale={0.74} label="Saguaro Plumbing & Drain rebuilt">
                <CouldBe data={SAGUARO} spec={KIT_SPECS[SAGUARO.name]} />
              </Phone>
            </div>
          </div>
        </div>
      </Street>

      {/* ---------- in ASI:One: the reply with its leads ---------- */}
      <section className="ft-sheet kit-chat" id="chat">
        <div className="kit-wrap kit-chat__grid">
          <div className="kit-chat__thread">
            <p className="kit-bubble">I sell websites. Find plumbers in Phoenix who need one.</p>
            <div className="kit-reply">
              <div className="kit-reply__who">
                <span className="kit-reply__avatar">
                  <Avatar size={40} />
                </span>
                <span className="ft-label">Frontage</span>
              </div>
              <p className="ft-body-l">Eight plumbers in Phoenix have a website problem a customer would notice. These four need your work most.</p>
              <ol className="ft-leads kit-reply__leads">
                {LEADS.map((l, i) => (
                  <LeadRow key={l.n} lead={l} href="#proof" current={i === 2} force={i === 1 ? "hover" : undefined} />
                ))}
              </ol>
              <p className="ft-body">
                Say <b>make the pitch for #3</b> and I will open their site on a phone and build the page you send them.
              </p>
            </div>
            <div className="kit-reply kit-reply--wait">
              <div className="kit-reply__who">
                <span className="kit-reply__avatar">
                  <Avatar size={40} />
                </span>
                <span className="ft-label">Frontage</span>
              </div>
              <p className="ft-body kit-reply__pending">
                <span className="ft-steps__dot" aria-hidden="true" />
                Opening saguaroplumbing.com in Chrome on a phone screen
              </p>
            </div>
          </div>
          <aside className="kit-chat__id">
            <Avatar size={216} />
            <div className="kit-chat__sizes">
              <Avatar size={64} />
              <Avatar size={40} />
              <Avatar size={28} />
              <Avatar size={20} />
            </div>
            <div className="kit-chat__marks">
              <Logo size={34} />
              <span className="kit-chat__mono">
                <Mark size={32} tone="mono" />
                <Mark size={24} tone="mono" />
                <Mark size={16} tone="mono" />
              </span>
            </div>
          </aside>
        </div>
      </section>

      {/* ---------- the proof ---------- */}
      <Street pavement={140} seed={1} className="kit-proof">
        <div className="kit-wrap" id="proof">
          <div className="kit-proof__bar">
            <Logo size={26} />
            <p className="ft-label ft-quiet kit-proof__from">
              Prepared by {SENDER}, web designer <TextLink href="#proof">Write to Dana</TextLink>
            </p>
          </div>
          <div className="kit-proof__head">
            <p className="ft-body-l ft-quiet">For {SAGUARO.name}</p>
            <h2 className="ft-sign-l">Your site on a phone, today and rebuilt</h2>
          </div>
          <ProofStage
            capture={{ kind: "ready", src: "/brand/sample-today.jpg", alt: "saguaroplumbing.com on a 390 px phone screen" }}
            snags={SNAGS}
            couldBe={SAGUARO}
            couldBeSpec={KIT_SPECS[SAGUARO.name]}
            sender={SENDER}
            contact={CONTACT}
            demo
          />
          <p className="ft-small ft-quiet kit-proof__sign">
            <Mark size={22} />
            Made with Frontage
          </p>
        </div>
      </Street>

      {/* ---------- the could-be family ---------- */}
      <section className="ft-yellow kit-family">
        <div className="kit-wrap kit-family__row">
          {KIT_BUSINESSES.map((b) => (
            <figure key={b.name} className="kit-family__item">
              <Phone light="lit" scale={0.62} scroll label={`${b.name} rebuilt`}>
                <CouldBe data={b} spec={KIT_SPECS[b.name]} />
              </Phone>
            </figure>
          ))}
        </div>
      </section>

      {/* ---------- parts in every state ---------- */}
      <Street pavement={0} seed={2} className="kit-parts">
        <div className="kit-wrap kit-parts__grid">
          <div className="kit-parts__replies">
            {(["idle", "sending-want", "want", "declined", "failed-want"] as const).map((s) => (
              <div key={s} className="kit-panel">
                <Reply sender={SENDER} contact={CONTACT} initial={s} demo />
              </div>
            ))}
          </div>
          <div className="kit-parts__captures">
            <Phone light="dim" scale={0.5} label="Capture in progress">
              <CaptureScreen state={{ kind: "capturing", host: "saguaroplumbing.com", step: 1 }} />
            </Phone>
            <Phone light="dim" scale={0.5} label="Capture failed">
              <CaptureScreen state={{ kind: "failed", host: "valleyrooter.com", reason: "The site took longer than 20 seconds to answer. Its server may be down right now." }} />
            </Phone>
            <Phone light="dim" scale={0.5} label="No website">
              <CaptureScreen
                state={{ kind: "none", title: "No website", reason: "Searching for Desert Rose Plumbing on a phone finds only its Google listing." }}
              />
            </Phone>
          </div>
          <div className="kit-parts__controls">
            <ButtonsOn surface="field" />
            <ButtonsOn surface="sheet" />
            <ButtonsOn surface="yellow" />
            <div className="kit-parts__misc">
              <KitSwitches />
              <p className="ft-body">
                <TextLink href="#chat">How Frontage finds leads</TextLink>
                <span className="kit-gap" />
                <TextLink href="#chat" force="hover">
                  How Frontage finds leads
                </TextLink>
                <span className="kit-gap" />
                <TextLink href="#chat" force="focus">
                  How Frontage finds leads
                </TextLink>
              </p>
              <p className="ft-body kit-icons">
                {(["phone", "clock", "pin", "star", "check", "calendar", "eye", "alert", "retry", "letter", "door"] as const).map((n) => (
                  <Icon key={n} name={n} />
                ))}
              </p>
            </div>
          </div>
        </div>
      </Street>

      {/* ---------- the inks and the type, at the foot of the sheet ---------- */}
      <footer className="ft-sheet kit-foot">
        <div className="kit-wrap kit-type">
          {TYPE.map((t) => (
            <div key={t.role} className="kit-type__row">
              <span className={t.cls}>{t.sample}</span>
              <span className="ft-small ft-quiet kit-type__spec">
                {t.role}
                <br />
                {t.spec}
              </span>
            </div>
          ))}
        </div>
        <div className="kit-bar" role="list" aria-label="Inks">
          {INKS.map((i) => (
            <div key={i.name} role="listitem" className="kit-bar__ink" style={{ flexGrow: i.w, background: i.hex, color: i.ink === "ink" ? "#0d1a52" : "#f8f3e6" }}>
              <span className="ft-label">{i.name}</span>
              <span className="ft-small">{i.hex}</span>
            </div>
          ))}
        </div>
      </footer>
    </main>
  );
}
