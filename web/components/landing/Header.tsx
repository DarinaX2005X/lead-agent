// The pinned header: a strip of the press-blue table that stays over everything passing under it.
// At the top it is part of the opening; once the opening has scrolled away it takes the table's deeper
// blue and its shadow falls on what passes below (data-scrolled, set by LandingLife).
import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Mark";
import { AGENT_URL } from "./config";

export function Header() {
  return (
    <header className="lp-head" data-scrolled="false">
      <div className="lp-wrap lp-head__row">
        <a className="lp-head__home" href="#top" aria-label="Frontage, back to the top">
          <Logo size={26} />
        </a>
        <nav className="lp-head__nav" aria-label="Site">
          <ButtonLink href="#how" variant="quiet" size="s">
            How it works
          </ButtonLink>
          <ButtonLink href="#proofs" variant="quiet" size="s">
            Real proof pages
          </ButtonLink>
          <ButtonLink href="/work" variant="quiet" size="s">
            Redesigns
          </ButtonLink>
        </nav>
        <ButtonLink href={AGENT_URL} target="_blank" rel="noopener" size="s" className="lp-head__go">
          Open in ASI:One
        </ButtonLink>
      </div>
    </header>
  );
}
