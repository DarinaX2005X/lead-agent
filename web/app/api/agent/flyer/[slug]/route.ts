// A printable one-page flyer for a business without a website, to leave behind on a walk-in: the sample
// site on a phone, a QR code to the proof page, and who made it. A signed link (lib/agent/kit.ts) that only
// Frontage gives to the page's own designer; the page itself holds nothing private.
import { timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import { flyerSig } from "@/lib/agent/kit";
import { getProfile } from "@/lib/agent/profile";
import { pitchName } from "@/lib/agent/names";
import { baseUrl, pageUrl } from "@/lib/pitch/run";
import { getPitch } from "@/lib/pitch/store";

export const maxDuration = 20;
export const preferredRegion = "iad1";

const ENT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const html = (s: string) => s.replace(/[&<>"']/g, (c) => ENT[c]);

const STYLE = `
@page{size:letter;margin:14mm}
*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#15171a;background:#fff}
main{max-width:760px;margin:0 auto;padding:32px 28px;display:grid;grid-template-columns:1fr 250px;gap:28px;align-items:start}
h1{font-size:34px;line-height:1.1;margin:0 0 12px;letter-spacing:-.01em}
p{margin:0 0 12px}.lead{font-size:19px}
.phone{border:10px solid #15171a;border-radius:28px;overflow:hidden;aspect-ratio:9/19;background:#eef0f3}
.phone img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.qr{width:190px;height:190px;margin:18px 0 6px}.qr svg{width:100%;height:100%}
.small{font-size:13px;color:#555}.who{margin-top:22px;padding-top:14px;border-top:1px solid #ddd}
@media (max-width:640px){main{grid-template-columns:1fr}}
@media print{.noprint{display:none}}`;

export async function GET(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const k = new URL(request.url).searchParams.get("k") ?? "";
  const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return notFound();
  const want = Buffer.from(flyerSig(slug));
  const got = Buffer.from(k);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return notFound();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return notFound();
  const [name, profile] = await Promise.all([pitchName(p), getProfile(p.sender_id).catch(() => null)]);
  const link = pageUrl(slug);
  const qr = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const shot = p.couldbe_status === "ready" ? `${baseUrl()}/p/${slug}/could-be/shot.jpg` : null;
  const who = profile?.name ? html(profile.name) : "a local web designer";
  const offer = [profile?.priceFromUsd ? `Sites like this from $${profile.priceFromUsd.toLocaleString("en-US")}` : null, profile?.timeline ? `usually ready in ${html(profile.timeline)}` : null]
    .filter(Boolean)
    .join(", ");
  const portfolio = profile?.portfolioUrl ? `, <span class="small">${html(profile.portfolioUrl)}</span>` : "";
  const picture = shot
    ? `<div class="phone"><img src="${html(shot)}" alt="The sample website on a phone"></div>`
    : `<p class="small">The sample site is still being built. Reload this page in a few minutes to include its picture.</p>`;
  const page = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">`,
    `<title>A website for ${html(name)}</title><style>${STYLE}</style></head><body><main><section>`,
    `<h1>A website for ${html(name)}</h1>`,
    `<p class="lead">Customers who look you up on Google today find no website. I made you a free sample of one, with your details, so you can see how it would look on a phone.</p>`,
    `<p>Scan the code to open it on your phone. There's no cost to look and no obligation.</p>`,
    `<div class="qr" role="img" aria-label="QR code to the sample website">${qr}</div>`,
    `<p class="small">${html(link)}</p>`,
    `<div class="who"><p>Made by ${who}${portfolio}.</p>${offer ? `<p class="small">${offer}.</p>` : ""}</div>`,
    `<p class="noprint small">Print this page (Ctrl+P or Cmd+P) to leave it with the owner.</p>`,
    `</section><aside>${picture}</aside></main></body></html>`,
  ].join("\n");
  return new Response(page, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "content-security-policy": "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
    },
  });
}
