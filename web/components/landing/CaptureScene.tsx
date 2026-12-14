"use client";
// The pitch's capture, played once when it comes into view: the phone screen goes through the same three
// steps the proof page shows while Chrome works (opening the site, looking at it at phone size, checking
// text, buttons and speed), then the real capture lands top to bottom and the proofreader's ring snaps onto
// the fault. The server renders the finished state, so without JavaScript or with reduced motion the
// capture and its ring are simply there.
import { useEffect, useRef, useState } from "react";
import { Phone } from "@/components/ui/Phone";
import { CaptureScreen, type Snag } from "@/components/ui/Capture";

type Phase = { kind: "steps"; step: 0 | 1 | 2 } | { kind: "landed" } | { kind: "marked" };

export function CaptureScene({ host, src, alt, snags, scale }: { host: string; src: string; alt: string; snags: Snag[]; scale: number }) {
  const [phase, setPhase] = useState<Phase>({ kind: "marked" });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    // below the fold at load: reset to the start so the scene can play when it arrives
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    setPhase({ kind: "steps", step: 0 });
    const timers: number[] = [];
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const at = (ms: number, p: Phase) => timers.push(window.setTimeout(() => setPhase(p), ms));
        at(900, { kind: "steps", step: 1 });
        at(1800, { kind: "steps", step: 2 });
        at(2700, { kind: "landed" });
        at(3500, { kind: "marked" });
      },
      { threshold: 0.45 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  return (
    <div ref={ref} className="lp-scan" data-phase={phase.kind}>
      <Phone light="dim" scale={scale} label={`${host} on a phone, as Chrome showed it`}>
        {phase.kind === "steps" ? (
          <CaptureScreen state={{ kind: "capturing", host, step: phase.step }} />
        ) : (
          <div className="lp-scan__shot">
            <CaptureScreen state={{ kind: "ready", src, alt }} snags={phase.kind === "marked" ? snags : []} />
          </div>
        )}
      </Phone>
    </div>
  );
}
