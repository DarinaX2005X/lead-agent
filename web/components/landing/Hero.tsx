// The opening shot: the name at poster scale fills the width of the press-blue table; under it the slogan,
// the first request and the one action; on the right a real proof, today's phone capture with its ringed
// fault standing behind and the same business rebuilt in yellow crop corners in front, both cut by the
// sheet that slides over the bottom of the frame.
import { ButtonLink } from "@/components/ui/Button";
import { Phone } from "@/components/ui/Phone";
import { CaptureScreen } from "@/components/ui/Capture";
import { CouldBe } from "@/components/ui/CouldBe";
import { CopyRequest } from "./CopyRequest";
import { AGENT_URL } from "./config";
import type { LandingProof } from "./data";

export function Hero({ proof }: { proof: LandingProof | null }) {
  return (
    <section className="lp-hero ft-field" id="top" aria-labelledby="lp-name">
      <span className="lp-hero__sentinel" data-head-sentinel aria-hidden="true" />
      <div className="lp-wrap lp-hero__stage">
        <h1 className="ft-display lp-hero__name" id="lp-name">
          Frontage
        </h1>
        <div className="lp-hero__words">
          <p className="ft-sign-m lp-hero__line">Find the local businesses that need your work, and show each owner what their site could be</p>
          <p className="ft-body-l ft-quiet">An agent for freelance web designers, in ASI:One.</p>
          <div className="lp-hero__act">
            <CopyRequest />
            <div className="lp-hero__go">
              <ButtonLink href={AGENT_URL} target="_blank" rel="noopener" className="lp-go">
                Open Frontage in ASI:One
              </ButtonLink>
              {proof ? (
                <ButtonLink href={`/p/${proof.slug}`} variant="quiet" className="lp-hero__see">
                  See a real proof page
                </ButtonLink>
              ) : null}
            </div>
            <p className="ft-small ft-quiet">Chatting needs a free ASI:One sign-in.</p>
          </div>
        </div>
        {proof?.shot ? (
          <div className="lp-hero__pair">
            <div className="lp-hero__today">
              <Phone light="dim" scale={0.6} label={`${proof.host} on a phone today, with its faults marked`}>
                <CaptureScreen state={{ kind: "ready", src: proof.shot, alt: `${proof.host} on a 390 px phone screen, as Chrome showed it` }} snags={proof.snags} />
              </Phone>
            </div>
            <div className="lp-hero__could">
              <p className="lp-hero__tag lp-hero__tag--could ft-sign-s">Could be</p>
              <Phone light="lit" scale={0.74} label={`${proof.name} rebuilt from its own details`}>
                {proof.couldShot ? (
                  <img className="ft-screen__today" src={proof.couldShot} alt="" />
                ) : (
                  <div className="lp-inert" inert>
                    <CouldBe data={proof.couldBe} spec={proof.spec} />
                  </div>
                )}
              </Phone>
            </div>
            <p className="lp-hero__tag lp-hero__tag--today ft-sign-s">Today</p>
            {/* the pair itself opens the same page as "See a real proof page"; one tab stop is enough */}
            <a className="lp-hero__pairlink" href={`/p/${proof.slug}`} tabIndex={-1} aria-hidden="true" />
          </div>
        ) : null}
      </div>
    </section>
  );
}
