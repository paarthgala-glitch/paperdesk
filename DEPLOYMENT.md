# Neon Postgres, Railway backend and Vercel frontend

Paperdesk keeps offline copies on your Mac and phone. Railway reads and writes one shared library and daily AI usage counters in Neon. Vercel serves the frontend and forwards API calls. Each device connects once with a private link. There is no account or sign-in screen.

## 1. Prepare Neon and the private API key

Create a dedicated database in a Neon project near your Railway service. In **Connect**, select the database and role, enable **Connection pooling** and copy the full PostgreSQL connection string. Keep the TLS options. Add it to **Railway → backend service → Variables** as `NEON_DATABASE_URL`. Keep this secret out of Git, Vercel, browser settings and all `VITE_*` variables. The role needs permission to create tables in the selected schema. Paperdesk creates its tables automatically.

See the [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app) for the connection dialog.

### Upgrading an existing Railway volume

Skip this section for a new deployment. If you have already synced to SQLite, export a backup on each device, stop the old backend and back up the volume. Keep the same private key and attach the old volume for the **first** launch with an empty Neon database. Paperdesk imports `library.sqlite` and today's `usage.json` counts in one transaction. It preserves the library ID and revisions and leaves the old files intact. Verify the data on both devices before detaching the volume. Keep the backup. Later starts never overwrite an initialized database from SQLite. A conflicting library ID or newer SQLite cursor blocks startup.

### Private device key

Run these commands from the repository root.

```sh
npm ci
npm run setup:hosted
```

This creates `.reader-data/hosted-access.env`, ignored by Git and excluded from both hosting uploads. Open that file locally and copy its `READER_ACCESS_KEY` into Railway Variables. Do not put it in a frontend environment variable. The command keeps an existing key unchanged.

## 2. Railway: deploy the backend

Choose **Deploy from GitHub Repo** and select the Paperdesk repository on `main`. For an existing service, check its connected repository and branch in **Settings → Source**. Use `paperdesk-backend` as the service name if you want to follow the CLI examples.

- **Root directory** stays at the default repository root. Clear any previous subdirectory override.
- **Builder** uses the `Dockerfile` at the repository root. Leave custom build and start commands empty. Leave the Railway Config File path unset.
- **Storage** uses Neon. A new installation needs no Railway volume.
- **Replicas** can stay at one for personal use.
- **Health check:** `/api/health`.
- **Networking:** generate a public Railway domain; route to the port assigned by Railway's `PORT` variable. The server binds to `0.0.0.0`.

Add these variables (the template is `.env.railway.example`):

| Variable | Value |
| --- | --- |
| `NEON_DATABASE_URL` | Full pooled connection string from Neon |
| `READER_ACCESS_KEY` | The generated private key from step 1 |
| `OPENAI_API_KEY` | Your OpenAI API key; optional until you enable AI/voice |
| `OPENAI_TRANSCRIPTION_MODEL` | Optional server default for voice, normally `gpt-transcribe` |
| `VOICE_LIMIT` | `20` |
| `AI_LIMITS` | `80,5,4` |
| `UNPAYWALL_EMAIL` | Optional contact email for Unpaywall DOI lookups; leave unset to skip Unpaywall. Use an address you are happy to share with a third party. |

Open **Settings → AI and voice** on a connected device to choose models, set a monthly tracking budget and enter your current [OpenAI credit balance](https://platform.openai.com/settings/organization/billing/overview). All devices using the same Railway backend share these settings and estimates in Neon. A Mac running its own localhost backend has separate AI settings and totals even when the library syncs. Leave the voice picker on Default to use the server variable.

Paperdesk enforces daily request limits. The monthly budget only tracks spending. Check [OpenAI usage](https://platform.openai.com/usage) for actual charges. Changing to a more expensive model affects future calls, including automatic sorting. Model access depends on your OpenAI project. The OpenAI key stays on the server, and the private Paperdesk access key grants permission to change these settings and use the paid features.

Railway supplies `PORT`. Leave it and `LOCAL_ONLY` unset. Paperdesk requires the exact name `NEON_DATABASE_URL` for hosted storage. A generic `DATABASE_URL` is ignored.

For a local upload, leave the service root directory at its default. From the repository root, sign in and select the project and production environment you just created. Confirm the target before uploading.

```sh
npx --yes @railway/cli login
npx --yes @railway/cli link
npx --yes @railway/cli status
npx --yes @railway/cli up . --path-as-root --service paperdesk-backend
```

`railway link` lets you choose the project, environment and backend service. This does not require a Git commit or GitHub push.

Once healthy, copy the backend's HTTPS origin, for example `https://paperdesk-backend-production.up.railway.app` (use your actual generated domain).

## 3. Vercel: deploy the frontend

Create/import a separate project named `paperdesk` (or another available name).

- **Root Directory** stays at the default repository root (`./`). Clear any previous subdirectory override.
- **Framework Preset:** **Other**.
- **Node.js:** **24.x**.
- **Install command:** `npm ci` (already in `vercel.json`).
- **Build command:** `npm run build:vercel` (already in `vercel.json`).
- **Output Directory:** leave the override **off**. The build emits Vercel's Build Output API at `.vercel/output`; do not set this to `dist`.

Add this Vercel environment variable for Production (and Preview if you use previews):

```dotenv
RAILWAY_API_ORIGIN=https://YOUR-BACKEND.up.railway.app
```

Use only the HTTPS origin, with no `/api` path. **Keep the Neon connection string, OpenAI key and private access key on Railway only.** The build stops if the backend origin is missing or invalid.

For local source upload without Git:

```sh
npx --yes vercel login
npx --yes vercel link
npx --yes vercel project inspect --non-interactive
# Verify the project, then enter just the Railway HTTPS origin when prompted.
npx --yes vercel env add RAILWAY_API_ORIGIN --environment production
npx --yes vercel deploy --prod
```

The build copies only public frontend assets into `.vercel/output/static` and creates API proxy routes to Railway. It creates no Vercel backend functions. API responses are not cached, while hashed frontend assets are cached for a year (`immutable`) and `sw.js` is always revalidated.

Headers are defined in `scripts/build-vercel.mjs`, which writes `.vercel/output/config.json`. Vercel uses that file as the routing configuration for the prebuilt output, so `vercel.json` deliberately holds only the build and install commands; add headers there and they will not take effect. Every response carries a Content-Security-Policy (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`), `X-Content-Type-Options`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY`. The build fails if `dist/index.html` contains an inline script (the first-paint script is the file `public/boot.js`). A missing `/assets/...` URL returns 404 rather than the app page.

Google Fonts are loaded from Google's servers (third party). They are not cached for offline use, so offline Paperdesk shows system fonts. Self-hosting means downloading the font files into `public/`; this is not done and would need the CSP font/style sources adjusted.

Vercel proxies requests under the same frontend origin, so no browser CORS configuration is needed on Railway. The backend still requires the private bearer key for article extraction and paid APIs; the public health check never exposes credentials.

## 4. Open your private setup link

Once Vercel gives you your stable production URL:

```sh
npm run setup:hosted -- https://YOUR-FRONTEND.vercel.app
```

Open `.reader-data/private-setup-link.txt` locally, and open the complete link in your browser. It contains your private API key in the URL fragment; Paperdesk removes it from the address immediately, verifies it with Railway, then remembers it only in that browser. Keep the link private. You can also paste the key in **Settings → Sync**. This is separate from your OpenAI key.

The setup link grants full read and write access to your shared library and usage of the paid APIs. Keep it out of chat, screenshots and public links. Sync requires a separate choice on each browser so existing local data is only uploaded when you turn it on. To connect a second browser, use **Settings → Sync → Copy private link** on the hosted site or reopen the original file. Disconnecting a browser keeps both copies and removes its saved API key. Rotate the Railway key if the link is exposed.

### Rotate the private API key

Do this if the setup link or the key has been seen by someone else. Articles, notes and highlights are not affected.

1. Rename `.reader-data/hosted-access.env` to `.reader-data/hosted-access.old.env`. `setup:hosted` keeps an existing key, so a new one is only made when that file is absent.
2. Run `npm run setup:hosted -- https://YOUR-FRONTEND.vercel.app`. It writes a new key and a new `.reader-data/private-setup-link.txt`.
3. Replace `READER_ACCESS_KEY` in Railway Variables with the new key and redeploy. The old key stops working as soon as the new deployment is live.
4. Open the new setup link in each hosted browser. Restart any local Paperdesk server using the generated file. Confirm a successful sync before removing the retired key.

If the OpenAI key was exposed as well, revoke it in the OpenAI dashboard and set a new `OPENAI_API_KEY` in Railway.

## 5. Connect the Mac and phone

1. On the Mac, use **Settings → Backup and storage → Export everything (JSON)** before the first merge. Keep this file outside the browser. Download raw recordings separately if needed.
2. **If you already saved readings on localhost**, keep the original browser, hostname and port. After generating the link in step 4, restart that local Paperdesk server. It reads `.reader-data/private-setup-link.txt` and forwards sync requests to the deployed HTTPS site. The local library can keep using this address. If starting fresh on the hosted site, simply open the private setup link on your Mac.
3. On the Mac, go to **Settings → Sync → Turn on sync** and wait for the last successful sync time.
4. Open the private setup link on your phone and select **Turn on sync**. Use the same browser profile on each device for future visits. A standalone home screen app may need its own setup.
5. Open Paperdesk on both devices. Add a note on one and a highlight on the other. Check that both changes appear within about 20 seconds. **Sync now** requests an immediate check. The Mac can be off while your phone uses the hosted site.

### What gets shared

Paperdesk sends articles and extracted PDF content, folders, standalone notes, article notepads, highlights, reading positions and Trash. Device settings, likes, recordings, transcript recovery copies, local version history and snapshots stay local. Edits queue while offline and resume on reconnect or next launch. Keep the app open until the last sync time updates before relying on a change elsewhere.

A server revision guards each item. Concurrent edits to the same item keep the first accepted version and preserve the competing version under **Recovery** on the editing device. A conflicting note body also becomes a separate recovered note. Changes to independent items merge. Deletions and restores propagate, so keep independent exports. Each item must fit within 24 MiB of JSON and 4,000,000 base64 characters after compression. Oversized items remain local with a warning.

Devices use HTTPS. Railway uses verified TLS for Neon. Paperdesk stores compressed content that the backend can read, without end-to-end encryption. Only connect devices you control. Paperdesk checks the library ID and cursor to detect an unexpected empty or older database. If this check fails, preserve your local copies and reconnect Railway to the correct Neon database and branch before resuming.

Verify:

1. Railway `/api/health` returns `{ "ok": true, ... }`.
2. The frontend `/api/health` returns the same JSON, not the app's HTML.
3. `/api/ai/usage` without the private key returns 401. After opening your setup link, Settings can load usage.
4. Create a personal note, refresh, and confirm it remains. Import an article and add a highlight.
5. With the OpenAI key configured, dictate a short disposable test note and verify the text. This makes a billed request.
6. Export a backup from the deployed app.
7. Check headers on the deployed frontend: the page response has `Content-Security-Policy`; `/assets/<any built file>` has `Cache-Control: public, max-age=31536000, immutable`; `/assets/does-not-exist.js` returns 404 (not HTML); `/sw.js` has `Cache-Control: no-cache`. In the browser console there should be no CSP violations.
8. `/api/free-copy` sends article links to archive.org and, with `UNPAYWALL_EMAIL` set, DOIs and that email to Unpaywall; leave the variable unset if you do not want that.
9. An unauthenticated POST to `/api/sync` should return 401. After both devices sync, restart the backend and verify the shared library remains accessible.

## Local checks and troubleshooting

Install PostgreSQL 15 or later with `pg_config` on PATH for the test suite. Run checks as a regular user. The tests use disposable loopback databases with generated passwords. They never use your live database.

```sh
npm run check
npm run test:integration
npm run test:hosted
RAILWAY_API_ORIGIN=https://paperdesk-backend.example.com npm run build:vercel   # placeholder origin
```

CI runs the same steps plus `npm audit --omit=dev --audit-level=high`.

`test:integration` checks the local server. `test:hosted` checks the built Railway entry, legacy import, concurrent edits and restarts without a real OpenAI key. Script tests check Vercel routing and that local secrets and backend files are excluded. For an optional Docker check, set `NEON_DATABASE_URL` in the shell to a disposable Neon database before running these commands.

```sh
docker build -t paperdesk-backend .
docker run --rm --env-file .reader-data/hosted-access.env \
  -e NEON_DATABASE_URL -p 127.0.0.1:8080:8080 paperdesk-backend
```

Local use remains `npm run build && npm start`, with optional `.env.local` OpenAI settings.

If hosted startup fails, check the private key, Neon connection string, database permissions and any old volume first. Monitor usage in Railway, Neon and OpenAI separately. These files do not provision or purchase a plan.

See [Railway Dockerfiles](https://docs.railway.com/guides/dockerfiles), [Vercel Build Output API](https://vercel.com/docs/build-output-api/v3/configuration) and [Vercel external rewrites](https://vercel.com/docs/rewrites).
