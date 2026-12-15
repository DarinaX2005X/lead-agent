"use client";
// The owner's answer. "I want this" asks how to reach them (an email or phone, required) and an optional
// comment, and reaches the freelancer as a warm inbound; "Not interested" takes an optional reason.
// `endpoint` receives the real request (POST the ProofEvent); the panel says it reached the designer only
// once the server answers that it is stored, and keeps what was typed on any failure.
// `initial` lets the kit and a returning visitor show any state.
import { useId, useState } from "react";
import { validContact } from "@/lib/pitch/reply";
import { Button } from "./Button";
import { Icon } from "./Icon";

export type ReplyState = "idle" | "ask-want" | "ask-no" | "sending-want" | "sending-no" | "want" | "declined" | "failed-want" | "failed-no";

export function Reply({
  sender,
  contact,
  initial = "idle",
  endpoint,
  demo,
  force,
  price,
  timeline,
  shareTitle,
}: {
  // The freelancer's real name, "Dana Reyes" or "Dana". null when the agent does not know it yet:
  // the panel then speaks of "the designer". Never pass a role phrase here.
  sender: string | null;
  contact?: string | null; // how the owner can reach them: an email or phone
  initial?: ReplyState;
  endpoint?: string; // POST { type: "want" | "not_interested" } here; any non-2xx shows the failed state
  demo?: boolean; // kit only: answers succeed locally without a request
  force?: "hover" | "active" | "focus";
  price?: string | null; // the designer's own "From $1,500", when their profile gives it
  timeline?: string | null; // the designer's usual "2 weeks", when their profile gives it
  shareTitle?: string; // what "Send to my partner" shares, with this page's address
}) {
  const [state, setState] = useState<ReplyState>(initial);
  const [later, setLater] = useState<"idle" | "sending" | "set" | "failed">("idle");
  const [laterDate, setLaterDate] = useState<string | null>(null);
  const [shared, setShared] = useState<"idle" | "copied" | "failed">("idle");
  const [contactIn, setContactIn] = useState("");
  const [comment, setComment] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [failText, setFailText] = useState<string | null>(null);
  const ids = useId();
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

  async function remind() {
    setLater("sending");
    try {
      let due = new Date(Date.now() + 30 * 86_400_000).toISOString();
      if (!demo) {
        if (!endpoint) throw new Error("no endpoint");
        const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "remind" }) });
        const j = (await res.json().catch(() => null)) as { stored?: boolean; dueAt?: string } | null;
        if (!res.ok || !j?.stored) throw new Error(String(res.status));
        due = j.dueAt ?? due;
      }
      setLaterDate(new Date(due).toLocaleDateString("en-US", { month: "long", day: "numeric" }));
      setLater("set");
    } catch {
      setLater("failed");
    }
  }

  async function share() {
    // this page's own address, without the designer's preview key
    const url = window.location.origin + window.location.pathname;
    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle ?? document.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared("copied");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setShared("failed");
    }
  }

  async function answer(a: "want" | "not_interested") {
    if (a === "want" && !validContact(contactIn)) {
      setFieldError("Write an email address or a phone number, so the designer can reach you.");
      return;
    }
    setFieldError(null);
    setFailText(null);
    setState(a === "want" ? "sending-want" : "sending-no");
    try {
      if (demo) {
        await new Promise((r) => setTimeout(r, 900));
      } else {
        if (!endpoint) throw new Error("no endpoint");
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: a, contact: a === "want" ? contactIn.trim() : undefined, comment: comment.trim() || undefined }),
        });
        const j = (await res.json().catch(() => null)) as { stored?: boolean; error?: string } | null;
        if (res.status === 422) {
          setFieldError("That does not look like an email address or a phone number.");
          setState("ask-want");
          return;
        }
        if (res.status === 429) setFailText("Too many answers came from this connection today, so this one was not sent. Try again tomorrow.");
        if (!res.ok || !j?.stored) throw new Error(String(res.status));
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
              : `${first ? `${first} has your answer.` : "The designer has your answer."} Nothing else will be sent about this page.`}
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
  const wantForm = state === "ask-want" || state === "sending-want" || state === "failed-want";
  const noForm = state === "ask-no" || state === "sending-no" || state === "failed-no";
  if (wantForm || noForm) {
    return (
      <section className="ft-reply" data-state={state} aria-live="polite">
        <h2 className="ft-title">{wantForm ? (first ? `How should ${first} reach you?` : "How should the designer reach you?") : "Not interested"}</h2>
        <form
          className="ft-reply__form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (sending) return;
            void answer(wantForm ? "want" : "not_interested");
          }}
        >
          {wantForm ? (
            <div className="ft-field" data-invalid={fieldError ? "true" : undefined}>
              <label htmlFor={`${ids}-c`}>Email or phone</label>
              <input id={`${ids}-c`} name="contact" type="text" inputMode="email" autoComplete="email" required maxLength={120} value={contactIn} onChange={(e) => setContactIn(e.target.value)} aria-invalid={fieldError ? true : undefined} aria-describedby={fieldError ? `${ids}-e` : undefined} disabled={sending} />
              {fieldError ? (
                <p id={`${ids}-e`} className="ft-small ft-reply__error" role="alert">
                  <Icon name="alert" />
                  {fieldError}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="ft-field">
            <label htmlFor={`${ids}-m`}>{wantForm ? "Anything to add (optional)" : "Why not (optional)"}</label>
            <textarea id={`${ids}-m`} name="comment" rows={3} maxLength={600} value={comment} onChange={(e) => setComment(e.target.value)} disabled={sending} />
          </div>
          <div className="ft-reply__actions">
            <Button variant={wantForm ? "paint" : "plain"} wide pending={sending} type="submit">
              {sending ? t.sendingWant : failed ? "Try sending again" : first ? `Send to ${first}` : "Send to the designer"}
            </Button>
            <Button variant="quiet" size="s" disabled={sending} onClick={() => setState("idle")}>
              Back
            </Button>
          </div>
        </form>
        {failed ? (
          <p className="ft-small ft-reply__error" role="alert">
            <Icon name="alert" />
            {failText ?? `${t.didNotReach} Your text is still here; check the connection and send it again.`}
          </p>
        ) : (
          <p className="ft-small ft-quiet ft-reply__note">
            <Icon name="eye" />
            {sending ? t.oneMoment : wantForm ? "Only the designer sees this. It is not shown on this page." : t.sees}
          </p>
        )}
      </section>
    );
  }
  const who = first ?? "the designer";
  const Who = first ?? "The designer";
  return (
    <section className="ft-reply" data-state={state} aria-live="polite">
      <h2 className="ft-title">Would you like a site like this?</h2>
      <p className="ft-body ft-quiet ft-reply__next">
        {`If you tap “I want this”, you leave an email or a phone number and ${who} gets it straight away, then writes to you to agree on what the site needs and the price. Nothing is charged here, and nothing changes on your current site until you say yes.`}
      </p>
      <div className="ft-reply__actions">
        <Button
          variant="paint"
          wide
          force={force}
          onClick={() => setState("ask-want")}
        >
          I want this
        </Button>
        <p className="ft-small ft-reply__price">
          {price && timeline
            ? `${price}, usually ready in ${timeline.replace(/^usually\s+(ready\s+in\s+)?/i, "")}.`
            : price
              ? `${price}.`
              : timeline
                ? `Usually ready in ${timeline.replace(/^usually\s+(ready\s+in\s+)?/i, "")}.`
                : `${Who === "The designer" ? "Your designer" : Who} will send the price and timeline, with no obligation.`}
        </p>
        <Button variant="plain" wide onClick={() => setState("ask-no")}>
          Not interested
        </Button>
      </div>
      <div className="ft-reply__later">
        <p className="ft-small ft-quiet">Not ready yet?</p>
        <div className="ft-reply__later-actions">
          {later === "set" ? (
            <p className="ft-small ft-reply__later-done" role="status">
              <Icon name="check" />
              {`${Who} will be reminded on ${laterDate} to check in with you.`}
            </p>
          ) : (
            <Button variant="quiet" size="s" pending={later === "sending"} onClick={() => void remind()}>
              {later === "failed" ? "Try the reminder again" : "Remind me in a month"}
            </Button>
          )}
          <Button variant="quiet" size="s" onClick={() => void share()}>
            {shared === "copied" ? "Link copied" : "Send to my partner"}
          </Button>
        </div>
        {later === "failed" || shared === "failed" ? (
          <p className="ft-small ft-reply__error" role="alert">
            <Icon name="alert" />
            {later === "failed" ? "The reminder was not saved. Check the connection and try again." : "The link could not be copied. You can copy it from the address bar."}
          </p>
        ) : null}
      </div>
      <p className="ft-small ft-quiet ft-reply__note">
        <Icon name="eye" />
        {t.sees}
      </p>
    </section>
  );
}
