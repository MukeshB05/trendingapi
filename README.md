# Trending API (Node 20+, Vercel, Cloudflare Pages Functions, Cloudflare Workers)

One core (`src/app.js`, Web-standard only) + thin adapters.

| Target | Entry | Run | Deploy |
|---|---|---|---|
| Node 20+ | `src/server.js` | `npm start` | any host |
| Vercel | `api/*.js` | `npm run dev:vercel` | `npm run deploy:vercel` |
| CF Pages Functions | `functions/api/*.js` | `npm run dev:pages` | `npm run deploy:pages` |
| CF Workers | `src/worker.js` | `npm run dev:worker` | `npm run deploy:worker` |

Env vars: `LASTFM_API_KEY` (required), `SPOTIFY_CLIENT_ID` + `SPOTIFY_CLIENT_SECRET` (optional, for `?spotify=1`).
Local CF dev: copy `.dev.vars.example` to `.dev.vars`. Production: `wrangler secret put NAME` (Workers),
dashboard or `wrangler pages secret put NAME` (Pages), `vercel env add NAME` (Vercel).

Endpoints: `GET /api/health`, `GET /api/trending?country=IN&limit=20&spotify=1`
