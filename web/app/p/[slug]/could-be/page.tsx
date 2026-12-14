// One could-be page on its own, at the phone's full width: what the Luxor Chrome opens to render and
// measure a studio draft before it is published. Reached only by a short-lived signed link
// (lib/studio/token.ts: ?d=<draft or "live">&e=<expiry>&t=<signature>); anything else is a 404, and
// the page is never indexed. Google Places content is fetched live here, like on the proof page.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CouldBe } from "@/components/ui/CouldBe";
import { parseCouldBeSpec } from "@/lib/couldbe/validate";
import type { CouldBeSpec } from "@/lib/couldbe/spec";
import { photoUrl, placeDetailsForRun } from "@/lib/pitch/place";
import { getPitch, getSigner } from "@/lib/pitch/store";
import { couldBeDataFor } from "@/lib/studio/data";
import { getRun } from "@/lib/studio/store";
import { verifyDraft } from "@/lib/studio/token";
import "./could-be.css";

export const metadata: Metadata = {
  title: "Could be",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

type Props = PageProps<"/p/[slug]/could-be">;

export default function CouldBePage(props: Props) {
  return (
    <Suspense fallback={null}>
      <CouldBeDraft {...props} />
    </Suspense>
  );
}

async function CouldBeDraft({ params, searchParams }: Props) {
  const { slug } = await params;
  const q = await searchParams;
  const draft = verifyDraft(slug, q.d, q.e, q.t);
  if (!draft) notFound();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) notFound();

  let spec: CouldBeSpec | null = null;
  if (draft === "live") spec = p.couldbe_status === "ready" ? parseCouldBeSpec(p.couldbe) : null;
  else {
    const run = await getRun(slug).catch(() => null);
    const d = run?.state.drafts.find((x) => x.n === Number(draft));
    spec = d ? parseCouldBeSpec(d.spec) : null;
  }
  if (!spec) notFound();

  const [place, signer] = await Promise.all([placeDetailsForRun(p.place_id).catch(() => null), getSigner(p.sender_id)]);
  const photo = await photoUrl(place?.photoName ?? null).catch(() => null);
  return (
    <main className="cb-route">
      <CouldBe data={couldBeDataFor(p, place, photo, signer.name)} spec={spec} />
    </main>
  );
}
