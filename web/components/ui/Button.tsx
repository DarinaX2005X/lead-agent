import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./Button.module.css";

type Common = {
  variant?: "primary" | "secondary";
  size?: "md" | "sm";
  /* spans its container: use in any container narrower than about 400 px */
  block?: boolean;
  children: ReactNode;
};

function classes({ variant = "primary", size = "md", block }: Omit<Common, "children">, extra?: string) {
  return [styles.button, styles[variant], size === "sm" ? styles.sm : "", block ? styles.block : "", extra ?? ""]
    .filter(Boolean)
    .join(" ");
}

/* A button acts. While pending it keeps its width, names the running stage
   and refuses a second press. */
export function Button({
  variant,
  size,
  block,
  pending,
  pendingLabel,
  className,
  children,
  disabled,
  ...rest
}: Common & {
  pending?: boolean;
  pendingLabel?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={classes({ variant, size, block }, className)}
      disabled={disabled}
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      onClick={pending ? undefined : rest.onClick}
    >
      <span className={styles.label}>{pending && pendingLabel ? pendingLabel : children}</span>
    </button>
  );
}

/* A link styled as a button: it goes somewhere (ASI:One, a mail draft). */
export function ButtonLink({
  variant,
  size,
  block,
  className,
  children,
  ...rest
}: Common & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a {...rest} className={classes({ variant, size, block }, className)}>
      <span className={styles.label}>{children}</span>
    </a>
  );
}

/* Inline text link. */
export function TextLink({ className, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} className={`${styles.link} ${className ?? ""}`} />;
}
