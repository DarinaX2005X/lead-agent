// A phone standing on the field: the window onto a site.
// Content is laid out at true phone size (390 x 844 CSS px) and scaled, so a capture and a could-be page
// render exactly as on a real phone. `light`: dim (today, as found) or lit (could be). The lit phone is held
// in the companion's four yellow crop corners: the proof of what the front could be.
import type { CSSProperties, ReactNode } from "react";
import { ScaledCanvas } from "./ScaledCanvas";

export function Phone({
  light = "dim",
  scale = 0.74,
  scroll = false,
  label,
  children,
  className,
}: {
  light?: "dim" | "lit";
  scale?: number;
  scroll?: boolean;
  label: string; // accessible name of what the window shows
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure
      className={["ft-phone", className ?? ""].filter(Boolean).join(" ")}
      data-light={light}
      style={{ "--phone-scale": scale, margin: 0 } as CSSProperties}
      aria-label={label}
    >
      {light === "lit" ? (
        <span className="ft-crop" aria-hidden="true">
          <i data-c="tl" />
          <i data-c="tr" />
          <i data-c="bl" />
          <i data-c="br" />
        </span>
      ) : null}
      <div className="ft-phone__body">
        <div className="ft-phone__screen">
          <div className="ft-phone__canvas">{scroll ? <div className="ft-phone__scroll">{children}</div> : children}</div>
        </div>
      </div>
    </figure>
  );
}

// The word over a window: "Today" in the quiet voice, "Could be" in yellow when it is lit.
export function Fascia({ lit, children, as: Tag = "span" }: { lit?: boolean; children: ReactNode; as?: "span" | "h2" | "h3" }) {
  return (
    <Tag className="ft-fascia ft-sign-s" data-lit={lit ? "true" : "false"}>
      {children}
    </Tag>
  );
}

// A tablet or a desktop standing on the field: the same window onto a site at a wider width. Content is
// laid out at the device's true size (768 x 1024 or 1440 x 900 CSS px) and scaled to the width the
// stage gives it, measured on the element, so a page renders exactly as on that screen.
export const DEVICES = {
  phone: { w: 390, h: 844, label: "Phone" },
  tablet: { w: 768, h: 1024, label: "Tablet" },
  desktop: { w: 1440, h: 900, label: "Desktop" },
} as const;
export type Device = keyof typeof DEVICES;

export function Screen({ device, light = "dim", scroll = false, label, children }: { device: Exclude<Device, "phone">; light?: "dim" | "lit"; scroll?: boolean; label: string; children: ReactNode }) {
  const { w, h } = DEVICES[device];
  return (
    <figure className="ft-screen" data-device={device} data-light={light} style={{ margin: 0, "--dev-w": w, "--dev-h": h } as CSSProperties} aria-label={label}>
      {light === "lit" ? (
        <span className="ft-crop" aria-hidden="true">
          <i data-c="tl" />
          <i data-c="tr" />
          <i data-c="bl" />
          <i data-c="br" />
        </span>
      ) : null}
      <div className="ft-phone__body ft-screen__body">
        {device === "desktop" ? (
          <span className="ft-screen__bar" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : null}
        <ScaledCanvas w={w} h={h} scroll={scroll}>
          {children}
        </ScaledCanvas>
      </div>
    </figure>
  );
}
