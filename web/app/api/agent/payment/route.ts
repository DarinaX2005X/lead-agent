// The shared payment registry for the agents (see lib/agent/payment-ledger.ts).
// Body: { op: "issue", agent, requester, net, baseFet, ttlS } -> { reference, fet, amountAtto, createdAt, expiresAt }
//       { op: "get", agent, reference }                      -> { quote }
//       { op: "claim", agent, reference, txHash }            -> { ok }  (false: this transaction was already used)
//       { op: "review", agent, reference, txHash, net, paidAtto, candidates } -> { ok } (written down, nothing claimed)
//       { op: "near", agent, reference, net, paidAtto, decimals } -> { exact, references } (quotes that amount is, or could be, for)
import { agentBody } from "@/lib/agent/auth";
import { AGENTS, claimTx, exactQuotes, getQuote, issueQuote, nearQuotes, recordReview, type PayingAgent } from "@/lib/agent/payment-ledger";

export const maxDuration = 15;
export const preferredRegion = "iad1";

export async function POST(request: Request) {
  const r = await agentBody(request);
  if ("error" in r) return r.error;
  const b = r.body;
  const agent = String(b.agent ?? "") as PayingAgent;
  if (!(AGENTS as readonly string[]).includes(agent)) return Response.json({ error: "invalid_agent" }, { status: 400 });
  try {
    if (b.op === "issue") {
      const net = b.net === "mainnet" ? "mainnet" : "testnet";
      const baseFet = String(b.baseFet ?? "");
      if (!/^\d{1,9}(\.\d{1,18})?$/.test(baseFet)) return Response.json({ error: "invalid_amount" }, { status: 400 });
      const ttlS = Math.min(7200, Math.max(60, Number(b.ttlS) || 1800));
      const requester = String(b.requester ?? "").slice(0, 120);
      if (!requester) return Response.json({ error: "invalid_requester" }, { status: 400 });
      // rate_limited / busy are answers, not failures: the agent tells the buyer plainly
      return Response.json(await issueQuote({ agent, requester, net, baseFet, ttlS }));
    }
    const reference = String(b.reference ?? "");
    if (!/^(fr|au|st)-[0-9a-f]{24}$/.test(reference)) return Response.json({ error: "invalid_reference" }, { status: 400 });
    if (b.op === "get") return Response.json({ quote: await getQuote(agent, reference) });
    if (b.op === "claim") {
      const txHash = String(b.txHash ?? "");
      if (!/^[0-9A-Fa-f]{64}$/.test(txHash) && !/^cs_test_[A-Za-z0-9]+$/.test(txHash)) return Response.json({ error: "invalid_tx" }, { status: 400 });
      return Response.json({ ok: await claimTx({ agent, reference, txHash }) });
    }
    if (b.op === "review") {
      const txHash = String(b.txHash ?? "");
      const paidAtto = String(b.paidAtto ?? "");
      const candidates = (Array.isArray(b.candidates) ? b.candidates : []).map(String).filter((c) => /^(fr|au|st)-[0-9a-f]{24}$/.test(c)).slice(0, 50);
      if (!/^[0-9A-Fa-f]{64}$/.test(txHash) || !/^\d{1,40}$/.test(paidAtto)) return Response.json({ error: "invalid_review" }, { status: 400 });
      await recordReview({ txHash, net: b.net === "mainnet" ? "mainnet" : "testnet", paidAtto, candidates, reportedBy: `${agent}:${reference}` });
      console.warn("payment held for review", txHash.slice(0, 12), candidates.length, "candidates");
      return Response.json({ ok: true });
    }
    if (b.op === "near") {
      const paidAtto = String(b.paidAtto ?? "");
      if (!/^\d{1,40}$/.test(paidAtto)) return Response.json({ error: "invalid_amount" }, { status: 400 });
      const net = b.net === "mainnet" ? "mainnet" : "testnet";
      // an amount that is exactly some quote's is that quote's: never a near miss for anyone else
      const exact = await exactQuotes(net, paidAtto);
      return Response.json({ exact, references: exact.length ? [] : await nearQuotes(net, paidAtto, b.decimals === 2 ? 2 : 4) });
    }
    return Response.json({ error: "invalid_op" }, { status: 400 });
  } catch (e) {
    console.error("payment registry failed", (e as Error).message);
    return Response.json({ error: "registry_unavailable" }, { status: 503 });
  }
}
