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
// Cyrillic (Russian and Kazakh letters) to Latin, the way brands usually write their domain: "КазТехно" -> "kaztekhno".
const CYR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu",
  я: "ya", ә: "a", ғ: "g", қ: "k", ң: "n", ө: "o", ұ: "u", ү: "u", һ: "h", і: "i",
};
export const toLatin = (s: string) => s.toLowerCase().replace(/[\u0400-\u04ff]/g, (c) => CYR[c] ?? "");

// Legal forms and generic words in Russian and Kazakh names, after transliteration ("ТОО", "ИП", "компания").
const COMMON_TRANSLIT = new Set([
  "ip", "ao", "ooo", "tov", "kompaniya", "kompania", "korporatsiya", "firma", "tsentr", "magazin", "internet", "salon", "studiya", "gruppa", "biznes",
  "stroitelnaya", "stroitelstvo", "domov", "stomatologiya", "stomatologicheskaya", "klinika", "meditsinskiy", "restoran", "kafe", "avtoservis",
  "krasoty", "gostinitsa", "otel", "apteka", "shkola", "servis", "almaty", "astana", "astane", "almate", "almatinskiy", "kazakhstan",
]);

// The business name's distinctive Latin words, transliterated when written in Cyrillic
// ("Acme Research" -> ["acme", "research"]; 'ТОО "Арман Строй"' -> ["arman", "stroy"]).
export function nameWords(name: string): string[] {
  const words = toLatin(name)
    .normalize("NFKD")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && !COMMON.has(w) && !COMMON_TRANSLIT.has(w));
  return [...new Set(words)];
}

// A legal form or generic word in any script ("ТОО", "Корпорация", "LLC").
const isGeneric = (w: string) => {
  const l = toLatin(w).replace(/[^a-z0-9]/g, "");
  return !l || COMMON.has(l) || COMMON_TRANSLIT.has(l);
};

// A Cyrillic name is matched on a page written either way: the transliterated words or the original ones.
function wordsOnPage(html: string, name: string): string[][] {
  const latin = nameWords(name).slice(0, 2);
  const native = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length >= 3 && /[\u0400-\u04ff]/.test(w) && !COMMON_TRANSLIT.has(toLatin(w)) && toLatin(w) !== "too")
    .slice(0, 2);
  return [latin, native].filter((ws) => ws.length && ws.every((w) => html.includes(w)));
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
  // a one-word name may be short ("Корпорация ВЕК" -> vek); of a longer name only a distinctive first word stands alone
  if (words[0] && (words[0].length >= 4 || words.length === 1)) out.add(words[0]);
  if (words.length >= 2) {
    out.add(words.slice(0, 2).join(""));
    out.add(words.slice(0, 2).join("-"));
  }
  return [...out].slice(0, 4);
}

export function candidates(listed: string, name: string, country: string | null = null): string[] {
  const host = listed ? hostOf(listed) : null;
  const countryTld = country ?? host?.split(".").pop() ?? null;
  // the country's own domain first (most local businesses use it), then the common ones
  const tlds = [...new Set([...(countryTld && countryTld.length === 2 ? [countryTld] : []), ...TLDS])];
  const out: string[] = [];
  for (const tld of tlds) for (const stem of stems(listed, name)) out.push(`https://${stem}.${tld}`);
  return out.filter((u) => hostOf(u) !== host).slice(0, 20);
}

// The city of a Maps address, as a Latin stem that also matches its declined forms on a page written in
// Cyrillic once that page is transliterated ("…, Astana 010000, Kazakhstan" -> "astan", found in "в Астане").
export function placeWords(address: string | null): string[] {
  const parts = (address ?? "").split(",").map((x) => toLatin(x.replace(/[0-9]/g, "")).replace(/[^a-z\s-]/g, "").trim());
  // from the end: skip the country and a state code with its zip ("Phoenix, AZ 85008, USA" -> phoenix)
  const city = parts.slice(1, -1).reverse().find((x) => x.replace(/[^a-z]/g, "").length >= 4) ?? "";
  return city.length >= 4 ? [city.slice(0, 5)] : [];
}

// A page that names the business: its title or the start of its text has the business's first two
// distinctive words (or its one word), so "Open Technologies Group" is not matched by open.ai.
export function namesBusiness(page: PageFetch, name: string, place: string[] = [], countryTld: string | null = null): boolean {
  if (!page.html || page.error || (page.status ?? 200) >= 400) return false;
  const html = page.html.toLowerCase();
  const title = (html.match(/<title[^>]*>([^<]{0,300})/)?.[1] ?? "").replace(/\s+/g, " ");
  const words = nameWords(name).slice(0, 2);
  // a name made only of short or common words ("S&P Global") is too vague to match a domain by
  if (!words.length || (words.length === 1 && name.trim().split(/\s+/).filter((w) => !isGeneric(w)).length > 1)) return false;
  // the page has the business's main words (in Latin or in the original script), and either its title
  // names it or its own domain is the business's name ("СтроимДом" at stroimdom.kz with an SEO title)
  const found = wordsOnPage(html, name);
  if (!found.length) return false;
  const host = hostOf(page.finalUrl || page.url) ?? "";
  const inCity = !place.length || place.some((w) => toLatin(html).includes(w));
  // a namesake elsewhere ("Champion Plumbing" of the Carolinas for one in Phoenix): its own page names its city
  if (!inCity) return false;
  // the whole name as the domain ("stroimdom.kz" for "СтроимДом", "basdent.kz" for "Bas Dent"), not one word of it
  const stem = host.replace(/^www\./, "").split(".")[0].replace(/-/g, "");
  const domainIsName = stem.length >= 3 && stem === words.join("") && inCity;
  return found.some((ws) => title.includes(ws[0])) || domainIsName;
}

// A business whose listing has no website (or only a directory page) may still have one: the same name on
// the usual domains. Only a page that names the business counts.
export async function findSite(name: string, countryTld: string | null, msLeft: () => number, budget?: LookupBudget, place: string[] = []): Promise<{ url: string; page: PageFetch } | null> {
  if (msLeft() < 3500 || !nameWords(name).length) return null;
  const urls = take(budget, candidates("", name, countryTld));
  if (!urls.length) return null;
  const found = await Promise.all(
    urls.map(async (u) => {
      const p = await limited(budget, () => fetchPage(u, { timeoutMs: Math.max(800, Math.min(4000, msLeft() - 1500)), maxBytes: 1_500_000 }));
      return namesBusiness(p, name, place, countryTld) ? { url: p.finalUrl || u, page: p } : null;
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

export async function checkSite(listed: string, name: string, first: PageFetch, msLeft: () => number, browser: boolean, budget?: LookupBudget, place: string[] = [], country: string | null = null): Promise<SiteCheck> {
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
    const again = await limited(budget, () => fetchPage(listed, { timeoutMs: Math.max(800, Math.min(3500, msLeft() - 2500)), maxBytes: 1_500_000 }));
    if (!failed(again)) return done(listed, again, null);
    page = again;
  }

  // 2. the business's current site under another domain
  if (msLeft() > 3500) {
    const found = await Promise.all(
      take(budget, candidates(listed, name, country)).map(async (u) => {
        const p = await limited(budget, () => fetchPage(u, { timeoutMs: Math.max(800, Math.min(4000, msLeft() - 1500)), maxBytes: 1_500_000 }));
        return namesBusiness(p, name, place, country) ? { u: p.finalUrl || u, p } : null;
      }),
    );
    const alt = found.find(Boolean);
    if (alt) return done(alt.u, alt.p, listed);
  }

  // 3. a server error: what a visitor's browser gets
  const status = page.status ?? 0;
  if (status >= 500 && browser && msLeft() > 7000) {
    const cap = await captureSite(listed, Math.max(1500, Math.min(6000, msLeft() - 1000))).catch(() => null);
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

// The country's domain from a Maps address ("…, Almaty 050000, Kazakhstan" -> "kz").
const COUNTRY_TLD: Record<string, string> = {
  kazakhstan: "kz", казахстан: "kz", russia: "ru", россия: "ru", ukraine: "ua", украина: "ua", uzbekistan: "uz", узбекистан: "uz",
  kyrgyzstan: "kg", кыргызстан: "kg", belarus: "by", беларусь: "by", georgia: "ge", armenia: "am", azerbaijan: "az", turkey: "tr", türkiye: "tr",
  germany: "de", france: "fr", spain: "es", italy: "it", netherlands: "nl", poland: "pl", canada: "ca", australia: "au", india: "in",
};
export function countryTld(address: string | null): string | null {
  const last = (address ?? "").split(",").pop()?.trim().toLowerCase() ?? "";
  return COUNTRY_TLD[last] ?? null;
}
