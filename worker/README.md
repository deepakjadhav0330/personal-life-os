# Ira Sync Bridge (Cloudflare Worker)

A tiny private inbox between Ira and Life OS. Ira drops entries in
(`POST /inbox`, write-only key); Life OS pulls them out when opened
(`GET /inbox`, read-only key), imports them into its local IndexedDB,
then acknowledges (`POST /inbox/ack`) so the Worker deletes them.
Uncollected entries expire after 7 days. Nothing else is stored server-side.

## Deploy (one time, ~5 minutes)

```bash
cd worker
npm install -g wrangler        # if you don't have it
wrangler login
wrangler kv namespace create INBOX
# paste the printed namespace id into wrangler.toml (replace REPLACE_WITH_KV_NAMESPACE_ID)

# Generate two different long random keys, e.g.:  openssl rand -hex 32
wrangler secret put IRA_WRITE_KEY   # paste key 1 — give this one to Ira (secure storage)
wrangler secret put APP_READ_KEY    # paste key 2 — paste this one into Life OS Settings

wrangler deploy
```

`wrangler deploy` prints the Worker URL, e.g.
`https://lifeos-ira-bridge.<your-subdomain>.workers.dev`.
Put that URL + the **APP_READ_KEY** into Life OS → Settings → Ira Sync Bridge,
then enable the toggle. Never put the write key in the app, and never commit
either key to this repo.

## API

| Route | Auth | Body / response |
|---|---|---|
| `GET /` | none | `{ ok: true }` health check |
| `POST /inbox` | `Bearer IRA_WRITE_KEY` | entry envelope → `201 { ok, id }` |
| `GET /inbox` | `Bearer APP_READ_KEY` | `{ entries: [...] }` oldest first |
| `POST /inbox/ack` | `Bearer APP_READ_KEY` | `{ ids: [...], rejected: [{id, reason}] }` → deletes them |

Entry envelope:

```json
{
  "id": "uuid-v4",
  "type": "task | transaction | workout",
  "createdAt": "2026-12-21T17:30:00+05:30",
  "source": "ira",
  "payload": { }
}
```

## Security notes

- Two separate keys: a leaked app key cannot inject entries; a leaked write
  key cannot read your data.
- CORS allows any origin in v1; every route still requires a Bearer key and
  no cookies are used. Tighten `Access-Control-Allow-Origin` in
  `src/index.js` to your app origin if you prefer.
- Rotate keys any time with `wrangler secret put ...` again, then update
  Life OS Settings (read key) / Ira's secure storage (write key).
- Payload encryption (AES-GCM) is a planned phase 2, not included yet.
