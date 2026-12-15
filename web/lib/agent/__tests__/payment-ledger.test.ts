// The shared payment registry against the real database (DATABASE_URL from .env.local): unique amounts
// and namespaced references for quotes issued at the same time, and a transaction claimed once across
// all agents. Rows are written on the testnet network with requester "test:ledger".
// Run from app/web: `npx tsx --conditions=react-server --env-file=.env.local --test lib/agent/__tests__/payment-ledger.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { claimTx, getQuote, issueQuote, toAtto } from "../payment-ledger";

const hash = () => randomBytes(32).toString("hex").toUpperCase();

describe("payment registry", () => {
  it("gives quotes issued at the same time different amounts and their own references", async () => {
    const qs = await Promise.all(
      Array.from({ length: 12 }, (_, i) => issueQuote({ agent: i % 2 ? "auditor" : "frontage", requester: "test:ledger", net: "testnet", baseFet: "5", ttlS: 120 })),
    );
    const amounts = qs.map((q) => q!.amountAtto);
    assert.equal(new Set(amounts).size, amounts.length);
    for (const [i, q] of qs.entries()) {
      assert.match(q!.reference, i % 2 ? /^au-[0-9a-f]{24}$/ : /^fr-[0-9a-f]{24}$/);
      const extra = BigInt(q!.amountAtto) - toAtto("5");
      assert.ok(extra >= BigInt(10) ** BigInt(12) && extra < BigInt(10) ** BigInt(16), q!.fet);
      assert.ok(q!.expiresAt > q!.createdAt);
    }
  });

  it("keeps each quote to the agent that issued it", async () => {
    const q = await issueQuote({ agent: "studio", requester: "test:ledger", net: "testnet", baseFet: "0.5", ttlS: 120 });
    assert.ok(await getQuote("studio", q!.reference));
    assert.equal(await getQuote("frontage", q!.reference), null);
  });

  it("accepts a transaction once, across all agents", async () => {
    const a = await issueQuote({ agent: "auditor", requester: "test:ledger", net: "testnet", baseFet: "0.05", ttlS: 120 });
    const b = await issueQuote({ agent: "frontage", requester: "test:ledger", net: "testnet", baseFet: "5", ttlS: 120 });
    const tx = hash();
    assert.equal(await claimTx({ agent: "auditor", reference: a!.reference, txHash: tx }), true);
    assert.equal(await claimTx({ agent: "auditor", reference: a!.reference, txHash: tx }), false); // replay
    assert.equal(await claimTx({ agent: "frontage", reference: b!.reference, txHash: tx.toLowerCase() }), false); // same tx at another agent
    assert.equal((await getQuote("auditor", a!.reference))!.paid_tx, tx);
    assert.equal((await getQuote("frontage", b!.reference))!.paid_tx, null);
  });

  it("lets two claims race for one transaction and only one wins", async () => {
    const qs = await Promise.all([1, 2, 3].map(() => issueQuote({ agent: "studio", requester: "test:ledger", net: "testnet", baseFet: "0.5", ttlS: 120 })));
    const tx = hash();
    const wins = await Promise.all(qs.map((q) => claimTx({ agent: "studio", reference: q!.reference, txHash: tx })));
    assert.equal(wins.filter(Boolean).length, 1);
  });
});
