import type { Metadata } from "next";
import type { ReactNode } from "react";
import { archivo } from "@/styles/fonts";
import "@/styles/tokens.css";
import "@/styles/base.css";

export const metadata: Metadata = {
  title: "Frontage kit",
  robots: { index: false, follow: false },
};

/* The kit sets the font on its own root until the app's root layout puts
   archivo.variable on <html>. */
export default function KitLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className={archivo.variable}
      style={{
        fontFamily: "var(--font-archivo), Arial, sans-serif",
        ["--font" as string]: "var(--font-archivo), Arial, Helvetica, sans-serif",
        ["--font-narrow" as string]: 'var(--font-archivo), "Arial Narrow", Arial, sans-serif',
        background: "var(--field)",
        color: "var(--ink)",
        minHeight: "100vh",
        fontVariationSettings: '"wdth" 100',
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1.55,
        fontSize: 17,
      }}
    >
      {children}
    </div>
  );
}
