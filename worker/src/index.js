// Ira Sync Bridge — Cloudflare Worker
// A tiny private inbox between Ira (write-only) and Life OS (read/ack-only).
// Entries live in Workers KV until the app collects them, max 7 days (TTL).
//
// Secrets (set with `wrangler secret put`, never commit real values):
//   IRA_WRITE_KEY  — Ira uses this to POST /inbox. Cannot read.
//   APP_READ_KEY   — Life OS uses this to GET /inbox and POST /inbox/ack.
//                    Cannot write new entries.
// Binding:
//   INBOX          — Workers KV namespace.

const TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const MAX_BODY_BYTES = 64 * 1024;
const MAX_ACK_IDS = 200;
const ENTRY_PREFIX = 'entry:';

// CORS: v1 allows any origin because every route requires a Bearer key and
// no cookies are involved. Tighten to the app origin if you prefer.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

// Constant-time-ish comparison so key checks don't leak length/prefix timing.
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorized(request, expectedKey) {
  if (!expectedKey) return false;
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return !!match && safeEqual(match[1].trim(), expectedKey);
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new Error('payload_too_large');
  return JSON.parse(text);
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function validateEntry(entry) {
  if (!isPlainObject(entry)) return 'entry must be an object';
  if (typeof entry.id !== 'string' || entry.id.length < 8 || entry.id.length > 128) return 'id must be a string (8-128 chars)';
  if (typeof entry.type !== 'string' || !entry.type) return 'type is required';
  if (typeof entry.createdAt !== 'string' || Number.isNaN(Date.parse(entry.createdAt))) return 'createdAt must be an ISO date string';
  if (entry.source !== undefined && typeof entry.source !== 'string') return 'source must be a string';
  if (!isPlainObject(entry.payload)) return 'payload must be an object';
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/' && request.method === 'GET') {
      return json({ ok: true, service: 'lifeos-ira-bridge' });
    }

    if (!env.INBOX) return json({ error: 'INBOX KV binding is not configured' }, 500);

    // ── Ira writes an entry ──────────────────────────────────────────────
    if (url.pathname === '/inbox' && request.method === 'POST') {
      if (!authorized(request, env.IRA_WRITE_KEY)) return json({ error: 'unauthorized' }, 401);
      let entry;
      try {
        entry = await readJson(request);
      } catch (err) {
        return json({ error: err.message === 'payload_too_large' ? 'payload too large' : 'invalid JSON' }, 400);
      }
      const problem = validateEntry(entry);
      if (problem) return json({ error: problem }, 400);

      const stored = {
        id: entry.id,
        type: entry.type,
        createdAt: entry.createdAt,
        source: entry.source || 'ira',
        payload: entry.payload,
      };
      await env.INBOX.put(ENTRY_PREFIX + entry.id, JSON.stringify(stored), {
        expirationTtl: TTL_SECONDS,
      });
      return json({ ok: true, id: entry.id }, 201);
    }

    // ── Life OS reads pending entries ────────────────────────────────────
    if (url.pathname === '/inbox' && request.method === 'GET') {
      if (!authorized(request, env.APP_READ_KEY)) return json({ error: 'unauthorized' }, 401);
      const entries = [];
      let cursor;
      do {
        const page = await env.INBOX.list({ prefix: ENTRY_PREFIX, cursor });
        for (const key of page.keys) {
          const value = await env.INBOX.get(key.name);
          if (!value) continue;
          try { entries.push(JSON.parse(value)); } catch { /* skip corrupt value */ }
        }
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      entries.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      return json({ entries });
    }

    // ── Life OS acknowledges imported/rejected entries ───────────────────
    if (url.pathname === '/inbox/ack' && request.method === 'POST') {
      if (!authorized(request, env.APP_READ_KEY)) return json({ error: 'unauthorized' }, 401);
      let body;
      try {
        body = await readJson(request);
      } catch (err) {
        return json({ error: err.message === 'payload_too_large' ? 'payload too large' : 'invalid JSON' }, 400);
      }
      const ids = Array.isArray(body?.ids) ? body.ids : [];
      const rejected = Array.isArray(body?.rejected) ? body.rejected : [];
      const allIds = [...ids, ...rejected.map(r => r?.id)]
        .filter(id => typeof id === 'string' && id.length > 0)
        .slice(0, MAX_ACK_IDS);
      await Promise.all(allIds.map(id => env.INBOX.delete(ENTRY_PREFIX + id)));
      return json({ ok: true, deleted: allIds.length });
    }

    return json({ error: 'not found' }, 404);
  },
};
