// Pure: no I/O, used by the lead search and its tests.
// A listing whose "website" is a profile on a directory or social network has no site of its own.
const DIRECTORIES: [RegExp, string][] = [
  [/(^|\.)homeadvisor\.com$/, "HomeAdvisor"],
  [/(^|\.)angi(eslist)?\.com$/, "Angi"],
  [/(^|\.)yelp\.[a-z.]+$/, "Yelp"],
  [/(^|\.)(facebook|fb)\.com$/, "Facebook"],
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)thumbtack\.com$/, "Thumbtack"],
  [/(^|\.)nextdoor\.com$/, "Nextdoor"],
  [/(^|\.)bbb\.org$/, "Better Business Bureau"],
  [/(^|\.)houzz\.com$/, "Houzz"],
  [/(^|\.)porch\.com$/, "Porch"],
  [/(^|\.)yellowpages\.com$/, "Yellow Pages"],
  [/(^|\.)linktr\.ee$/, "Linktree"],
  [/(^|\.)(linkedin|tiktok|x|twitter)\.com$/, "social media"],
];

export function directoryOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return DIRECTORIES.find(([re]) => re.test(host))?.[1] ?? null;
  } catch {
    return null;
  }
}
