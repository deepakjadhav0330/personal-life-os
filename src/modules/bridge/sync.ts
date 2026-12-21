import { db, getSetting } from '../../db/database';
import { importBridgeEntry } from './importers';
import { BRIDGE_IMPORTED_IDS_CAP } from './types';
import type { BridgeEntry, BridgeSyncResult } from './types';

// Pull pending entries from the bridge Worker, import them into Dexie in a
// single transaction, then ack so the Worker deletes them. If the ack fails,
// entries stay in the inbox and the next sync skips them as duplicates
// (imported-ids log) and acks again — imports are idempotent.

let inFlight: Promise<BridgeSyncResult> | null = null;
let started = false;

async function upsertSetting(key: string, value: unknown): Promise<void> {
  const row = await db.settings.where('key').equals(key).first();
  const now = new Date().toISOString();
  if (row?.id) {
    await db.settings.update(row.id, { value: JSON.stringify(value), updatedAt: now });
  } else {
    await db.settings.add({ key, value: JSON.stringify(value), updatedAt: now });
  }
}

function isBridgeEntry(v: unknown): v is BridgeEntry {
  if (v === null || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return typeof e.id === 'string' && typeof e.type === 'string'
    && e.payload !== null && typeof e.payload === 'object';
}

export async function syncBridge(options?: { force?: boolean }): Promise<BridgeSyncResult> {
  if (inFlight) return inFlight;
  inFlight = doSync(options).finally(() => { inFlight = null; });
  return inFlight;
}

async function doSync(options?: { force?: boolean }): Promise<BridgeSyncResult> {
  const empty: BridgeSyncResult = { status: 'ok', imported: 0, rejected: [], skippedDuplicates: 0 };
  try {
    const enabled = await getSetting<boolean>('bridgeEnabled', false);
    if (!enabled && !options?.force) return { ...empty, status: 'disabled' };

    const bridgeUrl = (await getSetting<string>('bridgeUrl', '')).trim().replace(/\/+$/, '');
    const readKey = (await getSetting<string>('bridgeAppReadKey', '')).trim();
    if (!bridgeUrl || !readKey) return { ...empty, status: 'not-configured' };

    const headers = { Authorization: `Bearer ${readKey}` };
    const res = await fetch(`${bridgeUrl}/inbox`, { headers });
    if (!res.ok) throw new Error(`Bridge returned ${res.status} — check the URL and read key`);
    const body = (await res.json()) as { entries?: unknown };
    const entries = Array.isArray(body.entries) ? body.entries.filter(isBridgeEntry) : [];

    const result: BridgeSyncResult = { ...empty, rejected: [] };
    const ackIds: string[] = [];

    await db.transaction(
      'rw',
      [db.settings, db.tasks, db.transactions, db.workouts, db.workoutSets],
      async () => {
        const importedIds = await getSetting<string[]>('bridgeImportedIds', []);
        const seen = new Set(importedIds);

        for (const entry of entries) {
          if (seen.has(entry.id)) {
            result.skippedDuplicates++;
            ackIds.push(entry.id);
            continue;
          }
          try {
            await importBridgeEntry(entry);
            seen.add(entry.id);
            ackIds.push(entry.id);
            result.imported++;
          } catch (err) {
            result.rejected.push({
              id: entry.id,
              reason: err instanceof Error ? err.message : 'import failed',
            });
          }
        }

        const capped = [...seen].slice(-BRIDGE_IMPORTED_IDS_CAP);
        await upsertSetting('bridgeImportedIds', capped);
        await upsertSetting('bridgeLastSyncAt', new Date().toISOString());
        await upsertSetting(
          'bridgeLastError',
          result.rejected.length
            ? `${result.rejected.length} entr${result.rejected.length === 1 ? 'y' : 'ies'} rejected: ${result.rejected[0].reason}`
            : '',
        );
      },
    );

    if (ackIds.length || result.rejected.length) {
      const ackRes = await fetch(`${bridgeUrl}/inbox/ack`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ackIds, rejected: result.rejected }),
      });
      if (!ackRes.ok) {
        // Entries remain in the inbox; next sync dedupes and re-acks.
        console.warn('[bridge] ack failed', ackRes.status);
      }
    }

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Bridge sync failed';
    console.warn('[bridge]', message);
    try { await upsertSetting('bridgeLastError', message); } catch { /* settings unavailable */ }
    return { ...empty, status: 'error', error: message };
  }
}

/**
 * Start automatic syncing: once on app open, then whenever the app
 * returns to the foreground. No-op work happens when the bridge is
 * disabled in Settings (the kill switch). Returns a cleanup function.
 */
export function startBridgeSync(): () => void {
  if (started) return () => {};
  started = true;

  void syncBridge();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') void syncBridge();
  };
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    started = false;
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
