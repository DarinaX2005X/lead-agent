// Stripe test-mode Checkout for the Frontage agent's pitch pack.
// Body: { op: "create", senderId, pack, reference } -> { ok, pack, embedded, hosted }
//       { op: "verify", senderId, checks: [{ id, reference }] } -> { paid, id, reference }
import { agentBody, SENDER_ID } from "@/lib/agent/auth";
import { PACKS, checkoutPaid, createCheckout, stripeReady } from "@/lib/agent/stripe";
import { baseUrl } from "@/lib/pitch/run";

export const maxDuration = 20;
export const preferredRegion = "iad1";

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const senderId = String(r.body.senderId ?? "");
  if (!SENDER_ID.test(senderId)) return Response.json({ error: "invalid_sender" }, { status: 400 });
  if (!stripeReady()) return Response.json({ ok: false, error: "stripe_not_configured" });
  try {
    if (r.body.op === "verify") {
      // a session counts only for the sender and the pack request it was made for; the agent then
      // records it as spent, so one payment unlocks one pack once
      const checks = (Array.isArray(r.body.checks) ? r.body.checks : []).slice(0, 6) as { id?: unknown; reference?: unknown }[];
      for (const c of checks) {
        const id = String(c?.id ?? "");
        const reference = String(c?.reference ?? "");
        if (!id || !reference) continue;
        const s = await checkoutPaid(id);
        if (s.paid && s.senderId === senderId && s.reference === reference) return Response.json({ ok: true, paid: true, id, reference, pack: s.pack });
      }
      return Response.json({ ok: true, paid: false });
    }
    const pack = PACKS[String(r.body.pack ?? "pitch10")];
    if (!pack) return Response.json({ error: "unknown_pack" }, { status: 400 });
    const reference = String(r.body.reference ?? "").slice(0, 80) || "frontage";
    const c = await createCheckout(pack, { senderId, reference, base: baseUrl() });
    return Response.json({ ok: true, pack: { id: pack.id, pitches: pack.pitches, amount: (pack.amountCents / 100).toFixed(2), currency: pack.currency.toUpperCase() }, ...c });
  } catch (e) {
    console.error("checkout failed", (e as Error).message);
    return Response.json({ ok: false, error: "stripe_failed" });
  }
}
