// The landing at the root: what Frontage is, a real proof it made, how a conversation with it goes,
// the real browser behind each pitch, more real proof pages, the owner's answer, and the way in.
// Sections and their data live in components/landing; values come from the kit's tokens.
import type { Metadata } from "next";
import Script from "next/script";
import { loadLanding } from "@/components/landing/data";
import { Header } from "@/components/landing/Header";
import { Hero } from "@/components/landing/Hero";
import { Talk } from "@/components/landing/Talk";
import { ScoreSite } from "@/components/landing/FirstRequest";
import { Scan } from "@/components/landing/Scan";
import { Proofs } from "@/components/landing/Proofs";
import { Owner } from "@/components/landing/Owner";
import { Closing, Footer } from "@/components/landing/Ending";
import { LandingLife } from "@/components/landing/LandingLife";
import "@/components/landing/landing.css";

// Same rule as lib/pitch/run baseUrl(), without importing the pitch runner into the page.
function siteUrl(): string {
  const fromEnv = process.env.PUBLIC_BASE_URL?.trim();
  if (fromEnv && !/lead-agent\.vercel\.app/.test(fromEnv)) return fromEnv.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "https://lead-agent-mu.vercel.app";
}

const title = "Frontage: find local businesses that need a new website";
const description =
  "An agent in ASI:One for freelance web designers. It finds local businesses whose sites are letting them down, gives one reason for each, and builds a page that shows the owner their site today next to the same business rebuilt.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title,
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title,
    description,
    type: "website",
    url: "/",
    siteName: "Frontage",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Frontage: a business site on a phone today, and the same business rebuilt" }],
  },
  twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
};

export default async function Home() {
  const data = await loadLanding();
  return (
    <div className="lp">
      <Header />
      <main>
        <Hero proof={data.hero} />
        {data.search && data.hero && data.search.leads.length ? (
          <Talk search={data.search} hero={data.hero}>
            <ScoreSite host={data.hero.host} />
          </Talk>
        ) : (
          <section className="lp-talk" aria-label="Score a site">
            <span id="how" />
            <div className="lp-talk__sheet ft-sheet">
              <div className="lp-wrap">
                <ScoreSite host={data.hero?.host} />
              </div>
            </div>
          </section>
        )}
        {data.hero ? <Scan proof={data.hero} /> : null}
        <Proofs proofs={data.proofs} />
        <Owner business={data.hero?.name ?? "a local business"} />
        <Closing />
      </main>
      <Footer />
      <LandingLife />
      {/* the Merry Shipmas web user counter: only on the marketing pages (/ and /work), never on /p, /e or API routes */}
      <Script src="https://app.merryshipmas.com/u.js" data-project="frontage" strategy="afterInteractive" />
    </div>
  );
}
