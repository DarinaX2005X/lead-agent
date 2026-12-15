// One registry for every agent's FET payments, shared through the database, because on mainnet all
// four agents receive to the same wallet:
//   - quotes: each open request gets a reference (agent prefix + random id, drawn here) and an amount
//     (the price plus a random tag of 1 to 9,999 millionths of a FET) that no other quote of any agent
//     ever had on that network (unique index), so a transfer of that exact amount can only be for it;
//   - claims: a transaction hash is accepted once, by one agent, for one reference (primary key).
// Both are single INSERT statements, so concurrent agents cannot both win.
import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { db } from "@/lib/db";

const ATTO = BigInt(10) ** BigInt(18);
const TAG_UNIT = BigInt(10) ** BigInt(12); // one millionth of a FET
export const AGENTS = ["frontage", "auditor", "studio"] as const;
export type PayingAgent = (typeof AGENTS)[number];

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    const sql = db();
    await sql`create table if not exists payment_quotes (
      reference text primary key,
      agent text not null,
      requester text not null,
      net text not null,
      amount_atto numeric(40,0) not null,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      paid_tx text
    )`;
    await sql`create unique index if not exists payment_quotes_amount on payment_quotes (net, amount_atto)`;
    await sql`create table if not exists payment_claims (
      tx_hash text primary key,
      agent text not null,
      reference text not null,
      claimed_at timestamptz not null default now()
    )`;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export function fmtFet(atto: bigint): string {
  const whole = atto / ATTO;
  const frac = (atto % ATTO).toString().padStart(18, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function toAtto(fet: string): bigint {
  const [w, f = ""] = fet.trim().split(".");
  return BigInt(w || "0") * ATTO + BigInt((f + "0".repeat(18)).slice(0, 18) || "0");
}

const PREFIX: Record<PayingAgent, string> = { frontage: "fr", auditor: "au", studio: "st" };

export async function issueQuote(a: { agent: PayingAgent; requester: string; net: "mainnet" | "testnet"; baseFet: string; ttlS: number }) {
  await ensure();
  const sql = db();
  // the price at 4 decimals, then a random tag; an amount is never handed out twice on a network
  const base = (toAtto(a.baseFet) / (BigInt(100) * TAG_UNIT)) * (BigInt(100) * TAG_UNIT);
  await sql`delete from payment_quotes where paid_tx is null and expires_at < now() - interval '1 day'`.catch(() => {});
  for (let i = 0; i < 25; i++) {
    const amount = base + BigInt(randomInt(1, 10_000)) * TAG_UNIT;
    const reference = `${PREFIX[a.agent]}-${randomBytes(12).toString("hex")}`;
    const rows = (await sql`
      insert into payment_quotes (reference, agent, requester, net, amount_atto, expires_at)
      values (${reference}, ${a.agent}, ${a.requester}, ${a.net}, ${amount.toString()}, now() + make_interval(secs => ${a.ttlS}))
      on conflict do nothing
      returning reference, extract(epoch from created_at)::float8 as created, extract(epoch from expires_at)::float8 as expires`) as { reference: string; created: number; expires: number }[];
    if (rows[0]) return { reference: rows[0].reference, amountAtto: amount.toString(), fet: fmtFet(amount), createdAt: rows[0].created, expiresAt: rows[0].expires };
  }
  return null;
}

// The quote behind a reference, only for the agent that issued it.
export async function getQuote(agent: PayingAgent, reference: string) {
  await ensure();
  const rows = (await db()`
    select reference, agent, requester, net, amount_atto::text as amount_atto, extract(epoch from created_at)::float8 as created,
      extract(epoch from expires_at)::float8 as expires, paid_tx
    from payment_quotes where reference = ${reference} and agent = ${agent}`) as {
    reference: string;
    agent: string;
    requester: string;
    net: string;
    amount_atto: string;
    created: number;
    expires: number;
    paid_tx: string | null;
  }[];
  return rows[0] ?? null;
}

// Record a verified transaction as spent, once across all agents, and mark its quote paid.
export async function claimTx(a: { agent: PayingAgent; reference: string; txHash: string }): Promise<boolean> {
  await ensure();
  const sql = db();
  const hash = a.txHash.trim().toUpperCase();
  const rows = (await sql`
    insert into payment_claims (tx_hash, agent, reference) values (${hash}, ${a.agent}, ${a.reference})
    on conflict (tx_hash) do nothing returning tx_hash`) as { tx_hash: string }[];
  if (!rows[0]) return false;
  await sql`update payment_quotes set paid_tx = ${hash} where reference = ${a.reference} and agent = ${a.agent} and paid_tx is null`;
  return true;
}
