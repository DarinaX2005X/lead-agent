"use client";
// The landing's life in one place, so the sections stay server-rendered:
// - a scene marked [data-play] plays once when it scrolls into view (it gets data-seen);
// - on a fine pointer, the hero's planes move apart with the cursor (far plane least) and the key light follows;
// - the pinned header takes its scrolled look once the opening has passed under it.
// Without JavaScript, or with reduced motion, everything stands in its finished state.
import { useEffect } from "react";

export function LandingLife() {
  useEffect(() => {
    const root = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cleanups: (() => void)[] = [];

    // scenes that play on arrival
    const scenes = Array.from(document.querySelectorAll<HTMLElement>("[data-play]"));
    if (reduce || !("IntersectionObserver" in window)) {
      scenes.forEach((el) => (el.dataset.seen = "true"));
    } else {
      root.dataset.lpLive = "";
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            (e.target as HTMLElement).dataset.seen = "true";
            io.unobserve(e.target);
          }
        },
        { threshold: 0.22, rootMargin: "0px 0px -8% 0px" },
      );
      scenes.forEach((el) => io.observe(el));
      cleanups.push(() => io.disconnect());
    }

    // header: scrolled once the opening has passed
    const header = document.querySelector<HTMLElement>(".lp-head");
    const sentinel = document.querySelector<HTMLElement>("[data-head-sentinel]");
    if (header && sentinel && "IntersectionObserver" in window) {
      const hio = new IntersectionObserver(([e]) => {
        header.dataset.scrolled = e.isIntersecting ? "false" : "true";
      });
      hio.observe(sentinel);
      cleanups.push(() => hio.disconnect());
    }

    // hero planes and light answer the pointer
    const hero = document.querySelector<HTMLElement>(".lp-hero");
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (hero && fine && !reduce) {
      let frame = 0;
      let x = 0;
      let y = 0;
      const apply = () => {
        frame = 0;
        hero.style.setProperty("--px", x.toFixed(3));
        hero.style.setProperty("--py", y.toFixed(3));
      };
      const move = (ev: PointerEvent) => {
        const r = hero.getBoundingClientRect();
        x = Math.max(-1, Math.min(1, ((ev.clientX - r.left) / r.width) * 2 - 1));
        y = Math.max(-1, Math.min(1, ((ev.clientY - r.top) / r.height) * 2 - 1));
        if (!frame) frame = requestAnimationFrame(apply);
      };
      const leave = () => {
        x = 0;
        y = 0;
        if (!frame) frame = requestAnimationFrame(apply);
      };
      hero.addEventListener("pointermove", move);
      hero.addEventListener("pointerleave", leave);
      cleanups.push(() => {
        hero.removeEventListener("pointermove", move);
        hero.removeEventListener("pointerleave", leave);
        if (frame) cancelAnimationFrame(frame);
      });
    }

    return () => cleanups.forEach((f) => f());
  }, []);

  return null;
}
