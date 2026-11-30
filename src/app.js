// Runtime-agnostic core. Uses only Web-standard APIs (Request, Response, fetch,
// URL, btoa, AbortSignal) so it runs unchanged on Node 20+, Vercel,
// Cloudflare Workers and Cloudflare Pages Functions.
// `env` is always passed in explicitly: never read process.env here.

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "content-type",
};
const MAX_LIMIT = 25; // keeps subrequests under the Workers free-plan cap (50)
const cache = new Map(); // per-isolate / per-instance, best effort

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function cached(key, ttlMs, loader) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await loader();
  cache.set(key, { value, expires: Date.now() + ttlMs });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return value;
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS, ...extra },
  });
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new HttpError(502, `Upstream ${new URL(url).host} returned ${res.status}`);
  return res.json();
}

function countryName(code) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? null;
  } catch {
    return null;
  }
}

// Trending source: Last.fm charts (Spotify has no trending endpoint).
async function lastfmTop(env, country, limit) {
  const params = new URLSearchParams({
    method: country ? "geo.gettoptracks" : "chart.gettoptracks",
    api_key: env.LASTFM_API_KEY,
    format: "json",
    limit: String(limit),
  });
  if (country) params.set("country", country);
  const data = await fetchJson(`https://ws.audioscrobbler.com/2.0/?${params}`);
  if (data.error) throw new HttpError(502, `Last.fm error ${data.error}: ${data.message}`);
  return (data.tracks?.track ?? []).map((t, i) => ({
    rank: i + 1,
    title: t.name,
    artist: typeof t.artist === "string" ? t.artist : t.artist?.name ?? "",
    listeners: Number(t.listeners) || null,
    playcount: Number(t.playcount) || null,
    lastfmUrl: t.url ?? null,
  }));
}

// Optional enrichment: match each chart row to a Spotify track via /search.
// Never uses fields removed in Feb 2026 (popularity, available_markets, ...).
function spotifyToken(env) {
  return cached("spotify-token", 50 * 60 * 1000, async () => {
    const basic = btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`);
    const data = await fetchJson("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { authorization: `Basic ${basic}`, "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    return data.access_token;
  });
}

async function spotifyMatch(token, title, artist) {
  const clean = (s) => s.replace(/["]/g, "");
  const params = new URLSearchParams({
    q: `track:${clean(title)} artist:${clean(artist)}`,
    type: "track",
    limit: "1",
  });
  const data = await fetchJson(`https://api.spotify.com/v1/search?${params}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const t = data.tracks?.items?.[0];
  return t ? { id: t.id, url: t.external_urls?.spotify ?? null, uri: t.uri } : null;
}

async function trending(url, env) {
  if (!env.LASTFM_API_KEY) throw new HttpError(500, "LASTFM_API_KEY is not configured");

  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "20", 10) || 20, 1), MAX_LIMIT);
  const code = url.searchParams.get("country");
  let country = null;
  if (code) {
    if (!/^[A-Za-z]{2}$/.test(code)) throw new HttpError(400, "country must be a 2-letter ISO code, e.g. IN");
    country = countryName(code);
    if (!country) throw new HttpError(400, `Unknown country code: ${code}`);
  }
  const wantSpotify =
    url.searchParams.get("spotify") === "1" && env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET;

  const key = `trend:${country ?? "global"}:${limit}:${wantSpotify ? 1 : 0}`;
  return cached(key, 10 * 60 * 1000, async () => {
    const tracks = await lastfmTop(env, country, limit);
    if (wantSpotify) {
      try {
        const token = await spotifyToken(env);
        const matches = await Promise.allSettled(tracks.map((t) => spotifyMatch(token, t.title, t.artist)));
        matches.forEach((m, i) => {
          tracks[i].spotify = m.status === "fulfilled" ? m.value : null;
        });
      } catch {
        tracks.forEach((t) => (t.spotify = null)); // enrichment is best effort
      }
    }
    return {
      country: country ? code.toUpperCase() : "global",
      source: "lastfm",
      updatedAt: new Date().toISOString(),
      count: tracks.length,
      tracks,
    };
  });
}

export async function handle(request, env = {}) {
  try {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { allow: "GET, OPTIONS" });

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/api/health") return json({ ok: true });
    if (path === "/api/trending") {
      const body = await trending(url, env);
      return json(body, 200, { "cache-control": "public, s-maxage=600, stale-while-revalidate=3600" });
    }
    return json({ error: "not_found" }, 404);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return json({ error: err instanceof HttpError ? err.message : "internal_error" }, status);
  }
}
