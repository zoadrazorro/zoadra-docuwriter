import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, Link } from 'react-router-dom';
import { AppProvider, useApp } from './store.jsx';
import { api } from './api.js';
import WriteSplash from './components/WriteSplash.jsx';
import WriteStudio from './components/WriteStudio.jsx';

function FirstRunPresenceModal() {
  const { config, presence, saveConfig, notify } = useApp();
  const [requireTouchId, setRequireTouchId] = useState(true);
  const [fallbackMode, setFallbackMode] = useState('macos-passcode');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!config) return;
    setRequireTouchId(presence.available ? true : Boolean(config.requireTouchId));
    setFallbackMode(config.presenceFallbackMode || (presence.platform === 'darwin' ? 'macos-passcode' : 'custom-password'));
  }, [config, presence.available, presence.platform]);

  if (!config || config.presenceConfigured) return null;

  const handleTestTouchId = async () => {
    setTesting(true);
    try {
      await api.presenceTest({ useFallback: false });
      notify('Touch ID verified! Your Mac fingerprint sensor is ready.');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (requireTouchId && fallbackMode === 'custom-password') {
      if (pw.length < 8) {
        notify('Custom backup password must be at least 8 characters.', 'error');
        return;
      }
      if (pw !== pw2) {
        notify('Backup passwords do not match.', 'error');
        return;
      }
    }
    setSaving(true);
    try {
      await saveConfig({
        requireTouchId,
        presenceFallbackMode: fallbackMode,
        ...(fallbackMode === 'custom-password' && pw ? { backupPassword: pw } : {}),
        presenceConfigured: true,
      });
      notify(requireTouchId ? 'Touch ID Author Presence enabled for new manuscripts.' : 'Author Presence preferences saved.');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/90 p-4 backdrop-blur-sm">
      <form onSubmit={handleSave} className="panel hud w-full max-w-lg space-y-4 p-6">
        <div>
          <div className="hud-title">First-Run Setup · Physical Author Presence</div>
          <h2 className="mt-1 font-display text-xl text-brass-100">Touch ID Commit Verification</h2>
          <p className="mt-1 text-xs leading-relaxed text-parchment-300">
            Require a fresh <strong className="text-aether-200">macOS Touch ID fingerprint</strong> (no password shortcut) before signing each manuscript commit—creating a verifiable record that you were physically at your Mac.
          </p>
        </div>

        <div className={`rounded border px-3 py-2 font-mono text-[11px] ${
          presence.available
            ? 'border-verdigris-400/40 bg-verdigris-500/10 text-verdigris-300'
            : 'border-brass-500/40 bg-brass-600/10 text-brass-200'
        }`}>
          {presence.available
            ? `✓ ${presence.biometry === 'touchID' ? 'macOS Touch ID' : presence.biometry} detected and ready on this Mac`
            : `○ Biometrics unavailable (${presence.reason || 'non-Touch-ID host'})`}
        </div>

        <label className="flex items-start gap-2.5 rounded border border-void-600 bg-void-950/60 p-3 text-xs text-parchment-100">
          <input
            type="checkbox"
            className="mt-0.5 accent-aura-500"
            checked={requireTouchId}
            onChange={(e) => setRequireTouchId(e.target.checked)}
          />
          <span>
            <strong>Require Touch ID fingerprint on every commit</strong>
            <span className="mt-0.5 block text-[11px] text-parchment-400">
              Normal commits prompt strictly for your fingerprint (zero reuse window, no password button) and stamp <code className="text-aether-300">Author-Presence: macOS-Touch-ID</code>.
            </span>
          </span>
        </label>

        {requireTouchId && (
          <div className="space-y-2.5 rounded border border-void-600 bg-void-950/60 p-3 text-xs">
            <div className="font-mono text-[10px] uppercase tracking-widest text-brass-300">
              Emergency Fallback (if Touch ID scanner ever fails)
            </div>
            <label className="flex items-start gap-2 text-parchment-200">
              <input
                type="radio"
                name="firstRunFallback"
                checked={fallbackMode === 'macos-passcode'}
                onChange={() => setFallbackMode('macos-passcode')}
              />
              <span>
                <strong>macOS Lock Screen Password (Recommended)</strong>
                <span className="block text-[11px] text-parchment-400">
                  Verified natively by macOS only when you explicitly click the scanner fallback—Docuwriter never sees or stores your Mac password.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-parchment-200">
              <input
                type="radio"
                name="firstRunFallback"
                checked={fallbackMode === 'custom-password'}
                onChange={() => setFallbackMode('custom-password')}
              />
              <span>
                <strong>Custom Docuwriter Backup Password</strong>
                <span className="block text-[11px] text-parchment-400">
                  Stored locally outside all repos as a salted scrypt hash in <code className="text-aether-300">~/.zoadra-docuwriter/config.json</code>.
                </span>
              </span>
            </label>
            {fallbackMode === 'custom-password' && (
              <div className="grid gap-2 pt-1 sm:grid-cols-2">
                <input
                  type="password"
                  className="input py-1 text-xs"
                  placeholder="Backup password (8+ chars)"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                  required
                />
                <input
                  type="password"
                  className="input py-1 text-xs"
                  placeholder="Confirm backup password"
                  value={pw2}
                  onChange={(e) => setPw2(e.target.value)}
                  required
                />
              </div>
            )}
            <label className="flex items-start gap-2 text-parchment-300">
              <input
                type="radio"
                name="firstRunFallback"
                checked={fallbackMode === 'none'}
                onChange={() => setFallbackMode('none')}
              />
              <span>No fallback (strictly Touch ID only)</span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {presence.available ? (
            <button type="button" className="btn btn-sm" disabled={testing || saving} onClick={handleTestTouchId}>
              {testing ? 'Waiting for Touch ID…' : '👆 Test Touch ID Now'}
            </button>
          ) : <span />}
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save & Continue'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Shell() {
  const { toast, wikiStatus, config } = useApp();
  return (
    <div className="relative min-h-screen bg-void-950 text-parchment-200">
      <div className="starfield" aria-hidden />
      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-brass-500/20 bg-void-900/90 px-3 py-1.5 backdrop-blur-md">
          <Link to="/" className="flex items-center gap-2">
            <img src="/quill.svg" alt="" className="h-6 w-6" />
            <span className="bg-gradient-to-b from-brass-100 to-brass-500 bg-clip-text font-display text-sm font-bold tracking-[0.28em] text-transparent sm:text-base">
              ZOADRA DOCUWRITER
            </span>
          </Link>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
            {config?.requireTouchId && (
              <span
                title="Touch ID fingerprint verification is enabled by default for commits"
                className="hidden items-center gap-1 rounded-full border border-aether-400/40 bg-aether-700/15 px-2 py-0.5 text-aether-200 md:inline-flex"
              >
                👆 Touch ID On
              </span>
            )}
            <span
              title={wikiStatus.connected ? `External wiki connected at ${wikiStatus.url}` : 'External reference wiki offline or disabled'}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${
                wikiStatus.connected
                  ? 'border-verdigris-400/50 bg-verdigris-500/10 text-verdigris-300'
                  : 'border-void-500 bg-void-800/70 text-parchment-400'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${wikiStatus.connected ? 'bg-verdigris-400 shadow-[0_0_6px_#4bbf94]' : 'bg-void-500'}`} />
              <span className="hidden sm:inline">{wikiStatus.connected ? `Wiki Hook · ${wikiStatus.pageCount.toLocaleString()} pages` : 'Standalone Mode'}</span>
              <span className="sm:hidden">{wikiStatus.connected ? 'Wiki On' : 'Offline'}</span>
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 px-2 py-2 sm:px-3">
          <Routes>
            <Route path="/" element={<WriteSplash />} />
            <Route path="/m/:project" element={<WriteStudio />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

      <FirstRunPresenceModal />

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-md border px-4 py-2 text-sm shadow-panel ${toast.kind === 'error' ? 'border-ember-500/60 bg-rust-700/95 text-ember-300' : 'border-aether-400/50 bg-void-800/95 text-aether-100'}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
