<picture>
  <source media="(max-width: 640px)" srcset="docs/readme/frontage-mobile.svg">
  <img width="100%" src="docs/readme/frontage.svg" alt="Frontage. Find web design clients. Show them a better site.">
</picture>

<p align="center">
  Frontage helps freelance web designers find local businesses with website problems they can fix.
  Give it a trade and a city, or bring a shortlist of sites.
  It checks what visitors see and builds a comparison you can edit and share with the owner in one link.
</p>

<p align="center">
  <img src="docs/readme/asi.svg" height="26" alt="ASI:One">
  <img src="docs/readme/agents.svg" height="26" alt="uAgents">
  <img src="docs/readme/luxor.svg" height="26" alt="Luxor Sandbox">
  <img src="docs/readme/next.svg" height="26" alt="Next.js 16">
  <img src="docs/readme/pg.svg" height="26" alt="PostgreSQL">
</p>

<p align="center">
  <a href="https://lead-agent-mu.vercel.app/"><b>Open Frontage</b></a> ·
  <a href="https://asi1.ai/ai/frontage">Chat in ASI:One</a> ·
  <a href="https://lead-agent-mu.vercel.app/p/woV17CtJxMUU">Try the example</a> ·
  <a href="#demo">Demo</a> · <a href="#agents">Agents</a> · <a href="#how-it-works">How it works</a> · <a href="#run-locally">Run locally</a>
</p>

## Demo

https://github.com/user-attachments/assets/bb87f871-8199-47b2-aa26-f2601fa19916

**48 seconds.** A web designer spots a phone number that patients have to copy by hand. The film condenses the chat into an animation and uses real captures of the practice’s website and its redesign.

## Try one site

Open [Frontage in ASI:One](https://asi1.ai/ai/frontage), sign in and send one request.

```text
Audit https://azroofbusters.com
```

Look for a score out of 100 and the evidence behind it. On our check, Frontage found old HTML font tags. A score of 100 means the checks found no issue. A website can still have problems those checks miss.

**Want to see the owner’s side without signing in?** Open the [dental practice example](https://lead-agent-mu.vercel.app/p/woV17CtJxMUU). Choose **Phone**. Under **Today**, the practice’s number is plain text. Under **Could be**, the same number opens the dialer. Switch to **Desktop** to compare the layouts. Viewing the example costs no credits and requires no contact details.

![The owner’s live comparison switches from desktop to phone and scrolls the redesigned dental practice page.](docs/readme/compare.webp)

<sub>Recorded on the public comparison page. The left side preserves the original capture. The right side is a working page. [Open the redesign full screen](https://lead-agent-mu.vercel.app/p/woV17CtJxMUU/site).</sub>

## From a lead to a proposal

These messages work in the same [Frontage chat](https://asi1.ai/ai/frontage). Replace the trade, city or domains with your own.

| What you want | Send | What to look for |
| --- | --- | --- |
| Find potential clients | `I sell websites, find plumbers in Phoenix who need one` | A numbered list with a reason to approach each business |
| Check fresh websites without a Maps lookup | `open data: plumbers in Phoenix` | Sites from the open directory with a published contact and an observed issue |
| Prioritize your own list | `compare johnsonroofingaz.com azroofbusters.com` | Two to five homepages, scored with evidence. Unreachable pages are marked separately |
| Prepare a pitch | `pitch 1` after a lead search | Frontage checks the finding again and starts a proof page for that business |
| Follow up | `How are my pitches doing?` | A list of pitches and what happened after sharing |

**Before you send it**, open the private editor link. Change the text or photos, hide or reorder sections, or ask Studio to redo a section. Publish the version you want the owner to see. Keep the edit link private and share only the public comparison. You can download the site as a ZIP.

<p align="center">
  <img src="docs/readme/editor-desktop.png" width="48%" alt="Prime Roofing in the private editor, desktop layout with the header selected">
  <img src="docs/readme/editor-tablet.png" width="48%" alt="The same saved Prime Roofing page with the tablet preview selected">
  <br>
  <sub>Desktop and tablet previews of the same saved version in the editor’s local Prime Roofing example.</sub>
</p>

**The owner decides whether to reply.** They can ask to talk, decline or request a reminder. The page shows what the designer can see. Publishing a preview never replaces the business’s current website. [Explore more examples](https://lead-agent-mu.vercel.app/work).

## Agents

![tag:innovationlab](https://img.shields.io/badge/innovationlab-3D8BD3)
![tag:hackathon](https://img.shields.io/badge/hackathon-5F43F1)

For [Merry Shipmas](https://merryshipmas.com/), Frontage uses the Fetch.ai Chat Protocol on Agentverse. Start with **@frontage**. Its three specialists receive individual jobs. Each name below opens its Agentverse profile.

| Agent | Agentverse address |
| --- | --- |
| [Frontage](https://agentverse.ai/agents/details/agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q/profile) | `agent1qd2xy33fwr3dw7rz07rvzm2j906rucsny7vpd0hyeyappsyn6zzs744p22q` |
| [Frontage Scout](https://agentverse.ai/agents/details/agent1qvjve5e8wgqh6v7xkgaeeshdx6s96qca0p94682m8rc5k3z74xpc5ksjrth/profile) | `agent1qvjve5e8wgqh6v7xkgaeeshdx6s96qca0p94682m8rc5k3z74xpc5ksjrth` |
| [Frontage Site Auditor](https://agentverse.ai/agents/details/agent1qdzqdq7f53hzyvn8srqh67tpgptrhz2725m54syfakud8k7ne280kt5eryg/profile) | `agent1qdzqdq7f53hzyvn8srqh67tpgptrhz2725m54syfakud8k7ne280kt5eryg` |
| [Frontage Studio](https://agentverse.ai/agents/details/agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc/profile) | `agent1q2uw6wjc3jcaka3r76xg3c3qaxqrt22dwpvdqxkc0g8m6ryzj370v0kkjpc` |

**Frontage** keeps the conversation and routes requests. **Scout** finds candidates. **Site Auditor** scores a website. **Studio** builds the owner’s page. The [agent implementation guide](agent/README.md) covers the message types, interactive cards, payment protocol and test clients.

## How it works

```mermaid
flowchart TD
  A["Designer in ASI:One"] --> F["Frontage"]
  F --> S["Scout"]
  F --> U["Site Auditor"]
  F --> T["Studio"]
  S --> L["Google Places or Overture"]
  U --> W["Website checks"]
  S --> W
  T --> B["Chrome in Luxor"]
  B --> D["Draft and review"]
  D -->|Render again| B
  D --> E["Private editor"]
  E -->|Publish| P["Owner comparison"]
  P -->|Reply| F
```

The first two branches help the designer choose a business. Building a proof page is a separate job that can take longer and use a credit.

1. [The coordinator](agent/frontage.py) asks the [planner](web/app/api/agent/plan/route.ts) what to do with a message. The agents track job IDs and check the returning specialist before routing the answer back to the right chat.
2. [Scout](web/lib/leads/search.ts) checks the business’s own site. [Site Auditor](web/lib/agent/jobs.ts) combines the severity of observed findings into a score. The [recheck](web/lib/agent/recheck.ts) can revise the original reason before the designer pitches it.
3. [Luxor Agent Cloud](sandbox/provision.mjs) runs [Chrome](sandbox/capture-server.mjs) in a sandbox. Chrome measures the original page and renders Studio’s drafts at 390, 768 and 1440 pixels. Inspect the saved [phone](https://lead-agent-mu.vercel.app/p/woV17CtJxMUU/could-be/shot.jpg) and [desktop](https://lead-agent-mu.vercel.app/p/woV17CtJxMUU/could-be/shot.jpg?w=1440) results. Opening these captures does not start another run.
4. [Studio](web/lib/studio/run.ts) uses `asi1` and `asi1-mini` to plan and write a redesign from the business’s content. Code [sanitizes the HTML](web/lib/couldbe/html.ts) and [checks the rendered actions](web/lib/studio/audit.ts). For the dental example, the [phone fallback](web/lib/studio/website-phone.ts) matches previously verified evidence to the captured text so the fax number stays out of the call button.
5. [PostgreSQL](web/lib/db/schema.sql) stores pitches, captures, drafts and responses. The [editor](web/lib/editor) saves versions separately. **Shelled AI** helped build the [editor and site export](https://github.com/DarinaX2005X/lead-agent/commit/2a1af229d8acd4d08840b990285a4e7422417d64), the [scoring module](web/lib/signals) and the [gallery](web/app/work).

## Run locally

The quickest test uses two public websites. It needs Git, Node.js 22 and npm. The commands below work without a database, an agent account or paid API keys.

```sh
git clone https://github.com/DarinaX2005X/lead-agent.git
cd lead-agent/web
npm ci --legacy-peer-deps
npm run try:local -- compare johnsonroofingaz.com azroofbusters.com
npm run try:local -- plumbers in Phoenix
```

The first command after installation prints **Homepage checks**. The second checks up to 20 directory entries and returns up to five matches. Zero matches is possible. Both commands fetch public sites over the internet using [the local runner](web/scripts/try-frontage.ts). They do not load Next.js environment files, spend Maps lookups, create proof pages or contact an owner.

For a local web preview, run `npm run dev` from `web` and open [localhost:3000](http://localhost:3000). Look for **Find leads** and **Score a site**. A fresh checkout has no saved owner pages. For a production build use `npm run build` followed by `npm start`. See [configuration and deployment](docs/setup.md) for the database, API keys, agents, sandbox and Windows troubleshooting.

### Check the core behavior

Run these focused tests from `web`. They cover comparison parsing, open directory selection, contact extraction, action rendering and phone evidence.

```sh
npx --yes tsx@4.23.16 --conditions=react-server --test lib/agent/__tests__/compare.test.ts lib/leads/__tests__/alternative.test.ts lib/leads/__tests__/contacts.test.ts lib/studio/__tests__/actions.test.ts lib/studio/__tests__/website-phone.test.ts
```

The [agent tests](agent/README.md#run-and-test) cover message handling and payment fixtures. Use a dedicated test database for payment ledger integration. The local tests do not measure ASI:One delivery time or run a new Studio job.

## Coverage and limits

- Ordinary searches may reuse a previous list or use Google Places. Listings, hours and reviews can change. The site audit only describes what was reachable at check time.
- `open data:` uses an [Overture Maps Places](https://docs.overturemaps.org/guides/places/) extract from November 2026 with 4,262 sites in 41 categories. Coverage varies across Austin, Chandler, Denver, Gilbert, Glendale (AZ), Mesa, Phoenix, Scottsdale, Tempe and Tucson. [Source and CDLA-Permissive 2.0 license](web/lib/leads/alternative-directory.ts).
- A new proof page uses a separate allowance from search. Check the current offer in chat before starting a paid job. Examples use the respective businesses’ content and images. A redesign is a proposal and does not imply endorsement.
- The illustrations use [Bricolage Grotesque](docs/readme/Bricolage-OFL.txt). The [comparison recorder](docs/readme/record.py) uses the public example, Python Playwright, Chromium and FFmpeg.
