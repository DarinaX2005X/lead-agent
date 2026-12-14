// The close-up: one phone, large and cut by the frame, where a real browser does its work, and beside it
// in plain words where that work happens (a Luxor sandbox) and where the agent lives (Fetch.ai's Agentverse),
// with the real faults the browser marked in the proofreader's margin list.
import { SnagList } from "@/components/ui/Capture";
import { CaptureScene } from "./CaptureScene";
import type { LandingProof } from "./data";

export function Scan({ proof }: { proof: LandingProof }) {
  return (
    <section className="lp-scan-sec ft-field" aria-labelledby="lp-scan-title">
      <div className="lp-wrap lp-scan-sec__grid">
        <div className="lp-scan-sec__words">
          <h2 className="ft-sign-l" id="lp-scan-title">
            A real browser opens their site on a phone
          </h2>
          <p className="ft-body-l">
            When you ask for a pitch, Frontage starts Chrome on a real computer in a Luxor sandbox and opens the business&rsquo;s site at the size of a phone. It
            measures what a customer would run into and circles each fault in red where it sits on the screen.
          </p>
          <p className="ft-body ft-quiet">
            Frontage itself is an agent on Fetch.ai&rsquo;s Agentverse. That is why it answers inside ASI:One like any other chat, with nothing to install.
          </p>
          {proof.snags.length ? (
            <div className="lp-scan-sec__snags">
              <p className="ft-label ft-quiet">What Chrome found on {proof.host}</p>
              <SnagList snags={proof.snags} />
            </div>
          ) : null}
        </div>
        {proof.shot ? (
          <div className="lp-scan-sec__stage" data-play>
            <CaptureScene host={proof.host} src={proof.shot} alt={`${proof.host} on a 390 px phone screen, as Chrome showed it`} snags={proof.snags} scale={1.12} />
          </div>
        ) : null}
      </div>
    </section>
  );
}
