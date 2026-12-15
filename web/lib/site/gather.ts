// Reads a business's own site in the real Chrome inside the Luxor sandbox (sandbox/capture-server.mjs
// POST /gather): its content in reading order, its images, a screenshot as it looks today and one
// labelled sheet of its photos (plus the listing photos we pass), for the could-be studio. Same sandbox,
// token, egress guard and recovery as the capture. Server only.
import "server-only";
import { env } from "@/lib/env";
import { recoverSandbox } from "@/lib/luxor";
import { allowedUrl } from "@/lib/safe-fetch";
import type { GatherResult, Palette } from "./inventory";

export type GatherOut = GatherResult | { ok: false; error: string };

async function post(base: string, body: object, timeoutMs: number): Promise<GatherOut | null> {
  try {
    const r = await fetch(`${base}/gather`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", "x-capture-token": env.captureToken! },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (r.status === 401) return { ok: false, error: "unauthorized" };
    if (!r.ok) return null;
    return (await r.json()) as GatherOut;
  } catch (e) {
    return (e as Error).name === "TimeoutError" ? { ok: false, error: "timeout" } : null;
  }
}

export async function gatherSite(url: string | null, photos: string[], budgetMs: number): Promise<GatherOut> {
  if (!env.captureUrl || !env.captureToken) return { ok: false, error: "not_configured" };
  if (url) {
    try {
      if (!allowedUrl(new URL(url))) return { ok: false, error: "invalid_url" };
    } catch {
      return { ok: false, error: "invalid_url" };
    }
  }
  const body = { url, photos: photos.filter((p) => p.startsWith("https://")).slice(0, 6), budgetMs: Math.max(6000, budgetMs - 4000) };
  const started = Date.now();
  const first = await post(env.captureUrl, body, budgetMs);
  if (first) return first;
  const base = await recoverSandbox();
  if (!base) return { ok: false, error: "sandbox_unavailable" };
  for (let i = 0; i < 10; i++) {
    if (await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  const left = budgetMs - (Date.now() - started);
  if (left < 8000) return { ok: false, error: "timeout" };
  return (await post(base, { ...body, budgetMs: left - 4000 }, left)) ?? { ok: false, error: "sandbox_unavailable" };
}

// The palettes of images we already hold (JPEG base64): a phone capture, listing photos.
export async function measurePalettes(images: string[], timeoutMs = 15000): Promise<(Palette | null)[]> {
  if (!env.captureUrl || !env.captureToken || !images.length) return [];
  try {
    const r = await fetch(`${env.captureUrl}/palette`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", "x-capture-token": env.captureToken },
      body: JSON.stringify({ images: images.slice(0, 6) }),
      cache: "no-store",
    });
    if (!r.ok) return [];
    const j = (await r.json()) as { palettes?: (Palette | null)[] };
    return j.palettes ?? [];
  } catch {
    return [];
  }
}
