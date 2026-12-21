// The ending: the first message and the action that sends it beside the split storefront at poster scale,
// and the footer, the deep end of the table that holds every link, how the product is built and a word for
// owners who arrived from their page.
import { ButtonLink, TextLink } from "@/components/ui/Button";
import { Logo, Mark } from "@/components/ui/Mark";
import { CopyRequest } from "./CopyRequest";
import { AGENT_URL, AUDITOR_URL, HERO_SLUG, SOURCE_URL, VOTE_URL } from "./config";

// The opening's pair: there the name stands at poster scale, here the split storefront does, half as it is
// today and half as it could be, standing on the footer's deep band, with the first message beside it.
export function Closing() {
  return (
    <section className="lp-close ft-field" aria-labelledby="lp-close-title">
      <div className="lp-wrap lp-close__grid">
        <div className="lp-close__words">
          <h2 className="ft-sign-l" id="lp-close-title">
            Send this first, then swap in your own trade and city
          </h2>
          <CopyRequest wide />
          <div className="lp-close__go">
            <ButtonLink href={AGENT_URL} target="_blank" rel="noopener" className="lp-go">
              Open Frontage in ASI:One
            </ButtonLink>
            <ButtonLink href={VOTE_URL} target="_blank" rel="noopener" variant="plain" className="lp-vote-btn">
              Vote for Frontage
            </ButtonLink>
          </div>
          <p className="ft-small ft-quiet">
            ASI:One is the chat app of Fetch.ai. It asks for a free sign-in before your first message.
            <br />
            Frontage is in the People&rsquo;s Choice vote at Merry Shipmas. If you like it, you can vote for it.
          </p>
        </div>
        <div className="lp-close__front" aria-hidden="true">
          <Mark size={560} />
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="lp-foot">
      <div className="lp-wrap lp-foot__grid">
        <div className="lp-foot__brand">
          <Logo size={34} />
          <p className="ft-body ft-quiet">
            Frontage finds local businesses whose websites are letting them down, and builds each one a page that shows the owner their site on a phone today next
            to the same business rebuilt.
          </p>
        </div>
        <nav className="lp-foot__col lp-foot__col--use" aria-labelledby="lp-foot-use">
          <h2 className="ft-label ft-quiet" id="lp-foot-use">
            Use it
          </h2>
          <ul>
            <li>
              <TextLink href={AGENT_URL} target="_blank" rel="noopener">
                Open Frontage in ASI:One
              </TextLink>
            </li>
            <li>
              <TextLink href={AUDITOR_URL} target="_blank" rel="noopener">
                Open Frontage Site Auditor
              </TextLink>
            </li>
            <li>
              <TextLink href={VOTE_URL} target="_blank" rel="noopener">
                Vote for Frontage in Merry Shipmas
              </TextLink>
            </li>
            <li>
              <TextLink href="/#how">How it works</TextLink>
            </li>
            <li>
              <TextLink href="/work">Redesigns for real businesses</TextLink>
            </li>
            <li>
              <TextLink href={`/p/${HERO_SLUG}`}>One proof page, start to end</TextLink>
            </li>
          </ul>
        </nav>
        <div className="lp-foot__col lp-foot__col--built">
          <h2 className="ft-label ft-quiet">How it is built</h2>
          <ul>
            <li className="ft-body">
              The agent runs on{" "}
              <TextLink href="https://agentverse.ai" target="_blank" rel="noopener">
                Fetch.ai Agentverse
              </TextLink>
            </li>
            <li className="ft-body">
              You chat with it in{" "}
              <TextLink href="https://asi1.ai" target="_blank" rel="noopener">
                ASI:One
              </TextLink>
            </li>
            <li>
              <TextLink href={SOURCE_URL} target="_blank" rel="noopener">
                Source code on GitHub
              </TextLink>
            </li>
            <li className="ft-body">Sites are opened in Chrome inside a Luxor sandbox</li>
            <li className="ft-body">Listings come from Google Maps or Overture Maps. Ratings and reviews come from Google Maps.</li>
          </ul>
        </div>
        <div className="lp-foot__col lp-foot__col--owner">
          <h2 className="ft-label ft-quiet">If a designer sent you a page</h2>
          <p className="ft-body ft-quiet">
            It was made for your business only and opens without a sign-in. You can answer the designer from it, or take it down with &ldquo;Ask to remove this
            page&rdquo; at its foot.
          </p>
        </div>
      </div>
    </footer>
  );
}
