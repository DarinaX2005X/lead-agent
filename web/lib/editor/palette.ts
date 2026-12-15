/**
 * lib/editor/palette.ts
 * Palette and type swap operations on a PageTemplate, using EditorContext concepts.
 *
 * setPalette(tpl, concept): maps the current concept's role colours to the
 *   chosen one's in :root and in literal hex.
 * setType(tpl, concept): swaps the two font families and the Google Fonts URL.
 */

import type { PageTemplate } from "@/lib/couldbe/html";
import type { Concept } from "./context";

// ---------------------------------------------------------------------------
// setPalette
// ---------------------------------------------------------------------------

/**
 * setPalette: replace :root CSS role variables with the chosen concept's gamut,
 * and also replace any literal occurrence of the old accent hex colour.
 */
export function setPalette(tpl: PageTemplate, concept: Concept): PageTemplate {
  let css = tpl.css;
  const g = concept.gamut;

  // Map CSS variable names to concept gamut fields
  const roleMap: Record<string, string> = {
    "--field": g.field,
    "--surface": g.surface,
    "--ink": g.ink,
    "--quiet": g.quiet,
    "--accent": g.accent,
    "--on-accent": g.on_accent,
  };

  for (const [prop, val] of Object.entries(roleMap)) {
    // Replace  --prop: <anything>; inside the stylesheet
    css = css.replace(
      new RegExp(`(${escapeRegex(prop)}\\s*:\\s*)[^;]+(?=;)`, "g"),
      `$1${val}`
    );
  }

  // Also replace the old literal accent hex wherever it appears (gradient, border, etc.)
  const oldAccentM = tpl.css.match(/--accent\s*:\s*(#[0-9a-fA-F]{3,8})/);
  if (oldAccentM && oldAccentM[1] !== g.accent) {
    const oldAccent = oldAccentM[1];
    css = css.split(oldAccent).join(g.accent);
  }

  return { ...tpl, css };
}

// ---------------------------------------------------------------------------
// setType
// ---------------------------------------------------------------------------

/**
 * setType: replace --font-display / --font-body variables and the Google Fonts URL.
 */
/**
 * familyName: the font family alone from the studio's type note, which can be prose
 * ("Archivo 700/800 — a sturdy grotesque...", "Archivo, weight 800"): the text before "(", ",",
 * ";", ":" or a spaced dash, without trailing weights. "Source Sans 3" and "Archivo Black" stay whole.
 */
export function familyName(type: string): string {
  const head = type.split(/\s+[—–-]\s+|[(,;:]/)[0].trim();
  const words = head.split(/\s+/);
  const cut = words.findIndex((w, i) => i > 0 && (/^\d{3}(\/\d{3})*$/.test(w) || /^(weight|weights|wght)$/i.test(w)));
  return (cut > 0 ? words.slice(0, cut) : words).join(" ").trim() || type.trim();
}

export function setType(tpl: PageTemplate, concept: Concept): PageTemplate {
  let css = tpl.css;
  // the family names only: a prose note in a font-family or a Google Fonts URL breaks the page's type
  const t = { display: familyName(concept.type.display), body: familyName(concept.type.body) };

  // Replace CSS custom properties if present
  css = css.replace(
    /(--font-display\s*:\s*)[^;]+(?=;)/g,
    `$1'${t.display}', sans-serif`
  );
  css = css.replace(
    /(--font-body\s*:\s*)[^;]+(?=;)/g,
    `$1'${t.body}', sans-serif`
  );

  // Replace old font-family references using existing fonts URLs to identify family names
  const oldFonts = tpl.fonts;
  if (oldFonts.length > 0) {
    const oldFamilies = extractFamiliesFromUrls(oldFonts);
    // Replace display font (first) with new display family
    const displayFamily = oldFamilies[0];
    if (displayFamily) {
      const escapedFamily = escapeRegex(displayFamily);
      css = css.replace(
        new RegExp(`(['"]?)${escapedFamily}(['"]?)`, "g"),
        `'${t.display}'`
      );
    }
    // Replace body font (second) with new body family
    const bodyFamily = oldFamilies[1];
    if (bodyFamily && bodyFamily !== displayFamily) {
      const escapedFamily = escapeRegex(bodyFamily);
      css = css.replace(
        new RegExp(`(['"]?)${escapedFamily}(['"]?)`, "g"),
        `'${t.body}'`
      );
    }
  }

  // Replace fonts URLs
  const newFontsUrl = concept.fontsUrl ??
    `https://fonts.googleapis.com/css2?family=${encodeURIComponent(t.display)}:wght@400;700&family=${encodeURIComponent(t.body)}&display=swap`;
  const newFonts = [newFontsUrl];

  return { ...tpl, css, fonts: newFonts };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractFamiliesFromUrls(urls: string[]): string[] {
  const families: string[] = [];
  for (const url of urls) {
    const m = url.match(/family=([^&:]+)/g);
    if (m) {
      for (const match of m) {
        const family = decodeURIComponent(match.replace("family=", "").split(":")[0]).replace(/\+/g, " ");
        families.push(family);
      }
    }
  }
  return families;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
