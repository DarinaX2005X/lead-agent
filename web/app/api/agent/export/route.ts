// The designer's leads as a CSV file: a signed link Frontage gives in chat, for that designer only, valid
// for 24 hours (lib/agent/pipeline.ts). No agent token: the designer opens it in a browser.
import { checkExport, leadsCsv } from "@/lib/agent/pipeline";

export const maxDuration = 30;
export const preferredRegion = "iad1";

export async function GET(request: Request) {
  const senderId = checkExport(new URL(request.url).searchParams.get("t"));
  if (!senderId)
    return new Response('This link has expired or is not valid. Ask Frontage for a new one: say "export my leads".', {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  const csv = await leadsCsv(senderId);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="frontage-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}
