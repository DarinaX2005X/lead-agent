// Real proof pages from production, each laid on the table as its own object: what Frontage found, in plain
// words, and the two phones of that page (today behind, rebuilt in front) cut by the edge of the card.
// The first is the largest; the card is one link to the page the owner received.
import { Phone } from "@/components/ui/Phone";
import { CaptureScreen } from "@/components/ui/Capture";
import { CouldBe } from "@/components/ui/CouldBe";
import type { LandingProof } from "./data";

function headline(p: LandingProof): string {
  if (p.kind === "no_site") return "No website at all";
  return p.finding?.title ?? "Today and rebuilt";
}

function line(p: LandingProof): string | null {
  if (p.kind === "no_site") return `A customer who searches for it on a phone finds only its Google listing.`;
  return p.finding?.fact ?? null;
}

function ProofCard({ p, size }: { p: LandingProof; size: "l" | "m" }) {
  const big = size === "l";
  return (
    <article className="lp-proof" data-size={size} data-kind={p.kind}>
      <div className="lp-proof__text">
        <p className="ft-label ft-quiet">{p.name}</p>
        <h3 className={big ? "ft-sign-m" : "ft-title lp-proof__title"}>{headline(p)}</h3>
        {line(p) ? <p className="ft-body ft-quiet lp-proof__line">{line(p)}</p> : null}
        <a className="lp-proof__open ft-label" href={`/p/${p.slug}`}>
          Open the proof page<span className="lp-sr"> for {p.name}</span>
        </a>
      </div>
      <div className="lp-proof__pair" aria-hidden="true">
        <div className="lp-proof__today">
          <Phone light="dim" scale={big ? 0.7 : 0.42} label={`${p.name} today`}>
            {p.shot ? (
              <CaptureScreen state={{ kind: "ready", src: p.shot, alt: "" }} snags={p.snags} />
            ) : (
              <CaptureScreen state={{ kind: "none", title: "No website", reason: `Searching for ${p.name} on a phone finds only its Google listing.` }} />
            )}
          </Phone>
        </div>
        <div className="lp-proof__could">
          <Phone light="lit" scale={big ? 0.76 : 0.44} label={`${p.name} rebuilt`}>
            <div className="lp-inert" inert>
              <CouldBe data={p.couldBe} spec={p.spec} />
            </div>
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
          <p className="ft-body-l ft-quiet">Each page is addressed to the owner and opens without a sign-in. Open one to see exactly what the owner sees.</p>
        </header>
        <div className="lp-proofs__grid">
          <ProofCard p={first} size="l" />
          {rest.length ? (
            <div className="lp-proofs__side">
              {rest.map((p) => (
                <ProofCard key={p.slug} p={p} size="m" />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
