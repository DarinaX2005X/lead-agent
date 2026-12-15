// /work: the best real redesigns next to the sites they came from, for designers deciding whether to use
// Frontage and for judges. Public, no sign-in; the records are read live inside Suspense (app/work/data.ts).
//
// Built with Shelled (app.shelled.ai, signed-in session, project "Public Gallery Page At Work") from one
// prompt with the data contract, the kit tokens and acceptance checks, plus two follow-ups; Shelled ran
// typecheck and build in its sandbox. Changed on import, and why:
// - the page stands on the kit's field (class ft-field: key light and grain) instead of a flat colour;
// - the "Made with Frontage" signature is one inline group (wk-sign) so the mark sits beside its words;
// - the home link is next/link (the repo's lint rule rejects a plain <a> to "/");
// - formatting only otherwise.
import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AGENT_URL } from "@/components/landing/config";
import { loadWork } from "./data";
import WorkGallery from "@/components/work/WorkGallery";
import { ButtonLink, TextLink } from "@/components/ui/Button";
import { Logo, Mark } from "@/components/ui/Mark";
import "@/components/work/work.css";

export const metadata: Metadata = {
  title: "Work: sites Frontage rebuilt for real businesses",
  description: "See real local business websites alongside the clearer Frontage redesigns built for them.",
};

async function Gallery() {
  const items = await loadWork();
  return <WorkGallery items={items} />;
}

export default function WorkPage() {
  return (
    <main className="ft-field wk-field">
      <div className="wk-shell">
        <header className="wk-header">
          <Link href="/" aria-label="Frontage home">
            <Logo size={28} />
          </Link>
          <ButtonLink href={AGENT_URL} variant="paint" size="s" target="_blank" rel="noopener">
            Open Frontage in ASI:One
          </ButtonLink>
        </header>
        <section className="wk-opening">
          <h1 className="ft-sign-l">Sites Frontage rebuilt for real businesses</h1>
          <p className="ft-body-l ft-quiet">
            Each one is a real local business the agent found. Its site today, as Chrome captured it, stands next to the redesign built from the
            business&apos;s own words and photos. Open any of them to see the page the owner received.
          </p>
        </section>
        <Suspense fallback={<p className="ft-title">Loading the work</p>}>
          <Gallery />
        </Suspense>
      </div>
      <footer className="wk-footer">
        <div className="wk-shell wk-footer__inner">
          <span className="wk-sign ft-label">
            <Mark size={22} /> Made with Frontage
          </span>
          <TextLink href="/">What Frontage does</TextLink>
        </div>
      </footer>
    </main>
  );
}
