// How it works, as the conversation itself on a paper sheet laid over the table: the request, the agent's
// list (a real search, its businesses read live from Google Maps), "pitch 3", and the reply with the proof
// page and the email. The notes stand beside the turn they explain. Each turn arrives when it scrolls in.
import { Avatar } from "@/components/ui/Mark";
import { LeadRow, Front } from "@/components/ui/Lead";
import { Icon } from "@/components/ui/Icon";
import type { LandingData, LandingProof } from "./data";

function Agent({ children }: { children: React.ReactNode }) {
  return (
    <div className="lp-turn" data-from="agent" data-play>
      <div className="lp-turn__who">
        <span className="lp-turn__avatar">
          <Avatar size={40} title="Frontage" />
        </span>
        <span className="ft-label">Frontage</span>
      </div>
      <div className="lp-turn__body">{children}</div>
    </div>
  );
}

function You({ children }: { children: React.ReactNode }) {
  return (
    <div className="lp-turn" data-from="you" data-play>
      <p className="lp-bubble ft-body-l">{children}</p>
    </div>
  );
}

export function Talk({ search, hero, children }: { search: NonNullable<LandingData["search"]>; hero: LandingProof; children?: React.ReactNode }) {
  const n = search.heroN ?? 3;
  const picked = search.leads.find((l) => l.n === n);
  const top = hero.finding;
  return (
    <section className="lp-talk" id="how" aria-labelledby="lp-talk-title">
      <div className="lp-talk__sheet ft-sheet">
        <div className="lp-wrap">
          {children}
          <header className="lp-talk__head">
            <h2 className="ft-sign-l" id="lp-talk-title">
              You say what you sell and where, and it finds who needs it
            </h2>
            <p className="ft-body-l ft-quiet">
              Below is a real conversation about {search.niche} in {search.city}. Each business comes with one reason you can check yourself and a first line for
              your email.
            </p>
          </header>

          <div className="lp-beat">
            <div className="lp-beat__turns">
              <You>
                I sell {search.offer}, find {search.niche} in {search.town} who need one
              </You>
              <Agent>
                <p className="ft-title">
                  {search.leads.length} {search.niche} in {search.city} that could use {search.offer}
                </p>
                <ol className="ft-leads lp-leads">
                  {search.leads.map((l) => (
                    <LeadRow key={l.n} lead={l} current={l.n === n} />
                  ))}
                </ol>
                {picked?.opener ? (
                  <div className="lp-opener">
                    <p className="ft-label ft-quiet">First line for number {n}</p>
                    <p className="ft-body">
                      <q>{picked.opener}</q>
                    </p>
                  </div>
                ) : null}
                <p className="ft-small ft-quiet">Business data: Google Maps.</p>
              </Agent>
            </div>
            <aside className="lp-beat__note" data-play>
              <span className="lp-note__sign lp-note__ring" aria-hidden="true" />
              <h3 className="ft-title">One reason each, found on their real site</h3>
              <p className="ft-body ft-quiet">
                Frontage reads each business on Google Maps and opens its website, then puts first the ones that need what you sell the most: no site at all, a
                site that breaks on phones, a footer that still shows a year long gone.
              </p>
            </aside>
          </div>

          <div className="lp-beat">
            <div className="lp-beat__turns">
              <You>pitch {n}</You>
              <Agent>
                <p className="ft-body-l">
                  <b>Proof page for {hero.name} is ready:</b>{" "}
                  <a className="ft-link" href={`/p/${hero.slug}`}>
                    open it
                  </a>
                  . I opened {hero.host} on a phone in Chrome{hero.openMs ? ` (it took ${(hero.openMs / 1000).toFixed(1)} s to open)` : ""} and put it next to the same
                  business rebuilt.
                </p>
                {top ? (
                  <p className="ft-body">
                    <b>Lead with this:</b> {top.title}. {top.fact}
                  </p>
                ) : null}
                {hero.emailSubject ? (
                  <div className="lp-letter">
                    <Icon name="letter" />
                    <div>
                      <p className="ft-label ft-quiet">Email, ready to send</p>
                      <p className="ft-title">{hero.emailSubject}</p>
                    </div>
                  </div>
                ) : null}
                <p className="ft-body">
                  Say <b>&ldquo;how are my pitches?&rdquo;</b> later to see who opened it and who answered.
                </p>
              </Agent>
            </div>
            <aside className="lp-beat__note" data-play>
              <span className="lp-note__sign" aria-hidden="true">
                <Front lit size={44} />
              </span>
              <h3 className="ft-title">Pitch {n} turns a lead into a page for the owner</h3>
              <p className="ft-body ft-quiet">
                Frontage opens the site in a real browser, marks what a customer runs into, rebuilds the business from its own details and writes the email that
                links to the page.
              </p>
            </aside>
          </div>
        </div>
      </div>
    </section>
  );
}
