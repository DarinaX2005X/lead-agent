// A lead: one business, its one decisive reason, its rating.
// The rank is set large in the display voice; the reason carries the correction ring (it is the fault found).
// A lead that already has its pitch is held in the companion's yellow crop corners.
import { Icon } from "./Icon";
import type { Trade } from "./CouldBe";

// A tiny phone: a dark screen for a front as found, a yellow screen held in corners once its pitch exists.
export function Front({ lit, size = 44 }: { trade?: Trade; lit?: boolean; size?: number }) {
  return (
    <svg className="ft-front" width={size} height={size} viewBox="0 0 44 44" aria-hidden="true">
      <rect x="13" y="5" width="18" height="34" rx="4.5" fill="var(--blue-700)" />
      <rect x="15" y="7.5" width="14" height="29" rx="3" fill={lit ? "var(--yellow)" : "var(--blue-950)"} />
      {lit ? (
        <g fill="var(--yellow)">
          <rect x="6" y="1" width="7" height="2.6" rx="1.3" />
          <rect x="6" y="1" width="2.6" height="7" rx="1.3" />
          <rect x="31" y="1" width="7" height="2.6" rx="1.3" />
          <rect x="35.4" y="1" width="2.6" height="7" rx="1.3" />
          <rect x="6" y="40.4" width="7" height="2.6" rx="1.3" />
          <rect x="6" y="36" width="2.6" height="7" rx="1.3" />
          <rect x="31" y="40.4" width="7" height="2.6" rx="1.3" />
          <rect x="35.4" y="36" width="2.6" height="7" rx="1.3" />
        </g>
      ) : null}
    </svg>
  );
}

export type LeadRowData = {
  n: number;
  name: string;
  trade: Trade;
  reason: string; // Lead.reason.evidence
  rating?: number | null;
  reviewCount?: number | null;
  pitched?: boolean;
};

export function LeadRow({ lead, current, force, href }: { lead: LeadRowData; current?: boolean; force?: "hover"; href?: string }) {
  const Tag = href ? "a" : "div";
  return (
    <li>
      <Tag
        className={"ft-lead" + (force ? " is-hover" : "")}
        aria-current={current ? "true" : undefined}
        data-pitched={lead.pitched ? "" : undefined}
        href={href}
      >
        <span className="ft-lead__n" aria-label={`Number ${lead.n}`}>
          {lead.n}
        </span>
        <div className="ft-lead__main">
          <div className="ft-lead__name">{lead.name}</div>
          <div className="ft-lead__reason">
            <span className="ft-lead__ring" aria-hidden="true" />
            {lead.reason}
          </div>
        </div>
        <div className="ft-lead__rating">
          {lead.rating != null ? (
            <>
              <b>
                <Icon name="star" />
                {lead.rating.toFixed(1)}
              </b>
              {lead.reviewCount != null ? <span>{lead.reviewCount} reviews</span> : null}
            </>
          ) : (
            <span>No rating yet</span>
          )}
        </div>
        <Front lit={lead.pitched || current} />
      </Tag>
    </li>
  );
}
