/* Illustrative sample records for the kit and for clearly labelled landing
   illustrations. The businesses are made up; phone numbers use 555. */
import type { CouldBeBusiness } from "@/components/ui/CouldBe";
import type { Lead } from "@/components/ui/LeadRow";
import type { PhoneMark } from "@/components/ui/Phone";
import type { SenderInfo } from "@/components/ui/Sender";

export const saguaro: CouldBeBusiness = {
  name: "Saguaro Pipe & Drain",
  niche: "trades",
  kind: "Plumber",
  area: "Phoenix",
  summary: "Family-run plumbers for homes and shops across Phoenix, Tempe, Scottsdale and Mesa. Open day and night.",
  phone: "(602) 555-0143",
  address: "2218 E Indian School Rd, Phoenix",
  mapsUrl: "https://maps.google.com/",
  hours: [{ days: "Every day", time: "Open 24 hours" }],
  rating: 4.6,
  reviewCount: 212,
  since: 1998,
  services: [
    "Water heater repair and installation",
    "Drain cleaning",
    "Slab leak detection",
    "Gas line repair",
    "Repiping",
  ],
  reviews: [
    {
      author: "Linda M.",
      rating: 5,
      when: "3 weeks ago",
      text: "Our water heater burst on a Sunday night. They were here in under an hour and the price was what they said on the phone.",
    },
    {
      author: "Rob G.",
      rating: 5,
      when: "2 months ago",
      text: "Found the slab leak the other company missed and fixed it the same day.",
    },
  ],
};

export const arcadiaDental: CouldBeBusiness = {
  name: "Arcadia Family Dental",
  niche: "dental",
  kind: "Dentist",
  area: "Arcadia, Phoenix",
  summary: "Checkups, fillings and same-day emergency visits for kids and adults.",
  phone: "(602) 555-0187",
  address: "4041 N 44th St, Phoenix",
  mapsUrl: "https://maps.google.com/",
  bookingUrl: "https://example.com/book",
  hours: [
    { days: "Mon to Thu", time: "7:30 am to 5 pm" },
    { days: "Fri", time: "7:30 am to 1 pm" },
    { days: "Sat, Sun", time: "Closed" },
  ],
  rating: 4.8,
  reviewCount: 318,
  services: ["Cleanings and checkups", "Fillings and crowns", "Clear aligners", "Emergency visits the same day"],
  reviews: [
    {
      author: "Priya S.",
      rating: 5,
      when: "1 week ago",
      text: "My son was terrified and Dr. Hale talked him through every step. He asked when we can come back.",
    },
    {
      author: "Mark T.",
      rating: 4,
      when: "1 month ago",
      text: "Cracked a tooth on a Friday morning and was seen by noon.",
    },
  ],
};

export const casaVerde: CouldBeBusiness = {
  name: "Casa Verde Cocina",
  niche: "restaurant",
  kind: "Mexican restaurant",
  area: "Tucson",
  phone: "(520) 555-0119",
  address: "419 N 4th Ave, Tucson",
  mapsUrl: "https://maps.google.com/",
  hours: [
    { days: "Tue to Thu", time: "11 am to 9 pm" },
    { days: "Fri, Sat", time: "11 am to 10:30 pm" },
    { days: "Sun", time: "10 am to 3 pm" },
  ],
  rating: 4.5,
  reviewCount: 1046,
  reviews: [
    {
      author: "Dana K.",
      rating: 5,
      when: "5 days ago",
      text: "The carne asada plate is the best on 4th Ave and the green salsa is made fresh every morning.",
    },
  ],
};

export const saguaroMarks: PhoneMark[] = [
  { x: 0.96, y: 0.076, label: "Menu runs off the screen" },
  { x: 0.33, y: 0.243, label: "Text shows at 5 px" },
  { x: 0.26, y: 0.41, label: "Coupons expired in 2016" },
  { x: 0.14, y: 0.672, label: "© 2016 in the footer" },
];

export const dana: SenderInfo = {
  name: "Dana Ruiz",
  offer: "Builds websites for plumbers, electricians and other trades in Phoenix.",
  email: "dana@ruizweb.studio",
  phone: "(480) 555-0170",
  site: "ruizweb.studio",
};

export const leads: Lead[] = [
  {
    name: "Saguaro Pipe & Drain",
    site: "saguaropipe.com",
    reason: "not-mobile",
    fact: "The site does not fit a phone, and the footer still says © 2016",
    opener: "Hi, I opened saguaropipe.com on my phone and the menu runs off the screen. I made a page that shows what I mean.",
  },
  {
    name: "Ocotillo Rooter",
    site: null,
    reason: "no-site",
    fact: "No website on the listing, with 4.7 stars from 96 reviews",
    opener: "Hi, people who find Ocotillo Rooter on Google have no website to tap. Your reviews deserve a page of their own.",
  },
  {
    name: "Mesa Valley Plumbing",
    site: "mesavalleyplumbing.net",
    reason: "slow",
    fact: "Nothing shows for 7.9 seconds on a phone",
    opener: "Hi, your site took almost 8 seconds to show anything on my phone. Most people leave well before that.",
  },
];
