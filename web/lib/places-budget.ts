// Google Places stays inside its free monthly usage. Each request is billed at the highest SKU its field
// mask touches, and every SKU has its own free calls per calendar month (Pacific time):
//   Text Search Enterprise (websiteUri, phone, rating)          1,000
//   Text Search Pro (displayName, address, type, Maps link)     5,000
//   Place Details Enterprise + Atmosphere (reviews)             1,000
//   Place Details Pro (displayName, address, type, photo ids)   5,000
//   Place Details Photos (a photo's address)                    1,000
// We spend at most 90% of each, spread over the days left in the month: a day may use what is left of the
// month divided by the days left, so a busy day cannot eat the rest of the month. The budget is shared by
// everyone, the product's owner included, and a refused call is not counted. Nothing here ever goes past it.
//
// Results are kept in places_cache (by query and page, and by place id), so a repeated search or a proof
// page opened again costs no call at all.
import "server-only";
import { db } from "@/lib/db";

export type Sku = "text_enterprise" | "text_pro" | "details_atmosphere" | "details_pro" | "photos";

export const FREE_PER_MONTH: Record<Sku, number> = {
  text_enterprise: 1000,
  text_pro: 5000,
  details_atmosphere: 1000,
  details_pro: 5000,
  photos: 1000,
};

export const SHARE = 0.9;
export const monthCap = (sku: Sku) => Math.floor(FREE_PER_MONTH[sku] * SHARE);

// What one day may spend: the month's remaining calls (as they stood when the day began) over the days left.
export function dayCap(sku: Sku, usedBeforeToday: number, dayOfMonth: number, daysInMonth: number): number {
  const left = Math.max(0, monthCap(sku) - usedBeforeToday);
  return Math.floor(left / Math.max(1, daysInMonth - dayOfMonth + 1));
}

// Our own tests (check scripts, the end-to-end client) never eat the designers' share: their senders
// (ids starting u_7e57, or listed in TEST_SENDER_IDS) only get basic listings, from a small pool of their
// own, and still count toward the month so the free allowance holds.
export const TEST_DAY_CAP = 12;
export function isTestSender(senderId: string | null | undefined): boolean {
  if (!senderId) return false;
  return senderId.startsWith("u_7e57") || (process.env.TEST_SENDER_IDS ?? "").split(",").map((x) => x.trim()).includes(senderId);
}

async function takeTest(sku: Sku): Promise<boolean> {
  if (sku !== "text_pro") return false;
  try {
    const rows = (await db()`
      with t as (select (now() at time zone 'America/Los_Angeles')::date as d),
      m as (
        insert into usage_counters (day, key, count) select date_trunc('month', d)::date, ${`gmaps-month:${sku}`}, 1 from t
        on conflict (day, key) do update set count = usage_counters.count + 1 returning count),
      dd as (
        insert into usage_counters (day, key, count) select d, ${`gmaps-test-day:${sku}`}, 1 from t
        on conflict (day, key) do update set count = usage_counters.count + 1 returning count)
      select m.count::int as month, dd.count::int as day from m, dd`) as { month: number; day: number }[];
    const ok = rows[0].month <= monthCap(sku) && rows[0].day <= TEST_DAY_CAP;
    if (!ok)
      await db()`
        update usage_counters set count = greatest(count - 1, 0)
        where (key = ${`gmaps-month:${sku}`} and day = date_trunc('month', (now() at time zone 'America/Los_Angeles')::date)::date)
           or (key = ${`gmaps-test-day:${sku}`} and day = (now() at time zone 'America/Los_Angeles')::date)`.catch(() => {});
    return ok;
  } catch {
    return false;
  }
}

// Takes one call from the budget, or says no. A database failure says no (fail closed: these calls cost money).
export async function takeBudget(sku: Sku, senderId?: string | null): Promise<boolean> {
  if (isTestSender(senderId)) return takeTest(sku);
  try {
    const rows = (await db()`
      with t as (select (now() at time zone 'America/Los_Angeles')::date as d),
      m as (
        insert into usage_counters (day, key, count) select date_trunc('month', d)::date, ${`gmaps-month:${sku}`}, 1 from t
        on conflict (day, key) do update set count = usage_counters.count + 1 returning count),
      dd as (
        insert into usage_counters (day, key, count) select d, ${`gmaps-day:${sku}`}, 1 from t
        on conflict (day, key) do update set count = usage_counters.count + 1 returning count)
      select m.count::int as month, dd.count::int as day, extract(day from t.d)::int as dom,
             extract(day from (date_trunc('month', t.d) + interval '1 month - 1 day'))::int as dim
      from m, dd, t`) as { month: number; day: number; dom: number; dim: number }[];
    const r = rows[0];
    const ok = r.month <= monthCap(sku) && r.day <= dayCap(sku, r.month - r.day, r.dom, r.dim);
    if (!ok) await giveBack(sku);
    return ok;
  } catch (e) {
    console.error("places budget unavailable", (e as Error).message);
    return false;
  }
}

async function giveBack(sku: Sku): Promise<void> {
  await db()`
    update usage_counters set count = greatest(count - 1, 0)
    where (key = ${`gmaps-month:${sku}`} and day = date_trunc('month', (now() at time zone 'America/Los_Angeles')::date)::date)
       or (key = ${`gmaps-day:${sku}`} and day = (now() at time zone 'America/Los_Angeles')::date)`.catch(() => {});
}

// What is left today and this month, per SKU (for the report and checks).
export async function budgetLeft(): Promise<Record<Sku, { today: number; month: number }>> {
  const rows = (await db()`
    with t as (select (now() at time zone 'America/Los_Angeles')::date as d)
    select key, count::int as n, (day = t.d) as today from usage_counters, t
    where (key like 'gmaps-month:%' and day = date_trunc('month', t.d)::date) or (key like 'gmaps-day:%' and day = t.d)`.catch(() => [])) as { key: string; n: number; today: boolean }[];
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const out = {} as Record<Sku, { today: number; month: number }>;
  for (const sku of Object.keys(FREE_PER_MONTH) as Sku[]) {
    const month = rows.find((r) => r.key === `gmaps-month:${sku}`)?.n ?? 0;
    const day = rows.find((r) => r.key === `gmaps-day:${sku}`)?.n ?? 0;
    out[sku] = { month: Math.max(0, monthCap(sku) - month), today: Math.max(0, dayCap(sku, month - day, now.getDate(), dim) - day) };
  }
  return out;
}

// ---------- the cache ----------

export const DAY_MS = 24 * 3600_000;

export async function cached<T>(key: string, maxAgeMs: number): Promise<T | null> {
  const rows = (await db()`
    select value from places_cache where key = ${key} and fetched_at > now() - make_interval(secs => ${Math.round(maxAgeMs / 1000)})`.catch(() => [])) as { value: T }[];
  return rows[0]?.value ?? null;
}

export async function cacheMany<T>(keys: string[], maxAgeMs: number): Promise<Map<string, T>> {
  if (!keys.length) return new Map();
  const rows = (await db()`
    select key, value from places_cache where key = any(${keys}) and fetched_at > now() - make_interval(secs => ${Math.round(maxAgeMs / 1000)})`.catch(() => [])) as { key: string; value: T }[];
  return new Map(rows.map((r) => [r.key, r.value]));
}

export async function remember(key: string, value: unknown): Promise<void> {
  await db()`
    insert into places_cache (key, value) values (${key}, ${JSON.stringify(value)}::jsonb)
    on conflict (key) do update set value = excluded.value, fetched_at = now()`.catch((e) => console.error("places cache write failed", (e as Error).message));
}

export async function rememberMany(entries: [string, unknown][]): Promise<void> {
  if (!entries.length) return;
  await db()`
    insert into places_cache (key, value)
    select k, v from unnest(${entries.map((e) => e[0])}::text[], ${entries.map((e) => JSON.stringify(e[1]))}::jsonb[]) as x(k, v)
    on conflict (key) do update set value = excluded.value, fetched_at = now()`.catch((e) => console.error("places cache write failed", (e as Error).message));
}
