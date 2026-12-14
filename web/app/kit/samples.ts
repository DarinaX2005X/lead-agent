// Sample businesses for the kit only. They are illustrative (invented names, numbers and reviews);
// production pages are filled from Places data and the business's own site.
import type { CouldBeData } from "@/components/ui/CouldBe";
import type { Snag } from "@/components/ui/Capture";
import type { LeadRowData } from "@/components/ui/Lead";

export const SENDER = "Dana Reyes";
export const CONTACT = "dana@reyes.studio";

export const SAGUARO: CouldBeData = {
  name: "Saguaro Plumbing & Drain",
  trade: "trades",
  tagline: "Drain cleaning, water heaters and leak repair across Phoenix since 1998",
  open: { now: true, text: "Open today until 6 pm" },
  rating: 4.7,
  reviewCount: 186,
  phone: "(602) 555-0143",
  bookingUrl: "https://example.com/book",
  bookLabel: "Book a visit",
  mapsUrl: "https://maps.google.com/",
  address: "2814 N 16th St, Phoenix, AZ 85006",
  services: ["Drain cleaning", "Water heater repair and replacement", "Slab leak detection", "Repiping", "Sewer line repair", "Water softeners"],
  reviews: [
    {
      author: "Linda M.",
      when: "2 weeks ago",
      rating: 5,
      text: "Came out the same day and had our water heater running again by dinner. Fair price, and he explained everything before starting.",
    },
    {
      author: "Robert T.",
      when: "1 month ago",
      rating: 5,
      text: "Cleaned our main line and showed us the camera video so we could see the roots. Will call them again.",
    },
    { author: "Ana P.", when: "3 months ago", rating: 4, text: "On time and polite. The quote was a bit higher than I hoped but the work was clean." },
  ],
  hours: [
    { day: "Monday to Friday", time: "7 am to 6 pm", today: true },
    { day: "Saturday", time: "8 am to 2 pm" },
    { day: "Sunday", time: "Closed" },
  ],
  preparedBy: SENDER,
};

export const BLISS: CouldBeData = {
  name: "Bliss",
  trade: "beauty",
  tagline: "Cuts, colour and blowouts on Mill Avenue in Tempe",
  open: { now: false, text: "Closed now, opens 9 am" },
  rating: 4.9,
  reviewCount: 412,
  phone: "(480) 555-0177",
  bookingUrl: "https://example.com/book",
  bookLabel: "Book a chair",
  mapsUrl: "https://maps.google.com/",
  services: ["Cut and style", "Colour and balayage", "Blowouts", "Keratin treatment"],
  reviews: [{ author: "Jess K.", when: "1 week ago", rating: 5, text: "Mara listened to what I wanted and it is the best colour I have had in years." }],
  hours: [
    { day: "Monday", time: "Closed" },
    { day: "Tuesday to Friday", time: "9 am to 7 pm" },
    { day: "Saturday", time: "9 am to 4 pm", today: true },
    { day: "Sunday", time: "Closed" },
  ],
  preparedBy: SENDER,
};

export const MESA: CouldBeData = {
  name: "Mesa Family & Cosmetic Dentistry",
  trade: "health",
  tagline: "Check-ups, cleanings and same-week emergency visits",
  open: { now: true, text: "Open today until 5 pm" },
  rating: 4.8,
  reviewCount: 1093,
  phone: "(480) 555-0102",
  bookingUrl: "https://example.com/book",
  bookLabel: "Request a visit",
  mapsUrl: "https://maps.google.com/",
  address: "1450 S Dobson Rd, Mesa, AZ 85202",
  services: ["Check-ups and cleanings", "Fillings and crowns", "Invisalign", "Emergency visits"],
  hours: [
    { day: "Monday to Thursday", time: "7 am to 5 pm", today: true },
    { day: "Friday", time: "7 am to 1 pm" },
    { day: "Saturday to Sunday", time: "Closed" },
  ],
  preparedBy: SENDER,
};

export const FONDA: CouldBeData = {
  name: "La Fonda de Rosa",
  trade: "food",
  tagline: "Sonoran family recipes, dinner and weekend brunch",
  open: { now: true, text: "Open today until 10 pm" },
  rating: 4.6,
  reviewCount: 738,
  phone: "(602) 555-0190",
  mapsUrl: "https://maps.google.com/",
  address: "3330 N 24th St, Phoenix, AZ 85016",
  services: ["Carne asada plates", "Green corn tamales", "Weekend brunch", "Catering for 20 and up"],
  reviews: [{ author: "Marcus D.", when: "3 weeks ago", rating: 5, text: "The carne asada tastes like my grandmother's. Big tables, loud and happy, and the churros come out hot." }],
  hours: [
    { day: "Monday", time: "Closed" },
    { day: "Tuesday to Sunday", time: "11 am to 10 pm", today: true },
  ],
  preparedBy: SENDER,
};

export const SNAGS: Snag[] = [
  {
    n: 1,
    title: "Text too small to read",
    detail: "Most words show about 5 px tall on a phone, so visitors pinch and zoom before they can read anything.",
    at: { x: 0.3, y: 0.235 },
  },
  {
    n: 2,
    title: "The phone number can't be tapped",
    detail: "It is plain text in the header, so a caller has to copy it by hand.",
    at: { x: 0.72, y: 0.035 },
  },
  {
    n: 3,
    title: "The footer still says © 2016",
    detail: "An old year makes visitors wonder whether the business is still open.",
    at: { x: 0.12, y: 0.61 },
  },
];

export const LEADS: LeadRowData[] = [
  { n: 1, name: "Desert Rose Plumbing", trade: "trades", reason: "No website on the Google listing", rating: 4.4, reviewCount: 61 },
  { n: 2, name: "Valley Rooter Co.", trade: "trades", reason: "Site is not built for phones", rating: 3.9, reviewCount: 27 },
  { n: 3, name: "Saguaro Plumbing & Drain", trade: "trades", reason: "Footer still says © 2016", rating: 4.7, reviewCount: 186 },
  { n: 4, name: "Copper State Drains", trade: "trades", reason: "No way to book online", rating: 4.8, reviewCount: 340, pitched: true },
];
