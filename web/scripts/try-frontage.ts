// Live, isolated smoke check. Uses public websites only, without loading Next's .env files.
import { compareSites, comparisonSites } from "../lib/agent/compare";
import { auditSite } from "../lib/agent/jobs";
import { runDirectorySearch } from "../lib/leads/search";
import { ALTERNATIVE_SOURCE } from "../lib/leads/alternative";

async function main() {
  const request = process.argv.slice(2).join(" ") || "plumbers in Phoenix";
  const sites = comparisonSites(request);
  if (sites) {
    if (!sites.length) throw new Error("Supply two to five different domains after compare.");
    console.log(await compareSites(sites, auditSite));
    return;
  }
  const parts = request.match(/^(.+) in (.+)$/i);
  if (!parts) throw new Error("Use plumbers in Phoenix or compare <domain> <domain>.");
  const result = await runDirectorySearch({ senderId: "", niche: parts[1], city: parts[2],
    offer: "website", offerText: "a better website", count: 5, deadline: Date.now() + 10000 }, true);
  if (!result) throw new Error("No local directory for this category and city. No Google lookup was made.");
  console.log(ALTERNATIVE_SOURCE, "-", result.totalFound, "candidates,", result.totalQualified, "with a verified issue and contact.");
  for (const l of result.leads) console.log(l.n, l.name, l.website, "\n ", l.reason.evidence);
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
