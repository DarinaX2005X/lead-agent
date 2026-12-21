// The pinned header: a strip of the press-blue table that stays over everything passing under it.
// At the top it is part of the opening; once the opening has scrolled away it takes the table's deeper
// blue and its shadow falls on what passes below (data-scrolled, set by LandingLife). The same header
// stands on /work, so its links are site addresses, not anchors of one page.
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Mark";
import { AGENT_URL, VOTE_URL } from "./config";

// `solid`: a page without the landing's opening (/work) keeps the deep strip from the start.
export function Header({ current, solid }: { current?: "work"; solid?: boolean }) {
  return (
    <header className="lp-head" data-scrolled={solid ? "true" : "false"}>
      <div className="lp-wrap lp-head__row">
        <Link className="lp-head__home" href="/" aria-label="Frontage, home">
          <Logo size={26} />
        </Link>
        <nav className="lp-head__nav" aria-label="Site">
          <ButtonLink href="/#how" variant="quiet" size="s">
            How it works
          </ButtonLink>
          <ButtonLink href="/work" variant="quiet" size="s" aria-current={current === "work" ? "page" : undefined}>
            Redesigns
          </ButtonLink>
        </nav>
        <ButtonLink href={VOTE_URL} target="_blank" rel="noopener" size="s" variant="plain" className="lp-vote-btn lp-head__vote">
          Vote for Frontage
        </ButtonLink>
        <ButtonLink href={AGENT_URL} target="_blank" rel="noopener" size="s" className="lp-head__go">
          Open in ASI:One
        </ButtonLink>
      </div>
    </header>
  );
}
