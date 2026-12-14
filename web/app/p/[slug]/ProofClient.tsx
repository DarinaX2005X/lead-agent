"use client";
// The proof page's quiet duties in the browser: count the open and the time the page is on screen
// (no personal data: a random visitor id in a first-party cookie, set by the server), recognise the
// freelancer's own preview link, refresh the page when the capture lands, and the remove request.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";

export function ProofClient({ slug, capturing, designing, step }: { slug: string; capturing: boolean; designing: boolean; step: number }) {
  const router = useRouter();
  const sent = useRef(false);
  const endpoint = `/api/p/${slug}/event`;

  // open + time on page
  useEffect(() => {
    if (!sent.current) {
      sent.current = true;
      const url = new URL(window.location.href);
      const preview = url.searchParams.get("you");
      if (preview) {
        url.searchParams.delete("you");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
      fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "open", ...(preview ? { preview } : {}) }),
        keepalive: true,
      }).catch(() => {});
    }

    let visibleSince = document.visibilityState === "visible" ? Date.now() : null;
    let banked = 0;
    const flush = () => {
      if (visibleSince !== null) {
        banked += Date.now() - visibleSince;
        visibleSince = null;
      }
      if (banked < 1000) return;
      const body = JSON.stringify({ type: "time_on_page", valueMs: Math.min(banked, 30 * 60_000) });
      banked = 0;
      if (!navigator.sendBeacon?.(endpoint, new Blob([body], { type: "application/json" })))
        fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
    };
    const onVis = () => {
      if (document.visibilityState === "visible") visibleSince = Date.now();
      else flush();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", flush);
    };
  }, [endpoint]);

  // while the browser in the sandbox works, or the new page is being designed, watch for the result
  // and redraw in place when it lands (no reload: the stage keeps its state)
  useEffect(() => {
    if (!capturing && !designing) return;
    let stop = false;
    const started = Date.now();
    const tick = async () => {
      if (stop || Date.now() - started > 4 * 60_000) return;
      const s = await fetch(`/api/p/${slug}/status`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (stop) return;
      if (s && ((s.status === "capturing") !== capturing || s.step !== step || (s.design === "building") !== designing)) {
        router.refresh();
        return;
      }
      setTimeout(tick, 1500);
    };
    const t = setTimeout(tick, 1200);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [capturing, designing, slug, step, router]);

  return null;
}

export type RemoveMode = "owner" | "showcase" | "requested" | "sender";

// Owner: the page comes down at once (kept hidden for a week, then deleted). Showcase (a page the landing
// shows to everyone): only a request, which we honour within a day. Sender: no action, a note instead.
export function RemoveControl({ slug, mode }: { slug: string; mode: RemoveMode }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "confirm" | "sending" | "failed" | "requested">(mode === "requested" ? "requested" : "idle");
  const remove = async () => {
    setState("sending");
    const res = await fetch(`/api/p/${slug}/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "remove" }) })
      .then(async (r) => (r.ok ? ((await r.json().catch(() => null)) as { result?: string } | null) : null))
      .catch(() => null);
    if (!res) setState("failed");
    else if (res.result === "requested") setState("requested");
    else router.refresh();
  };
  if (mode === "sender")
    return <p className="ft-small ft-quiet pf-remove">This is your own copy. Only the business owner can ask to take the page down.</p>;
  if (state === "requested")
    return <p className="ft-small ft-quiet pf-remove" aria-live="polite">Thanks. This page will be taken down within a day.</p>;
  if (state === "idle")
    return (
      <Button variant="quiet" size="s" onClick={() => setState("confirm")}>
        Ask to remove this page
      </Button>
    );
  const showcase = mode === "showcase";
  return (
    <div className="pf-remove" role="group" aria-label="Remove this page">
      <p className="ft-small" aria-live="polite">
        {state === "failed"
          ? "That did not go through. Check the connection and try again."
          : showcase
            ? "Ask us to take this page down? We will remove it within a day."
            : "Take this page down for everyone?"}
      </p>
      <div className="pf-remove__actions">
        <Button variant="plain" size="s" pending={state === "sending"} onClick={remove}>
          {state === "sending" ? "Sending" : showcase ? "Ask to remove it" : "Remove the page"}
        </Button>
        <Button variant="quiet" size="s" disabled={state === "sending"} onClick={() => setState("idle")}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
