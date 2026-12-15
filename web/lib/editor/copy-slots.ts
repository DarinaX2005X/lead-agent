// The slots a designer may retype in the editor: the business's own words only. An allowlist shared by
// the editor screen (which fields it shows) and the API (which setText it accepts). Everything else stays
// as the business and Google give it: reviews and their authors, ratings and stars, hours and "open now",
// phone, address, prices, photo credits, links and images. Retyping those would put invented facts or
// fabricated reviews on a public page. Pure, client-safe.
//   name           the business name as the page shows it
//   t<N>           a text block from their own site (headings, paragraphs, lists)
//   i<N>.title     an item of theirs (a service, a dish), its name
//   i<N>.text      that item's description
//   l<N>.label     the label of one of their own links (the address itself is not editable)
const COPY = /^(name|t\d{1,4}|i\d{1,4}\.(title|text)|l\d{1,4}\.label)$/;

export function isCopySlot(key: string): boolean {
  return COPY.test(key);
}
