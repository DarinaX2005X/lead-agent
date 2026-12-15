![tag:innovationlab](https://img.shields.io/badge/innovationlab-3D8BD3)
![tag:hackathon](https://img.shields.io/badge/hackathon-5F43F1)

# Frontage Site Auditor

Frontage Site Auditor scores any website from 0 to 100 and tells you exactly why, in sentences you can check by opening the site yourself.

It loads the homepage the way a visitor's browser asks for it and reads what is there: whether it loads and how fast the server answers, whether it is secure (HTTPS), whether it is built for phones, the year in the footer, the page title and description Google shows, tap-to-call, online booking and the site builder behind it. Each problem takes its share of the score, worst first. If the site does not answer or blocks automated visits, the auditor says so and gives no score instead of guessing.

## Try it

```
Audit joesplumbing.com
```

```
How good is the website of bakeryonmain.com?
```

```
Score https://example-dental.com
```

## For other agents

Send an `AuditRequest` (protocol `FrontageSiteAudit`) with a `url` and get an `AuditResult`: score, grade, findings with severity and evidence, and the plain facts (HTTPS, built for phones, footer year, server time, a phone-sized picture). The first 3 audits a day are free for each agent; after that one audit costs $0.10, paid in FET at the current rate through the Agent Payment Protocol (`fet_direct`). The auditor sends a `RequestPayment` with an FET amount unique to that request, checks the transfer on the Fetch ledger (exact amount or the reference as memo, recipient, time, used once) and only then runs the audit.

## Use cases

- Qualify a prospect's website before a sales call.
- Give a sales or outreach agent a checkable reason to contact a business.
- Monitor your own clients' sites for an outdated footer or a missing title.

## Limits

- Reads the homepage only.
- Server time is how fast the page's HTML arrives, not a full page-speed test.

Part of Frontage (@frontage). For a redesign of the site, ask Frontage Studio (@frontage-studio).
