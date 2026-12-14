// Dev check: runs the real designer model on the four kit businesses and shows the result with its issues.
// Each load costs four model calls; /kit itself shows stored results. Not available in production.
// Everything dynamic sits inside Suspense, so the static shell prerenders and `next build` passes.
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { generateCouldBeSpec } from "@/lib/couldbe";
import { Phone } from "@/components/ui/Phone";
import { CouldBe } from "@/components/ui/CouldBe";
import { KIT_BUSINESSES, inputFor } from "../site-texts";

export default function LivePage() {
  return (
    <main className="kit-wrap" style={{ padding: "48px 0" }}>
      <Suspense fallback={<p className="ft-body ft-quiet">Asking the designer model for four pages</p>}>
        <Live />
      </Suspense>
    </main>
  );
}

async function Live() {
  await connection();
  if (process.env.NODE_ENV === "production") notFound();
  const results = await Promise.all(
    KIT_BUSINESSES.map(async (d) => {
      const t0 = Date.now();
      const r = await generateCouldBeSpec(inputFor(d), { timeoutMs: 30000 });
      return { d, ...r, ms: Date.now() - t0 };
    }),
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
      {results.map((r) => (
        <div key={r.d.name} style={{ display: "grid", gap: 12 }}>
          <Phone light="lit" scale={0.62} scroll label={r.d.name}>
            <CouldBe data={r.d} spec={r.spec} />
          </Phone>
          <pre className="ft-small ft-quiet" style={{ whiteSpace: "pre-wrap", maxWidth: 260 }} data-spec={r.d.name}>
            {r.source} {r.ms} ms{"\n"}
            {r.issues.join("\n")}
            {"\n"}
            {JSON.stringify(r.spec)}
          </pre>
        </div>
      ))}
    </div>
  );
}
