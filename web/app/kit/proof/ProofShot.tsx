import { Phone } from "@/components/ui/Phone";
import { CouldBe } from "@/components/ui/CouldBe";
import { Tape } from "@/components/ui/Tape";
import { Reading, Finding } from "@/components/ui/Reading";
import { Sender } from "@/components/ui/Sender";
import { TextLink } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { dana, saguaro, saguaroMarks } from "../samples";
import s from "./proof.module.css";

type ProofState = "measured" | "capturing" | "no-site";

/* The proof page composed, as a shot for builders: the owner's name on the
   fascia, today beside could-be as the subject, the sender and the answer at
   hand, the readings on the tape below, then how it was measured. */
export function ProofShot({ state = "measured" }: { state?: ProofState }) {
  const biz = state === "no-site" ? { ...saguaro, name: "Ocotillo Rooter", area: "Mesa", phone: "(480) 555-0122", rating: 4.7, reviewCount: 96, summary: undefined, services: ["Drain cleaning", "Sewer line repair", "Water heaters"] } : saguaro;
  const site = "saguaropipe.com";
  return (
    <main className={`${s.page} grain`}>
      <header className={`frame ${s.head}`}>
        <p className={s.from}>
          From <strong>{dana.name}</strong>, web designer in Phoenix
        </p>
        <p className="t-small hint">14 December 2026</p>
      </header>

      <section className={`frame ${s.opening}`}>
        <h1 className={`t-fascia ${s.fascia}`}>{biz.name}</h1>
        <p className={`t-title ${s.sentence}`}>
          {state === "no-site" ? (
            <>Here is what people find when they look up {biz.name} on a phone today, and the site it could have.</>
          ) : (
            <>
              Here is how {site} looks on a phone today, and how it could look.
            </>
          )}
        </p>
      </section>

      <section className={`frame ${s.stage}`} aria-label="Today and could be">
        <figure className={s.today}>
          <figcaption className={s.caption}>
            <span className="t-label">Today</span>
            <span className="t-small quiet">
              {state === "no-site" ? "Their Google listing" : "Chrome on a 390 px phone screen, 10:42"}
            </span>
          </figcaption>
          {state === "measured" ? (
            <Phone
              src="/brand/sample/capture-saguaro.png"
              alt={`${site} on a phone: a desktop page shrunk to fit, the menu cut off at the right`}
              marks={saguaroMarks}
              width={320}
            />
          ) : state === "capturing" ? (
            <Phone state="capturing" stage={`Opening ${site}`} width={320} />
          ) : (
            <Phone
              state="no-site"
              listing={{ name: biz.name, category: "Plumber in Mesa", rating: 4.7, reviews: 96, phone: "(480) 555-0122" }}
              width={320}
            />
          )}
        </figure>

        <figure className={s.could}>
          <figcaption className={s.caption}>
            <span className="t-label">Could be</span>
            <span className="t-small quiet">Built from your listing, reviews and site</span>
          </figcaption>
          <Phone kind="live" width={320}>
            <CouldBe biz={biz} />
          </Phone>
          <TextLink href="#" className={s.open}>
            Open it on your phone
          </TextLink>
        </figure>

        <div className={s.side}>
          <Sender sender={dana} business={biz.name} />
        </div>
      </section>

      {state === "measured" ? (
        <section className={`frame ${s.readings}`} aria-labelledby="measured">
          <h2 id="measured" className="t-title">
            What a customer meets on a phone
          </h2>
          <div className={s.speed}>
            <Reading
              label="First thing visible"
              value="6.4"
              unit="s"
              tone="fault"
              meaning={
                <>
                  <strong>Slow.</strong> Google counts under 2.5 seconds as good. Many people on a phone give up before 3.
                </>
              }
            />
            <Tape value={6.4} label="First thing visible" rangeSource="Google's guidance for page speed" />
          </div>
          <div className={s.findings}>
            <Finding
              reason="not-mobile"
              fact="The page is built for a computer screen"
              meaning="A phone shrinks it to fit, so the text shows at about 5 px and every tap needs a zoom first."
            />
            <Finding
              reason="tap-targets"
              fact="The menu runs off the right edge"
              meaning="Contact Us is cut in half, so a customer cannot reach it without dragging the page."
            />
            <Finding
              reason="outdated"
              fact="© 2016 in the footer, coupons that expired in 2016"
              meaning="Customers take an old date as a sign the business may have closed."
            />
            <Finding
              reason="no-booking"
              fact="No way to ask for a quote that works on a phone"
              meaning="The only form has fields too small to type into."
            />
          </div>
        </section>
      ) : state === "capturing" ? (
        <section className={`frame ${s.readings}`} aria-labelledby="measured">
          <h2 id="measured" className="t-title">
            What a customer meets on a phone
          </h2>
          <div className={s.speed}>
            <div className={s.slot} aria-hidden />
            <Tape state="running" label="First thing visible" stage={`Measuring how fast ${site} shows`} />
          </div>
          <p className="t-body quiet">This page fills in by itself in a few seconds.</p>
        </section>
      ) : (
        <section className={`frame ${s.readings}`} aria-labelledby="measured">
          <h2 id="measured" className="t-title">
            What a customer meets on a phone
          </h2>
          <div className={s.findings}>
            <Finding
              reason="no-site"
              fact="No website on the Google listing"
              meaning="96 people left reviews, but someone deciding between plumbers has no page to see your services or prices."
            />
            <Finding
              reason="no-booking"
              fact="The only way in is a phone call"
              meaning="People searching late in the evening often want to send a request and hear back in the morning."
            />
          </div>
        </section>
      )}

      <section className={`frame ${s.how}`}>
        <dl className={s.method}>
          <div>
            <dt>How it was measured</dt>
            <dd>
              {state === "no-site"
                ? "Read from the public Google listing on 14 December 2026."
                : `Opened ${site} in Chrome on a 390 px wide screen on 14 December 2026 at 10:42 Phoenix time.`}
            </dd>
          </div>
          <div>
            <dt>What this page holds</dt>
            <dd>Only what anyone can see on your site and your Google listing. Nothing here is private.</dd>
          </div>
        </dl>
        <TextLink href="#">Ask to remove this page</TextLink>
      </section>

      <footer className={`frame ${s.foot}`}>
        <Logo size={16} />
        <p className="t-small quiet">
          {dana.name} made this page with Frontage, an agent that helps designers find local businesses to work with.
        </p>
      </footer>
    </main>
  );
}
