// What the freelancer reads in ASI:One about pitches: the pitch reply, the status of their pitches,
// news about owner answers, and their signature. Plain product words: lead, pitch, proof page.
import "server-only";
import { placeDetails } from "@/lib/pitch/place";
import { hostOf, type Reading } from "@/lib/pitch/readings";
import { pageUrl, senderUrl, type PitchOutcome } from "@/lib/pitch/run";
import { statusRows, takeUntold, type PitchRow, type StatusRow } from "@/lib/pitch/store";
import { writeEmail } from "@/lib/pitch/content";
import { byStory } from "@/lib/leads/story";

// ---------- understanding pitch requests ----------

const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

export type PitchRef = { n: number } | { name: string };

// "pitch 3", "make the pitch for #3", "pitch the third one", "pitch Joe's Plumbing", "proof page for Bliss"
export function parsePitchRef(text: string): PitchRef | null {
  const t = text.trim().replace(/[.!?]+$/, "");
  const m = t.match(/^(?:ok(?:ay)?,?\s+|please\s+|now\s+)*(?:(?:make|build|do|create|prepare|write|send)\s+(?:me\s+)?)?(?:a|the|my)?\s*(?:pitch|proof page)\s+(?:for|to|on)?\s*(.+)$/i);
  if (!m) return null;
  const rest = m[1].trim().replace(/\s+please$/i, "");
  const num = rest.match(/^(?:#|number\s+|no\.?\s*|lead\s+)?(\d{1,2})$/i) ?? rest.match(/^(?:lead\s+)?#?(\d{1,2})(?:\s+one)?$/i);
  if (num) return { n: Number(num[1]) };
  const ord = rest.toLowerCase().match(/^(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s+(?:one|lead|business))?$/);
  if (ord) return { n: ORDINALS[ord[1]] };
  if (rest.length < 3 || rest.length > 80 || /^(it|this|that|them|one|status|statuses|stats|updates?|results?)$/i.test(rest)) return null;
  return { name: rest.replace(/^the\s+/i, "") };
}

// "redesign https://joesplumbing.com", "pitch joesplumbing.com", "what could bakery-on-main.co.uk look like",
// or just the address: any message that names a website (not an email) asks for that site's proof page.
export function parseSiteRef(text: string): string | null {
  const t = text.trim();
  if (t.length > 400) return null;
  const full = t.match(/\bhttps?:\/\/[^\s<>"'()]+/i)?.[0];
  const bare = full ? null : t.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, " ").match(/(?:^|\s)((?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.(?:com|net|org|kz|uz|kg|ru|co|io|biz|info|us|uk|ca|au|nz|ie|de|fr|es|it|nl|be|ch|at|dk|se|no|fi|pl|pt|studio|design|shop|store|online|site|website|app|dev|cafe|restaurant|farm|art|gallery|photography|law|dental|clinic)(?:\.[a-z]{2})?)(\/[^\s<>"'()]*)?(?=[\s,.!?;:]|$)/i);
  const url = full ?? (bare ? bare[1] + (bare[2] ?? "") : null);
  if (!url) return null;
  // a bare address counts only alone or with words that ask for a page; "my site is dana.studio" is a signature
  const rest = t.replace(url, " ").replace(/[^a-z\s]/gi, " ").trim();
  const asks = /\b(redesign|re-design|rebuild|pitch|proof|mock|could|make|build|do|look|try|audit|score|check|website|site|page|for)\b/i.test(rest);
  if (!full && rest && !asks) return null;
  if (/^(my|i['’]?m|i am|sign|call me|this is)\b/i.test(t) && !/\b(redesign|rebuild|pitch|proof)\b/i.test(t)) return null;
  return url.replace(/[.,;:!?)]+$/, "");
}

// "I'm Dana Reyes, dana@reyes.studio", "my name is Dana Reyes", "sign as Dana Reyes (602) 555-0143"
export function parseSigner(text: string): { name: string | null; contact: string | null } | null {
  const t = text.trim();
  const email = t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? null;
  const phone = email ? null : (t.match(/\+?\(?\d[\d\s().-]{7,}\d/)?.[0] ?? null);
  const url = email || phone ? null : (t.match(/\bhttps?:\/\/[^\s]+|\b[\w-]+\.(?:com|studio|design|co|io|net|org|me|dev)\b[^\s]*/i)?.[0] ?? null);
  const contact = email ?? phone ?? url;
  const named =
    t.match(/^(?:my name is|sign (?:my pages |my emails |it )?(?:as|with)|call me|this is)\s+([^,;:\n@]{2,40}?)(?:\s*[,;:(\n]|\s+[\w.+-]+@|\s+\+?\d|$)/i) ??
    t.match(/^(?:[Ii]['’]?m|[Ii] am)\s+([A-Z][\w'’-]+(?:\s+[A-Z][\w'’-]+){0,2})(?:\s*[,;:(\n]|\s+[\w.+-]+@|\s*$)/);
  const name = named ? named[1].replace(/\s+(?:and|my|email|at)$/i, "").trim() : null;
  if (!name && !(contact && /^(?:my (?:email|contact|phone)|email me at|contact:?)/i.test(t))) return null;
  return { name, contact };
}

// ---------- replies ----------

// names and words from a business's site, with every Markdown character escaped; links stay as they are
const mdSafe = (t: string) => t.split(/(https?:\/\/\S+)/).map((x, i) => (i % 2 ? x : x.replace(/([\\`*_{}[\]()#+!<>|~])/g, "\\$1"))).join("");

function quote(text: string): string {
  return text
    .split("\n")
    .map((l) => (l.trim() ? `> ${l}` : ">"))
    .join("\n");
}

function readingLine(r: Reading): string {
  const said = mdSafe([r.fact, r.meaning].filter(Boolean).join(" "));
  return said ? `**${mdSafe(r.title)}.** ${said}` : `**${mdSafe(r.title)}.**`;
}

const SIGN_HINT = `Tell me your name and email once ("I'm Dana Reyes, dana@reyes.studio") and I'll sign your proof pages and emails with them.`;

// email: the first email to send (lib/agent/kit.ts: the gift first, with an opt-out line); else the page's own
export function pitchReply(o: Extract<PitchOutcome, { kind: "done" | "pending" }>, signed: boolean, mail?: { subject: string; body: string } | null): string {
  const p = o.pitch;
  const link = `[open it](${senderUrl(p.slug)})`;
  const host = hostOf(p.site_url);
  const parts: string[] = [];
  const readings = byStory(p.readings ?? [], (r) => r.weight);
  const errText = p.error?.split("|")[1] ?? null;

  if (o.kind === "pending") {
    parts.push(`**${o.name}: I'm opening ${host} on a phone in a real browser right now.** The proof page is already live and fills in by itself in a few seconds: ${link}.`);
  } else if (p.kind === "no_site") {
    parts.push(`**Proof page for ${o.name} is ready:** ${link}. ${o.name} has no website, so the page shows what a customer finds today next to the same business with a site of its own.`);
  } else if (p.status === "failed") {
    parts.push(`**Proof page for ${o.name} is ready:** ${link}. ${errText ?? "The site did not open in my browser."}${readings.length ? "" : " The page shows the rebuilt version only."}`);
  } else {
    parts.push(`**Proof page for ${o.name} is ready:** ${link}. I opened ${host} on a phone in Chrome${p.capture ? ` (it took ${((p.capture.navigationMs ?? 0) / 1000).toFixed(1)} s to open)` : ""} and put it next to the same business rebuilt.`);
  }
  if (o.reused) parts[0] += " (You asked for this one earlier today, so it's the same page.)";

  if (o.kind === "done" && readings.length) {
    parts.push(`Lead with this: ${readingLine(readings[0])}`);
    if (readings.length > 1) parts.push(`Also on the page:\n${readings.slice(1).map((r) => `- ${readingLine(r)}`).join("\n")}`);
  } else if (o.kind === "done" && p.status === "ready" && p.kind === "site") {
    parts.push("I found nothing clearly broken on a phone, so the page leads with the rebuilt version rather than faults.");
  }

  const email =
    mail ??
    p.email ??
    writeEmail({ businessName: o.name, host, link: pageUrl(p.slug), opener: p.lead?.opener ?? null, readings: [], kind: "site", offer: p.offer, hasServices: false, signer: { name: null, contact: null } });
  parts.push(`**Email, ready to send** (it links to the clean page address):\n\n${quote(`**Subject:** ${mdSafe(email.subject)}\n\n${mdSafe(email.body)}`)}`);
  parts.push(`Your own visits through the link above are not counted. Say **"how are my pitches?"** later to see who opened it and who answered.${signed ? "" : ` ${SIGN_HINT}`}`);
  return parts.join("\n\n");
}

function times(n: number): string {
  return n === 1 ? "once" : n === 2 ? "twice" : `${n} times`;
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

async function namesFor(rows: { place_id: string | null; site_url: string; site_title: string | null }[]): Promise<string[]> {
  return Promise.all(rows.map(async (r) => (await placeDetails(r.place_id, 2500).catch(() => null))?.name ?? (hostOf(r.site_url) || r.site_title || "A business")));
}

// what an owner typed is shown as text, never as Markdown (no links, no formatting)
const md = (t: string) => t.replace(/[\\`*_[\]()#<>!|]/g, "\\$&");

function answerWords(r: StatusRow): string {
  const who = r.response_from_sender ? " (from your own browser)" : "";
  const said = r.response_comment ? `, and wrote: "${md(r.response_comment)}"` : "";
  if (r.response === "want") return `tapped **I want this**${who}${r.response_contact ? ` and asked to be reached at ${md(r.response_contact)}` : ""}${said}`;
  return `tapped **Not interested**${who}${r.response_comment ? `, saying: "${md(r.response_comment)}"` : ""}`;
}

export async function statusReply(senderId: string): Promise<string> {
  const rows = await statusRows(senderId);
  if (!rows.length) return `You have no pitches yet. Search first, then say "pitch #1" to make one.`;
  const names = await namesFor(rows);
  const lines = rows.map((r, i) => {
    const name = `**${names[i]}**`;
    const page = `[page](${pageUrl(r.slug)})`;
    if (r.removed_at) return `${i + 1}. ${name}: the owner removed this page, so it is taken down.`;
    if (r.status === "capturing") return `${i + 1}. ${name}: the page is still being prepared. ${page}`;
    let s: string;
    if (!r.opens) s = r.response ? `${name} ${answerWords(r)}` : `${name} has not opened it yet`;
    else {
      s = `${name} opened it ${times(r.opens)}`;
      if (r.total_ms >= 5000) s += `, ${duration(r.total_ms)} in total`;
      s += r.response ? `, and ${answerWords(r)}` : r.last_open ? `, last ${ago(r.last_open)}` : "";
    }
    const own = r.own_opens ? ` Your own ${r.own_opens === 1 ? "visit is" : `${r.own_opens} visits are`} not counted.` : "";
    return `${i + 1}. ${s}. ${page}${own}`;
  });
  return [`**Your pitches** (newest first)`, lines.join("\n"), `Opens are counted from the page itself; nothing about the people who open it is stored.`].join("\n\n");
}

// Owner answers that arrived since the freelancer's last message, told once at the top of the next reply.
export async function newsLines(senderId: string): Promise<string | null> {
  const rows = await takeUntold(senderId).catch(() => [] as StatusRow[]);
  if (!rows.length) return null;
  const names = await namesFor(rows);
  const lines = rows.map((r, i) =>
    r.removed_at
      ? `${names[i]}: the owner removed this proof page, so it is taken down.`
      : `${names[i]} ${answerWords(r)} on their proof page.${r.response === "want" ? " Worth writing to them today." : ""}`,
  );
  return `**News:** ${lines.join(" ")}`;
}

export type { PitchRow };
