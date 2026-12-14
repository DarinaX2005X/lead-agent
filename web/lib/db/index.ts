import "server-only";
import { neon } from "@neondatabase/serverless";
import { env } from "@/lib/env";

type Sql = ReturnType<typeof neon>;
let client: Sql | null = null;

export function db(): Sql {
  if (!env.databaseUrl) throw new Error("DATABASE_URL is not configured");
  if (!client) client = neon(env.databaseUrl);
  return client;
}

// Atomically adds 1 to today's counter and says whether it is still within the cap.
// On a database failure the guard fails closed for paid calls.
export async function takeQuota(key: string, cap: number): Promise<boolean> {
  try {
    const rows = (await db()`
      insert into usage_counters (day, key, count) values (current_date, ${key}, 1)
      on conflict (day, key) do update set count = usage_counters.count + 1
      returning count`) as { count: number }[];
    return rows[0].count <= cap;
  } catch {
    return false;
  }
}
