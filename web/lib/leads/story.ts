// One story per lead. The reason a business is on the list, the finding its proof page leads with and the
// first line of every message are the same thing, told as what the business's customers lose. Findings
// are ranked by that: a broken link or no site at all first, then what stops a customer on a phone from
// calling or booking, then trust, and only last what dates a site (a footer year, old code, page weight),
// which is never the line a message opens with. Pure.

export type StoryKind = "broken" | "missing" | "conversion" | "trust" | "dated";

const KIND: Record<string, StoryKind> = {
  site_unreachable: "broken",
  broken_link: "broken",
  server_error: "broken",
  did_not_open: "broken",
  no_website: "missing",
  no_viewport_meta: "conversion",
  desktop_only: "conversion",
  phone_not_tappable: "conversion",
  no_click_to_call: "conversion",
  no_online_booking: "conversion",
  small_text: "conversion",
  tiny_tap: "conversion",
  overflow: "conversion",
  slow: "conversion",
  no_https: "trust",
  low_rating: "trust",
  few_reviews: "trust",
};
const ORDER: StoryKind[] = ["broken", "missing", "conversion", "trust", "dated"];

export const storyKind = (id: string): StoryKind => KIND[id] ?? "dated";
export const storyRank = (id: string): number => ORDER.indexOf(storyKind(id));

// Strongest story first; within a kind, the stronger measurement first. Stable for equal findings.
export function byStory<T extends { id: string }>(xs: T[], weight: (x: T) => number): T[] {
  return xs
    .map((x, i) => ({ x, i }))
    .sort((a, b) => storyRank(a.x.id) - storyRank(b.x.id) || weight(b.x) - weight(a.x) || a.i - b.i)
    .map((v) => v.x);
}

// What the business's customers lose, as the end of a sentence ("Right now …"). None for a dated site.
export function customerLoss(id: string): string | null {
  switch (id) {
    case "site_unreachable":
    case "broken_link":
    case "server_error":
    case "did_not_open":
      return "people who tap Website on your Google listing land on an error page instead of your business";
    case "no_website":
      return "people who find you on Google have no page where they can see your work, your prices or a way to reach you";
    case "no_viewport_meta":
    case "desktop_only":
      return "on a phone your site opens as a shrunken desktop page, so people have to pinch and zoom before they can call you";
    case "phone_not_tappable":
    case "no_click_to_call":
      return "on a phone your number can't be tapped, so people have to copy it by hand to call you";
    case "no_online_booking":
      return "there is no way to book online, so someone deciding in the evening has to wait and call during your hours";
    case "small_text":
      return "on a phone most of the text is too small to read without zooming";
    case "tiny_tap":
      return "on a phone the buttons and links are too small to tap reliably";
    case "overflow":
      return "on a phone the page slides sideways under the thumb and part of it sits off the screen";
    case "slow":
      return "your site takes a long time to open on a phone, and many people give up before it does";
    case "no_https":
      return "Chrome marks your site “Not secure”, which makes people think twice before they call or book";
    default:
      return null;
  }
}

// "Acme's", "Small Plumber Small Prices'"
export const possessive = (name: string) => (/s$/i.test(name.trim()) ? `${name.trim()}'` : `${name.trim()}'s`);

// The first line of a message: the gift first, then what customers lose (when it is something they lose).
export function giftLine(a: { name: string; reasonId: string; firstName?: string | null }): string {
  const hi = a.firstName ? `Hi ${a.firstName}, ` : "";
  const loss = customerLoss(a.reasonId);
  const made = a.reasonId === "no_website" ? `I made ${a.name} a free sample website` : `I made a free redesign of ${possessive(a.name)} website`;
  const opener = `${hi}${made} for you to look at, no strings attached.`;
  return loss ? `${opener} Right now ${loss}, and the new version fixes that.` : `${opener} It shows how the site could look and work on a phone today.`;
}
