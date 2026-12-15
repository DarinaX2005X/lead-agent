// The other side of the pitch, on the yellow field that belongs to "could be": the owner's phone at the foot
// of the proof page, where one tap answers, and what the freelancer can ask afterwards.
import { OwnerScene } from "./OwnerScene";

export function Owner({ business }: { business: string }) {
  return (
    <section className="lp-owner" aria-labelledby="lp-owner-title">
      <div className="lp-wrap lp-owner__grid">
        <div className="lp-owner__stage" data-play>
          <OwnerScene business={business} scale={0.84} />
        </div>
        <div className="lp-owner__words ft-yellow">
          <h2 className="ft-sign-xl" id="lp-owner-title">
            The owner answers with one tap
          </h2>
          <p className="ft-body-l">
            Every proof page ends with two buttons, &ldquo;I want this&rdquo; and &ldquo;Not interested&rdquo;. When an owner says yes, it is the first thing you
            read in your next reply from Frontage.
          </p>
          <div className="lp-owner__ask">
            <p className="lp-bubble lp-bubble--ink ft-body-l">how are my pitches?</p>
            <p className="ft-body">
              Ask this any time. Frontage goes through every page you sent and tells you how often it was opened, how long it was looked at and which button was
              pressed. Owners can leave contact details if they want to hear from you.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
