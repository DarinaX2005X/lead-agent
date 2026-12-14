// Dev check: runs the real designer model on the four kit businesses and shows the result with its issues.
// Each load costs four model calls; /kit itself shows stored results.
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { generateCouldBeSpec } from "@/lib/couldbe";
import { Phone } from "@/components/ui/Phone";
import { CouldBe } from "@/components/ui/CouldBe";
import { KIT_BUSINESSES, inputFor } from "../site-texts";

export default async function LivePage() {
  if (process.env.NODE_ENV === "production") notFound();
  await connection();
  const results = await Promise.all(
    KIT_BUSINESSES.map(async (d) => {
      const t0 = Date.now();
      const r = await generateCouldBeSpec(inputFor(d), { timeoutMs: 30000 });
      return { d, ...r, ms: Date.now() - t0 };
    }),
  );
  return (
    <main className="kit-wrap" style={{ padding: "48px 0" }}>
      <div className="kit-fronts">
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
    </main>
  );
}
