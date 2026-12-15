// The landing's short gallery: hand-picked proof pages (config PROOF_SLUGS), each laid on the table as
// its own object: what Frontage found, in plain words, and the two phones of that page (today behind,
// rebuilt in front) cut by the edge of the card. The rebuilt phone shows the published page's first screen
// as the studio's Chrome rendered it. The whole set, switchable between phone, tablet and desktop, is /work.
import { Phone } from "@/components/ui/Phone";
import { CaptureScreen } from "@/components/ui/Capture";
import { CouldBe } from "@/components/ui/CouldBe";
import { ButtonLink } from "@/components/ui/Button";
import type { LandingProof } from "./data";

function headline(p: LandingProof): string {
  return p.finding?.title ?? "Today and rebuilt";
}

function ProofCard({ p, size }: { p: LandingProof; size: "l" | "m" }) {
  const big = size === "l";
  return (
    <article className="lp-proof" data-size={size} data-kind={p.kind}>
      <div className="lp-proof__text">
        <p className="ft-label ft-quiet">{p.name}</p>
        <h3 className={big ? "ft-sign-m" : "ft-title lp-proof__title"}>{headline(p)}</h3>
        {p.finding?.fact ? <p className="ft-body ft-quiet lp-proof__line">{p.finding.fact}</p> : null}
        <a className="lp-proof__open ft-label" href={`/p/${p.slug}`}>
          Open the proof page<span className="lp-sr"> for {p.name}</span>
        </a>
      </div>
      <div className="lp-proof__pair" aria-hidden="true">
        <div className="lp-proof__today">
          <Phone light="dim" scale={big ? 0.7 : 0.42} label={`${p.name} today`}>
            {p.shot ? <CaptureScreen state={{ kind: "ready", src: p.shot, alt: "" }} snags={p.snags} /> : null}
          </Phone>
        </div>
        <div className="lp-proof__could">
          <Phone light="lit" scale={big ? 0.76 : 0.44} label={`${p.name} rebuilt`}>
            {p.couldShot ? (
              <img className="ft-screen__today" src={p.couldShot} alt="" />
            ) : (
              <div className="lp-inert" inert>
                <CouldBe data={p.couldBe} spec={p.spec} />
              </div>
            )}
          </Phone>
        </div>
      </div>
    </article>
  );
}

export function Proofs({ proofs }: { proofs: LandingProof[] }) {
  if (!proofs.length) return null;
  const [first, ...rest] = proofs;
  return (
    <section className="lp-proofs ft-field" id="proofs" aria-labelledby="lp-proofs-title">
      <div className="lp-wrap">
        <header className="lp-proofs__head">
          <h2 className="ft-sign-l" id="lp-proofs-title">
            Pages it has made for real businesses
          </h2>
          <p className="ft-body-l ft-quiet">
            Edit the words, photos and sections in your private editor. Then send the owner a link they can open without signing in. These are the pages owners see.
          </p>
        </header>
        <div className="lp-proofs__grid" data-count={proofs.length}>
          <ProofCard p={first} size="l" />
          {rest.length === 1 ? (
            <ProofCard p={rest[0]} size="l" />
          ) : rest.length ? (
            <div className="lp-proofs__side">
              {rest.map((p) => (
                <ProofCard key={p.slug} p={p} size="m" />
              ))}
            </div>
          ) : null}
        </div>
        <div className="lp-proofs__more">
          <ButtonLink href="/work" variant="plain">
            See all redesigns on phone, tablet and desktop
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
