"use client";
// Two-way switch between today's site and the could-be page, for screens too narrow to show both.
// The lit plate slides like a shutter under labels that do not move.
import { useId } from "react";

export function Switch({
  options,
  value,
  onChange,
  label,
  force,
}: {
  options: [string, string];
  value: 0 | 1;
  onChange: (v: 0 | 1) => void;
  label: string;
  force?: { index: 0 | 1; state: "hover" | "focus" };
}) {
  const id = useId();
  return (
    <div className="ft-switch" role="tablist" aria-label={label} data-value={value}>
      <span className="ft-switch__plate" aria-hidden="true" />
      {options.map((o, i) => (
        <button
          key={o}
          id={`${id}-${i}`}
          role="tab"
          type="button"
          aria-selected={value === i}
          tabIndex={value === i ? 0 : -1}
          className={force && force.index === i ? `is-${force.state}` : undefined}
          onClick={() => onChange(i as 0 | 1)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              const next = (value === 0 ? 1 : 0) as 0 | 1;
              onChange(next);
              (e.currentTarget.parentElement?.querySelectorAll("button")[next] as HTMLButtonElement | undefined)?.focus();
            }
          }}
        >
          {o}
        </button>
      ))}
    </div>
  );
}
