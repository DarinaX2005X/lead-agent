// "How are my pitches?" as a pipeline by stage (not sent yet, sent, opened, replied, wants it, won), each
// with its next step, and the designer's leads as a CSV file for a spreadsheet or a CRM.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { baseUrl, pageUrl, senderUrl } from "@/lib/pitch/run";
import { knownPlace } from "@/lib/places";
import { channelLabel, withPhone, type Contacts } from "@/lib/leads/contacts";
import { pitchNames } from "@/lib/agent/names";
import { pipelineRows, recentSearches, stageOf, STAGE_LABEL, type PipelineRow, type Stage } from "@/lib/agent/pipeline-store";
import { channelsForPitch } from "@/lib/agent/pitch-contacts";
import { bare } from "@/lib/agent/format";

const ORDER: Stage[] = ["wants_it", "replied", "opened", "sent", "not_sent", "won"];
const esc = (s: string) => s.replace(/([\\`*_{}[\]()#+!<>|~])/g, "\\$1");

function ago(iso: string | null): string {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const daysSince = (iso: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : 0);

function line(r: PipelineRow, name: string, stage: Stage): string {
  const page = `[page](${senderUrl(r.slug)})`;
  const n = `**${esc(name)}**`;
  switch (stage) {
    case "wants_it":
      return `${n} tapped "I want this" ${ago(r.response_at)}. Write to them today with your price and two times you can talk. ${page}`;
    case "replied":
      return `${n} answered "Not interested" ${ago(r.response_at)}. ${page}`;
    case "opened": {
      const hot = r.opens_today >= 2 ? " This is a good time to call or follow up." : "";
      return `${n} opened it ${times(r.opens)}, last ${ago(r.last_open)}.${hot} ${page}`;
    }
    case "sent": {
      const d = Math.floor(daysSince(r.sent_at));
      const next = d >= 7 ? " A last short follow-up is due." : d >= 3 ? " A follow-up with a new angle is due." : "";
      return `${n}: sent ${ago(r.sent_at)}${r.sent_channel ? ` by ${esc(r.sent_channel)}` : ""}, not opened yet.${next} ${page}`;
    }
    case "not_sent":
      return `${n}: ${r.couldbe_status === "ready" ? "the redesign is ready" : "the redesign is still being built"}. Say **send kit for ${esc(name)}** for the messages. ${page}`;
    case "won":
      return `${n}: won. ${page}`;
    default:
      return `${n}: taken down by the owner.`;
  }
}

export type Pipeline = { text: string; card: Record<string, unknown> | null; counts: Record<Stage, number> };

export async function pipelineFor(senderId: string): Promise<Pipeline> {
  const rows = await pipelineRows(senderId, 30);
  const counts = Object.fromEntries([...ORDER, "removed"].map((s) => [s, 0])) as Record<Stage, number>;
  if (!rows.length)
    return { text: `You have no pitches yet. Search first, then tap "Make proof page" on a lead (or say "pitch 1").`, card: null, counts };
  const names = await pitchNames(rows);
  const byStage = new Map<Stage, { r: PipelineRow; name: string }[]>();
  rows.forEach((r, i) => {
    const s = stageOf(r);
    counts[s]++;
    byStage.set(s, [...(byStage.get(s) ?? []), { r, name: names[i] }]);
  });
  const parts = [`**Your pitches by stage** (${rows.length} in all)`];
  const children: Record<string, unknown>[] = [];
  for (const s of ORDER) {
    const xs = byStage.get(s) ?? [];
    if (!xs.length) continue;
    parts.push(`**${STAGE_LABEL[s]} (${xs.length})**\n${xs.map((x) => `- ${line(x.r, x.name, s)}`).join("\n")}`);
    children.push({ type: "heading", value: `${STAGE_LABEL[s]} (${xs.length})`, level: 3 });
    for (const x of xs.slice(0, 6)) {
      const row: Record<string, unknown>[] = [{ type: "text", value: x.name.slice(0, 60) + (s === "opened" ? ` · opened ${times(x.r.opens)}` : ""), style: s === "wants_it" ? "emphasis" : undefined }];
      if (s === "not_sent") row.push({ type: "button", label: "Send kit", action: { selection: { action: "kit", slug: x.r.slug } } });
      if (s === "not_sent" || s === "sent") row.push({ type: "button", label: "I sent it", action: { selection: { action: "sent", slug: x.r.slug } } });
      if (s === "wants_it" || s === "opened" || s === "replied") row.push({ type: "button", label: "Mark won", action: { selection: { action: "won", slug: x.r.slug } } });
      row.push({ type: "button", label: "Open", action: { redirect: senderUrl(x.r.slug) } });
      children.push({ type: "group", direction: "row", gap: 8, children: row.map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined))) });
    }
  }
  const gone = byStage.get("removed") ?? [];
  if (gone.length) parts.push(`Taken down by the owner: ${gone.map((x) => esc(x.name)).join(", ")}.`);
  const csv = exportUrl(senderId);
  parts.push(`Opens are counted from the page itself; your own visits are not counted. Tap **I sent it** after you send a page, so follow-ups come at the right time. [Download your leads as a CSV file](${csv}) (the link works for 24 hours).`);
  children.push({ type: "button", label: "Download CSV", action: { redirect: csv } });
  return { text: parts.join("\n\n"), card: { root: { type: "section", title: "Your pitches", children } }, counts };
}

// ---------- CSV export (a signed link, for this designer only, valid 24 hours) ----------

const sig = (senderId: string, exp: number) => createHmac("sha256", `${env.agentToken ?? "frontage"}:export`).update(`${senderId}.${exp}`).digest("base64url").slice(0, 32);

export function exportUrl(senderId: string): string {
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  return `${baseUrl()}/api/agent/export?t=${Buffer.from(`${senderId}.${exp}.${sig(senderId, exp)}`).toString("base64url")}`;
}

export function checkExport(token: string | null): string | null {
  if (!token || token.length > 200) return null;
  const [senderId, expRaw, given] = Buffer.from(token, "base64url").toString("utf8").split(".");
  const exp = Number(expRaw);
  if (!/^u_[0-9a-f]{24}$/.test(senderId ?? "") || !Number.isFinite(exp) || exp * 1000 < Date.now() || !given) return null;
  const want = Buffer.from(sig(senderId, exp));
  const got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got) ? senderId : null;
}

// A cell a spreadsheet will not run as a formula, quoted.
export function cell(v: unknown): string {
  let s = v == null ? "" : String(v).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export async function leadsCsv(senderId: string): Promise<string> {
  const [rows, searches] = await Promise.all([pipelineRows(senderId, 200), recentSearches(senderId, 30)]);
  const byPlace = new Map(rows.filter((r) => r.place_id).map((r) => [r.place_id!, r]));
  const names = await pitchNames(rows);
  const nameOf = new Map(rows.map((r, i) => [r.slug, names[i]]));
  const out: string[][] = [["Business", "Website", "Stage", "Proof page", "Opens", "Last opened", "Owner answer", "Best contact", "All contacts", "Why it is a lead", "Search", "Found"]];
  const seen = new Set<string>();
  for (const s of searches) {
    for (const l of s.leads) {
      if (seen.has(l.placeId)) continue;
      seen.add(l.placeId);
      const place = await knownPlace(l.placeId);
      const r = byPlace.get(l.placeId);
      const channels = r ? await channelsForPitch(r).catch(() => withPhone(l.contacts as Contacts | undefined, place?.phone ?? null)) : withPhone(l.contacts as Contacts | undefined, place?.phone ?? null);
      out.push([
        (r ? nameOf.get(r.slug) : null) ?? l.brand ?? place?.name ?? "",
        place?.website ?? "",
        r ? STAGE_LABEL[stageOf(r)] : "No proof page yet",
        r ? pageUrl(r.slug) : "",
        r ? String(r.opens) : "",
        r?.last_open ? new Date(r.last_open).toISOString() : "",
        r?.response === "want" ? "I want this" : r?.response === "not_interested" ? "Not interested" : "",
        channels[0] ? channelLabel(channels[0]) : "",
        channels.map(channelLabel).join("; "),
        bare(l.reason.evidence),
        `${s.niche} in ${s.city}`,
        new Date(s.created_at).toISOString().slice(0, 10),
      ]);
    }
  }
  // proof pages made from an address, without a lead search
  for (const r of rows) {
    if (r.place_id && seen.has(r.place_id)) continue;
    const channels = await channelsForPitch(r).catch(() => []);
    out.push([nameOf.get(r.slug) ?? "", r.site_url, STAGE_LABEL[stageOf(r)], pageUrl(r.slug), String(r.opens), r.last_open ? new Date(r.last_open).toISOString() : "", r.response === "want" ? "I want this" : r.response === "not_interested" ? "Not interested" : "", channels[0] ? channelLabel(channels[0]) : "", channels.map(channelLabel).join("; "), r.readings?.[0]?.title ?? "", "", new Date(r.created_at).toISOString().slice(0, 10)]);
  }
  return out.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

// "send kit for Ocean Plumbing", "mark #2 won": one of the designer's own pages by its name or its number
// in the pipeline (newest first).
export async function findPitch(senderId: string, ref: string): Promise<{ slug: string; name: string } | null> {
  const rows = await pipelineRows(senderId, 30);
  if (!rows.length) return null;
  const n = ref.match(/^#?(\d{1,2})$/)?.[1];
  const names = await pitchNames(rows);
  if (n) {
    const i = Number(n) - 1;
    return rows[i] ? { slug: rows[i].slug, name: names[i] } : null;
  }
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const want = norm(ref);
  if (want.length < 3) return null;
  const i = names.findIndex((x) => norm(x) === want);
  const j = i >= 0 ? i : names.findIndex((x) => norm(x).includes(want) || want.includes(norm(x)));
  return j >= 0 ? { slug: rows[j].slug, name: names[j] } : null;
}
