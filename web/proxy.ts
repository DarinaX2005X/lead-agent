// Only for the designer editor (/e/<slug>?k=<token>): a wrong or missing key, or a pitch that cannot be
// edited, answers a real 404 before the page renders. The page itself is a streamed route under Cache
// Components, so once it starts it can only show a not-found view with status 200; this answers first.
// The page repeats both checks (lib/editor/token.ts, the pitch row), so this is the status, not the guard.
import { NextResponse, type NextRequest } from "next/server";
import { checkEditToken } from "@/lib/editor/token";
import { getPitch } from "@/lib/pitch/store";

const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Not found</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1c7c;color:#f8f3e6;font:400 17px/1.5 system-ui,sans-serif;padding:24px}main{max-width:32rem}h1{font-size:28px;margin:0 0 8px}</style></head><body><main><h1>This edit link does not open a page</h1><p>The link may be incomplete, or the page is being redesigned right now. Ask Frontage in ASI:One for the edit link again.</p></main></body></html>`;

function notFound(): NextResponse {
  return new NextResponse(NOT_FOUND_HTML, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } });
}

export async function proxy(request: NextRequest) {
  const slug = decodeURIComponent(request.nextUrl.pathname.split("/")[2] ?? "");
  if (!slug || !checkEditToken(slug, request.nextUrl.searchParams.get("k"))) return notFound();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at || p.couldbe_status !== "ready") return notFound();
  return NextResponse.next({ headers: { "cache-control": "no-store" } });
}

export const config = { matcher: "/e/:slug" };
