import { useState } from 'react';
import { GlassCard, Button, Input, Toggle } from '../../components/ui';
import { useSetting } from '../../hooks/useSetting';
import { toast } from '../../stores/useToastStore';
import { RefreshCw } from 'lucide-react';
import { syncBridge } from './sync';

/**
 * Settings UI for the Ira Sync Bridge. Stores only the app read key —
 * the write key never belongs in the app. Disabled by default.
 */
export function BridgeSettingsSection() {
  const [enabled, setEnabled] = useSetting<boolean>('bridgeEnabled', false);
  const [bridgeUrl, setBridgeUrl] = useSetting<string>('bridgeUrl', '');
  const [readKey, setReadKey] = useSetting<string>('bridgeAppReadKey', '');
  const [lastSyncAt] = useSetting<string>('bridgeLastSyncAt', '');
  const [lastError] = useSetting<string>('bridgeLastError', '');
  const [syncing, setSyncing] = useState(false);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const result = await syncBridge({ force: true });
      if (result.status === 'not-configured') {
        toast.error('Add the bridge URL and read key first');
      } else if (result.status === 'error') {
        toast.error(result.error ?? 'Bridge sync failed');
      } else if (result.imported > 0) {
        toast.success(`Imported ${result.imported} ${result.imported === 1 ? 'entry' : 'entries'} from Ira`);
      } else {
        toast.success('Bridge checked — nothing new');
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <GlassCard>
      <p className="text-[11px] font-semibold text-content-muted uppercase tracking-widest mb-3">
        Ira Sync Bridge
      </p>
      <div className="flex flex-col gap-3">
        <Toggle
          checked={enabled}
          onChange={v => void setEnabled(v)}
          label="Let Ira log into Life OS"
          description="Pulls entries Ira queued (tasks, expenses, workouts) when the app opens. Off by default."
        />
        <Input
          label="Bridge URL"
          value={bridgeUrl}
          onChange={e => void setBridgeUrl(e.target.value)}
          placeholder="https://lifeos-ira-bridge.<you>.workers.dev"
          helper="Your Cloudflare Worker URL — see worker/README.md"
          autoComplete="off"
          autoCapitalize="none"
        />
        <Input
          label="App Read Key"
          type="password"
          value={readKey}
          onChange={e => void setReadKey(e.target.value)}
          placeholder="APP_READ_KEY"
          helper="Read-only key. Never paste the write key here."
          autoComplete="off"
          autoCapitalize="none"
        />
        <Button
          variant="secondary"
          leftIcon={<RefreshCw size={14} />}
          onClick={handleSyncNow}
          loading={syncing}
          fullWidth
        >
          Sync Now
        </Button>
        <p className="text-[11px] text-content-muted leading-relaxed">
          {lastSyncAt
            ? `Last synced ${new Date(lastSyncAt).toLocaleString()}`
            : 'Not synced yet.'}
          {lastError ? ` · ${lastError}` : ''}
        </p>
      </div>
    </GlassCard>
  );
}
