// Kit only: what each sample business's own homepage says (invented, illustrative), as the pitch builder
// passes it to the designer model. Specs on /kit come from running the real generator on these.
import type { CouldBeSpecInput } from "@/lib/couldbe/spec";
import { specInputFromData, type CouldBeData } from "@/components/ui/CouldBe";
import { SAGUARO, BLISS, MESA, FONDA } from "./samples";

const TEXTS: Record<string, { title: string; text: string }> = {
  [SAGUARO.name]: {
    title: "Saguaro Plumbing & Drain - Phoenix AZ Plumber",
    text: "Saguaro Plumbing & Drain. Serving the Valley of the Sun since 1998. 24 Hour Emergency Service (602) 555-0143 Licensed ROC #210334. Welcome to Saguaro Plumbing! Your trusted local plumber for all your plumbing needs. Thank you for visiting the website of Saguaro Plumbing & Drain. We are a family owned and operated plumbing company serving Phoenix, Glendale, Tempe, Mesa, Scottsdale and surrounding areas. Our technicians are licensed, bonded and insured and we take pride in doing the job right the first time. We offer drain cleaning, water heater repair and replacement, slab leak detection, repiping, garbage disposals, sewer line repair, water softeners and much more. We use a camera to show you exactly what is in your line before we start. Why Choose Us? Upfront pricing. Same day service. Senior and military discounts. Hours: Mon-Fri 7am-6pm, Sat 8am-2pm. Emergency service available 24/7.",
  },
  [BLISS.name]: {
    title: "Bliss Hair Studio | Tempe",
    text: "Bliss is a small hair studio on Mill Avenue in Tempe. Mara and Theo opened Bliss in 2015 to make colour feel personal again. We specialise in lived-in colour, balayage and blowouts, and every appointment starts with a real conversation about your hair. We use Olaplex in every colour service. Book a chair online or call us. Walk-ins welcome on Saturdays when we have a free chair.",
  },
  [MESA.name]: {
    title: "Mesa Family & Cosmetic Dentistry",
    text: "Welcome to Mesa Family & Cosmetic Dentistry. Gentle dental care for the whole family, from your child's first visit to cosmetic work. Dr. Alvarez and our team have cared for Mesa families for over 20 years. New patients welcome. We see dental emergencies the same week. Most insurance plans accepted, and we file your claims for you. Services: check-ups and cleanings, fillings and crowns, Invisalign, teeth whitening, emergency visits. Request an appointment online.",
  },
  [FONDA.name]: {
    title: "La Fonda de Rosa | Sonoran Kitchen",
    text: "La Fonda de Rosa. Sonoran family recipes from Rosa's kitchen in Hermosillo, cooked in Phoenix since 2009. Carne asada over mesquite, green corn tamales in season, and a weekend brunch with chilaquiles and fresh churros. Family-style tables, kids welcome. We cater for groups of 20 and up. No reservations, come by and we'll find you a table.",
  },
};

export function inputFor(d: CouldBeData): CouldBeSpecInput {
  const t = TEXTS[d.name];
  return { ...specInputFromData(d), siteText: t?.text ?? null, siteTitle: t?.title ?? null };
}
export const KIT_BUSINESSES = [SAGUARO, BLISS, MESA, FONDA];
