// One registry for every agent's FET payments, shared through the database, because on mainnet all
// four agents receive to the same wallet:
//   - quotes: each open request gets a reference (agent prefix + random id, drawn here) and an amount
//     (the price rounded up to cents plus a random tag of 0.0001 to 0.0099 FET) that no other open quote
//     of any agent has on that network (partial unique index), so a transfer of that exact amount can
//     only be for it;
//   - claims: a transaction hash is accepted once, by one agent, for one reference (primary key), either
//     as paid or held for review.
// Both are single INSERT statements, so concurrent agents cannot both win.
import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { db, takeQuota } from "@/lib/db";

const ATTO = BigInt(10) ** BigInt(18);
const TAG_UNIT = BigInt(10) ** BigInt(14); // one ten-thousandth of a FET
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
      paid_tx text,
      open boolean not null default true
    )`;
    await sql`alter table payment_quotes add column if not exists open boolean not null default true`;
    // an amount is unique among the quotes still open (unpaid, not expired), across all agents
    await sql`drop index if exists payment_quotes_amount`;
    await sql`create unique index if not exists payment_quotes_open_amount on payment_quotes (net, amount_atto) where open`;
    await sql`create table if not exists payment_claims (
      tx_hash text primary key,
      agent text not null,
      reference text not null,
      status text not null default 'paid',
      claimed_at timestamptz not null default now()
    )`;
    await sql`alter table payment_claims add column if not exists status text not null default 'paid'`;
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

// The price rounded up to a tenth of a FET, plus a tag of 0.0001 to 0.0999 FET: four decimals, which any
// wallet shows and sends as is, and unique among open quotes (the partial unique index). Limits that keep
// the tag space free for real buyers: one open quote per requester and agent (asking again returns it),
// QUOTES_PER_DAY quote requests per requester and agent, and an expired quote frees its amount at once.
export const TAG_SPACE = 999;
export const QUOTES_PER_DAY = 40;

export type Issued = { reference: string; amountAtto: string; fet: string; baseFet: string; createdAt: number; expiresAt: number; reused: boolean };

export async function issueQuote(a: {
  agent: PayingAgent;
  requester: string;
  net: "mainnet" | "testnet";
  baseFet: string;
  ttlS: number;
  tagSpace?: number;
}): Promise<Issued | { error: "rate_limited" | "busy" }> {
  await ensure();
  const sql = db();
  const step = BigInt(10) ** BigInt(17); // a tenth of a FET
  const base = ((toAtto(a.baseFet) + step - BigInt(1)) / step) * step;
  const space = Math.max(1, Math.min(TAG_SPACE, a.tagSpace ?? TAG_SPACE));
  await sql`update payment_quotes set open = false where open and expires_at < now()`;
  const open = (await sql`
    select reference, amount_atto::text as amount_atto, extract(epoch from created_at)::float8 as created, extract(epoch from expires_at)::float8 as expires
    from payment_quotes where open and agent = ${a.agent} and requester = ${a.requester} and net = ${a.net}
      and amount_atto >= ${base.toString()} and amount_atto < ${(base + step).toString()}
    order by created_at desc limit 1`) as { reference: string; amount_atto: string; created: number; expires: number }[];
  if (open[0]) {
    const amount = BigInt(open[0].amount_atto);
    return { reference: open[0].reference, amountAtto: open[0].amount_atto, fet: fmtFet(amount), baseFet: fmtFet(base), createdAt: open[0].created, expiresAt: open[0].expires, reused: true };
  }
  if (!(await takeQuota(`quote:${a.agent}:${a.requester}`, QUOTES_PER_DAY))) return { error: "rate_limited" };
  for (let attempt = 0; attempt < 3; attempt++) {
    // the free tags for this price right now, one picked at random
    const used = new Set(
      ((await sql`
        select ((amount_atto - ${base.toString()}::numeric) / ${TAG_UNIT.toString()}::numeric)::int as tag from payment_quotes
        where open and net = ${a.net} and amount_atto > ${base.toString()} and amount_atto < ${(base + step).toString()}`) as { tag: number }[]).map((r) => r.tag),
    );
    const free = Array.from({ length: space }, (_, i) => i + 1).filter((t) => !used.has(t));
    if (!free.length) return { error: "busy" };
    const amount = base + BigInt(free[randomInt(0, free.length)]) * TAG_UNIT;
    const reference = `${PREFIX[a.agent]}-${randomBytes(12).toString("hex")}`;
    const rows = (await sql`
      insert into payment_quotes (reference, agent, requester, net, amount_atto, expires_at)
      values (${reference}, ${a.agent}, ${a.requester}, ${a.net}, ${amount.toString()}, now() + make_interval(secs => ${a.ttlS}))
      on conflict do nothing
      returning reference, extract(epoch from created_at)::float8 as created, extract(epoch from expires_at)::float8 as expires`) as { reference: string; created: number; expires: number }[];
    if (rows[0]) return { reference: rows[0].reference, amountAtto: amount.toString(), fet: fmtFet(amount), baseFet: fmtFet(base), createdAt: rows[0].created, expiresAt: rows[0].expires, reused: false };
  }
  return { error: "busy" };
}

// Open quotes on a network whose amount equals a paid amount at a given number of decimals: used when a
// memo-less transfer is close to its quote but not exact (a wallet that rounded), to see whether it can
// belong to only one quote.
export async function nearQuotes(net: string, paidAtto: string, decimals: 2 | 4): Promise<string[]> {
  await ensure();
  const unit = (BigInt(10) ** BigInt(18 - decimals)).toString();
  const rows = (await db()`
    select reference from payment_quotes
    where net = ${net} and (open or expires_at > now() - interval '1 hour') and paid_tx is null
      and round(amount_atto / ${unit}::numeric) = round(${paidAtto}::numeric / ${unit}::numeric)`) as { reference: string }[];
  return rows.map((r) => r.reference);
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

// Record a transaction as spent, once across all agents: "paid" releases the quote's work, "review"
// holds it (the transfer arrived but could not be matched to one quote alone).
export async function claimTx(a: { agent: PayingAgent; reference: string; txHash: string; status?: "paid" | "review" }): Promise<boolean> {
  await ensure();
  const sql = db();
  const hash = a.txHash.trim().toUpperCase();
  const status = a.status ?? "paid";
  const rows = (await sql`
    insert into payment_claims (tx_hash, agent, reference, status) values (${hash}, ${a.agent}, ${a.reference}, ${status})
    on conflict (tx_hash) do nothing returning tx_hash`) as { tx_hash: string }[];
  if (!rows[0]) return false;
  if (status === "paid") await sql`update payment_quotes set paid_tx = ${hash}, open = false where reference = ${a.reference} and agent = ${a.agent} and paid_tx is null`;
  else await sql`update payment_quotes set open = false where reference = ${a.reference} and agent = ${a.agent}`;
  return true;
}
