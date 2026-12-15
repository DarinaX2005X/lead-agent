// The designer's private links for a proof page: the editor ("Edit before you send") and the site
// download for the hand-over. Only the designer who made the pitch ever gets them, and only once the
// redesign exists (the editor works on it). They live on the product's own address, like the proof page.
import "server-only";
import { handoffFor } from "@/lib/editor";
import { baseUrl } from "@/lib/pitch/run";

export type Handoff = { edit: string; download: string };

const onSite = (u: string) => {
  const x = new URL(u);
  return `${baseUrl()}${x.pathname}${x.search}`;
};

export function handoffLinks(p: { slug: string; sender_id: string; couldbe_status: string | null; removed_at?: unknown }, requester: string): Handoff | null {
  if (p.sender_id !== requester || p.couldbe_status !== "ready" || p.removed_at) return null;
  try {
    const h = handoffFor(p.slug);
    return { edit: onSite(h.editLink), download: onSite(h.exportLink) };
  } catch (e) {
    console.error("editor links unavailable", (e as Error).message);
    return null;
  }
}

// The line that goes with the editor link wherever a designer sees it.
export const editNote = (edit: string, pageUrl: string) =>
  `Before you send it, you can adjust the redesign in your private editor: [Edit before you send](${edit}). That link is only for you, so don't forward it to the business. The link to send the owner is the proof page: ${pageUrl}`;
