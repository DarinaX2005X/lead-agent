// The shared payment registry for the agents (see lib/agent/payment-ledger.ts).
// Body: { op: "issue", agent, requester, net, baseFet, ttlS } -> { reference, fet, amountAtto, createdAt, expiresAt }
//       { op: "get", agent, reference }                      -> { quote }
//       { op: "claim", agent, reference, txHash }            -> { ok }  (false: this transaction was already used)
import { agentBody } from "@/lib/agent/auth";
import { AGENTS, claimTx, getQuote, issueQuote, type PayingAgent } from "@/lib/agent/payment-ledger";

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
      const q = await issueQuote({ agent, requester: String(b.requester ?? "").slice(0, 120), net, baseFet, ttlS });
      return q ? Response.json(q) : Response.json({ error: "no_amount" }, { status: 503 });
    }
    const reference = String(b.reference ?? "");
    if (!/^(fr|au|st)-[0-9a-f]{24}$/.test(reference)) return Response.json({ error: "invalid_reference" }, { status: 400 });
    if (b.op === "get") return Response.json({ quote: await getQuote(agent, reference) });
    if (b.op === "claim") {
      const txHash = String(b.txHash ?? "");
      if (!/^[0-9A-Fa-f]{64}$/.test(txHash) && !/^cs_test_[A-Za-z0-9]+$/.test(txHash)) return Response.json({ error: "invalid_tx" }, { status: 400 });
      return Response.json({ ok: await claimTx({ agent, reference, txHash }) });
    }
    return Response.json({ error: "invalid_op" }, { status: 400 });
  } catch (e) {
    console.error("payment registry failed", (e as Error).message);
    return Response.json({ error: "registry_unavailable" }, { status: 503 });
  }
}
