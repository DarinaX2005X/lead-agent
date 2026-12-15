import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/styles/fonts";
import "./globals.css";
import { Suspense } from "react";
import { UserCounter } from "@/components/UserCounter";

export const metadata: Metadata = {
  title: "Frontage",
  description:
    "Frontage finds local businesses whose websites are letting them down, and builds each one a page that shows the owner their site on a phone today next to the same business rebuilt.",
  icons: {
    icon: [
      { url: "/brand/avatar.svg", type: "image/svg+xml" },
      { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: "/brand/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b1c7c",
};

// Every route stands on the Frontage field with the font variables and the shared styles.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fontVariables} h-full`}>
      <body className="ft-root min-h-full flex flex-col">
        {children}
        {/* the hackathon's web user counter, after the page is interactive; not on the editor or the could-be route */}
        <Suspense fallback={null}>
          <UserCounter />
        </Suspense>
      </body>
    </html>
  );
}
