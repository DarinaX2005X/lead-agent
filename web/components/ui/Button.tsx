// Button and text link. Variants: paint (the one main action of an area), plain (secondary), quiet (text action).
// `force` exists for the kit only: it shows a state without the pointer.
import type { ButtonHTMLAttributes, AnchorHTMLAttributes, ReactNode } from "react";

type Variant = "paint" | "plain" | "quiet";
type Force = "hover" | "active" | "focus";

type Common = {
  variant?: Variant;
  size?: "m" | "s";
  wide?: boolean;
  pending?: boolean;
  force?: Force;
  children: ReactNode;
};

function cls(force?: Force, extra?: string) {
  return ["ft-btn", force ? `is-${force}` : "", extra ?? ""].filter(Boolean).join(" ");
}

export function Button({
  variant = "paint",
  size = "m",
  wide,
  pending,
  force,
  className,
  children,
  disabled,
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={cls(force, className)}
      data-variant={variant}
      data-size={size}
      data-wide={wide ? "" : undefined}
      aria-busy={pending ? true : undefined}
      aria-disabled={pending || undefined}
      disabled={disabled}
      onClick={pending ? undefined : rest.onClick}
    >
      {children}
    </button>
  );
}

export function ButtonLink({
  variant = "paint",
  size = "m",
  wide,
  force,
  className,
  children,
  ...rest
}: Omit<Common, "pending"> & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a {...rest} className={cls(force, className)} data-variant={variant} data-size={size} data-wide={wide ? "" : undefined}>
      {children}
    </a>
  );
}

export function TextLink({ force, className, ...rest }: { force?: "hover" | "focus" } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} className={["ft-link", force ? `is-${force}` : "", className ?? ""].filter(Boolean).join(" ")} />;
}
