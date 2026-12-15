// One registry for every agent's FET payments, shared through the database, because on mainnet all
// four agents receive to the same wallet:
//   - quotes: each open request gets a reference (agent prefix + random id, drawn here) and an amount
//     (the price rounded up to a tenth of a FET plus a random tag of 0.0001 to 0.0999 FET) that no other
//     quote of any agent holds on that network (held while payable and a day after), so a transfer of
//     that exact amount can only be for it;
//   - claims: a transaction hash is accepted once, by one agent, for one reference (primary key);
//   - reviews: a transfer that could belong to more than one quote is written down, never claimed.
// Both are single INSERT statements, so concurrent agents cannot both win.
import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { db, takeQuota } from "@/lib/db";

const ATTO = BigInt(10) ** BigInt(18);
const TAG_UNIT = BigInt(10) ** BigInt(11); // one ten-millionth of a FET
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
    // an amount stays reserved while its quote can be paid and for a day after it expires (a late payment
    // must never match someone else's new quote), across all agents
    await sql`alter table payment_quotes add column if not exists held boolean not null default true`;
    await sql`drop index if exists payment_quotes_amount`;
    await sql`drop index if exists payment_quotes_open_amount`;
    // rows from before the hold rule: keep only the newest holder of an amount
    await sql`update payment_quotes p set held = false where held and exists (
      select 1 from payment_quotes q where q.held and q.net = p.net and q.amount_atto = p.amount_atto and q.created_at > p.created_at)`;
    await sql`create unique index if not exists payment_quotes_held_amount on payment_quotes (net, amount_atto) where held`;
    await sql`create table if not exists payment_reviews (
      tx_hash text primary key,
      net text not null,
      paid_atto numeric(40,0) not null,
      candidates text[] not null,
      reported_by text not null,
      seen_at timestamptz not null default now(),
      resolved_reference text
    )`;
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

// The price rounded up to a tenth of a FET, plus a random tag of 0.0000001 to 0.0999999 FET (999,999
// values, seven decimals; a wallet that rounds is handled by the near-miss check). An amount is unique
// among held quotes (the partial unique index), and a quote holds its amount while it can be paid and for
// GRACE after it expires, so a late payment never matches someone else's new quote. Limits that do not
// depend on who asks: at most POOL_CAP payable quotes per network and price (past half of it, new quotes
// live SHORT_TTL_S instead of their usual time) and QUOTES_PER_HOUR_ALL new quotes per agent and network
// in any 60 minutes (sliding); per requester: one open quote per agent (asking again returns it) and QUOTES_PER_DAY a
// day. A request that ends without a quote does not count.
export const TAG_SPACE = 999_999;
export const POOL_CAP = 20_000;
export const SHORT_TTL_S = 600;
export const QUOTES_PER_DAY = 12;
export const QUOTES_PER_HOUR_ALL = 600; // new quotes per agent and network in any 60 minutes, from everyone together
const GRACE = "24 hours";

export type Issued = { reference: string; amountAtto: string; fet: string; baseFet: string; createdAt: number; expiresAt: number; reused: boolean };

export async function issueQuote(a: {
  agent: PayingAgent;
  requester: string;
  net: "mainnet" | "testnet";
  baseFet: string;
  ttlS: number;
  tagSpace?: number; // smaller only in tests
  poolCap?: number; // smaller only in tests
  aggregateCap?: number; // smaller only in tests
}): Promise<Issued | { error: "rate_limited" | "busy" }> {
  await ensure();
  const sql = db();
  const step = BigInt(10) ** BigInt(17); // a tenth of a FET
  const base = ((toAtto(a.baseFet) + step - BigInt(1)) / step) * step;
  const top = base + step;
  const space = Math.max(1, Math.min(TAG_SPACE, a.tagSpace ?? TAG_SPACE));
  const cap = a.poolCap ?? POOL_CAP;
  await sql`update payment_quotes set held = false where held and expires_at < now() - ${GRACE}::interval`;
  const open = (await sql`
    select reference, amount_atto::text as amount_atto, extract(epoch from created_at)::float8 as created, extract(epoch from expires_at)::float8 as expires
    from payment_quotes where agent = ${a.agent} and requester = ${a.requester} and net = ${a.net}
      and paid_tx is null and expires_at > now() + interval '2 minutes'
      and amount_atto > ${base.toString()} and amount_atto < ${top.toString()}
    order by created_at desc limit 1`) as { reference: string; amount_atto: string; created: number; expires: number }[];
  if (open[0]) {
    const amount = BigInt(open[0].amount_atto);
    return { reference: open[0].reference, amountAtto: open[0].amount_atto, fet: fmtFet(amount), baseFet: fmtFet(base), createdAt: open[0].created, expiresAt: open[0].expires, reused: true };
  }
  // the pool counts quotes that can still be paid; the grace hold only keeps their amounts unique
  const payable = Number(
    ((await sql`select count(*)::int as n from payment_quotes where held and paid_tx is null and expires_at > now() and net = ${a.net} and amount_atto > ${base.toString()} and amount_atto < ${top.toString()}`) as { n: number }[])[0]?.n ?? 0,
  );
  if (payable >= Math.min(cap, space)) return { error: "busy" };
  // per requester (a day), and for everyone together (an hour, sized far above real traffic); a request
  // that ends without a quote gives both back
  const mine = `quote:${a.agent}:${a.requester}`;
  // everyone together: the quotes this agent issued on this network in the last 60 minutes (a sliding
  // window over the quotes themselves, so a request that made no quote never counts)
  const lastHour = Number(
    ((await sql`select count(*)::int as n from payment_quotes where agent = ${a.agent} and net = ${a.net} and created_at > now() - interval '1 hour'`) as { n: number }[])[0]?.n ?? 0,
  );
  if (lastHour >= (a.aggregateCap ?? QUOTES_PER_HOUR_ALL)) return { error: "busy" };
  if (!(await takeQuota(mine, QUOTES_PER_DAY))) {
    await giveBack(mine);
    return { error: "rate_limited" };
  }
  const ttlS = payable * 2 >= cap ? Math.min(a.ttlS, SHORT_TTL_S) : a.ttlS;
  for (let attempt = 0; attempt < 20; attempt++) {
    const amount = base + BigInt(randomInt(1, space + 1)) * TAG_UNIT;
    const reference = `${PREFIX[a.agent]}-${randomBytes(12).toString("hex")}`;
    // the hourly count and the insert in one transaction under a lock per agent and network, so
    // parallel requests cannot all pass the cap
    const cap = a.aggregateCap ?? QUOTES_PER_HOUR_ALL;
    const [, inserted] = (await sql.transaction([
      sql`select pg_advisory_xact_lock(hashtext(${`quotes:${a.agent}:${a.net}`}))`,
      sql`
        insert into payment_quotes (reference, agent, requester, net, amount_atto, expires_at)
        select ${reference}, ${a.agent}, ${a.requester}, ${a.net}, ${amount.toString()}, now() + make_interval(secs => ${ttlS})
        where (select count(*) from payment_quotes where agent = ${a.agent} and net = ${a.net} and created_at > now() - interval '1 hour') < ${cap}
        on conflict do nothing
        returning reference, extract(epoch from created_at)::float8 as created, extract(epoch from expires_at)::float8 as expires`,
    ])) as [unknown, { reference: string; created: number; expires: number }[]];
    const rows = inserted;
    if (!rows[0]) {
      // the cap, or an amount someone else holds: only the second is worth another try
      const n = Number(((await sql`select count(*)::int as n from payment_quotes where agent = ${a.agent} and net = ${a.net} and created_at > now() - interval '1 hour'`) as { n: number }[])[0]?.n ?? 0);
      if (n >= cap) break;
      continue;
    }
    if (rows[0]) return { reference: rows[0].reference, amountAtto: amount.toString(), fet: fmtFet(amount), baseFet: fmtFet(base), createdAt: rows[0].created, expiresAt: rows[0].expires, reused: false };
  }
  await giveBack(mine);
  return { error: "busy" };
}

// Undo one takeQuota for today's counter of this key.
async function giveBack(key: string): Promise<void> {
  await db()`update usage_counters set count = greatest(count - 1, 0) where day = current_date and key = ${key}`.catch(() => {});
}

// Unpaid quotes still holding an amount (open, or expired within the grace period) that equal a paid
// amount exactly: a memo-less transfer of that amount belongs to that quote and nobody else.
export async function exactQuotes(net: string, paidAtto: string): Promise<string[]> {
  await ensure();
  const rows = (await db()`select reference from payment_quotes where net = ${net} and held and paid_tx is null and amount_atto = ${paidAtto}::numeric`) as { reference: string }[];
  return rows.map((r) => r.reference);
}

// Unpaid quotes (open, or expired within the grace period) whose amount equals a paid amount at a given
// number of decimals: used when a memo-less transfer is close to its quote but not exact (a wallet that
// rounded), to see whether it can belong to only one quote.
export async function nearQuotes(net: string, paidAtto: string, decimals: 2 | 4): Promise<string[]> {
  await ensure();
  const unit = (BigInt(10) ** BigInt(18 - decimals)).toString();
  const rows = (await db()`
    select reference from payment_quotes
    where net = ${net} and held and paid_tx is null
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

// Record a transaction as spent, once across all agents, and mark its quote paid.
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

// A transfer that reached the wallet but matches more than one unpaid quote once rounded: written down for
// a manual check, owned by nobody. Nothing is claimed or credited, so whoever's payment it really is can
// still have it resolved.
export async function recordReview(a: { txHash: string; net: string; paidAtto: string; candidates: string[]; reportedBy: string }): Promise<void> {
  await ensure();
  await db()`
    insert into payment_reviews (tx_hash, net, paid_atto, candidates, reported_by)
    values (${a.txHash.trim().toUpperCase()}, ${a.net}, ${a.paidAtto}, ${a.candidates}, ${a.reportedBy})
    on conflict (tx_hash) do nothing`;
}

export async function isClaimed(txHash: string): Promise<boolean> {
  await ensure();
  const rows = (await db()`select 1 from payment_claims where tx_hash = ${txHash.trim().toUpperCase()}`) as unknown[];
  return rows.length > 0;
}
