"use client";
// The owner's one tap. "I want this" reaches the freelancer as a warm inbound; "Not interested" closes it politely.
// `endpoint` receives the real request (POST the ProofEvent); on failure the panel keeps the choice and offers a retry.
// `initial` lets the kit and a returning visitor show any state.
import { useState } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";

export type ReplyState = "idle" | "sending-want" | "sending-no" | "want" | "declined" | "failed-want" | "failed-no";

export function Reply({
  sender,
  contact,
  initial = "idle",
  endpoint,
  demo,
  force,
}: {
  // The freelancer's real name, "Dana Reyes" or "Dana". null when the agent does not know it yet:
  // the panel then speaks of "the designer". Never pass a role phrase here.
  sender: string | null;
  contact?: string | null; // how the owner can reach them: an email or phone
  initial?: ReplyState;
  endpoint?: string; // POST { type: "want" | "not_interested" } here; any non-2xx shows the failed state
  demo?: boolean; // kit only: answers succeed locally without a request
  force?: "hover" | "active" | "focus";
}) {
  const [state, setState] = useState<ReplyState>(initial);
  const name = sender?.trim() || null;
  const first = name ? name.split(/\s+/)[0] : null;
  // Wording for both cases, in one place.
  const t = {
    has: first ? `${first} has your answer` : "The designer has your answer",
    thanks: first ? `Thanks for letting ${first} know` : "Thanks for letting the designer know",
    willWrite: first ? `${first} will get in touch about the new site.` : "The designer who made this page will get in touch about the new site.",
    sendingWant: first ? `Sending to ${first}` : "Sending",
    oneMoment: first ? `One moment, this goes straight to ${first}.` : "One moment, this goes straight to the designer.",
    didNotReach: first ? `Your answer did not reach ${first}.` : "Your answer did not reach the designer.",
    sees: name ? `${name} sees when this page is opened and what you answer.` : "The designer who sent this page sees when it is opened and what you answer.",
  };

  async function answer(a: "want" | "not_interested") {
    setState(a === "want" ? "sending-want" : "sending-no");
    try {
      if (demo) {
        await new Promise((r) => setTimeout(r, 900));
      } else {
        if (!endpoint) throw new Error("no endpoint");
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: a }),
        });
        if (!res.ok) throw new Error(String(res.status));
      }
      setState(a === "want" ? "want" : "declined");
    } catch {
      setState(a === "want" ? "failed-want" : "failed-no");
    }
  }

  if (state === "want" || state === "declined") {
    return (
      <section className="ft-reply" data-state={state} aria-live="polite">
        <div className="ft-reply__done">
          <Icon name={state === "want" ? "check" : "door"} />
          <h2 className="ft-title">{state === "want" ? t.has : t.thanks}</h2>
          <p className="ft-body ft-quiet">
            {state === "want"
              ? `${t.willWrite}${contact ? ` You can also write first: ${contact}` : ""}`
              : "Nothing else will be sent about this page."}
          </p>
        </div>
        <Button variant="quiet" size="s" onClick={() => setState("idle")}>
          Change my answer
        </Button>
      </section>
    );
  }

  const sending = state === "sending-want" || state === "sending-no";
  const failed = state === "failed-want" || state === "failed-no";
  return (
    <section className="ft-reply" data-state={state} aria-live="polite">
      <h2 className="ft-title">Would you like a site like this?</h2>
      <div className="ft-reply__actions">
        <Button
          variant="paint"
          wide
          pending={state === "sending-want"}
          disabled={state === "sending-no"}
          force={force}
          onClick={() => answer("want")}
        >
          {state === "sending-want" ? t.sendingWant : state === "failed-want" ? "Try sending again" : "I want this"}
        </Button>
        <Button variant="plain" wide pending={state === "sending-no"} disabled={state === "sending-want"} onClick={() => answer("not_interested")}>
          {state === "sending-no" ? "Sending" : state === "failed-no" ? "Try again" : "Not interested"}
        </Button>
      </div>
      {failed ? (
        <p className="ft-small ft-reply__error" role="alert">
          <Icon name="alert" />
          {t.didNotReach} Check the connection and press it again.
        </p>
      ) : (
        <p className="ft-small ft-quiet ft-reply__note">
          <Icon name="eye" />
          {sending ? t.oneMoment : t.sees}
        </p>
      )}
    </section>
  );
}
