import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import styles from "./Field.module.css";

type Base = {
  label: string;
  hint?: string;
  error?: string;
};

/* A labelled field. The label sits above, the hint under it, an error replaces
   the hint in the fault colour and is announced. What was typed is kept. */
export function Field({
  label,
  hint,
  error,
  multiline,
  className,
  ...rest
}: Base &
  ({ multiline?: false } & InputHTMLAttributes<HTMLInputElement> | ({ multiline: true } & TextareaHTMLAttributes<HTMLTextAreaElement>))) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  const common = {
    id,
    className: styles.control,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": note ? noteId : undefined,
  };
  return (
    <div className={`${styles.field} ${className ?? ""}`} data-error={error ? true : undefined}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {multiline ? (
        <textarea {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)} {...common} rows={4} />
      ) : (
        <input {...(rest as InputHTMLAttributes<HTMLInputElement>)} {...common} />
      )}
      {note ? (
        <p id={noteId} className={error ? styles.error : styles.hint} role={error ? "alert" : undefined}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
