// Stripe Checkout for the pitch pack, called by the Frontage agent (Agentverse hosted agents cannot
// import the Stripe SDK, so the session is created here over Stripe's REST API). Test mode only:
// a live key is refused. Same shape as the official stripe-horoscope-agent example: an embedded
// Checkout session goes into RequestPayment.metadata["stripe"]; its id is the transaction id that
// CommitPayment carries back, and payment_status == "paid" is the check.
import "server-only";

export type Pack = { id: string; pitches: number; amountCents: number; currency: string; name: string; description: string };

export const PACKS: Record<string, Pack> = {
  pitch10: {
    id: "pitch10",
    pitches: 10,
    amountCents: 1900,
    currency: "usd",
    name: "Frontage pitch pack",
    description: "10 proof pages: each business's site captured on a phone in a real browser, a redesign built from its own content, and the ready email.",
  },
};

const key = () => {
  const k = process.env.STRIPE_SECRET_KEY?.trim();
  return k && k.startsWith("sk_test_") ? k : null;
};
export const stripeReady = () => Boolean(key() && process.env.STRIPE_PUBLISHABLE_KEY?.trim().startsWith("pk_test_"));

function form(obj: Record<string, string | number>): string {
  return Object.entries(obj)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
}

async function stripe(method: "GET" | "POST", path: string, body?: Record<string, string | number>): Promise<Record<string, unknown>> {
  const r = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${key()}`, "content-type": "application/x-www-form-urlencoded" },
    body: body ? form(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  const j = (await r.json()) as Record<string, unknown>;
  if (!r.ok) throw new Error(`stripe ${r.status}: ${String((j.error as { message?: string })?.message ?? "").slice(0, 200)}`);
  return j;
}

function lineItem(p: Pack): Record<string, string | number> {
  return {
    "line_items[0][price_data][currency]": p.currency,
    "line_items[0][price_data][unit_amount]": p.amountCents,
    "line_items[0][price_data][product_data][name]": p.name,
    "line_items[0][price_data][product_data][description]": p.description,
    "line_items[0][quantity]": 1,
    mode: "payment",
    "payment_method_types[0]": "card",
    expires_at: Math.floor(Date.now() / 1000) + 1800,
  };
}

// Two sessions for one purchase: the embedded one renders inside ASI:One's payment card; the hosted one
// is a plain link for clients that do not show the card. Either one being paid completes the purchase.
export async function createCheckout(p: Pack, ref: { senderId: string; reference: string; base: string }) {
  const meta = { "metadata[sender_id]": ref.senderId, "metadata[reference]": ref.reference, "metadata[pack]": p.id, "metadata[service]": "frontage_pitch_pack" };
  const [embedded, hosted] = await Promise.all([
    stripe("POST", "/checkout/sessions", {
      ...lineItem(p),
      ...meta,
      ui_mode: "embedded",
      redirect_on_completion: "if_required",
      return_url: `${ref.base}/api/agent/paid?session_id={CHECKOUT_SESSION_ID}`,
    }),
    stripe("POST", "/checkout/sessions", {
      ...lineItem(p),
      ...meta,
      success_url: `${ref.base}/api/agent/paid?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${ref.base}/api/agent/paid?cancelled=1`,
    }),
  ]);
  return {
    embedded: {
      client_secret: String(embedded.client_secret),
      id: String(embedded.id),
      checkout_session_id: String(embedded.id),
      publishable_key: process.env.STRIPE_PUBLISHABLE_KEY!.trim(),
      currency: p.currency,
      amount_cents: String(p.amountCents),
      ui_mode: "embedded",
    },
    hosted: { id: String(hosted.id), url: String(hosted.url) },
  };
}

export async function checkoutPaid(id: string): Promise<{ paid: boolean; senderId: string | null; reference: string | null; pack: string | null }> {
  if (!/^cs_test_[A-Za-z0-9]+$/.test(id)) return { paid: false, senderId: null, reference: null, pack: null };
  const s = await stripe("GET", `/checkout/sessions/${id}`);
  const meta = (s.metadata ?? {}) as Record<string, string>;
  return { paid: s.payment_status === "paid", senderId: meta.sender_id ?? null, reference: meta.reference ?? null, pack: meta.pack ?? null };
}
