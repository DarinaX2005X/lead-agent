import { Archivo } from "next/font/google";

/* One family, the width axis is the voice: wide for the fascia (names),
   normal for reading and acting, condensed for what is printed on the tape. */
export const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
  variable: "--font-archivo",
  adjustFontFallback: false,
  fallback: ["Arial", "Helvetica", "sans-serif"],
});
