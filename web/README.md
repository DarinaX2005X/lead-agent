# Frontage web service

This Next.js application serves the landing page, website checks, proof pages and private editor. The Python agents call its [authenticated API](app/api/agent).

From this directory run the following commands for a local preview.

```sh
npm ci --legacy-peer-deps
npm run dev
```

Open [localhost:3000](http://localhost:3000). For a check without service keys, run `npm run try:local -- compare johnsonroofingaz.com azroofbusters.com`.

See [the demo and local checks](../README.md#demo) and [web configuration, database migration and hosting](../docs/setup.md). The public landing links to the hosted agent. Private editing, generation and saved pitches require a configured backend.
