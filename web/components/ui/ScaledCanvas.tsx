"use client";
// A canvas at a device's true size, scaled to the width its box is given (measured, so it follows the
// stage when the window resizes). The screen keeps the device's proportions.
import { useEffect, useRef, useState, type ReactNode } from "react";

export function ScaledCanvas({ w, h, scroll, children }: { w: number; h: number; scroll?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / w);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return (
    <div ref={box} className="ft-phone__screen ft-screen__screen" style={{ width: "100%", height: "auto", aspectRatio: `${w} / ${h}` }}>
      <div className="ft-phone__canvas" style={{ width: w, height: h, transform: `scale(${scale})` }}>
        {scroll ? <div className="ft-phone__scroll">{children}</div> : children}
      </div>
    </div>
  );
}
