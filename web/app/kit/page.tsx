import { Logo } from "@/components/ui/Logo";
import { TextLink } from "@/components/ui/Button";
import s from "./index.module.css";

const SHOTS = [
  {
    href: "/kit/landing",
    name: "Landing, first screen",
    note: "The street at dusk, the name on the fascia, one action, the phone with the blade pulled across the frame.",
    w: 1440,
    h: 900,
  },
  {
    href: "/kit/proof",
    name: "Proof page",
    note: "The owner's name, today beside could be, the sender with the one-tap answer, then the readings on the tape.",
    w: 1440,
    h: 1500,
    more: [
      { href: "/kit/proof/capturing", label: "While capturing" },
      { href: "/kit/proof/no-site", label: "No website" },
    ],
  },
  {
    href: "/kit/could-be",
    name: "Could be, opened on a phone",
    note: "A dentist rebuilt from the listing, reviews and site, as the owner sees it on their own phone.",
    w: 390,
    h: 844,
  },
];

export default function KitIndex() {
  return (
    <main className={`grain ${s.page}`}>
      <header className={`frame ${s.head}`}>
        <Logo size={24} />
        <nav className={s.nav} aria-label="Kit">
          <TextLink href="/kit/parts">Parts and tokens</TextLink>
        </nav>
      </header>
      <div className={`frame ${s.intro}`}>
        <h1 className="t-title">Three screens composed to the bar</h1>
        <p className="t-body quiet">
          Build new screens the way these are built: one subject, the tape only where something was measured, the rest
          quiet. Every part on them lives in components/ui.
        </p>
      </div>
      <div className={`frame ${s.shots}`}>
        {SHOTS.map((shot) => (
          <section key={shot.href} className={s.shot} data-phone={shot.w < 500 || undefined}>
            <a href={shot.href} className={s.window} style={{ aspectRatio: `${shot.w} / ${Math.min(shot.h, shot.w < 500 ? shot.h : 900)}` }}>
              <iframe
                src={shot.href}
                title={shot.name}
                loading="lazy"
                tabIndex={-1}
                style={{ width: shot.w, height: shot.h }}
                className={s.frame}
                data-w={shot.w}
              />
            </a>
            <div className={s.caption}>
              <h2 className="t-name">
                <a href={shot.href} className={s.title}>
                  {shot.name}
                </a>
              </h2>
              <p className="t-body quiet">{shot.note}</p>
              {shot.more ? (
                <p className={s.more}>
                  {shot.more.map((m) => (
                    <TextLink key={m.href} href={m.href}>
                      {m.label}
                    </TextLink>
                  ))}
                </p>
              ) : null}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
