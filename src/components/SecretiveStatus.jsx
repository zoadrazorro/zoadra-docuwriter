// Live Secretive (Apple Secure Enclave) connection status, shared by the Git panel and the splash settings.
// `secretive` comes from GET /api/git/ssh-keys: { installed, agentRunning, keyCount }.
export function RescanKeysButton({ onRescan, busy }) {
  return (
    <button
      type="button"
      className="btn btn-sm shrink-0"
      disabled={Boolean(busy)}
      onClick={onRescan}
      title="Ask Secretive's agent and ~/.ssh/ for signing keys again"
    >
      ↻ Rescan Keys
    </button>
  );
}

export default function SecretiveStatus({ secretive, keys = [], activeKeyPath = '', onSwitch, busy }) {
  if (!secretive) return null;
  const liveKeys = keys.filter((k) => k.source === 'secretive' && k.live);
  const activeIsSecretive = keys.some((k) => k.pubPath === activeKeyPath && k.source === 'secretive');

  if (secretive.agentRunning && secretive.keyCount > 0) {
    const n = secretive.keyCount;
    return (
      <div className="space-y-1.5 rounded border border-verdigris-400/40 bg-verdigris-500/10 p-2 text-[11px] leading-relaxed text-verdigris-300">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>✓ Secretive connected — {n} Secure Enclave key{n === 1 ? '' : 's'} detected</strong>
          {!activeIsSecretive && liveKeys[0] && onSwitch && (
            <button
              type="button"
              className="btn-green btn-sm"
              disabled={Boolean(busy)}
              onClick={() => onSwitch(liveKeys[0].pubPath)}
              title={liveKeys[0].name}
            >
              🛡️ Switch to Secretive Key
            </button>
          )}
        </div>
        <p className="text-parchment-300">
          In Secretive, turn on <strong>Require Authentication</strong> for the key so every signature needs Touch ID.
          Then register its .pub on GitHub as a <strong>Signing Key</strong> (Settings → SSH and GPG keys → New SSH key → Key type: Signing Key).
        </p>
      </div>
    );
  }
  if (secretive.agentRunning) {
    return (
      <div className="rounded border border-brass-500/35 bg-brass-600/10 p-2 text-[11px] leading-relaxed text-brass-200">
        Secretive is running but has no keys yet. Create a key in Secretive with <strong>Require Authentication</strong> turned on, then click ↻ Rescan Keys.
      </div>
    );
  }
  if (secretive.installed) {
    return (
      <div className="rounded border border-brass-500/35 bg-brass-600/10 p-2 text-[11px] leading-relaxed text-brass-200">
        Secretive is installed but its agent is not running. Open Secretive, then click ↻ Rescan Keys.
      </div>
    );
  }
  return null;
}
