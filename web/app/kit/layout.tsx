import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./kit.css";

export const metadata: Metadata = {
  title: "Frontage kit",
  robots: { index: false, follow: false },
};

// The root layout already carries the font, ft-root and frontage.css.
export default function KitLayout({ children }: { children: ReactNode }) {
  return <div className="kit">{children}</div>;
}
