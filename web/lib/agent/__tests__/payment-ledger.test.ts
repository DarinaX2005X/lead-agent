// The shared payment registry against the real database (DATABASE_URL from .env.local): unique amounts
// and namespaced references for quotes issued at the same time, and a transaction claimed once across
// all agents. Rows are written on the testnet network with requester "test:ledger".
// Run from app/web: `npx tsx --conditions=react-server --env-file=.env.local --test lib/agent/__tests__/payment-ledger.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { claimTx, getQuote, issueQuote, nearQuotes, toAtto, type Issued } from "../payment-ledger";

const hash = () => randomBytes(32).toString("hex").toUpperCase();
const run = randomBytes(4).toString("hex");
const who = (n: number | string) => `test:ledger:${run}:${n}`;
const issue = async (agent: "frontage" | "auditor" | "studio", requester: string, baseFet: string, tagSpace?: number) =>
  (await issueQuote({ agent, requester, net: "testnet", baseFet, ttlS: 120, tagSpace })) as Issued;

describe("payment registry", () => {
  it("gives quotes issued at the same time different amounts and their own references", async () => {
    const qs = await Promise.all(
      Array.from({ length: 12 }, (_, i) => issueQuote({ agent: i % 2 ? "auditor" : "frontage", requester: `test:ledger:${run}:${i}`, net: "testnet", baseFet: "5", ttlS: 120 })),
    ) as Issued[];
    const amounts = qs.map((q) => q!.amountAtto);
    assert.equal(new Set(amounts).size, amounts.length);
    for (const [i, q] of qs.entries()) {
      assert.match(q!.reference, i % 2 ? /^au-[0-9a-f]{24}$/ : /^fr-[0-9a-f]{24}$/);
      const extra = BigInt(q!.amountAtto) - toAtto("5");
      // a tag of 0.0001 to 0.0099 FET on top of the price: four decimals
      assert.ok(extra >= BigInt(10) ** BigInt(14) && extra < BigInt(10) ** BigInt(17), q!.fet);
      assert.match(q!.fet, /^5\.\d{1,4}$/);
      assert.ok(q!.expiresAt > q!.createdAt);
    }
  });

  it("keeps each quote to the agent that issued it", async () => {
    const q = await issue("studio", who("own"), "0.5");
    assert.ok(await getQuote("studio", q!.reference));
    assert.equal(await getQuote("frontage", q!.reference), null);
  });

  it("accepts a transaction once, across all agents", async () => {
    const a = await issue("auditor", who("a"), "0.05");
    const b = await issue("frontage", who("b"), "5");
    const tx = hash();
    assert.equal(await claimTx({ agent: "auditor", reference: a!.reference, txHash: tx }), true);
    assert.equal(await claimTx({ agent: "auditor", reference: a!.reference, txHash: tx }), false); // replay
    assert.equal(await claimTx({ agent: "frontage", reference: b!.reference, txHash: tx.toLowerCase() }), false); // same tx at another agent
    assert.equal((await getQuote("auditor", a!.reference))!.paid_tx, tx);
    assert.equal((await getQuote("frontage", b!.reference))!.paid_tx, null);
  });

  it("finds which open quotes a rounded amount could be for", async () => {
    const base = `${700 + (Date.now() % 200)}`; // a price no other test uses right now
    const a = await issue("studio", who("near1"), base);
    const b = await issue("studio", who("near2"), base);
    assert.deepEqual(await nearQuotes("testnet", a!.amountAtto, 4), [a!.reference]); // four decimals: only its own quote
    const both = await nearQuotes("testnet", a!.amountAtto, 2); // two decimals: both quotes of that price
    assert.ok(both.includes(a!.reference) && both.includes(b!.reference));
    // once paid, a quote is no longer a candidate
    assert.equal(await claimTx({ agent: "studio", reference: b!.reference, txHash: hash() }), true);
    assert.ok(!(await nearQuotes("testnet", b!.amountAtto, 4)).includes(b!.reference));
  });

  it("holds a transfer for review without releasing its quote", async () => {
    const q = await issue("frontage", who("review"), "5");
    const tx = hash();
    assert.equal(await claimTx({ agent: "frontage", reference: q!.reference, txHash: tx, status: "review" }), true);
    assert.equal((await getQuote("frontage", q!.reference))!.paid_tx, null);
    assert.equal(await claimTx({ agent: "auditor", reference: q!.reference, txHash: tx }), false); // and it cannot be used elsewhere
  });

  it("reuses a requester's open quote, and says busy when a price has no free amount", async () => {
    const base = `${1000 + (Date.now() % 500)}`;
    const first = await issue("auditor", who("x1"), base, 3);
    assert.equal((await issue("auditor", who("x1"), base, 3)).reference, first.reference); // asking again: the same quote
    assert.equal((await issue("auditor", who("x1"), base, 3)).reused, true);
    await issue("auditor", who("x2"), base, 3);
    await issue("auditor", who("x3"), base, 3);
    assert.deepEqual(await issueQuote({ agent: "auditor", requester: who("x4"), net: "testnet", baseFet: base, ttlS: 120, tagSpace: 3 }), { error: "busy" });
    // a paid quote frees its amount
    assert.equal(await claimTx({ agent: "auditor", reference: first.reference, txHash: hash() }), true);
    assert.ok((await issue("auditor", who("x4"), base, 3)).reference);
  });

  it("frees an expired quote's amount", async () => {
    const base = `${2000 + (Date.now() % 500)}`;
    await issueQuote({ agent: "studio", requester: who("e1"), net: "testnet", baseFet: base, ttlS: 60, tagSpace: 1 });
    assert.deepEqual(await issueQuote({ agent: "studio", requester: who("e2"), net: "testnet", baseFet: base, ttlS: 60, tagSpace: 1 }), { error: "busy" });
    await db()`update payment_quotes set expires_at = now() - interval '1 second' where requester = ${who("e1")}`;
    assert.ok(((await issueQuote({ agent: "studio", requester: who("e2"), net: "testnet", baseFet: base, ttlS: 60, tagSpace: 1 })) as Issued).reference);
  });

  it("limits how many quotes one requester can ask for", async () => {
    const r = who("limit");
    let limited = false;
    for (let i = 0; i < 45 && !limited; i++) {
      const q = await issueQuote({ agent: "studio", requester: r, net: "testnet", baseFet: `${3000 + i}`, ttlS: 60 });
      limited = "error" in q && q.error === "rate_limited";
    }
    assert.ok(limited);
  });

  it("lets two claims race for one transaction and only one wins", async () => {
    const qs = await Promise.all([1, 2, 3].map((n) => issue("studio", who(`race${n}`), "0.5")));
    const tx = hash();
    const wins = await Promise.all(qs.map((q) => claimTx({ agent: "studio", reference: q!.reference, txHash: tx })));
    assert.equal(wins.filter(Boolean).length, 1);
  });
});
