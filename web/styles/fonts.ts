// Frontage type: one family, Bricolage Grotesque (variable weight, width and optical size), in two voices.
// The display voice is weight 800 at width 75 to 82 and optical size 96, where its ink traps open: a face made
// for print, for a product whose object is a proof. The reading voice is weight 400/600 at width 100, optical size 14.
// The could-be pages choose among more faces (lib/couldbe/spec.ts TYPES). They are declared here with preload off:
// the browser downloads a face only when a page actually uses it.
import { Archivo, Bricolage_Grotesque, Barlow, Barlow_Condensed, Nunito, Jost, Schibsted_Grotesk } from "next/font/google";

export const bricolage = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  axes: ["wdth", "opsz"],
  variable: "--font-bricolage",
  display: "swap",
});
// Archivo stays: the could-be "sign" pairing uses it. Kept under this name for pages that import it.
export const archivo = Archivo({
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
  preload: false,
});
const barlow = Barlow({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-barlow", display: "swap", preload: false });
const barlowCondensed = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-barlow-condensed", display: "swap", preload: false });
const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito", display: "swap", preload: false });
const jost = Jost({ subsets: ["latin"], variable: "--font-jost", display: "swap", preload: false });
const schibsted = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-schibsted", display: "swap", preload: false });

// Put on <html>: every route can render any could-be page.
export const fontVariables = [bricolage, archivo, barlow, barlowCondensed, nunito, jost, schibsted].map((f) => f.variable).join(" ");
