import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../src/app.js";

const req = (path, method = "GET") => new Request(`https://x.test${path}`, { method });
const realFetch = globalThis.fetch;
const mock = (fn) => (globalThis.fetch = async (u, i) => fn(String(u), i));
test.afterEach(() => (globalThis.fetch = realFetch));

const lastfm = { tracks: { track: [{ name: "Song A", artist: { name: "Artist A" }, listeners: "10", playcount: "99", url: "http://l/a" }] } };
const ok = (b) => new Response(JSON.stringify(b), { status: 200 });

test("health + 404 + 405 + CORS preflight", async () => {
  assert.equal((await handle(req("/api/health"))).status, 200);
  assert.equal((await handle(req("/nope"))).status, 404);
  assert.equal((await handle(req("/api/trending", "POST"))).status, 405);
  assert.equal((await handle(req("/api/trending", "OPTIONS"))).status, 204);
});

test("missing key -> 500, bad country -> 400", async () => {
  assert.equal((await handle(req("/api/trending"))).status, 500);
  assert.equal((await handle(req("/api/trending?country=XYZ"), { LASTFM_API_KEY: "k" })).status, 400);
});

test("trending maps country code to Last.fm country name", async () => {
  let seen;
  mock((u) => ((seen = u), ok(lastfm)));
  const res = await handle(req("/api/trending?country=IN&limit=5"), { LASTFM_API_KEY: "k" });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.match(seen, /geo\.gettoptracks/);
  assert.match(seen, /country=India/);
  assert.equal(body.tracks[0].title, "Song A");
  assert.equal(body.country, "IN");
});

test("spotify enrichment is optional and failure-tolerant", async () => {
  mock((u) => {
    if (u.includes("audioscrobbler")) return ok(lastfm);
    if (u.includes("accounts.spotify.com")) return ok({ access_token: "t" });
    return ok({ tracks: { items: [{ id: "1", uri: "spotify:track:1", external_urls: { spotify: "https://open.spotify.com/track/1" } }] } });
  });
  const env = { LASTFM_API_KEY: "k", SPOTIFY_CLIENT_ID: "a", SPOTIFY_CLIENT_SECRET: "b" };
  const body = await (await handle(req("/api/trending?spotify=1&limit=3"), env)).json();
  assert.equal(body.tracks[0].spotify.id, "1");

  mock((u) => (u.includes("audioscrobbler") ? ok(lastfm) : new Response("no", { status: 403 })));
  const res = await handle(req("/api/trending?spotify=1&limit=4"), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).tracks[0].spotify, null);
});
