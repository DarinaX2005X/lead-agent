"use client";
// The owner's side, as a picture of the proof page on their phone: the foot of the page where they answer.
// When it comes into view the owner's tap plays through the reply panel's real states (pressed, sending,
// answered) and settles on the answer. It is an illustration: the panel is inert and sends nothing.
import { useEffect, useRef, useState } from "react";
import { Phone } from "@/components/ui/Phone";
import { Reply, type ReplyState } from "@/components/ui/Reply";
import { Logo } from "@/components/ui/Mark";

type Phase = "idle" | "press" | "sending" | "want";

export function OwnerScene({ business, scale }: { business: string; scale: number }) {
  const [phase, setPhase] = useState<Phase>("want");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    setPhase("idle");
    const timers: number[] = [];
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const at = (ms: number, p: Phase) => timers.push(window.setTimeout(() => setPhase(p), ms));
        at(1300, "press");
        at(1560, "sending");
        at(2500, "want");
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const initial: ReplyState = phase === "sending" ? "sending-want" : phase === "want" ? "want" : "idle";
  return (
    <div ref={ref} className="lp-owner__scene" data-phase={phase}>
      <Phone light="dim" scale={scale} label={`The proof page for ${business}, on the owner's phone`}>
        <div className="lp-mini ft-root" inert>
          <div className="lp-mini__bar">
            <Logo size={22} />
            <span className="ft-small ft-quiet">Prepared by a web designer</span>
          </div>
          <div className="lp-mini__head">
            <p className="ft-body ft-quiet">For {business}</p>
            <p className="lp-mini__title">Your site on a phone, today and rebuilt</p>
          </div>
          <div className="lp-mini__reply">
            <Reply key={phase} sender={null} initial={initial} force={phase === "press" ? "active" : undefined} demo />
          </div>
        </div>
      </Phone>
    </div>
  );
}
