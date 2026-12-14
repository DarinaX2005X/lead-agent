// Client for the real-Chrome capture that runs inside the Luxor sandbox (sandbox/capture-server.mjs).
// Normal path: one HTTPS call to the sandbox's preview URL; Chrome is already warm (measured 1.3-3 s
// for a fast site, the site's own load time on top). If the sandbox is paused or gone, it is resumed
// (about 1 s) or recreated from the ready snapshot, where the server is already running in memory
// (about 2 s), and the call is retried once.
import "server-only";
import { LuxorSandbox } from "@luxorai/sandbox";
import type { CaptureResult } from "@/lib/contracts";
import { env } from "@/lib/env";

const SLUG = "lead-capture";

async function post(base: string, url: string, budgetMs: number): Promise<CaptureResult | null> {
  try {
    const r = await fetch(`${base}/capture`, {
      method: "POST",
      signal: AbortSignal.timeout(budgetMs + 4000),
      headers: { "content-type": "application/json", "x-capture-token": env.captureToken! },
      body: JSON.stringify({ url, budgetMs }),
    });
    if (r.status === 401) return { ok: false, error: "unauthorized" };
    if (!r.ok) return null; // 502/404 from the preview proxy: sandbox not serving
    return (await r.json()) as CaptureResult;
  } catch {
    return null;
  }
}

// Brings the capture sandbox back and returns the preview URL to use.
export async function recoverSandbox(): Promise<string | null> {
  if (!env.luxorKey) return null;
  const sb = new LuxorSandbox({ authToken: env.luxorKey, warningHandler: null });
  try {
    if (env.luxorSessionId) {
      const s = await sb.get(env.luxorSessionId).catch(() => null);
      if (s && s.state === "PAUSED") {
        await s.resume();
        s.release();
        return env.captureUrl ?? null;
      }
      if (s && s.state === "RUNNING") {
        s.release();
        return env.captureUrl ?? null;
      }
    }
    if (!env.luxorSnapshotId) return null;
    // Free the stable slug from any old session, then start a fresh copy from the snapshot.
    for (const old of await sb.list({ tags: ["lead-capture"] }).catch(() => [])) {
      const h = await sb.get(old.id).catch(() => null);
      if (!h) continue;
      for (const p of await h.listExposedPorts().catch(() => [])) if (p.slug === SLUG) await h.unexposePort(p.port).catch(() => {});
      h.release();
    }
    const fresh = await sb.create({ snapshotId: env.luxorSnapshotId, name: "lead-capture", sticky: true, tags: ["lead-capture"] });
    const port = await fresh.exposePort(8080, { slug: SLUG });
    fresh.release();
    return port.previewUrl;
  } catch (e) {
    console.error("luxor recovery failed", (e as Error).message);
    return null;
  }
}

export async function captureSite(url: string, budgetMs = 8000): Promise<CaptureResult> {
  if (!env.captureUrl || !env.captureToken) return { ok: false, error: "capture_failed", detail: "capture not configured" };
  const first = await post(env.captureUrl, url, budgetMs);
  if (first) return first;
  const base = await recoverSandbox();
  if (!base) return { ok: false, error: "capture_failed", detail: "sandbox unavailable" };
  // the restored server needs a moment to answer through the preview proxy
  for (let i = 0; i < 10; i++) {
    const ok = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  return (await post(base, url, budgetMs)) ?? { ok: false, error: "capture_failed", detail: "sandbox did not answer" };
}
