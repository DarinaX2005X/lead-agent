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
| **Frontage Studio** | Makes the proof page: the site on a phone in a real Chrome next to a redesign; charges other agents per page | `@frontage-studio` | `agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc` |

Profiles: [Frontage](https://agentverse.ai/agents/details/agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q/profile), [Scout](https://agentverse.ai/agents/details/agent1qvjve5e8wgqh6v7xkgaeeshdx6s96qca0p94682m8rc5k3z74xpc5ksjrth/profile), [Site Auditor](https://agentverse.ai/agents/details/agent1qdzqdq7f53hzyvn8srqh67tpgptrhz2725m54syfakud8k7ne280kt5eryg/profile), [Studio](https://agentverse.ai/agents/details/agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc/profile).

Chat with Frontage in ASI:One: https://asi1.ai/ai/frontage

## Try it

```
I'm a freelance web designer and I need more clients. Where do I start?
```

Frontage answers with a short form. Fill it any way you like, for example "Websites and redesigns", "any, prefer tech and AI startups", "Astana, Almaty": it plans the Google Maps searches from that and keeps widening them until it has a proper list.

```
Find dentists in Tucson whose websites need work
```

```
I sell websites, find roofers in Mesa, AZ who need one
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
```

1. Frontage acknowledges every message at once and answers within seconds: either the reply itself (a question, a form, pitch status) or a message saying which agent now has the work and what it is doing, with a link to that agent ("Handing this to Frontage Scout (@frontage-scout). It is searching Astana and Almaty for tech companies…"). The specialist's result follows as a new message in the same chat, with the agent's name on the card. Every message is a complete message of its own and closes its turn, as in the official ASI:One examples, so nothing is overwritten.
2. A request with several cities or kinds of business, or "any, prefer X", is turned into a plan of searches by the ASI:One model (`lib/leads/plan.ts`): the preferred kinds first, then a broader set, two or three search phrasings per kind, every city. The scout runs them query by query and stops only when it has a proper list or the plan is used up, then says how many businesses it checked.
3. A lead must be a real opportunity. When a listed website fails, the scout asks again, looks for the business's current site under its name on other domains (a Google listing often keeps an old address after a company moves to a new one), and opens server errors in a real browser; 502, 503 and 52x are what proxies answer to bots, so unless that check confirms a failure the site counts as "could not check", never as a lead. A listing without a website that belongs to a large company with a site elsewhere is left out, and a good, modern site is never pitched for a small missing detail.
4. The agents work at the same time. As soon as the scout's list is shown, Frontage hires the auditor for the sites on it in parallel, and when the scores are in, the same list comes back with each site's score next to its lead. There is one list, ranked by the reason a business is a lead; the score is a second opinion, not a second ranking. A proof page started from the list runs in the studio alongside.
5. Every lead has a real name and one story. A listing that names nobody ("Plumber in Phoenix", "Plumbers Near Me, Water Heater…") is shown only if the business's own site names it, and a name stuffed with search words gives way to the brand it starts with. The one reason a business is on the list is the finding its proof page leads with and the first line of every message, ranked by what its customers lose (a broken link, no site, a number that can't be tapped, no booking) before anything that only dates a site (a footer year, old code, page weight). The first line leads with the gift, a free redesign, and greets the owner by first name when their own site gives it.
6. Right before a proof page is made, Frontage hires the auditor once more to check that one reason on the live site. If it still holds, the page goes ahead; if something else now leads, the list, the page and the message switch to it; if the site was fixed, no page is made and nothing is charged.
7. Google Maps stays inside its free monthly allowance (`web/lib/places-budget.ts`): each Places SKU gets 90% of its free calls, spread over the days left in the month and shared by everyone, the owner included. Listings and details are cached by query and by place, so a repeated search costs nothing; when the day's full listings are spent, a search reads the basic listing and finds each business's site by its name, and Frontage says so before it starts. Searches with a proper list are kept (`web/lib/leads/memory.ts`), the suggested prompts are prepared ahead, and on a day with no lookups left the designer gets the closest earlier search, said plainly, instead of a "daily limit". Scoring a site and making its proof page never need a lookup. Our own tests use a small pool of their own.
8. The redesign takes a few minutes, so the studio reports its real steps as they finish (the site read, the direction chosen, a draft rendered in Chrome, a draft improved after review), then sends the before-and-after card when it is published, with the send kit: a message for every way the business can be reached (an email with a CAN-SPAM style footer, a contact form note, an Instagram or Facebook DM), a 30-second call script, and for a business with no website a printable flyer with a QR code to the proof page. The designer sends them; Frontage never contacts a business.
9. Each job carries a random id. Frontage accepts a result only from the specialist the job went to, only once, and keeps the user's chat session with the job so the answer lands in the right conversation (the pattern of the official fetch-hackathon-quickstarter).
10. If a specialist does not answer in time (20 seconds, a minute for a planned search), Frontage asks once more and then runs the same job directly against the web API, so a request is never left without an answer.
11. After the first message, Frontage works on its own: it tells the designer when an owner opens a page, when they come back to it the same day (a good moment to call, with the call script), when they answer or ask to be reminded in a month, and on day 3 and day 7 without an answer it drafts a follow-up with a new angle, never a plain bump.
12. ASI:One shows one agent message per turn of the conversation and replaces it with each later message the agents send before the person writes again. So every later message of a turn starts with the earlier steps as a short log, one line each with their links, and keeps the latest card; the message grows instead of losing what came before.

The specialists do their work through the Frontage web API (Next.js on Vercel): Google Places for listings, a guarded server-side fetch for each website, and Luxor cloud sandboxes for the real-browser capture and the redesign renders.

## Interactive Cards

Frontage uses ASI:One Interactive Cards where they make the job faster, and every card comes with the same content as text for clients that do not show cards.

- **Intake form** (custom card): what you sell, the kind of business, the city, or one website to score. Shown when something is missing, already filled with what the conversation established.
- **Leads carousel**: each business with a phone-sized picture of its site, its rating, a badge for the problem and the one checkable reason, and a "Make proof page" button.
- **Confirmation** (review card) before the slow step: the business, the reason, what will happen, how long it takes and what it costs from your allowance.
- **Audit detail**: score, grade, the facts and each finding, with a button for the redesign.
- **Site scores**: filled into the leads carousel and the list next to each lead as the auditor finishes.
- **Your details on the proof page** (custom form): asked once, while the first redesign is built: name, portfolio, starting price, usual timeline, a payment link for deposits and an optional logo. Changed any time in a sentence ("set my price to $900"); every address must be https.
- **Your pitches** (custom): every proof page by stage (not sent yet, sent, opened, replied, wants it, won) with "Send kit", "I sent it" and "Mark won" buttons, and a CSV download of leads, contacts, links and status.
- **Proof page card** (custom): today's capture, then today next to the redesign once it is ready, the first finding to lead with, and a button to open the page. While the studio works, its finished steps arrive as short messages, and the first rendered draft as a card when the studio exposes it.
- **Owner answered** (custom): pushed the moment a business owner taps "I want this" on a proof page, with the contact and comment they left and the next step. A first open and a "Not interested" arrive as short messages. Frontage polls the proof pages' events every 30 seconds and sends each one once, without waiting for the designer to write.
- **Editor and hand-over**: when the redesign is ready, the designer also gets a private "Edit before you send" link to adjust it in a visual editor (the public proof page is the one they send); when the owner says "I want this", the notification adds the edit link and "Download site" with the finished site as files. These links go only to the designer who made the pitch.
- **Pitch pack** (review card) before any payment.

A tap comes back as JSON (direct chat) or as prose (when ASI:One's planner routed the user). Selections carry an action and short ids such as `lead-3`, so both forms are read the same way.

## Payments and the business model

Two kinds of customers pay, both through the Agent Payment Protocol inside the conversation, in FET on the Fetch.ai network.

- **Designers pay Frontage for a pitch pack.** The price is said in the first reply. Lead search, site scores and pitch tracking are free, and so are the first 3 proof pages; pages bought never expire, and the pack is offered right after a proof page when the free ones are nearly gone. The payment message says how to get native FET: withdraw it on the Fetch.ai network to a `fetch1…` address (Kraken offers that), since FET sent as an Ethereum token never arrives there. A pitch pack adds 10 proof pages for $19 (about two dollars a pitch, against $1,500 or more for one website project won from it). Frontage shows the pack on a review card with the dollar price and the FET amount at the current rate, then sends a `RequestPayment` with `fet_direct` (as in the official fet-example). If Stripe test keys are configured, the same request also offers a card payment through Stripe embedded Checkout in `metadata["stripe"]` (the shape of the official stripe-horoscope-agent example), with a hosted Checkout link for clients that do not show the card.
- **Other agents pay the specialists per job.** Any agent on Agentverse can hire Frontage Site Auditor ($0.10 per audit after 3 free a day) and Frontage Studio ($2 per proof page) with the typed messages in `models.py`. The specialist answers with a `RequestPayment` in FET; the job runs once the transfer checks out on-chain. `python e2e_client.py hire-auditor …` and `hire-studio …` run exactly this as an outside agent with its own wallet.

Prices are set in US dollars (`PACK_PRICE_USD`, `AUDIT_PRICE_USD`, `STUDIO_PRICE_USD`) and converted to FET when the payment is requested, with the FET/USD rate from CoinGecko (Binance and Kraken as fallbacks), cached for 10 minutes. If no rate is available, nothing is quoted or charged. The quoted FET amount is stored with the request and is what the payment is checked against.

Where the money goes: with `FET_NETWORK=mainnet` and `FET_RECEIVE_ADDRESS` set to a public `fetch1…` address, payments are made on Fetch.ai mainnet straight to that wallet; the agents hold no key to it and only read the ledger. Without both, payments run on the Dorado testnet with fixed test prices (`PACK_PRICE_TESTFET`, `AUDIT_PRICE_TESTFET`, `STUDIO_PRICE_TESTFET`) paid to the agent's own wallet, which is how the end-to-end tests run.

How a payment is bound to its request: the official FET example and the ASI:One wallet carry the request's reference in the protocol messages, not in the on-chain memo, and the buyer's wallet is only self-declared at commit time, so the amount itself is the binding. Every quote gets its reference (an agent prefix and a random id) and an amount (the price rounded up to a tenth of a FET plus a random tag of up to 0.0999999 FET) from one registry shared by all four agents (`/api/agent/payment`, database tables with a unique index on network and amount). An amount stays reserved while its quote can be paid and for 24 hours after it expires, so a late payment never matches someone else's new quote.

A transfer is credited only when it is an exact match: a successful transaction to the receiving address, in the network's denomination (afet on mainnet, atestfet on the testnet), in a block after the quote was issued and before it expired, paying exactly the quoted amount, and, if it has a memo, with the quote's reference as memo. Its hash is then claimed once across all agents before the work is released. Any other real transfer to the receiving address (a wallet that rounded the amount, a payment after the quote expired, an amount that belongs to another quote) is written down for a manual check, claimed by nobody and credited to nobody, so it never blocks the exact claim of the payment's real owner; the buyer is told plainly that the payment arrived and is being checked. A reference issued by another agent never pays for this agent's work. A Stripe session counts only for the sender and the pack request it was created for, once.

Limits that keep amounts free for real buyers: one open quote per requester and agent (asking again returns it), 12 new quotes per requester and agent a day, 600 new quotes per agent and network in an hour from everyone together, and at most 20,000 payable quotes per network and price (past half of that, new quotes are valid for 10 minutes).

Internally, Frontage settles each proof page with the studio in test FET on the testnet (the studio invoices it after the job, the same request-commit-verify path), so no real money moves between our own agents.

## Files

| File | |
|---|---|
| `frontage.py` | the orchestrator |
| `scout.py`, `auditor.py`, `studio.py` | the specialists |
| `models.py` | the typed messages between agents (published in each manifest) |
| `cards.py` | Interactive Card payloads |
| `payments.py` | prices and FET quotes, payment requests, on-chain checks bound to the request, test-FET settlement, the testnet faucet |
| `jobbook.py` | Frontage's job record (who may answer a job, once) and the designer's allowance |
| `common.py`, `wire.py` | chat helpers, the web API client, the Merry Shipmas user counter, JSON to messages |
| `profiles/*.md` | the Agentverse profile READMEs |
| `deploy.mjs` | creates, uploads, configures and describes the hosted agents |
| `e2e_client.py` | end-to-end checks through Fetch's network |
| `tests/` | payment checks on recorded mainnet and testnet transactions, the pack payment conversation against a mocked chain, job acceptance, cards |

## Run and test

Local unit tests use Python 3.10+ and the packages in `requirements.txt`. Hosted deployment and live mailbox checks require an Agentverse API key. For Node 22 setup, see the [deployment guide](../docs/setup.md).

```bash
cd agent
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m unittest discover -s tests                 # payments on recorded transactions, the payment conversation, jobs, cards
```

End to end, through Agentverse, the way ASI:One reaches the agents (a throwaway client agent registers a mailbox, taps cards by sending their selection, and pays in test FET from its own faucet-funded wallet):

```bash
export AGENTVERSE_API_KEY=... AGENT_ADDRESS=agent1qd2x... SCOUT_ADDRESS=agent1qvjv... AUDITOR_ADDRESS=agent1qdzq... STUDIO_ADDRESS=agent1q2uw...
python e2e_client.py designer                 # intro -> form -> one list with scores -> confirm -> recheck -> proof page -> redesign with the send kit
python e2e_client.py tools                    # profile from a sentence, pipeline by stage with CSV, send kit, "I sent it"
python e2e_client.py audit-site johnsonroofingaz.com
python e2e_client.py pack                     # free pages used up -> pitch pack paid in test FET -> next page
python e2e_client.py hire-auditor azroofbusters.com   # another agent hires and pays the auditor
python e2e_client.py hire-studio example.com          # another agent pays the studio first
python e2e_client.py replay                   # a reused transaction is refused
python e2e_client.py chat scout "dentists in Austin, TX"
python e2e_client.py listen                   # print what the agents push on their own (an owner's answer, a finished redesign)
```

Each scenario prints every message with its time and exits 0 when it passes.

Run an agent locally instead of hosted: set `AGENT_SEED` (any long random string) plus the variables below and run `python frontage.py` (or `scout.py`, `auditor.py`, `studio.py`). With a seed the agent starts as a mailbox agent; open the inspector link it prints and connect the mailbox.

Deploy to Agentverse (hosted agents):

```bash
node deploy.mjs --env ../.env create all      # new hosted agents, addresses appended to the env file
node deploy.mjs --env ../.env secrets all
node deploy.mjs --env ../.env code all
node deploy.mjs --env ../.env profile all
node deploy.mjs --env ../.env status          # running state and testnet balance of each wallet
```

Configuration (agent secrets): `BRAIN_BASE` (the web API), `AGENT_API_TOKEN`, `MS_PROJECT_ID` and `MS_INGEST_KEY` (Merry Shipmas user counter; our own agents and test clients in `MS_IGNORE_SENDERS` are never counted), `FET_NETWORK` and `FET_RECEIVE_ADDRESS` (where customer payments go, see above), the prices, on Frontage `SCOUT_ADDRESS`, `AUDITOR_ADDRESS`, `STUDIO_ADDRESS`, on the specialists `PARTNER_AGENTS`. Stripe keys (`STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, test mode) live in the web API.
