// ─────────────────────────────────────────────────────────────
// Ira Sync Bridge — entry envelope types
// Ira queues entries in a private Cloudflare Worker inbox; Life OS
// pulls them on open, imports them into local IndexedDB, then acks
// so the Worker deletes them. See worker/README.md.
// ─────────────────────────────────────────────────────────────

export type BridgeEntryType = 'task' | 'transaction' | 'workout';

export interface BridgeEntry {
  /** UUID — makes imports idempotent. */
  id: string;
  type: string; // BridgeEntryType today; unknown types are rejected, not crashed on
  createdAt: string; // ISO datetime
  source?: string; // 'ira'
  payload: Record<string, unknown>;
}

export interface BridgeSyncResult {
  status: 'disabled' | 'not-configured' | 'ok' | 'error';
  imported: number;
  rejected: { id: string; reason: string }[];
  skippedDuplicates: number;
  error?: string;
}

// Settings keys (stored via the existing settings table / useSetting):
//   bridgeEnabled      boolean  — kill switch, default false
//   bridgeUrl          string   — Worker base URL, no trailing slash needed
//   bridgeAppReadKey   string   — APP_READ_KEY only, never the write key
//   bridgeLastSyncAt   string   — ISO datetime of last successful pull
//   bridgeLastError    string   — last error / rejection summary, '' when clean
//   bridgeImportedIds  string[] — capped idempotency log
export const BRIDGE_IMPORTED_IDS_CAP = 500;
