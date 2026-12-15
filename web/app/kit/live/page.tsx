// Dev check: the newest pages the studio made through the real pipeline (read the site, plan, build,
// render, critic), each in a phone with what the studio decided and what it measured. Reads stored
// results only, so a load costs no model call. Not available in production.
// Everything dynamic sits inside Suspense, so the static shell prerenders and `next build` passes.
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { Phone } from "@/components/ui/Phone";
import { CouldBe } from "@/components/ui/CouldBe";
import { parseCouldBeSpec } from "@/lib/couldbe";
import { getPitch, getSigner } from "@/lib/pitch/store";
import { placeDetailsForRun } from "@/lib/pitch/place";
import { baseUrl } from "@/lib/pitch/run";
import { pageDataFor } from "@/lib/studio/data";
import type { StudioState } from "@/lib/studio/store";

export default function LivePage() {
  return (
    <main className="kit-wrap" style={{ padding: "48px 0" }}>
      <Suspense fallback={<p className="ft-body ft-quiet">Loading the studio&apos;s newest pages</p>}>
        <Live />
      </Suspense>
    </main>
  );
}

async function Live() {
  await connection();
  if (process.env.NODE_ENV === "production") notFound();
  const rows = (await db()`
    select s.slug, s.state from studio_runs s join pitches p on p.slug = s.slug
    where p.couldbe_status = 'ready' and p.removed_at is null and s.state ? 'final'
    order by s.updated_at desc limit 12`) as { slug: string; state: StudioState }[];
  const pages = await Promise.all(
    rows.map(async (r) => {
      const p = await getPitch(r.slug);
      if (!p) return null;
      const [place, signer] = await Promise.all([placeDetailsForRun(p.place_id).catch(() => null), getSigner(p.sender_id)]);
      const data = await pageDataFor(p, place, signer.name, baseUrl());
      const plan = (r.state.brief ?? {}) as { purpose?: string; primary?: { what?: string } };
      const final = r.state.drafts.find((d) => d.n === r.state.final?.n);
      return { slug: r.slug, url: p.site_url, data, spec: parseCouldBeSpec(p.couldbe), plan, findings: final?.findings ?? [] };
    }),
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
      {pages.map((r) =>
        r ? (
          <div key={r.slug} style={{ display: "grid", gap: 12, alignContent: "start" }}>
            <Phone light="lit" scale={0.62} scroll label={r.data.name}>
              <CouldBe data={r.data} spec={r.spec} />
            </Phone>
            <pre className="ft-small ft-quiet" style={{ whiteSpace: "pre-wrap", maxWidth: 260 }} data-slug={r.slug}>
              {r.slug} {r.url || "no site"}
              {"\n"}
              {r.plan.purpose ?? ""}
              {"\n"}
              {r.plan.primary?.what ?? ""}
              {"\n"}
              {r.findings.map((f) => `${f.level}: ${f.text}`).join("\n")}
            </pre>
          </div>
        ) : null,
      )}
    </div>
  );
}
