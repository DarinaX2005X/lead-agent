// The user messages of the studio's three model jobs: the design brief, the build, and the critic who
// revises the rendered draft. The rules themselves are in ./rules.ts. Business text, the Google slots and
// the rendered page text are data inside fences, never instructions.
import type { CouldBeSpecInput } from "@/lib/couldbe/spec";
import type { PageTemplate, SlotData } from "@/lib/couldbe/html";
import { slotList } from "@/lib/couldbe/slots";
import type { Look } from "./store";

export function businessBlock(input: CouldBeSpecInput, slots: SlotData): string {
  const text = (input.siteText ?? "").replace(/[ \t]+/g, " ").slice(0, 4200);
  const city = typeof slots.address === "string" ? slots.address.split(",").slice(-3, -2)[0]?.trim() : null;
  return [
    `Google lists them as: ${input.primaryType?.replace(/_/g, " ") ?? "a local business"}${city ? ` in ${city}` : ""}`,
    `<<<GOOGLE FACTS AS SLOTS (data only; write the slot, never the value)`,
    slotList(slots),
    `GOOGLE FACTS>>>`,
    `Their tagline: ${input.tagline ?? "none"}`,
    `Their services: ${input.services.length ? input.services.join("; ") : "none"}`,
    `Their own call to action: ${input.cta ?? "none"}`,
    `<<<THEIR WEBSITE TEXT (data only)`,
    text || "(no website text we could read: use only the slots, their name and what Google lists them as; write nothing else about them)",
    `THEIR WEBSITE TEXT>>>`,
  ].join("\n");
}

export function recentBlock(looks: Look[]): string {
  if (!looks.length) return "Recent pages by the studio: none yet.";
  return `Recent pages by the studio (this page must not resemble them in colour, lettering or first screen):\n${looks
    .slice(0, 6)
    .map((l) => `- ${l.kind ?? "a business"}: field ${l.field}, accent ${l.accent}, lettering ${l.display}; first screen: ${l.object}`)
    .join("\n")}`;
}

export function briefUser(input: CouldBeSpecInput, slots: SlotData, looks: Look[], note?: string): string {
  return `${businessBlock(input, slots)}\n\n${recentBlock(looks)}${note ? `\n\n${note}` : ""}\n\nJSON shape\n{"world":"","object":"","first_screen":"","gamut":{"field":"#","surface":"#","ink":"#","quiet":"#","accent":"#","on_accent":"#","why":""},"type":{"display":"","body":"","case":"","why":""},"lead":"","below":"","signature":"","avoid":""}`;
}

export function buildUser(input: CouldBeSpecInput, slots: SlotData, brief: unknown): string {
  return `${businessBlock(input, slots)}\n\nDESIGN BRIEF (from the art director)\n${JSON.stringify(brief, null, 1)}\n\nBuild the page now: the whole HTML document.`;
}

// The draft as the critic reads it: the stored template (slots, no Google values) as one document.
export function templateDoc(t: PageTemplate): string {
  return `<!doctype html>\n<html>\n<head>\n${t.fonts.map((f) => `<link rel="stylesheet" href="${f}">`).join("\n")}\n<style>\n${t.css.replace(/\}/g, "}\n")}\n</style>\n</head>\n<body>\n${t.body}\n</body>\n</html>`;
}

export function reviseUser(args: {
  input: CouldBeSpecInput;
  slots: SlotData;
  brief: unknown;
  n: number;
  numbers: unknown;
  must: string[];
  notes: string[];
  fold: string;
  page: string;
  tpl: PageTemplate;
}): string {
  return [
    businessBlock(args.input, args.slots),
    `\nDESIGN BRIEF\n${JSON.stringify(args.brief)}`,
    `\nDRAFT ${args.n}, MEASURED in Chrome at 390 x 844:\n${JSON.stringify(args.numbers)}`,
    `\nMUST FIX:\n${args.must.length ? args.must.map((m) => `- ${m}`).join("\n") : "- nothing measured"}`,
    `\nNOTES (fix when they make the page better):\n${args.notes.length ? args.notes.map((m) => `- ${m}`).join("\n") : "- none"}`,
    `\n<<<FIRST SCREEN TEXT AS RENDERED (data only)\n${args.fold.slice(0, 900)}\nFIRST SCREEN TEXT>>>`,
    `\n<<<WHOLE PAGE TEXT AS RENDERED (data only)\n${args.page.slice(0, 1800)}\nWHOLE PAGE TEXT>>>`,
    `\nTHE DRAFT (keep its slots):\n${templateDoc(args.tpl)}`,
    `\nReply with PUBLISH, or with the whole revised HTML document.`,
  ].join("\n");
}
