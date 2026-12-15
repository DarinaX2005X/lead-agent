# Running Frontage

For an independent check, use the [two local commands](../README.md#run-locally). They only need outbound HTTPS, public business sites and the checked-in Overture directory. The hosted stack below is for running your own agent, saving pages and receiving owner replies.

## Web preview

Use Node 22 and npm 10. On Windows, run `npm.cmd` if PowerShell blocks the npm script. In a new clone, start in the repository root.

```sh
cd web
npm ci --legacy-peer-deps
npm run dev
```

Open [localhost:3000](http://localhost:3000) and check that the landing page offers **Find leads** and **Score a site**. Node needs access to the npm registry and Google Fonts during installation and compilation. Stop the server with Ctrl+C. From the same folder, `npm run build` followed by `npm start` runs a production preview. The landing page links to the published agents. Starting Next.js alone does not start an Agentverse mailbox.

The committed lockfile uses legacy peer resolution. If npm reports a peer mismatch, use the install command above. If Next.js on x64 Windows reports a missing native SWC package followed by `spawn npm ENOENT`, check the npm cache. With the pinned Next 16.5.1 release, this installs the matching optional compiler without changing the manifest.

```sh
npm install --no-save --legacy-peer-deps --cache .next/npm-cache @next/swc-win32-x64-msvc@16.5.1
npm run build
```

## Configuration

Copy [the deployment template](../.env.example) to `.env` at the repository root. Use unquoted `KEY=value` lines for the provisioning scripts. For Next.js, copy only the web variables into `web/.env.local` or set them as server environment variables on the host. Restart the process after changes. Keep both real files out of Git. For each shared token or secret generate a separate random value, for example with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`.

The table groups services by the operation that requires them. An empty value does not enable the feature.

| Variables | Needed for |
| --- | --- |
| `PUBLIC_BASE_URL` | Set this to your own stable HTTPS web origin, with no trailing slash. For local links use `http://localhost:3000`. Unset installations can generate links to the original deployment. |
| `DATABASE_URL` | Use a [Neon](https://neon.com/) Postgres connection string for persistence, proof pages and usage limits. Local comparison and directory checks run without it. |
| `AGENT_API_TOKEN` | Generate once and use the same value on the web server and agents. The [agent endpoints](../web/app/api/agent) reject missing or mismatched tokens. |
| `EDITOR_SECRET` | Use at least 32 characters for private edit links. Changing it invalidates previously issued links. |
| `ASI_ONE_API_KEY`, optional `ASI_ONE_MODEL` | [ASI:One](https://asi1.ai/) model access for generation. The configurable default is `asi1-mini`. Studio explicitly selects `asi1` and `asi1-mini`. Without a key you cannot generate a model-designed page. |
| `GOOGLE_MAPS_API_KEY` | Optional [Google Places](https://developers.google.com/maps/documentation/places/web-service) search and listing details. The open directory has narrower coverage and no Google reviews. `PLACES_DAILY_CAP` and `PLACES_DAILY_CAP_PER_SENDER` configure additional search limits. |
| `CAPTURE_URL`, `CAPTURE_TOKEN` | Browser measurements and draft rendering. Use the Luxor preview origin and the same random token on both ends. Without a capture service the web server cannot run Chrome. |
| `LUXOR_API_KEY`, `LUXOR_SESSION_ID`, `LUXOR_SNAPSHOT_ID` | [Luxor](https://luxor.ai/) provisioning and recovery. Save the IDs from setup. The API key stays on the server. |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` | Optional Stripe test checkout. Leave unset for the basic flow. |

## Deploy the web service

1. Create a separate database for your deployment. Put its connection string in `web/.env.local`. From `web` run `npm run db:migrate`. Check that it prints a list of tables. Review [the migration](../web/scripts/migrate.mjs) before running on an existing database. It applies [the schema](../web/lib/db/schema.sql), updates saved searches and marks matching showcase pitches.
2. Choose a new `CAPTURE_SLUG` for this installation. Setup can reassign a matching preview port in the same workspace. From the repository root run the following commands once. A sticky session and snapshot can incur charges.

```sh
cd sandbox
npm ci
node provision.mjs setup --env ../.env
```

3. Copy the printed session ID, snapshot ID and capture URL to the private configuration. In `sandbox` run `node provision.mjs status --env ../.env` to check the session and preview health. Use `node provision.mjs deploy --env ../.env` to update the browser worker in an existing session. The persistent records live in Postgres. A browser snapshot only restores the worker.
4. Deploy `web` as the Next.js project root on [Vercel](https://vercel.com/). Set the install command to `npm ci --legacy-peer-deps`, the build command to `npm run build` and supply the server variables above. Verify the origin opens without a login wall. Set the same origin as `BRAIN_BASE` in the agents’ root configuration.
5. An empty database has no published pitches. Generate a proof page using your own test business and a configured agent. The public gallery needs matching saved pages for the IDs in [the showcase configuration](../web/components/landing/config.ts). The hosted examples are not a database seed.

## Connect the agents

The [agent guide](../agent/README.md#run-and-test) contains the Python tests, local mailbox instructions and hosted deployment commands. For a new installation, create your own [Agentverse](https://agentverse.ai/) API key and choose available handles in [the deployment script](../agent/deploy.mjs). Review the public URLs in the agent profiles and [landing configuration](../web/components/landing/config.ts) before publishing a fork.

- Set `AGENTVERSE_API_KEY` for deployment, plus `BRAIN_BASE` and `AGENT_API_TOKEN` for the web API. Leave the four address fields blank for initial creation. The script appends the new addresses to the specified env file and uses them to connect the specialists. Keep these addresses for subsequent updates.
- For a local agent use a private `AGENT_SEED` per agent. Hosted instances use Agentverse identities. Keep the seed out of shared configuration and logs.
- Optional event counting uses `MS_PROJECT_ID` and `MS_INGEST_KEY` from Merry Shipmas. The deployment script excludes the project’s own agents and any extra `E2E_CLIENT_ADDRESSES` from the count.
- Keep `FET_NETWORK=testnet` for testing. [Payment settings and prices](../agent/README.md#payments-and-the-business-model) describe the optional receiving address and price overrides. Use a dedicated test account and database for payment tests.

After deployment check `node deploy.mjs --env ../.env status` from `agent`. In ASI:One, open the registered Frontage handle and send `Audit https://azroofbusters.com`. A responding web server alone cannot establish that the agents can receive messages. For a wider check, `node scripts/check.mjs https://your-own-host.example` from `web` exercises live services using the configured token and can consume quotas. Substitute your own deployment address.
