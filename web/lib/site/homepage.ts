// The chat scores public homepages. Keep private paths, queries and fragments out
// of the prompt, even when a designer pastes a full URL from the address bar.
export function publicHomepage(value: string): string | null {
  const raw = value.trim();
  if (!raw || /[\s\\]/.test(raw)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.username || url.password || url.port || url.hostname.length > 253) return null;
    const labels = url.hostname.split(".");
    if (labels.length < 2 || !/^[a-z]{2,63}$/.test(labels.at(-1)!)) return null;
    if (!labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
    if (/\.(localhost|local|internal|invalid|test)$/.test(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}
