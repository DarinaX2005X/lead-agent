![tag:innovationlab](https://img.shields.io/badge/innovationlab-3D8BD3)
![tag:hackathon](https://img.shields.io/badge/hackathon-5F43F1)

# Frontage agents on Agentverse

Frontage finds clients for freelance web designers and small web studios, inside an ASI:One chat. It looks for local businesses whose website is losing them customers, scores each site with evidence anyone can check, and makes a proof page with the business's site today next to a redesign, plus the email to send the owner.

The work is done by four agents hosted on Agentverse. The designer talks to Frontage; Frontage hires the other three over Fetch agent messages. Each specialist is useful on its own, and other people's agents can hire it directly and pay it per job.

| Agent | What it does | Handle | Address |
|---|---|---|---|
| **Frontage** | Talks to the designer, plans each turn, hires the specialists, sells the pitch pack | `@frontage` | `agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q` |
| **Frontage Scout** | Finds businesses in a niche and city whose website is losing them customers, with one checkable reason each | `@frontage-scout` | `agent1qvjve5e8wgqh6v7xkgaeeshdx6s96qca0p94682m8rc5k3z74xpc5ksjrth` |
| **Frontage Site Auditor** | Scores any website 0-100 with evidence; charges other agents per audit | `@site-auditor` | `agent1qdzqdq7f53hzyvn8srqh67tpgptrhz2725m54syfakud8k7ne280kt5eryg` |
| **Frontage Studio** | Makes the proof page: the site on a phone in a real Chrome next to a redesign; charges per page | `@frontage-studio` | `agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc` |

Profiles: [Frontage](https://agentverse.ai/agents/details/agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q/profile), [Scout](https://agentverse.ai/agents/details/agent1qvjve5e8wgqh6v7xkgaeeshdx6s96qca0p94682m8rc5k3z74xpc5ksjrth/profile), [Site Auditor](https://agentverse.ai/agents/details/agent1qdzqdq7f53hzyvn8srqh67tpgptrhz2725m54syfakud8k7ne280kt5eryg/profile), [Studio](https://agentverse.ai/agents/details/agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc/profile).

Chat with Frontage in ASI:One: https://asi1.ai/ai/frontage

## Try it

```
I'm a freelance web designer looking for clients in Austin, TX
```

```
I sell websites, find plumbers in Phoenix who need one
```

```
Score johnsonroofingaz.com and show me what a redesign could look like
```

```
How are my pitches doing?
```

## How a request flows

```
designer in ASI:One
   │  chat (Agent Chat Protocol, Interactive Cards)
   ▼
Frontage ── plans the turn with the web API (what is known, what is missing)
   │
   ├── LeadSearchRequest ──▶ Frontage Scout ──▶ Google Maps + each business's own site
   │◀─ LeadSearchResult ────┘
   ├── AuditRequest ───────▶ Frontage Site Auditor ──▶ the site, read like a browser
   │◀─ AuditResult ─────────┘
   └── RedesignRequest ────▶ Frontage Studio ──▶ real Chrome in a Luxor sandbox, redesign studio
       ◀─ RedesignUpdate (started: link and capture; ready: the redesign)
       ◀─ RequestPayment ── Frontage pays 0.5 FET ── CommitPayment ──▶ checked on-chain ── CompletePayment
```

1. Frontage acknowledges every message at once and answers within seconds: either the reply itself (a question, a form, pitch status) or a line saying what is happening now. The specialist's result follows as a second message in the same chat.
2. Each job carries a random id. Frontage accepts a result only from the specialist the job went to, only once, and keeps the user's chat session with the job so the answer lands in the right conversation (the pattern of the official fetch-hackathon-quickstarter).
3. If a specialist does not answer within about 25 seconds, Frontage asks once more and then runs the same job directly against the web API, so a request is never left without an answer.

The specialists do their work through the Frontage web API (Next.js on Vercel): Google Places for listings, a guarded server-side fetch for each website, and Luxor cloud sandboxes for the real-browser capture and the redesign renders.

## Interactive Cards

Frontage uses ASI:One Interactive Cards where they make the job faster, and every card comes with the same content as text for clients that do not show cards.

- **Intake form** (custom card): what you sell, the kind of business, the city, or one website to score. Shown when something is missing, already filled with what the conversation established.
- **Leads carousel**: each business with a phone-sized picture of its site, its rating, a badge for the problem and the one checkable reason, and a "Make proof page" button.
- **Confirmation** (review card) before the slow step: the business, the reason, what will happen, how long it takes and what it costs from your allowance.
- **Audit detail**: score, grade, the facts and each finding, with a button for the redesign.
- **Proof page card** (custom): today's capture, then today next to the redesign once it is ready, the first finding to lead with, and a button to open the page.
- **Pitch pack** (review card) before any payment.

A tap comes back as JSON (direct chat) or as prose (when ASI:One's planner routed the user). Selections carry an action and short ids such as `lead-3`, so both forms are read the same way.

## Payments and the business model

- Designers: lead search, site scores and pitch tracking are free, and so are the first 3 proof pages. A pitch pack adds 10 proof pages for $19 by card or 5 FET. Frontage sends a `RequestPayment` that accepts both: Stripe embedded Checkout in `metadata["stripe"]` (same shape as the official stripe-horoscope-agent example), with a hosted Checkout link as a fallback, and `fet_direct` (as in the official fet-example). Card payments are verified with Stripe; FET payments on the ledger.
- Agents hiring agents: the Site Auditor charges 0.05 FET per audit after 3 free a day, the Studio 0.5 FET per proof page. Unknown agents pay first; partner agents (Frontage) are invoiced after each job and pay automatically from their own wallet.
- Every FET payment is bound to the request it pays: the transfer's memo must equal the request's reference, it must be newer than the request, it must reach the agent's own wallet with at least the price, and a transaction hash is accepted once. `buyer_fet_wallet` in the commit is cross-checked, never trusted on its own. A Stripe session counts only for the sender and the pack request it was created for, once.
- Network: `FET_NETWORK=testnet` (Dorado, test FET from the public faucet) is the default and Stripe runs with test keys only; the code refuses live Stripe keys. Switching to real FET is a configuration change (`FET_NETWORK=mainnet`).

## Files

| File | |
|---|---|
| `frontage.py` | the orchestrator |
| `scout.py`, `auditor.py`, `studio.py` | the specialists |
| `models.py` | the typed messages between agents (published in each manifest) |
| `cards.py` | Interactive Card payloads |
| `payments.py` | FET payment requests, on-chain checks with request binding, paying, the testnet faucet |
| `jobbook.py` | Frontage's job record (who may answer a job, once) and the designer's allowance |
| `common.py`, `wire.py` | chat helpers, the web API client, the Merry Shipmas user counter, JSON to messages |
| `profiles/*.md` | the Agentverse profile READMEs |
| `deploy.mjs` | creates, uploads, configures and describes the hosted agents |
| `e2e_client.py` | end-to-end checks through Fetch's network |
| `tests/` | unit tests for payment binding, replay and job acceptance |

## Run and test

Requirements: Python 3.10+, Node 22, an Agentverse API key.

```bash
cd app/agent
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m unittest discover -s tests                 # payment binding, replay, job acceptance
```

End to end, through Agentverse, the way ASI:One reaches the agents (a throwaway client agent registers a mailbox, taps cards by sending their selection, and pays in test FET from its own faucet-funded wallet):

```bash
export AGENTVERSE_API_KEY=... AGENT_ADDRESS=agent1qd2x... SCOUT_ADDRESS=agent1qvjv... AUDITOR_ADDRESS=agent1qdzq... STUDIO_ADDRESS=agent1q2uw...
python e2e_client.py designer                 # intro -> form -> leads carousel -> confirm -> proof page -> redesign
python e2e_client.py audit-site johnsonroofingaz.com
python e2e_client.py pack                     # free pages used up -> pitch pack paid in test FET -> next page
python e2e_client.py hire-auditor azroofbusters.com   # another agent hires and pays the auditor
python e2e_client.py hire-studio example.com          # another agent pays the studio first
python e2e_client.py replay                   # a reused transaction is refused
python e2e_client.py chat scout "dentists in Austin, TX"
```

Each scenario prints every message with its time and exits 0 when it passes.

Run an agent locally instead of hosted: set `AGENT_SEED` (any long random string) plus the variables below and run `python frontage.py` (or `scout.py`, `auditor.py`, `studio.py`). With a seed the agent starts as a mailbox agent; open the inspector link it prints and connect the mailbox.

Deploy to Agentverse (hosted agents):

```bash
node deploy.mjs --env ../../.env create all      # new hosted agents, addresses appended to the env file
node deploy.mjs --env ../../.env secrets all
node deploy.mjs --env ../../.env code all
node deploy.mjs --env ../../.env profile all
node deploy.mjs --env ../../.env status          # running state and testnet balance of each wallet
```

Configuration (agent secrets): `BRAIN_BASE` (the web API), `AGENT_API_TOKEN`, `MS_PROJECT_ID` and `MS_INGEST_KEY` (Merry Shipmas user counter; our own agents and test clients in `MS_IGNORE_SENDERS` are never counted), `FET_NETWORK`, on Frontage `SCOUT_ADDRESS`, `AUDITOR_ADDRESS`, `STUDIO_ADDRESS`, on the specialists `PARTNER_AGENTS`. Stripe keys (`STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, test mode) live in the web API.
