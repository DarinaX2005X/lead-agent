// The shared payment registry against the real database (DATABASE_URL from .env.local): unique amounts
// and namespaced references, a transaction claimed once across all agents, reviews that claim nothing,
// amounts held for a day after expiry, and the limits that keep amounts free. Rows are written on the
// testnet network with requesters "test:ledger:<run>:…" and prices no real quote uses.
// Run from app/web: `npx tsx --conditions=react-server --env-file=.env.local --test lib/agent/__tests__/payment-ledger.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { claimTx, exactQuotes, getQuote, isClaimed, issueQuote, nearQuotes, recordReview, toAtto, type Issued } from "../payment-ledger";

const hash = () => randomBytes(32).toString("hex").toUpperCase();
const run = randomBytes(4).toString("hex");
const who = (n: number | string) => `test:ledger:${run}:${n}`;
const price = () => `${5000 + Math.floor(Math.random() * 90000)}`; // a price of its own for each test
type Opts = { tagSpace?: number; poolCap?: number; ttlS?: number; aggregateCap?: number };
const issue = async (agent: "frontage" | "auditor" | "studio", requester: string, baseFet: string, o: Opts = {}) =>
  issueQuote({ agent, requester, net: "testnet", baseFet, ttlS: o.ttlS ?? 1800, tagSpace: o.tagSpace, poolCap: o.poolCap, aggregateCap: o.aggregateCap });
const ok = (q: Issued | { error: string }): Issued => {
  assert.ok(!("error" in q), JSON.stringify(q));
  return q as Issued;
};

describe("payment registry", () => {
  it("gives quotes issued at the same time different amounts and their own references", async () => {
    const base = price();
    const qs = (await Promise.all(Array.from({ length: 12 }, (_, i) => issue(i % 2 ? "auditor" : "frontage", who(`p${i}`), base)))).map(ok);
    assert.equal(new Set(qs.map((q) => q.amountAtto)).size, qs.length);
    for (const [i, q] of qs.entries()) {
      assert.match(q.reference, i % 2 ? /^au-[0-9a-f]{24}$/ : /^fr-[0-9a-f]{24}$/);
      const extra = BigInt(q.amountAtto) - toAtto(base);
      assert.ok(extra >= BigInt(10) ** BigInt(11) && extra < BigInt(10) ** BigInt(17), q.fet); // 0.0000001 to 0.0999999 FET
    }
  });

  it("keeps each quote to the agent that issued it", async () => {
    const q = ok(await issue("studio", who("own"), price()));
    assert.ok(await getQuote("studio", q.reference));
    assert.equal(await getQuote("frontage", q.reference), null);
  });

  it("accepts a transaction once, across all agents", async () => {
    const a = ok(await issue("auditor", who("a"), price()));
    const b = ok(await issue("frontage", who("b"), price()));
    const tx = hash();
    assert.equal(await claimTx({ agent: "auditor", reference: a.reference, txHash: tx }), true);
    assert.equal(await claimTx({ agent: "auditor", reference: a.reference, txHash: tx }), false); // replay
    assert.equal(await claimTx({ agent: "frontage", reference: b.reference, txHash: tx.toLowerCase() }), false); // the same tx at another agent
    assert.equal((await getQuote("auditor", a.reference))!.paid_tx, tx);
    assert.equal((await getQuote("frontage", b.reference))!.paid_tx, null);
  });

  it("tells exact amounts from rounded ones", async () => {
    const base = price();
    // tags 1 and 2 (0.0000001 and 0.0000002 FET): different exactly, the same at four decimals
    const a = ok(await issue("studio", who("n1"), base, { tagSpace: 2 }));
    const b = ok(await issue("studio", who("n2"), base, { tagSpace: 2 }));
    assert.deepEqual(await exactQuotes("testnet", a.amountAtto), [a.reference]);
    const four = await nearQuotes("testnet", a.amountAtto, 4);
    assert.ok(four.includes(a.reference) && four.includes(b.reference));
    assert.equal(await claimTx({ agent: "studio", reference: b.reference, txHash: hash() }), true); // once paid, no longer a candidate
    assert.deepEqual(await nearQuotes("testnet", a.amountAtto, 4), [a.reference]);
  });

  it("writes an ambiguous transfer down for review without claiming it for anyone", async () => {
    const q = ok(await issue("frontage", who("review"), price()));
    const tx = hash();
    await recordReview({ txHash: tx, net: "testnet", paidAtto: q.amountAtto, candidates: [q.reference], reportedBy: `frontage:${q.reference}` });
    assert.equal(await isClaimed(tx), false); // the hold owns nothing
    assert.equal(await claimTx({ agent: "frontage", reference: q.reference, txHash: tx }), true); // the true owner's exact claim wins
  });

  it("reuses a requester's open quote and refuses new ones when a price's pool is full", async () => {
    const base = price();
    const first = ok(await issue("auditor", who("x1"), base, { poolCap: 3 }));
    const again = ok(await issue("auditor", who("x1"), base, { poolCap: 3 }));
    assert.equal(again.reference, first.reference);
    assert.equal(again.reused, true);
    ok(await issue("auditor", who("x2"), base, { poolCap: 3 }));
    ok(await issue("auditor", who("x3"), base, { poolCap: 3 }));
    assert.deepEqual(await issue("auditor", who("x4"), base, { poolCap: 3 }), { error: "busy" }); // whoever asks
    // an expired quote no longer counts against the pool (its amount stays held for the grace period)
    await db()`update payment_quotes set expires_at = now() - interval '1 minute' where reference = ${first.reference}`;
    ok(await issue("auditor", who("x4"), base, { poolCap: 3 }));
  });

  it("limits new quotes from everyone together over the last hour", async () => {
    ok(await issue("frontage", who("agg0"), price())); // at least one quote in the window
    // a cap at or below what this agent and network issued in the last 60 minutes: busy, whoever asks
    assert.deepEqual(await issue("frontage", who("agg"), price(), { aggregateCap: 1 }), { error: "busy" });
    // a refused request leaves no quote behind, so it does not count against the window
    const n = Number(((await db()`select count(*)::int as n from payment_quotes where requester = ${who("agg")}`) as { n: number }[])[0].n);
    assert.equal(n, 0);
  });

  it("keeps the hourly cap when many ask at the same moment", async () => {
    const n = async () => Number(((await db()`select count(*)::int as n from payment_quotes where agent = 'studio' and net = 'testnet' and created_at > now() - interval '1 hour'`) as { n: number }[])[0].n);
    const cap = (await n()) + 2;
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => issue("studio", who(`burst${i}`), price(), { aggregateCap: cap })));
    assert.equal(results.filter((r) => !("error" in r)).length, 2);
    assert.ok((await n()) <= cap);
  });

  it("holds an expired quote's amount for a day, then reissues it", async () => {
    // (the pool counts only payable quotes; the hold is about the amount alone)
    const base = price();
    const one = (r: string) => issue("studio", who(r), base, { tagSpace: 1 });
    const a = ok(await one("e1"));
    await db()`update payment_quotes set expires_at = now() - interval '1 hour' where reference = ${a.reference}`;
    assert.deepEqual(await one("e2"), { error: "busy" }); // expired an hour ago: still held
    assert.deepEqual(await exactQuotes("testnet", a.amountAtto), [a.reference]); // a late payment still finds it
    await db()`update payment_quotes set expires_at = now() - interval '25 hours' where reference = ${a.reference}`;
    const b = ok(await one("e2")); // past the grace period: the amount can be reissued
    assert.equal(b.amountAtto, a.amountAtto);
    assert.deepEqual(await exactQuotes("testnet", a.amountAtto), [b.reference]);
  });

  it("limits how many new quotes one requester can ask for", async () => {
    const r = who("limit");
    let limited = false;
    for (let i = 0; i < 20 && !limited; i++) {
      const q = await issue("studio", r, price(), { ttlS: 60 });
      limited = "error" in q && q.error === "rate_limited";
    }
    assert.ok(limited);
  });

  it("lets claims race for one transaction and only one wins", async () => {
    const qs = (await Promise.all([1, 2, 3].map((n) => issue("studio", who(`race${n}`), price())))).map(ok);
    const tx = hash();
    const wins = await Promise.all(qs.map((q) => claimTx({ agent: "studio", reference: q.reference, txHash: tx })));
    assert.equal(wins.filter(Boolean).length, 1);
  });
});
