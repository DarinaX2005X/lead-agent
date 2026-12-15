# Frontage

Frontage helps freelance web designers find a business they can reach, verify a specific problem on its website and send a working redesign to its owner. [Open the landing page](https://lead-agent-mu.vercel.app/) or [see a finished example](https://lead-agent-mu.vercel.app/p/woV17CtJxMUU).

## Try the search without a Google key

From the repository root, use Node 22 and npm. Install the web dependencies once with `npm ci` in `web`. The following commands fetch real public homepages. They need an internet connection and use a pinned version of tsx through npx. They do not read Next's environment files, call Google Places, use an LLM, save a lead list, create a proof page or send outreach.

```sh
cd web
npm run try:local -- plumbers in Phoenix
npm run try:local -- compare johnsonroofingaz.com azroofbusters.com
```

The first command checks up to 20 business sites and returns up to five names with both a verified issue and a published contact. An empty result is possible. The second accepts two to five different public domains, drops paths and query strings, and orders reachable homepages by the severity of the issues it finds. A site we could not read gets no score. Scores reflect these checks only.

## Chat

The planner accepts `open data: plumbers in Phoenix` to force a fresh website check using the directory. This command never falls back to Google or a previous search. Try `compare first.com second.com` with actual sites anywhere, or `audit example.kz` for a single site. Numbered leads support `pitch 1`. A pitch starts separate browser and design work and may use a proof page credit.

A regular single-city search can reuse a previous search, use the directory when detailed Google lookups run out, or use Google Places for coverage beyond the directory. Reviews require a Google listing. The local directory covers parts of Austin, Chandler, Denver, Gilbert, Glendale (AZ), Mesa, Phoenix, Scottsdale, Tempe and Tucson. It contains 4,262 websites in 41 categories, with different coverage per city. It is an extract of [Overture Maps Places](https://docs.overturemaps.org/guides/places/), November 2026. See [the data file](web/lib/leads/alternative-directory.ts) for the source and CDLA-Permissive 2.0 license.

## Code and verification

- [Agentverse agents](agent/README.md) handle the chat, search, website checks, design and handoff. The planner and specialist routes live under `web/app/api/agent`. These routes require a shared server token.
- [Luxor sandbox](sandbox/capture-server.mjs) runs Chrome. [Provisioning](sandbox/provision.mjs) uses the Luxor SDK. The [web client](web/lib/luxor.ts) requests a capture and measurements. [Studio](web/lib/studio) checks rendered pages before showing them.
- Shelled contributed the [scoring module](web/lib/signals), [gallery](web/app/work) and [private editor](web/lib/editor). The module headers describe changes made during integration.
- In `web`, use `npm run build` to compile and `npm run dev` to preview. The full product uses private service configuration and a database. Never put keys or signed editing links into a demo.
- Run focused tests from `web` with `npx tsx --conditions=react-server --test lib/agent/__tests__/compare.test.ts lib/leads/__tests__/alternative.test.ts lib/leads/__tests__/contacts.test.ts lib/studio/__tests__/actions.test.ts`. The payment ledger integration tests need a dedicated test database. Avoid running them against production.
