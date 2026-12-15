// Before a business is called a lead because its listed website fails, make sure the failure is real and
// that it is their real site. Google listings keep old addresses (a company that moved from acme.kz to
// acme.ai can still list acme.kz, which answers 502), proxies and CDNs answer 502/503/52x to a bot while the
// site works for people, and one 5xx can be a blip. So, when the listed site does not answer properly:
//   1. ask again once;
//   2. look for the business's current site: the same name on other common domains (the listed name's
//      stem and the business name, on .ai .com .io .co and the like), accepted only when the page itself
//      names the business;
//   3. for a server error, open it in the real Chrome (Luxor) as a visitor would;
//   4. 502, 503 and 520-530 are what proxies and CDNs answer to bots: if nothing above showed a real
//      failure, the site is "could not check", never a lead.
// What comes back is the page to judge (the real current site when one was found) or a verdict.
import "server-only";
import { fetchPage, type PageFetch } from "@/lib/safe-fetch";
import { captureSite } from "@/lib/luxor";
import { chatJson } from "@/lib/llm";

export type SiteCheck = {
  url: string; // the site that was judged (the listed one, or the business's current site)
  page: PageFetch; // what the server-side fetch got for it
  movedFrom: string | null; // the listed address, when a different current site was found
  html: string | null; // the HTML to score (the browser's, when the browser was needed)
  status: number | null;
  error: PageFetch["error"];
  unverified: boolean; // a failure we could not confirm: say nothing about this site
};

const TLDS = ["ai", "com", "io", "co", "tech", "app", "dev", "net", "org"];
const PROXY_CODES = new Set([502, 503, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

const COMMON = new Set(["the", "and", "llc", "inc", "ltd", "llp", "too", "company", "companies", "group", "corp", "corporation", "co", "services", "service", "solutions", "studio", "agency", "center", "centre", "shop", "store", "office", "branch", "kazakhstan", "almaty", "astana"]);

// The business name's distinctive Latin words ("Acme Research" -> ["acme", "research"]).
export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && !COMMON.has(w));
}

// "acme.kz" -> "acme"; "joes-plumbing.co.uk" -> "joes-plumbing"; "Acme Research" -> ["acme", "acmeresearch"]
export function stems(listed: string, name: string): string[] {
  const out = new Set<string>();
  const host = listed ? hostOf(listed) : null;
  if (host) {
    const parts = host.split(".");
    const stem = parts.length >= 3 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[parts.length - 2];
    if (stem && stem.length >= 3) out.add(stem);
  }
  const words = nameWords(name);
  if (words[0] && words[0].length >= 4) out.add(words[0]);
  if (words.length >= 2) out.add(words.slice(0, 2).join(""));
  return [...out].slice(0, 3);
}

export function candidates(listed: string, name: string): string[] {
  const host = hostOf(listed);
  const countryTld = host?.split(".").pop() ?? null;
  const tlds = [...new Set([...TLDS, ...(countryTld && countryTld.length === 2 ? [countryTld] : [])])];
  const out: string[] = [];
  for (const stem of stems(listed, name)) for (const tld of tlds) out.push(`https://${stem}.${tld}`);
  return out.filter((u) => hostOf(u) !== host).slice(0, 14);
}

// A page that names the business: its title or the start of its text has the business's first two
// distinctive words (or its one word), so "Open Technologies Group" is not matched by open.ai.
export function namesBusiness(page: PageFetch, name: string): boolean {
  if (!page.html || page.error || (page.status ?? 200) >= 400) return false;
  const html = page.html.toLowerCase();
  const title = (html.match(/<title[^>]*>([^<]{0,300})/)?.[1] ?? "").replace(/\s+/g, " ");
  const words = nameWords(name).slice(0, 2);
  // a name made only of short or common words ("S&P Global") is too vague to match a domain by
  if (!words.length || (words.length === 1 && name.trim().split(/\s+/).length > 1)) return false;
  return title.includes(words[0]) && words.every((w) => html.includes(w));
}

// A business whose listing has no website (or only a directory page) may still have one: the same name on
// the usual domains. Only a page that names the business counts.
export async function findSite(name: string, countryTld: string | null, msLeft: () => number, budget?: LookupBudget): Promise<{ url: string; page: PageFetch } | null> {
  if (msLeft() < 3500 || !nameWords(name).length) return null;
  const listed = countryTld ? `https://placeholder.${countryTld}` : "";
  const urls = take(budget, candidates(listed, name).filter((u) => !u.includes("placeholder")));
  if (!urls.length) return null;
  const found = await Promise.all(
    urls.map(async (u) => {
      const p = await limited(budget, () => fetchPage(u, { timeoutMs: Math.max(800, Math.min(2500, msLeft() - 1500)), maxBytes: 1_500_000 }));
      return namesBusiness(p, name) ? { url: p.finalUrl || u, page: p } : null;
    }),
  );
  return found.find(Boolean) ?? null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The site to judge for a business, with failures confirmed. `msLeft` keeps it inside the caller's budget;
// `browser` says whether a Luxor check may be spent on this one.
// How many extra page fetches a whole search may spend looking for businesses' real sites, and how many
// may be open at once (a few hundred parallel connections exhaust a serverless function's sockets, and
// then even its database calls fail).
export type LookupBudget = { fetches: number; open?: number; waiting?: (() => void)[] };
const MAX_OPEN = 16;

async function limited<T>(budget: LookupBudget | undefined, work: () => Promise<T>): Promise<T> {
  if (!budget) return work();
  budget.open ??= 0;
  budget.waiting ??= [];
  while (budget.open >= MAX_OPEN) await new Promise<void>((r) => budget.waiting!.push(r));
  budget.open++;
  try {
    return await work();
  } finally {
    budget.open--;
    budget.waiting.shift()?.();
  }
}

const take = (budget: LookupBudget | undefined, urls: string[]) => {
  if (!budget) return urls;
  const n = Math.max(0, Math.min(urls.length, budget.fetches));
  budget.fetches -= n;
  return urls.slice(0, n);
};

export async function checkSite(listed: string, name: string, first: PageFetch, msLeft: () => number, browser: boolean, budget?: LookupBudget): Promise<SiteCheck> {
  const done = (url: string, page: PageFetch, movedFrom: string | null, extra: Partial<SiteCheck> = {}): SiteCheck => ({
    url,
    page,
    movedFrom,
    html: page.html,
    status: page.status,
    error: page.error,
    unverified: false,
    ...extra,
  });
  const failed = (p: PageFetch) => Boolean(p.error) || (p.status ?? 200) >= 400 || !p.html;
  if (!failed(first) || first.error === "blocked") return done(listed, first, null);

  // 1. once more, for a blip (not for a name that does not resolve)
  let page = first;
  if (first.error !== "dns_failed" && msLeft() > 4000 && take(budget, [listed]).length) {
    await sleep(800);
    const again = await limited(budget, () => fetchPage(listed, { timeoutMs: Math.min(3500, msLeft() - 2500), maxBytes: 1_500_000 }));
    if (!failed(again)) return done(listed, again, null);
    page = again;
  }

  // 2. the business's current site under another domain
  if (msLeft() > 3500) {
    const found = await Promise.all(
      take(budget, candidates(listed, name)).map(async (u) => {
        const p = await limited(budget, () => fetchPage(u, { timeoutMs: Math.max(800, Math.min(2500, msLeft() - 1500)), maxBytes: 1_500_000 }));
        return namesBusiness(p, name) ? { u: p.finalUrl || u, p } : null;
      }),
    );
    const alt = found.find(Boolean);
    if (alt) return done(alt.u, alt.p, listed);
  }

  // 3. a server error: what a visitor's browser gets
  const status = page.status ?? 0;
  if (status >= 500 && browser && msLeft() > 7000) {
    const cap = await captureSite(listed, Math.min(6000, msLeft() - 1000)).catch(() => null);
    if (cap && cap.ok && (cap.status ?? 200) < 400 && cap.html)
      return done(listed, page, null, { html: cap.html, status: cap.status, error: null });
    if (cap && cap.ok && (cap.status ?? 0) >= 500 && !PROXY_CODES.has(cap.status ?? 0)) return done(listed, page, null, { status: cap.status });
  }

  // 4. what proxies answer to bots, a timeout or a refusal: not something to tell an owner
  // (a server error the browser did not confirm stays unconfirmed: one 5xx is not proof)
  const real = page.error === "dns_failed" || status === 404 || status === 410;
  return done(listed, page, null, { unverified: !real });
}

// Listings without a website include local offices of large companies (EPAM Systems, S&P Global) whose
// site lives elsewhere and blocks automated visits. One model call over the names: those that are part of
// a larger national or international organisation are not businesses without a website.
export async function knownBrands(names: string[], timeoutMs = 3500): Promise<Set<string>> {
  const list = names.slice(0, 40);
  if (!list.length) return new Set();
  try {
    const out = await chatJson<{ large?: unknown }>({
      system:
        'You get a numbered list of business names from Google Maps listings that show no website. For each, decide whether it is an office, branch or franchise of a larger national or international company or organisation that certainly has its own website somewhere (for example "EPAM Systems", "S&P Global", "McDonald\'s", "Kaspi.kz", "Deloitte"). Independent local businesses are not. Return ONLY JSON {"large": [numbers]} with the numbers of the large ones; an empty list if none.',
      user: list.map((n, i) => `${i + 1}. ${n}`).join("\n"),
      maxTokens: 200,
      timeoutMs,
    });
    const picked = (Array.isArray(out.large) ? out.large : []).map((x) => Number(x)).filter((i) => Number.isInteger(i) && i >= 1 && i <= list.length);
    return new Set(picked.map((i) => list[i - 1]));
  } catch (e) {
    console.error("knownBrands failed", (e as Error).message);
    return new Set();
  }
}
