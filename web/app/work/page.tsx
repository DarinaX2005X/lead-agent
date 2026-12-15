// /work: every hand-picked redesign next to the site it came from, for designers deciding whether to use
// Frontage and for judges. Public, no sign-in; the records are read live inside Suspense (app/work/data.ts).
// It stands under the same site header and footer as the landing, whose "Pages it has made" section is
// the short version of this page and links here.
//
// First built with Shelled (app.shelled.ai, signed-in session, project "Public Gallery Page At Work") from
// one prompt with the data contract, the kit tokens and acceptance checks, plus two follow-ups; Shelled ran
// typecheck and build in its sandbox. Changed on import, and why:
// - the page stands on the kit's field (class ft-field: key light and grain) instead of a flat colour;
// - the site header and footer replace the page's own (the owner found no way back from /work);
// - the home link is next/link (the repo's lint rule rejects a plain <a> to "/").
import type { Metadata } from "next";
import Script from "next/script";
import { Suspense } from "react";
import { loadWork } from "./data";
import WorkGallery from "@/components/work/WorkGallery";
import { Header } from "@/components/landing/Header";
import { Footer } from "@/components/landing/Ending";
import "@/components/landing/landing.css";
import "@/components/work/work.css";

export const metadata: Metadata = {
  title: "Redesigns: sites Frontage rebuilt for real businesses",
  description: "Real local business websites next to the redesigns Frontage built for them, on a phone, a tablet and a desktop.",
};

async function Gallery() {
  const items = await loadWork();
  return <WorkGallery items={items} />;
}

export default function WorkPage() {
  return (
    <div className="lp">
      <Header current="work" solid />
      <main className="ft-field wk-field">
        <div className="wk-shell">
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
      </main>
      <Footer />
      {/* the Merry Shipmas web user counter: only on the marketing pages (/ and /work), never on /p, /e or API routes */}
      <Script src="https://app.merryshipmas.com/u.js" data-project="frontage" strategy="afterInteractive" />
    </div>
  );
}
