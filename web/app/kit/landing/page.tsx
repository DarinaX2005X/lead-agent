import { Logo } from "@/components/ui/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { Phone } from "@/components/ui/Phone";
import { Tape } from "@/components/ui/Tape";
import { saguaroMarks } from "../samples";
import s from "./landing.module.css";

/* The landing's first screen as a composed shot: the street at dusk, the name
   on the fascia, one action, and the object: a phone with a local site on it
   and the yellow blade pulled across the whole frame in front of it. */
export default function LandingShot() {
  return (
    <main className={`on-night grain ${s.page}`}>
      <header className={s.header}>
        <div className={`frame ${s.headerInner}`}>
          <Logo size={20} />
          <nav className={s.links} aria-label="Sections">
            <a href="#">What it finds</a>
            <a href="#">The proof page</a>
            <a href="#">What it never does</a>
          </nav>
          <ButtonLink href="#" size="sm">
            Open in ASI:One
          </ButtonLink>
        </div>
      </header>

      <section className={s.hero}>
        <div className={`frame ${s.grid}`}>
          <div className={s.text}>
            <h1 className={`t-fascia ${s.name}`}>Frontage</h1>
            <p className={`t-headline ${s.slogan}`}>Find local clients, and show them what their customers see</p>
            <p className={`t-body ${s.desc}`}>
              Tell the agent what you sell and where. It finds businesses that need it, each with one measured reason,
              and turns any of them into a page you can send the owner.
            </p>
            <ButtonLink href="#" className={s.cta}>
              Open Frontage in ASI:One
            </ButtonLink>
          </div>
          <div className={s.object}>
            <p className={`${s.reading} ${s.readingNarrow}`} aria-hidden>
              <span className="t-reading">6.4</span>
              <span className={s.unit}>s before anything shows</span>
            </p>
            <Phone
              src="/brand/sample/capture-saguaro.png"
              alt="A plumber's website on a phone: a desktop page shrunk to fit"
              marks={saguaroMarks.slice(0, 2)}
              width={300}
              className={s.phone}
            />
            <p className={`t-small ${s.note}`}>Illustration with a made-up plumber&apos;s site</p>
          </div>
        </div>
        <div className={s.blade}>
          <Tape value={6.4} label="Time until anything shows on the phone" ranges={false} printed={false} />
          <p className={`${s.reading} ${s.readingWide}`}>
            <span className="t-reading">6.4</span>
            <span className={s.unit}>s before anything shows</span>
          </p>
        </div>
      </section>
    </main>
  );
}
