// What a business owner reads on their proof page, in words for a dentist rather than a developer.
// The findings are stored as they were measured (px, tags, browser names); this turns each into plain
// words at the moment it is shown, so pages made before the wording changed read the same way. Pure.

export type ShownReading = { title: string; fact: string; meaning: string };

// The old-markup finding, by what was actually found in the page's code.
function legacyFact(fact: string): string | null {
  if (/\bfont tags?\b/i.test(fact) && !/frames or flash/i.test(fact)) return "The site still styles its text with code from the 1990s that today's sites no longer use.";
  if (/\bframeset tags?\b/i.test(fact)) return "The site is split into frames, a 1990s way of building pages that phones handle badly.";
  if (/\bmarquee tags?\b/i.test(fact)) return "The site still uses scrolling banner text from the 1990s.";
  if (/laid out with tables/i.test(fact)) return "The page is laid out with tables, a way of building sites from before 2010.";
  if (/\bflash\b/i.test(fact) && !/font tags, frames or flash/i.test(fact)) return "The site still uses Flash, which no browser has played since 2021.";
  const wp = /WordPress (\d+\.\d+)/i.exec(fact);
  if (wp) return `The site runs WordPress ${wp[1]}, an old version that no longer gets security updates.`;
  return null;
}

// A finding whose old wording does not say what was found: shown only once it was measured again.
export function vagueLegacy(r: { title: string; fact: string }): boolean {
  return /legacy markup or an outdated platform|font tags, frames or flash/i.test(`${r.title} ${r.fact}`);
}

export function plainReading(r: ShownReading): ShownReading {
  let { title, fact, meaning } = r;
  if (/^Built the old way$/i.test(title)) fact = legacyFact(fact) ?? fact;
  fact = fact
    // sizes measured on the screen, without the pixel counts
    .replace(/^The page is (\d+) px wide on a 390 px phone screen\.$/, (_m, w: string) => `The page is about ${Math.round((Number(w) / 390) * 10) / 10} times as wide as a phone screen.`)
    .replace(/^(\d+%|[\w ]+) of the words show smaller than 12 px on a phone screen\.$/, "$1 of the words are smaller than the smallest size that reads comfortably on a phone.")
    .replace(/(\d+) of (\d+) links and buttons are smaller than 32 px on the screen\./, "$1 of $2 links and buttons are too small for a fingertip.")
    .replace(/ and most words show about (\d+) px tall\./, ", so most words are too small to read without zooming.")
    .replace(/when I opened it in Chrome on a phone/g, "when I opened it on a phone")
    .replace(/in Chrome on a phone/g, "on a phone")
    .replace(/When I opened (\S+) in Chrome on a phone/g, "When I opened $1 on a phone")
    .replace(/^The site loads over plain http, without encryption\.$/, "The site has no security certificate, so the connection to it is not private.");
  meaning = meaning
    .replace(/Most people need about 16 px to read without zooming, so they squint or leave\./, "Most people have to zoom in to read it, or they leave.")
    .replace(/^Chrome shows/, "The browser shows");
  title = title.replace(/^The page identifies the (\w+) site builder$/i, (_m, b: string) => `Built on ${b.charAt(0).toUpperCase() + b.slice(1)}`);
  return { title, fact, meaning };
}

// The line under the redesign: how it was made, without counts or tool names.
export function madeNote(wide: boolean): string {
  return wide
    ? "Made for you from your own details and photos, then tried on a phone, a tablet and a computer to make sure the text is easy to read and the buttons are easy to tap."
    : "Made for you from your own details and photos, then tried on a phone to make sure the text is easy to read and the buttons are easy to tap.";
}
