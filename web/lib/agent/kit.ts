// The send kit for one proof page: a ready message for every channel the business published, written
// from the lead's one story (lib/leads/story.ts): the gift first, then what its customers lose today.
//   email          subject, body, and a CAN-SPAM style footer (who sends it, and how to opt out)
//   contact form   a short note that fits a website form
//   Instagram, Facebook, LinkedIn, WhatsApp   a direct message of two or three sentences
//   phone          a 30-second call script (a call, never a cold text: texts to a mobile carry legal risk)
//   no website     a printable one-page flyer with a QR code to the proof page, for a walk-in
// The designer sends everything; Frontage never contacts a business. Pure, except kitFor, which loads.
import "server-only";
import { createHmac } from "node:crypto";
import type { Reading } from "@/lib/pitch/readings";
import type { PitchRow } from "@/lib/pitch/store";
import type { Channel } from "@/lib/leads/contacts";
import { byStory, customerLoss, possessive, storyKind } from "@/lib/leads/story";
import { cityOf } from "@/lib/leads/brand";
import { env } from "@/lib/env";
import { baseUrl, pageUrl } from "@/lib/pitch/run";
import { channelsForPitch } from "@/lib/agent/pitch-contacts";
import { getProfile, type Profile } from "@/lib/agent/profile";
import { pitchName } from "@/lib/agent/names";
import { latestSearchById } from "@/lib/agent/pipeline-store";
import { placeDetails } from "@/lib/pitch/place";

export type KitMessage = { channel: Channel["kind"] | "flyer"; label: string; to: string | null; url: string | null; subject?: string; text: string };
export type Kit = {
  slug: string;
  name: string;
  pageUrl: string;
  story: { id: string; title: string; loss: string | null } | null;
  messages: KitMessage[]; // best channel first
  callScript: string | null;
  flyer: string | null; // printable page, for a business without a website
};

export type KitInput = {
  slug: string;
  name: string;
  firstName: string | null;
  city: string | null;
  noSite: boolean;
  readings: Reading[];
  channels: Channel[];
  profile: Pick<Profile, "name" | "portfolioUrl" | "priceFromUsd" | "timeline">;
  signer: string | null; // the designer's name when there is no profile name
};

const sentence = (s: string) => s.replace(/\s+$/, "").replace(/([^.!?])$/, "$1.");

// The finding a message may quote as a fact: a conversion or broken-site finding, never trivia.
function quotable(r: Reading | undefined): string | null {
  if (!r?.fact || ["dated", "trust"].includes(storyKind(r.id))) return null;
  return sentence(r.fact);
}

export function storyOf(readings: Reading[] | null | undefined): Reading | null {
  const ordered = byStory(readings ?? [], (r) => r.weight);
  return ordered[0] ?? null;
}

function gift(i: KitInput): string {
  return i.noSite ? `I made ${i.name} a free sample website` : `I made a free redesign of ${possessive(i.name)} website`;
}

function lossLine(i: KitInput): string | null {
  const top = storyOf(i.readings);
  const loss = top ? customerLoss(top.id) : i.noSite ? customerLoss("no_website") : null;
  return loss ? `Right now ${loss}, and the new version fixes that.` : null;
}

function offerLine(p: KitInput["profile"]): string | null {
  const bits = [p.priceFromUsd ? `sites like this start at $${p.priceFromUsd.toLocaleString("en-US")}` : null, p.timeline ? `usually take ${p.timeline}` : null].filter(Boolean);
  return bits.length ? `If you'd like it for real, ${bits.join(" and ")}.` : null;
}

export function emailFor(i: KitInput, to: string | null): { subject: string; text: string } {
  const who = i.profile.name ?? i.signer;
  const subject = i.noSite ? `A free sample website for ${i.name}` : `A free redesign for ${i.name}`;
  const fact = quotable(storyOf(i.readings) ?? undefined);
  const lines = [
    i.firstName ? `Hi ${i.firstName},` : `Hi ${i.name.replace(/^the\s+/i, "")} team,`,
    "",
    `${gift(i)} for you to look at, no strings attached. Here it is next to your current site, on a phone:`,
    pageUrl(i.slug),
    "",
    ...(lossLine(i) ? [lossLine(i)!, ""] : []),
    ...(fact ? [`What I noticed: ${fact}`, ""] : []),
    [`If you like it, tap "I want this" on the page or just reply to this email.`, offerLine(i.profile)].filter(Boolean).join(" "),
    "",
    "Best,",
    ...(who ? [who] : []),
    ...(i.profile.portfolioUrl ? [i.profile.portfolioUrl] : []),
    "",
    "--",
    `${to ? `You're getting this one-time note because ${to} is listed on ${possessive(i.name)} website. ` : ""}If you'd rather not hear from me, reply "no thanks" and I won't write again.`,
  ];
  return { subject, text: lines.join("\n") };
}

export function formFor(i: KitInput): string {
  const who = i.profile.name ?? i.signer;
  return [
    `Hi, ${gift(i).charAt(0).toLowerCase() + gift(i).slice(1)} and wanted you to see it: ${pageUrl(i.slug)}`,
    lossLine(i),
    `If you like it, there's an "I want this" button on the page. If not, no reply needed.`,
    who ? `${who}${i.profile.portfolioUrl ? `, ${i.profile.portfolioUrl}` : ""}` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function dmFor(i: KitInput): string {
  const who = i.profile.name ?? i.signer;
  return [
    `Hi${i.firstName ? ` ${i.firstName}` : ""}! ${who ? `I'm ${who}, a web designer. ` : "I'm a web designer. "}${gift(i)}, free to look at: ${pageUrl(i.slug)}`,
    lossLine(i),
    `Happy to set it up for you if you like it.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function callScriptFor(i: KitInput): string {
  const who = i.profile.name ?? i.signer ?? "a web designer";
  const top = storyOf(i.readings);
  const loss = top ? customerLoss(top.id) : i.noSite ? customerLoss("no_website") : null;
  return [
    `"Hi, is this ${i.firstName ?? "the owner"}? My name is ${who}, I'm a web designer${i.city ? ` here in ${i.city}` : ""}. I'll be quick.`,
    `${gift(i)}, free, no strings attached.${loss ? ` I noticed that ${loss}, and the new version fixes that.` : ""}`,
    `Could I email you the link so you can look at it on your phone? It takes a minute."`,
    `If yes: ask for the best email and send the email draft. If they're busy: ask when to call back. If no: thank them and leave it there. Don't text the number unless they say you can.`,
  ].join("\n");
}

// A signed link to the printable flyer: only Frontage makes it, for the designer of the page.
export function flyerSig(slug: string): string {
  return createHmac("sha256", `${env.agentToken ?? "frontage"}:flyer`).update(slug).digest("base64url").slice(0, 22);
}
export const flyerUrl = (slug: string) => `${baseUrl()}/api/agent/flyer/${slug}?k=${flyerSig(slug)}`;

export function buildKit(i: KitInput): Kit {
  const top = storyOf(i.readings);
  const messages: KitMessage[] = [];
  for (const c of i.channels) {
    if (c.kind === "email") messages.push({ channel: "email", label: `Email to ${c.value}`, to: c.value, url: c.url, ...emailFor(i, c.value) });
    else if (c.kind === "form") messages.push({ channel: "form", label: "Contact form on their site", to: null, url: c.url, text: formFor(i) });
    else if (c.kind === "instagram" || c.kind === "facebook" || c.kind === "linkedin" || c.kind === "whatsapp")
      messages.push({ channel: c.kind, label: `${{ instagram: "Instagram DM", facebook: "Facebook message", linkedin: "LinkedIn message", whatsapp: "WhatsApp message" }[c.kind]} to ${c.value}`, to: c.value, url: c.url, text: dmFor(i) });
  }
  const phone = i.channels.find((c) => c.kind === "phone" || c.kind === "listing") ?? null;
  return {
    slug: i.slug,
    name: i.name,
    pageUrl: pageUrl(i.slug),
    story: top ? { id: top.id, title: top.title, loss: customerLoss(top.id) } : null,
    messages,
    callScript: phone ? callScriptFor(i) : null,
    flyer: i.noSite ? flyerUrl(i.slug) : null,
  };
}

// The kit for a proof page as it is now (channels, profile, the owner's first name from the lead search).
export async function kitFor(p: PitchRow): Promise<Kit> {
  return buildKit(await kitInput(p));
}

// ---------- follow-ups: a new angle each time, never a plain bump ----------

export type FollowUp = { channel: string; to: string | null; subject?: string; text: string };

// day 3: a second thing customers lose, or what the sample is built from; day 7: a short, last note;
// remind: the owner asked to hear back about it today.
export function followUpFor(i: KitInput, when: 3 | 7 | "remind"): FollowUp | null {
  const best = i.channels.find((c) => c.kind !== "phone" && c.kind !== "listing") ?? null;
  const hi = i.firstName ? `Hi ${i.firstName},` : `Hi ${i.name.replace(/^the\s+/i, "")} team,`;
  const link = pageUrl(i.slug);
  const ordered = byStory(i.readings, (r) => r.weight);
  const second = ordered.slice(1).map((r) => customerLoss(r.id)).find(Boolean) ?? null;
  const who = i.profile.name ?? i.signer;
  let body: string;
  if (when === 3)
    body = second
      ? `${hi} one more thing I noticed while making the sample for ${i.name}: ${second}. The new version takes care of that too, here it is again: ${link}`
      : `${hi} a quick note on the sample I made for ${i.name}: it's built from your own details, so it could go live quickly if you like it. Here it is again: ${link}`;
  else if (when === 7)
    body = `${hi} last note from me about ${possessive(i.name)} sample site: ${link}. If now isn't the right time, that's fine. There's a "Remind me in a month" button on the page, and I won't write again otherwise.`;
  else body = `${hi} you asked me to check back about the new site for ${i.name}, so here it is again: ${link}. ${offerLine(i.profile) ?? "I'm happy to answer any questions."}`;
  const text = who ? `${body}\n\n${who}` : body;
  if (!best) return i.channels.some((c) => c.kind === "phone" || c.kind === "listing") ? { channel: "Phone", to: null, text: callScriptFor(i) } : null;
  if (best.kind === "email") return { channel: `Email to ${best.value}`, to: best.value, subject: `Re: A free ${i.noSite ? "sample website" : "redesign"} for ${i.name}`, text };
  return { channel: best.kind === "form" ? "Contact form on their site" : `${best.kind === "instagram" ? "Instagram DM" : best.kind === "facebook" ? "Facebook message" : best.kind === "linkedin" ? "LinkedIn message" : "WhatsApp message"} to ${best.value}`, to: best.value, text: body };
}

export async function kitInput(p: PitchRow): Promise<KitInput> {
  const [channels, profile, name, place, search] = await Promise.all([
    channelsForPitch(p).catch(() => [] as Channel[]),
    getProfile(p.sender_id).catch(() => null),
    pitchName(p),
    p.place_id ? placeDetails(p.place_id, 2500).catch(() => null) : Promise.resolve(null),
    p.search_id ? latestSearchById(p.search_id).catch(() => null) : Promise.resolve(null),
  ]);
  const lead = search?.leads.find((l) => l.placeId === p.place_id);
  return {
    slug: p.slug,
    name,
    firstName: lead?.owner ?? null,
    city: cityOf(place?.address),
    noSite: p.kind === "no_site",
    readings: p.readings ?? [],
    channels,
    profile: profile ?? { name: null, portfolioUrl: null, priceFromUsd: null, timeline: null },
    signer: null,
  };
}

export function followUpText(f: FollowUp): string {
  return `**${esc(f.channel)}**${f.subject ? ` (subject: ${esc(f.subject)})` : ""}\n\n${f.text.split("\n").map((l) => (l.trim() ? `> ${safeMd(l)}` : ">")).join("\n")}`;
}

// ---------- in chat ----------

// every inline formatting character; a dash, plus or "1." only where it would start a list
export const esc = (s: string) => s.replace(/([\\`*_{}[\]()#!<>|~])/g, "\\$1").replace(/^(\s*)([-+]|\d+\.)(?=\s|$)/, "$1\\$2");
// Text that holds names and words from a business's site: every Markdown character escaped, except in
// our own links (the proof page, the flyer), which stay clickable.
export function safeMd(t: string): string {
  const own = new RegExp(`(${baseUrl().replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}/[A-Za-z0-9/_?=&.-]*)`, "g");
  return t
    .split(own)
    .map((part, i) => (i % 2 ? part : esc(part)))
    .join("");
}
const quote = (t: string) => t.split("\n").map((l) => (l.trim() ? `> ${safeMd(l)}` : ">")).join("\n");

// The kit as Markdown: the best channel's message in full, the call script, the flyer; `all` adds every channel.
export function kitText(k: Kit, all = false): string {
  const parts: string[] = [];
  if (k.story) parts.push(`**The page leads with:** ${esc(k.story.title)}${k.story.loss ? `. In the owner's terms: ${esc(k.story.loss)}.` : "."}`);
  const shown = all ? k.messages : k.messages.slice(0, 1);
  for (const m of shown) {
    const head = `**${esc(m.label)}**${m.subject ? ` (subject: ${esc(m.subject)})` : ""}`;
    parts.push(`${head}\n\n${quote(m.text)}`);
  }
  if (k.messages.some((m) => m.channel === "email") && shown.some((m) => m.channel === "email"))
    parts.push(`US law (CAN-SPAM) also asks for your postal address under your name in a cold email; add it before you send.`);
  if (k.callScript) parts.push(`**30-second call script**\n\n${quote(k.callScript)}`);
  if (k.flyer) parts.push(`**A printable flyer** for a walk-in, with a QR code to the page: [open the flyer](${k.flyer}). Print it, or show it on your phone.`);
  if (!all && k.messages.length > 1) parts.push(`There are messages for ${k.messages.slice(1).map((m) => esc(m.label.split(" to ")[0])).join(", ")} too: say **all messages for ${esc(k.name)}**.`);
  if (!k.messages.length && !k.callScript && !k.flyer) parts.push(`${esc(k.name)} published no email, form, social account or phone that I could find, so the proof page link is all there is to send for now.`);
  parts.push(`You send these yourself; Frontage never contacts the business.`);
  return parts.join("\n\n");
}
