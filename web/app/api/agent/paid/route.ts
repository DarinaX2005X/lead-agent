// Where Stripe Checkout lands after the pitch pack is paid from the plain link: a short note that sends
// the person back to the chat, where Frontage confirms the payment with Stripe itself.
export function GET(request: Request) {
  const cancelled = new URL(request.url).searchParams.has("cancelled");
  const title = cancelled ? "Payment cancelled" : "Payment received";
  const line = cancelled
    ? "Nothing was charged. You can go back to ASI:One and keep using your free proof pages."
    : "Go back to your chat with Frontage in ASI:One and say “paid”. Frontage checks the payment with Stripe and adds the proof pages to your account.";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1c7c;color:#f8f3e6;font:18px/1.5 system-ui,sans-serif}main{max-width:32rem;padding:2rem}h1{font-size:2rem;margin:0 0 .75rem}</style></head>
<body><main><h1>${title}</h1><p>${line}</p><p>This is a test-mode payment: no real money moves.</p></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
