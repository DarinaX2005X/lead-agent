// Renders one could-be draft in the real Chrome inside the Luxor sandbox and reads back its audit
// (sandbox/capture-server.mjs POST /render). Same sandbox, token and recovery as the site capture.
import "server-only";
import { env } from "@/lib/env";
import { recoverSandbox } from "@/lib/luxor";
import type { RenderAudit } from "./audit";

export type RenderResult = RenderAudit | { ok: false; error: string; detail?: string };

async function post(base: string, target: { url: string } | { html: string; widths?: number[] }, timeoutMs: number): Promise<RenderResult | null> {
  try {
    const r = await fetch(`${base}/render`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", "x-capture-token": env.captureToken! },
      body: JSON.stringify(target),
      cache: "no-store",
    });
    if (r.status === 401) return { ok: false, error: "unauthorized" };
    if (!r.ok) return null; // the preview proxy answers 502/404 when the sandbox is not serving
    return (await r.json()) as RenderResult;
  } catch (e) {
    return (e as Error).name === "TimeoutError" ? { ok: false, error: "timeout" } : null;
  }
}

// A draft is sent as the document itself (the sanitized, filled page with its CSP), or by its signed URL.
export async function renderDraft(target: { url: string } | { html: string; widths?: number[] }, timeoutMs: number): Promise<RenderResult> {
  if (!env.captureUrl || !env.captureToken) return { ok: false, error: "not_configured" };
  const started = Date.now();
  const first = await post(env.captureUrl, target, timeoutMs);
  if (first) return first;
  const base = await recoverSandbox();
  if (!base) return { ok: false, error: "sandbox_unavailable" };
  for (let i = 0; i < 10; i++) {
    if (await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  const left = timeoutMs - (Date.now() - started);
  if (left < 3000) return { ok: false, error: "timeout" };
  return (await post(base, target, left)) ?? { ok: false, error: "sandbox_unavailable" };
}
