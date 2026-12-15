// Frontage's calls about the designer's own work: their profile, the send kit for a proof page, the
// pipeline, and "I sent it" / "won". Every op acts only on the calling designer's own pages.
// Body: { senderId, op: "profile_get" | "profile_save" (fields) | "profile_ask" | "kit" (slug, all?) |
//         "sent" (slug, channel?) | "won" (slug) | "pipeline" }
import { agentBody, SENDER_ID } from "@/lib/agent/auth";
import { askOnce, checkPatch, getProfile, profileLines, PROFILE_HINT, saveProfile } from "@/lib/agent/profile";
import { esc, kitFor, kitText } from "@/lib/agent/kit";
import { markSent, markWon } from "@/lib/agent/pipeline-store";
import { pipelineFor } from "@/lib/agent/pipeline";
import { pitchName } from "@/lib/agent/names";
import { getPitch } from "@/lib/pitch/store";

export const maxDuration = 25;
export const preferredRegion = "iad1";

const SLUG = /^[A-Za-z0-9_-]{10,40}$/;

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const senderId = String(r.body.senderId ?? "");
  if (!SENDER_ID.test(senderId)) return Response.json({ error: "invalid_sender" }, { status: 400 });
  const op = String(r.body.op ?? "");
  const slug = String(r.body.slug ?? "");

  if (op === "profile_get") return Response.json({ profile: await getProfile(senderId) });
  if (op === "profile_ask") {
    const profile = await getProfile(senderId);
    const ask = !profile.askedAt && !profile.name && (await askOnce(senderId));
    return Response.json({ ask, profile });
  }
  if (op === "profile_save") {
    const fields = r.body.fields && typeof r.body.fields === "object" ? (r.body.fields as Record<string, unknown>) : {};
    const { patch, rejected } = checkPatch(fields);
    const profile = Object.keys(patch).length ? await saveProfile(senderId, patch) : await getProfile(senderId);
    const saved = Object.keys(patch).length > 0;
    const text = [
      saved ? "Saved. Your proof pages now show:" : "Nothing was saved yet. Your profile:",
      profileLines(profile).map((l) => `- ${esc(l)}`).join("\n"),
      rejected.length ? `I left out the ${rejected.join(", ")}: it didn't look right. ${PROFILE_HINT}` : PROFILE_HINT,
    ].join("\n\n");
    return Response.json({ saved, rejected, profile, text });
  }
  if (op === "pipeline") return Response.json(await pipelineFor(senderId));
  if (!SLUG.test(slug)) return Response.json({ error: "invalid_slug" }, { status: 400 });
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.sender_id !== senderId) return Response.json({ error: "not_yours" }, { status: 404 });
  const name = esc(await pitchName(p));
  if (op === "kit") {
    const kit = await kitFor(p);
    return Response.json({ kit, text: `**How to send ${name} their page**\n\n${kitText(kit, r.body.all === true)}` });
  }
  if (op === "sent") {
    const channel = typeof r.body.channel === "string" ? r.body.channel.replace(/[^A-Za-z ]/g, "").slice(0, 40) || null : null;
    await markSent(senderId, slug, channel);
    return Response.json({ text: `Noted: you sent ${name} their page. I'll tell you when they open it, and suggest a follow-up with a new angle on day 3 and day 7 if they haven't answered.` });
  }
  if (op === "won") {
    await markWon(senderId, slug);
    return Response.json({ text: `Congratulations on ${name}. It's marked as won in your pipeline.` });
  }
  return Response.json({ error: "invalid_op" }, { status: 400 });
}
