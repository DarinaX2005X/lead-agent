"use client";
// The first message to send, drawn as an outgoing chat bubble with a Copy button beside it.
// Copy keeps its verb through the answer: "Copy" becomes "Copied". Where the clipboard is not
// available the text is selected instead, so it can still be copied by hand.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { EXAMPLE_REQUEST } from "./config";

export function CopyRequest({ text = EXAMPLE_REQUEST, wide }: { text?: string; wide?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");
  const quote = useRef<HTMLQuoteElement>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  function selectText() {
    const el = quote.current;
    if (!el) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      selectText();
      setState("selected");
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2400);
  }

  return (
    <div className="lp-ask" data-wide={wide ? "" : undefined}>
      <q ref={quote} className={`lp-ask__bubble ${wide ? "" : "ft-body"}`}>
        {text}
      </q>
      <button type="button" className="ft-btn lp-ask__copy" data-variant="plain" data-size="s" data-state={state} onClick={copy}>
        {state === "copied" ? <Icon name="check" /> : null}
        {state === "copied" ? "Copied" : state === "selected" ? "Selected" : "Copy"}
      </button>
      <span className="lp-sr" aria-live="polite">
        {state === "copied" ? "The request is copied." : state === "selected" ? "The request is selected. Copy it with your keyboard." : ""}
      </span>
    </div>
  );
}
