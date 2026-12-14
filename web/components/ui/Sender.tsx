import { useId } from "react";
import { Button, TextLink } from "./Button";
import styles from "./Sender.module.css";

export type SenderInfo = {
  name: string;
  /* what they do, in their words: "Builds websites for local businesses" */
  offer: string;
  email: string;
  phone?: string;
  site?: string;
};

export type ResponseState = "open" | "sending-yes" | "sending-no" | "yes" | "no" | "failed";

/* The person who measured the site, as a card the owner can keep: who they
   are, the owner's one-tap answer, and how to reach them. The open signal
   is said once, in small print at the foot. */
export function Sender({
  sender,
  business,
  state = "open",
  onAnswer,
  onChange,
}: {
  sender: SenderInfo;
  business: string;
  state?: ResponseState;
  onAnswer?: (answer: "yes" | "no") => void;
  onChange?: () => void;
}) {
  const first = sender.name.split(" ")[0];
  const nameId = useId();
  return (
    <section className={styles.card} aria-labelledby={nameId}>
      <div className={styles.who}>
        <p className={styles.role}>Measured by</p>
        <h2 id={nameId} className={styles.name}>
          {sender.name}
        </h2>
        <p className={styles.offer}>{sender.offer}</p>
      </div>

      <div className={styles.answer} aria-live="polite">
        {state === "yes" ? (
          <p className={styles.done}>
            {first} has your answer and will write to you about a new site for {business}.{" "}
            {onChange ? (
              <button type="button" className={styles.change} onClick={onChange}>
                Change answer
              </button>
            ) : null}
          </p>
        ) : state === "no" ? (
          <p className={styles.done}>
            Thanks for answering. {first} will not follow up about this.{" "}
            {onChange ? (
              <button type="button" className={styles.change} onClick={onChange}>
                Change answer
              </button>
            ) : null}
          </p>
        ) : (
          <>
            <p className={styles.question}>Would you like {business} to have a site like this?</p>
            <div className={styles.choices}>
              <Button
                block
                pending={state === "sending-yes"}
                pendingLabel="Sending"
                disabled={state === "sending-no"}
                onClick={onAnswer ? () => onAnswer("yes") : undefined}
              >
                I want this
              </Button>
              <Button
                block
                variant="secondary"
                pending={state === "sending-no"}
                pendingLabel="Sending"
                disabled={state === "sending-yes"}
                onClick={onAnswer ? () => onAnswer("no") : undefined}
              >
                Not interested
              </Button>
            </div>
            {state === "failed" ? (
              <p className={styles.failed} role="alert">
                Your answer did not reach {first}. Try again, or write to {sender.email}.
              </p>
            ) : null}
          </>
        )}
      </div>

      <dl className={styles.contacts}>
        <div>
          <dt>Email</dt>
          <dd>
            <TextLink href={`mailto:${sender.email}`}>{sender.email}</TextLink>
          </dd>
        </div>
        {sender.phone ? (
          <div>
            <dt>Phone</dt>
            <dd>
              <TextLink href={`tel:${sender.phone.replace(/[^+\d]/g, "")}`}>{sender.phone}</TextLink>
            </dd>
          </div>
        ) : null}
        {sender.site ? (
          <div>
            <dt>Work</dt>
            <dd>
              <TextLink href={`https://${sender.site}`}>{sender.site}</TextLink>
            </dd>
          </div>
        ) : null}
      </dl>

      <p className={styles.fine}>{first} can see when this page is opened and what you answer here.</p>
    </section>
  );
}
