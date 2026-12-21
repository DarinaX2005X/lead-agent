"use client";

import { useId, useState, type FormEvent } from "react";
import { Button, ButtonLink, TextLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { CopyRequest } from "./CopyRequest";
import { AGENT_URL, AUDITOR_URL, VOTE_URL } from "./config";
import { publicHomepage } from "@/lib/site/homepage";
import type { ScoreView } from "@/lib/agent/public-score";

type Scoring = { state: "idle" } | { state: "loading"; host: string } | { state: "done"; result: ScoreView } | { state: "error"; message: string };

const ERRORS: Record<string, string> = {
  invalid_url: "Enter a public website address like example.com.",
  not_public: "That address isn't a public website, so it can't be opened from here.",
  ip_limit: "You've scored 5 sites here today, which is the limit for this page.",
  day_limit: "This page has scored as many sites as it can for today.",
};

async function fetchScore(url: string): Promise<{ result: ScoreView } | { message: string }> {
  try {
    const res = await fetch("/api/score", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) });
    const data = await res.json().catch(() => null);
    if (res.ok && data && typeof data.score === "number") return { result: data as ScoreView };
    const known = data && typeof data.error === "string" ? ERRORS[data.error] : undefined;
    if (known && (data.error === "ip_limit" || data.error === "day_limit")) return { message: known + " Site Auditor in ASI:One can keep scoring." };
    return { message: known ?? "The score didn't come back this time. Try again in a minute." };
  } catch {
    return { message: "The score didn't come back. Check your connection and try again." };
  }
}

function Score({ result }: { result: ScoreView }) {
  return (
    <article className="lp-score ft-sheet" aria-label={`${result.host} scored ${result.score} out of 100`}>
      <header className="lp-score__head">
        <p className="ft-label ft-quiet lp-score__host">{result.host}</p>
        <p className="lp-score__figure">
          <span className="ft-figure">{result.score}</span>
          <span className="ft-body ft-quiet">out of 100</span>
          <span className="lp-score__grade ft-label">Grade {result.grade}</span>
        </p>
      </header>
      {result.reasons.length ? (
        <>
          <p className="ft-label">What a visitor&apos;s browser shows, worst first</p>
          <ol className="lp-score__reasons">
            {result.reasons.map((r, i) => (
              <li key={r}>
                <span className="ft-tag" aria-hidden="true">
                  {i + 1}
                </span>
                <p className="ft-body">{r}</p>
              </li>
            ))}
          </ol>
        </>
      ) : result.note ? (
        <p className="ft-body">{result.note}</p>
      ) : null}
      {result.strengths?.length ? (
        <div className="lp-score__good">
          <p className="ft-label">What it already does well</p>
          <ul className="lp-score__strengths">
            {result.strengths.map((s) => (
              <li key={s}>
                <Icon name="check" aria-hidden="true" />
                <p className="ft-body">{s}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result.facts ? <p className="ft-small ft-quiet">{result.facts}</p> : null}
    </article>
  );
}


// The opening's action: the first message to paste in ASI:One, the way in and the vote.
export function FirstRequest({ slug }: { slug?: string }) {
  return (
    <div className="lp-hero__act">
      <CopyRequest />
      <div className="lp-hero__go">
        <ButtonLink href={AGENT_URL} target="_blank" rel="noopener noreferrer" className="lp-go">
          Open Frontage in ASI:One
        </ButtonLink>
        <ButtonLink href={VOTE_URL} target="_blank" rel="noopener" variant="plain" className="lp-vote-btn">
          Vote for Frontage
        </ButtonLink>
        {slug ? (
          <ButtonLink href={`/p/${slug}`} variant="quiet" className="lp-hero__see">
            See a real proof page
          </ButtonLink>
        ) : null}
      </div>
      <p className="ft-small ft-quiet">
        Copy the message and paste it in chat after a free ASI:One sign-in.
        <br />
        Lead searches, site scores and your first 3 proof pages are free. Then 10 more pages cost $19 in FET.
      </p>
    </div>
  );
}

// "Score a site": the Site Auditor's check right on the page, at the top of the paper sheet under the opening.
// The words stand on the left; the field, and then the score, on the right.
export function ScoreSite({ host }: { host?: string }) {
  const [site, setSite] = useState(host ?? "");
  const [blurred, setBlurred] = useState(false);
  const [scoring, setScoring] = useState<Scoring>({ state: "idle" });
  const hint = useId();
  const origin = publicHomepage(site);
  const invalid = blurred && !origin;
  const loading = scoring.state === "loading";
  const scored = scoring.state === "done";

  async function score(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    if (!origin) {
      setBlurred(true);
      return;
    }
    setScoring({ state: "loading", host: new URL(origin).hostname });
    const out = await fetchScore(origin);
    setScoring("result" in out ? { state: "done", result: out.result } : { state: "error", message: out.message });
  }

  return (
    <div className="lp-scorer" id="score">
      <div className="lp-scorer__words">
        <h2 className="ft-sign-m" id="lp-score-title">
          Score any business site before you pitch it
        </h2>
        <p className="ft-body-l ft-quiet">
          Frontage opens the homepage the way a visitor&apos;s browser does and gives it a score out of 100, with the faults worst first and what it already does
          well.
        </p>
        <p className="ft-small ft-quiet">
          Scoring here is free for 5 sites a day. To score more, send the address to{" "}
          <TextLink href={AUDITOR_URL} target="_blank" rel="noopener noreferrer">
            Site Auditor in ASI:One
          </TextLink>
          .
        </p>
      </div>
      <form className="lp-site" onSubmit={score} noValidate aria-labelledby="lp-score-title">
        <label className="ft-label" htmlFor={`${hint}-site`}>
          Website to score
        </label>
        <div className="lp-site__row">
          <input
            id={`${hint}-site`}
            className="ft-body"
            inputMode="url"
            enterKeyHint="go"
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
          <Button type="submit" variant={scored ? "plain" : "paint"} pending={loading} className="lp-site__go">
            Score it
          </Button>
        </div>
        <div className="lp-site__out" role="status" aria-live="polite">
          {invalid ? (
            <p className="ft-small lp-site__error" id={hint}>
              Enter a public website address like example.com.
            </p>
          ) : scoring.state === "loading" ? (
            <p className="ft-small lp-site__wait" id={hint}>
              <span className="lp-site__dot" aria-hidden="true" />
              Opening {scoring.host} the way a visitor&apos;s browser does and reading its homepage. This takes up to 15 seconds.
            </p>
          ) : scoring.state === "error" ? (
            <p className="ft-small lp-site__error" id={hint}>
              {scoring.message}
            </p>
          ) : null}
          {scoring.state === "done" ? <Score result={scoring.result} /> : null}
        </div>
        {scored ? (
          <div className="lp-site__next">
            <p className="ft-body">Frontage in ASI:One finds local businesses with sites like this one and makes each owner a proof page.</p>
            <ButtonLink href={AGENT_URL} target="_blank" rel="noopener noreferrer" className="lp-go">
              Find businesses like this in ASI:One
            </ButtonLink>
          </div>
        ) : null}
      </form>
    </div>
  );
}
