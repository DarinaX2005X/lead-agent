// Kit only: four specs produced by the real designer model (lib/couldbe) on the kit businesses's sample site texts
// (app/kit/site-texts.ts), copied from /kit/live. Re-run /kit/live to see fresh ones.
import { parseCouldBeSpec } from "@/lib/couldbe/validate";
import type { CouldBeSpec } from "@/lib/couldbe/spec";

const RAW: Record<string, unknown> = {
  "Saguaro Plumbing & Drain": {
    "v": 1,
    "palette": "enamel-blue",
    "type": "condensed",
    "hero": "proof",
    "lead": "since",
    "voice": "plain",
    "sections": [
      "services",
      "about",
      "hours",
      "reviews",
      "area"
    ],
    "copy": {
      "headline": "Plumbing across Phoenix since 1998",
      "sub": "Family owned and operated with upfront pricing and same day service",
      "cta": "Book a visit",
      "servicesTitle": null,
      "reviewsTitle": null,
      "serviceNotes": [
        {
          "name": "Drain cleaning",
          "note": "We use a camera to show you exactly what is in your line before we start"
        }
      ]
    },
    "siteFacts": {
      "since": "Since 1998",
      "licence": "Licensed ROC 210334",
      "promise": "Same day service"
    }
  },
  "Bliss": {
    "v": 1,
    "palette": "oxblood",
    "type": "grotesk",
    "hero": "statement",
    "lead": "promise",
    "voice": "warm",
    "sections": [
      "services",
      "about",
      "reviews",
      "area"
    ],
    "copy": {
      "headline": "Personal colour and cuts on Mill Ave",
      "sub": "Mara and Theo opened Bliss in 2015 to make colour feel personal again",
      "cta": "Book a chair",
      "servicesTitle": null,
      "reviewsTitle": null,
      "serviceNotes": [
        {
          "name": "Colour and balayage",
          "note": "We use Olaplex in every colour service"
        },
        {
          "name": "Cut and style",
          "note": "Every appointment starts with a real conversation about your hair"
        }
      ]
    },
    "siteFacts": {
      "since": "Since 2015",
      "licence": null,
      "promise": "Walk-ins welcome on Saturdays"
    }
  },
  "Mesa Family & Cosmetic Dentistry": {
    "v": 1,
    "palette": "clinic-teal",
    "type": "rounded",
    "hero": "proof",
    "lead": "since",
    "voice": "warm",
    "sections": [
      "services",
      "about",
      "area"
    ],
    "copy": {
      "headline": "Gentle dental care for Mesa families",
      "sub": "Dr. Alvarez and our team have cared for local families for over 20 years",
      "cta": "Request a visit",
      "servicesTitle": null,
      "reviewsTitle": null,
      "serviceNotes": [
        {
          "name": "Emergency visits",
          "note": "We see emergencies the same week"
        },
        {
          "name": "Check-ups and cleanings",
          "note": "Care from your child's first visit"
        }
      ]
    },
    "siteFacts": {
      "since": "Over 20 years",
      "licence": null,
      "promise": "Same-week emergency visits"
    }
  },
  "La Fonda de Rosa": {
    "v": 1,
    "palette": "oxblood",
    "type": "sign",
    "hero": "board",
    "lead": "since",
    "voice": "warm",
    "sections": [
      "services",
      "about",
      "area"
    ],
    "copy": {
      "headline": "Sonoran family recipes in Phoenix",
      "sub": "Rosa's kitchen has cooked carne asada and tamales since 2009",
      "cta": null,
      "servicesTitle": null,
      "reviewsTitle": null,
      "serviceNotes": [
        {
          "name": "Carne asada plates",
          "note": "Cooked over mesquite"
        },
        {
          "name": "Green corn tamales",
          "note": "Made in season"
        }
      ]
    },
    "siteFacts": {
      "since": "Since 2009",
      "licence": null,
      "promise": null
    }
  }
};

export const KIT_SPECS: Record<string, CouldBeSpec> = Object.fromEntries(
  Object.entries(RAW).map(([k, v]) => [k, parseCouldBeSpec(v)!]),
);
