import { ReasonSign, type Reason } from "./ReasonSign";
import styles from "./LeadRow.module.css";

export type Lead = {
  name: string;
  /* the site as typed in the listing, or null when there is none */
  site: string | null;
  reason: Reason;
  /* the one decisive reason as a measured fact */
  fact: string;
  /* the first line the freelancer can send */
  opener: string;
};

/* A found lead: only what is its own. The niche and city are said once in the
   group's heading, never on the row. The reason's sign carries the red tick. */
export function LeadRow({ lead, selected }: { lead: Lead; selected?: boolean }) {
  return (
    <article className={styles.row} data-selected={selected || undefined}>
      <ReasonSign reason={lead.reason} size={28} className={styles.sign} />
      <div className={styles.body}>
        <header className={styles.head}>
          <h3 className={styles.name}>{lead.name}</h3>
          <p className={styles.site}>{lead.site ?? "No website"}</p>
        </header>
        <p className={styles.fact}>{lead.fact}</p>
        <blockquote className={styles.opener}>{lead.opener}</blockquote>
      </div>
    </article>
  );
}
