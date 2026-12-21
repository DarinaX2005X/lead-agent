"use client";

import { useId, useState } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { CopyRequest } from "./CopyRequest";
import { AGENT_URL, AUDITOR_URL, VOTE_URL } from "./config";
import { auditRequest } from "./audit-request";

export function FirstRequest({ host, slug }: { host?: string; slug?: string }) {
  const [mode, setMode] = useState<0 | 1>(0);
  const [site, setSite] = useState(host ?? "");
  const [blurred, setBlurred] = useState(false);
  const hint = useId();
  const audit = mode === 1;
  const request = auditRequest(site);
  const invalid = blurred && !request;

  return (
    <div className="lp-hero__act">
      <Switch label="Choose a first message" options={["Find leads", "Score a site"]} value={mode} onChange={setMode} />
      {audit ? (
        <div className="lp-site">
          <label className="ft-label">
            Website to score
            <input
              className="ft-body"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={site}
              placeholder="example.com"
              aria-describedby={hint}
              aria-invalid={invalid}
              onFocus={(event) => event.currentTarget.select()}
              onBlur={() => setBlurred(true)}
              onChange={(event) => {
                setBlurred(false);
                setSite(event.target.value);
              }}
            />
          </label>
          <p className="ft-small ft-quiet" id={hint} role="status">
            {invalid ? "Enter a public website address like example.com." : "Get a homepage score out of 100 with the reasons. No lead search needed."}
          </p>
          {request ? <CopyRequest key={request} text={request} /> : null}
        </div>
      ) : (
        <CopyRequest />
      )}
      <div className="lp-hero__go">
        <ButtonLink href={audit ? AUDITOR_URL : AGENT_URL} target="_blank" rel="noopener noreferrer" className="lp-go">
          {audit ? "Open Site Auditor in ASI:One" : "Open Frontage in ASI:One"}
        </ButtonLink>
        <ButtonLink href={VOTE_URL} target="_blank" rel="noopener" className="lp-vote-btn">
          Vote for Frontage
        </ButtonLink>
        {slug ? (
          <ButtonLink href={`/p/${slug}`} variant="quiet" className="lp-hero__see">
            See a real proof page
          </ButtonLink>
        ) : null}
      </div>
      <p className="ft-small ft-quiet">
        {audit && !request ? "You can also paste a website directly in chat." : "Copy the message and paste it in chat after a free ASI:One sign-in."}
        <br />
        Lead searches, site scores and your first 3 proof pages are free. Then 10 more pages cost $19 in FET.
      </p>
    </div>
  );
}
