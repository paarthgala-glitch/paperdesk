# Paperdesk

Paperdesk is a personal reading and writing workspace. Save articles and PDFs, highlight passages, and keep notes alongside your reading or in a separate notebook. The app remembers your place and works offline after the first load.

## Run locally

Use Node.js 24. From the repository root, run

```sh
cd app
npm ci
npm run setup:local
npm run build
npm start
```

Open [Paperdesk on localhost](http://localhost:5173). The local library lives in the browser profile you use at that address. Export a JSON backup in **Settings → Backup and storage** before switching browsers or clearing site data.

## Optional features

- **Dictation and AI** use a server-side OpenAI API key. Local reading and notes work without a key.
- **Device sync** shares one library through Neon Postgres, a Railway backend and a Vercel frontend. Connect each device with a private link and enable sync in Settings.

Keep the setup link private. Anyone with the link can access your synced library and use configured AI services.

## Guides

- [Using Paperdesk and running checks](app/README.md)
- [Deploying the app and connecting devices](app/DEPLOYMENT.md)
- [Storage and API behavior](app/CONTRACTS.md)
