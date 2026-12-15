// The shared payment registry for the agents (see lib/agent/payment-ledger.ts).
// Body: { op: "issue", agent, requester, net, baseFet, ttlS } -> { reference, fet, amountAtto, createdAt, expiresAt }
//       { op: "get", agent, reference }                      -> { quote }
//       { op: "claim", agent, reference, txHash, status? }   -> { ok }  (false: this transaction was already used)
//       { op: "near", agent, reference, net, paidAtto, decimals } -> { references } (open quotes that amount could be for)
import { agentBody } from "@/lib/agent/auth";
import { AGENTS, claimTx, getQuote, issueQuote, nearQuotes, type PayingAgent } from "@/lib/agent/payment-ledger";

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
      return Response.json({ ok: await claimTx({ agent, reference, txHash, status: b.status === "review" ? "review" : "paid" }) });
    }
    if (b.op === "near") {
      const paidAtto = String(b.paidAtto ?? "");
      if (!/^\d{1,40}$/.test(paidAtto)) return Response.json({ error: "invalid_amount" }, { status: 400 });
      return Response.json({ references: await nearQuotes(b.net === "mainnet" ? "mainnet" : "testnet", paidAtto, b.decimals === 2 ? 2 : 4) });
    }
    return Response.json({ error: "invalid_op" }, { status: 400 });
  } catch (e) {
    console.error("payment registry failed", (e as Error).message);
    return Response.json({ error: "registry_unavailable" }, { status: 503 });
  }
}
