import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import SecretiveStatus, { RescanKeysButton } from './SecretiveStatus.jsx';

function DiffViewer({ title, subtitle, diff, onClose }) {
  const lines = useMemo(() => String(diff || '').replace(/\r\n/g, '\n').split('\n'), [diff]);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(diff || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/85 p-3 backdrop-blur-sm sm:p-6" onClick={onClose}>
      <div className="panel hud flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-void-600 pb-2">
          <div className="min-w-0 flex-1">
            <div className="hud-title truncate">{title}</div>
            {subtitle && <div className="mt-0.5 truncate font-mono text-[11px] text-parchment-400">{subtitle}</div>}
          </div>
          <div className="flex shrink-0 gap-1.5">
            <button type="button" className="btn btn-sm" onClick={copy}>{copied ? 'Copied ✓' : 'Copy Diff'}</button>
            <button type="button" className="btn-primary btn-sm" onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto rounded border border-void-600 bg-void-950 font-mono text-xs leading-relaxed">
          {!diff || !diff.trim() ? (
            <div className="p-6 text-center text-parchment-400">No textual diff to display.</div>
          ) : (
            <pre className="m-0 p-3">
              {lines.map((line, i) => {
                let cls = 'text-parchment-300';
                if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git') || line.startsWith('commit ')) {
                  cls = 'font-semibold text-brass-200';
                } else if (line.startsWith('Good "git" signature') || line.startsWith('Drafting-') || line.startsWith('Author-Presence:') || line.startsWith('RFC3161-')) {
                  cls = line.includes('mismatch') ? 'text-ember-300 font-semibold' : 'text-verdigris-300';
                } else if (line.startsWith('@@')) {
                  cls = 'bg-aether-700/20 text-aether-300';
                } else if (line.startsWith('+')) {
                  cls = 'bg-verdigris-500/15 text-verdigris-300';
                } else if (line.startsWith('-')) {
                  cls = 'bg-rust-700/35 text-ember-300';
                }
                return (
                  <div key={i} className={`whitespace-pre-wrap break-words px-1.5 ${cls}`}>
                    {line || ' '}
                  </div>
                );
              })}
            </pre>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
};

export default function GitPanel({
  project,
  meta,
  status,
  onRefresh,
  onUpdateMeta,
  flushSave,
  notify,
  sessionDelta = 0,
  telemetry = null,
  onResetTelemetry,
}) {
  const { config, presence, saveConfig } = useApp();
  const [tab, setTab] = useState('changes');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [stageAllOnCommit, setStageAllOnCommit] = useState(true);
  const [log, setLog] = useState([]);
  const [loadingLog, setLoadingLog] = useState(false);
  const [diffModal, setDiffModal] = useState(null);
  const [fallbackModal, setFallbackModal] = useState(null); // { andPush, reason }
  const [fallbackPw, setFallbackPw] = useState('');

  // Remote, Identity & SSH Signing inputs
  const [repoName, setRepoName] = useState('');
  const [repoDesc, setRepoDesc] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [idName, setIdName] = useState('');
  const [idEmail, setIdEmail] = useState('');
  const [sshKeys, setSshKeys] = useState([]);
  const [secretive, setSecretive] = useState(null);
  const [selectedKey, setSelectedKey] = useState('');
  const [saveSigningDefault, setSaveSigningDefault] = useState(true);
  const [keygenOpen, setKeygenOpen] = useState(false);
  const [keygenPw, setKeygenPw] = useState('');
  const [keygenPw2, setKeygenPw2] = useState('');

  useEffect(() => {
    setRepoName(meta?.repoSlug || status?.suggestedRepo || '');
    setRepoDesc(meta?.description || `Private manuscript repository for ${meta?.name || project}`);
  }, [meta?.repoSlug, meta?.description, meta?.name, project, status?.suggestedRepo]);

  useEffect(() => {
    setRemoteUrl(status?.remote || '');
    setIdName(status?.identity?.name || '');
    setIdEmail(status?.identity?.email || '');
  }, [status?.remote, status?.identity?.name, status?.identity?.email]);

  useEffect(() => {
    if ((status?.stagedCount || 0) > 0) setStageAllOnCommit(false);
    else setStageAllOnCommit(true);
  }, [status?.stagedCount]);

  const loadSshKeys = useCallback(async () => {
    try {
      const r = await api.gitSshKeys();
      setSshKeys(r.keys || []);
      setSecretive(r.secretive || null);
      setSelectedKey((cur) => cur || status?.signing?.keyPath || r.defaultKey || r.keys?.[0]?.pubPath || '');
      return r;
    } catch { return null; }
  }, [status?.signing?.keyPath]);

  useEffect(() => {
    if (tab === 'remote') {
      loadSshKeys();
      if (!status?.gh) onRefresh?.(true);
    }
  }, [tab, loadSshKeys, status?.gh, onRefresh]);

  const loadLog = useCallback(async () => {
    if (!status?.isRepo) { setLog([]); return; }
    setLoadingLog(true);
    try {
      setLog(await api.gitLog(project, 60));
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setLoadingLog(false);
    }
  }, [project, status?.isRepo, notify]);

  useEffect(() => {
    if (tab === 'log' && status?.isRepo) loadLog();
  }, [tab, status?.isRepo, status?.totalCommits, loadLog]);

  const runAction = async (label, fn) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleInit = () => runAction('Initializing Git…', async () => {
    await flushSave?.();
    await api.gitInit(project, { authorName: idName || meta?.author || '', authorEmail: idEmail || '' });
    await onRefresh(true);
    notify('Private manuscript Git repository initialized on branch main.');
  });

  const handleToggleStage = (file) => runAction('Updating stage…', async () => {
    await flushSave?.();
    if (file.staged && !file.unstaged) {
      await api.gitUnstage(project, [file.path], false);
    } else {
      await api.gitStage(project, [file.path], false);
    }
    await onRefresh(false);
  });

  const handleStageAll = () => runAction('Staging all…', async () => {
    await flushSave?.();
    await api.gitStage(project, [], true);
    await onRefresh(false);
  });

  const handleUnstageAll = () => runAction('Unstaging…', async () => {
    await api.gitUnstage(project, [], true);
    await onRefresh(false);
  });

  const inspectFileDiff = (file) => runAction('Loading diff…', async () => {
    await flushSave?.();
    const wantStaged = !file.unstaged && file.staged;
    const res = await api.gitDiff(project, file.path, wantStaged);
    setDiffModal({
      title: file.path,
      subtitle: file.untracked ? 'New untracked file' : wantStaged ? 'Staged diff' : 'Working tree diff',
      diff: res.diff,
    });
  });

  const inspectAllDiff = () => runAction('Loading full diff…', async () => {
    await flushSave?.();
    const [unstaged, staged] = await Promise.all([
      api.gitDiff(project, '', false),
      api.gitDiff(project, '', true),
    ]);
    const parts = [];
    if (staged.diff?.trim()) parts.push(`# --- STAGED CHANGES ---\n${staged.diff.trim()}`);
    if (unstaged.diff?.trim()) parts.push(`# --- UNSTAGED CHANGES ---\n${unstaged.diff.trim()}`);
    for (const f of (status?.files || []).filter((x) => x.untracked)) {
      const u = await api.gitDiff(project, f.path, false);
      if (u.diff?.trim()) parts.push(u.diff.trim());
    }
    setDiffModal({
      title: `All pending changes · ${meta?.name || project}`,
      subtitle: `${status?.files?.length || 0} changed file(s)`,
      diff: parts.join('\n\n'),
    });
  });

  const inspectCommit = (c) => runAction('Loading commit…', async () => {
    const res = await api.gitShowCommit(project, c.hash);
    setDiffModal({
      title: `${c.shortHash} — ${c.subject}`,
      subtitle: `${c.author} · ${fmtDate(c.date)}${c.signed ? ' · SSH Signed' : ''}${c.stat ? ` · ${c.stat}` : ''}`,
      diff: res.diff,
    });
  });

  const autoFillMessage = () => {
    const files = status?.files || [];
    const mdFiles = files.filter((f) => f.path.endsWith('.md') && f.path !== 'README.md');
    const names = mdFiles.slice(0, 3).map((f) => f.path.split('/').pop().replace(/\.md$/, ''));
    const deltaStr = sessionDelta > 0 ? ` (+${sessionDelta} words)` : sessionDelta < 0 ? ` (${sessionDelta} words)` : '';
    if (names.length === 1 && mdFiles.length === 1) {
      setMessage(`Draft & revise "${names[0]}"${deltaStr}`);
    } else if (names.length > 0) {
      const more = mdFiles.length > 3 ? ` +${mdFiles.length - 3} more` : '';
      setMessage(`Update ${names.join(', ')}${more}${deltaStr}`);
    } else if (files.length > 0) {
      setMessage(`Update manuscript files (${files.length} changed)${deltaStr}`);
    } else {
      setMessage(`Drafting checkpoint${deltaStr}`);
    }
  };

  const includeTelemetry = meta?.includeTelemetry !== false;
  const strictTelemetry = Boolean(meta?.strictTelemetry);
  const enableRfc3161 = meta?.enableRfc3161 !== false;
  const isHardwareKey = Boolean(status?.signing?.sshReady && status?.signing?.hardwareBacked);
  const requireTouchId = meta?.requireTouchId !== undefined ? Boolean(meta.requireTouchId) : Boolean(config?.requireTouchId);
  const fallbackMode = config?.presenceFallbackMode || 'macos-passcode';

  const handleCommit = async (andPush = false, opts = {}) => {
    const label = opts.useFallback
      ? 'Verifying emergency fallback & committing…'
      : isHardwareKey
        ? 'Waiting for hardware biometric key signature…'
        : requireTouchId
          ? (andPush ? 'Waiting for Touch ID to commit & push…' : 'Waiting for Touch ID fingerprint…')
          : (andPush ? 'Committing & pushing…' : 'Committing…');
    setBusy(label);
    try {
      await flushSave?.();
      const payloadTelemetry = includeTelemetry && telemetry
        ? { ...telemetry, wordDelta: sessionDelta }
        : null;
      const res = await api.gitCommit(project, {
        message: message.trim(),
        stageAll: stageAllOnCommit,
        telemetry: payloadTelemetry,
        useFallback: Boolean(opts.useFallback),
        backupPassword: opts.backupPassword || '',
        rfc3161: enableRfc3161,
      });
      setMessage('');
      setFallbackModal(null);
      setFallbackPw('');
      onResetTelemetry?.();
      const tags = [
        isHardwareKey ? 'hardware signed' : (requireTouchId ? (opts.useFallback ? 'fallback verified' : 'app Touch ID') : ''),
        !isHardwareKey && res.commit?.signed ? 'SSH signed' : '',
        res.timestamp?.ok ? 'RFC 3161 stamped' : '',
        res.consistency === 'mismatch' ? '⚠ diff mismatch' : '',
      ].filter(Boolean).join(' · ');
      const suffix = tags ? ` (${tags})` : '';
      if (andPush) {
        await api.gitPush(project);
        notify(`Committed ${res.commit?.shortHash || ''}${suffix} and pushed to private remote.`);
      } else {
        notify(`Committed ${res.commit?.shortHash || ''}${suffix}: ${res.commit?.subject || 'Saved'}`);
      }
      await onRefresh(false);
      if (tab === 'log') loadLog();
    } catch (e) {
      if ((e.code === 'TOUCHID_FAILED' || e.code === 'TOUCHID_UNAVAILABLE') && fallbackMode !== 'none' && !isHardwareKey) {
        setFallbackModal({ andPush, error: e.message });
      } else {
        notify(e.message, 'error');
      }
    } finally {
      setBusy('');
    }
  };

  const handleStampCommit = (e, hash) => {
    e.stopPropagation();
    runAction('Requesting RFC 3161 external timestamp…', async () => {
      const res = await api.gitTimestamp(project, hash);
      if (!res.ok) throw new Error(res.error || 'RFC 3161 timestamp request failed.');
      notify(`Attached RFC 3161 timestamp (${res.genTime || 'granted'}) to ${hash.slice(0, 7)}.`);
      await loadLog();
    });
  };

  const handlePush = () => runAction('Pushing to remote…', async () => {
    await api.gitPush(project);
    await onRefresh(false);
    notify('Pushed manuscript history to remote.');
  });

  const handleCreatePrivateGithub = (e) => {
    e.preventDefault();
    runAction('Creating private GitHub repo…', async () => {
      await flushSave?.();
      const res = await api.gitCreatePrivateGithub(project, {
        repoName: repoName.trim() || meta?.repoSlug || project,
        description: repoDesc.trim(),
        push: true,
      });
      await onUpdateMeta?.({ repoSlug: res.repo });
      await onRefresh(true);
      notify(`Created PRIVATE GitHub repository “${res.repo}” and pushed history.`);
    });
  };

  const handleSaveRemote = (e) => {
    e.preventDefault();
    runAction('Saving remote…', async () => {
      await api.gitSetRemote(project, remoteUrl.trim());
      await onRefresh(false);
      notify('Git remote updated.');
    });
  };

  const handleSaveIdentity = (e) => {
    e.preventDefault();
    runAction('Saving Git identity…', async () => {
      await api.gitIdentity(project, { name: idName.trim(), email: idEmail.trim() });
      await onRefresh(false);
      notify('Local Git author identity updated for this manuscript.');
    });
  };

  const handleGenerateKey = (e) => {
    e.preventDefault();
    if (keygenPw.length < 8) { notify('Passphrase must be at least 8 characters.', 'error'); return; }
    if (keygenPw !== keygenPw2) { notify('Passphrases do not match.', 'error'); return; }
    runAction('Generating passphrase-protected Ed25519 SSH key…', async () => {
      const res = await api.gitSshKeygen({ email: idEmail.trim(), passphrase: keygenPw, saveAsDefault: true });
      setSshKeys(res.keys || []);
      setSelectedKey(res.pubPath);
      setKeygenOpen(false);
      setKeygenPw('');
      setKeygenPw2('');
      await api.gitSigning(project, { enabled: true, keyPath: res.pubPath, email: idEmail.trim() });
      await onRefresh(false);
      notify(res.message);
    });
  };

  const handleApplySigning = (enabled, keyPath = selectedKey) => runAction(enabled ? 'Enabling SSH signing…' : 'Disabling SSH signing…', async () => {
    await api.gitSigning(project, { enabled, keyPath, email: idEmail.trim() });
    if (saveSigningDefault) {
      await saveConfig({ sshSigningEnabled: enabled, sshSigningKey: enabled ? keyPath : '' });
    }
    await onRefresh(false);
    const isEnclave = sshKeys.some((k) => k.pubPath === keyPath && k.source === 'secretive');
    notify(!enabled
      ? 'SSH commit signing disabled for this manuscript.'
      : isEnclave
        ? 'SSH commit signing enabled with Apple Secure Enclave (Secretive). The private key never leaves the Secure Enclave.'
        : 'SSH commit signing enabled (private key stays strictly in ~/.ssh/).');
  });

  const handleRescanKeys = () => runAction('Rescanning signing keys…', async () => {
    const r = await loadSshKeys();
    if (!r) throw new Error('Could not rescan signing keys.');
    const sec = r.secretive || {};
    notify(sec.agentRunning
      ? `Secretive connected — ${sec.keyCount} Secure Enclave key${sec.keyCount === 1 ? '' : 's'} detected.`
      : sec.installed ? 'Secretive is installed but not running. Open Secretive and rescan.' : `Found ${(r.keys || []).length} signing key(s).`);
  });

  const handleSwitchToSecretive = (keyPath) => {
    setSelectedKey(keyPath);
    handleApplySigning(true, keyPath);
  };

  const handleRegisterGithubKey = () => runAction('Registering public signing key on GitHub…', async () => {
    await api.gitSshRegisterGithub({ pubPath: selectedKey, title: 'Zoadra Docuwriter (Signing)' });
    notify('Public SSH signing key added to GitHub! Pushed signed commits will show the green Verified badge.');
  });

  const copySelectedPubKey = async () => {
    const k = sshKeys.find((x) => x.pubPath === selectedKey);
    if (!k?.publicKeyLine) return;
    try {
      await navigator.clipboard.writeText(k.publicKeyLine);
      notify('Copied public key (.pub) to clipboard — paste into GitHub Settings → SSH and GPG keys → Signing Key.');
    } catch { /* ignore */ }
  };

  const missingIdentity = status?.isRepo && (!status.identity?.name || !status.identity?.email);
  const files = status?.files || [];
  const canCommit = files.length > 0 && (stageAllOnCommit || (status?.stagedCount || 0) > 0);
  const activeMins = telemetry?.activeSeconds
    ? (telemetry.activeSeconds < 60 ? '<1m' : `${Math.round(telemetry.activeSeconds / 60)}m`)
    : '0m';

  if (!status) {
    return <div className="p-4 text-center font-mono text-xs text-parchment-400">Checking manuscript repository…</div>;
  }

  if (!status.isRepo) {
    return (
      <div className="space-y-3 p-3 text-sm">
        <div className="rounded-md border border-brass-500/35 bg-void-950/70 p-3">
          <div className="font-display text-base text-brass-200">Private Manuscript Git Repo</div>
          <p className="mt-1 text-xs leading-relaxed text-parchment-300">
            Initialize a standalone Git repository inside this manuscript folder. Every chapter and scene is stored as plain <code className="text-aether-300">.md</code> so publishers can audit your handwritten revision history line by line.
          </p>
          <p className="mt-1.5 font-mono text-[10px] text-parchment-400">
            Suggested private repo name: <span className="text-brass-200">{status.suggestedRepo}</span>
          </p>
          <button type="button" className="btn-primary btn-sm mt-3 w-full" disabled={Boolean(busy)} onClick={handleInit}>
            {busy || 'Initialize Private Git Repository'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col text-xs">
      {/* Repo header */}
      <div className="border-b border-void-600 bg-void-950/60 px-2.5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="rounded bg-aura-800/60 px-1.5 py-0.5 font-mono text-[10px] text-aura-200">⎇ {status.branch || 'main'}</span>
            <span className="font-mono text-[10px] text-parchment-400">{status.totalCommits} commits</span>
            {status.ahead > 0 && (
              <span className="rounded bg-aether-700/40 px-1.5 py-0.5 font-mono text-[10px] text-aether-200">↑{status.ahead}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {isHardwareKey ? (
              <span title={`Hardware-gated biometric signing (${status.signing.keyProviderLabel})`} className="rounded border border-verdigris-400/50 bg-verdigris-500/15 px-1.5 py-0.5 font-mono text-[9px] text-verdigris-300">
                🛡️ HW ID
              </span>
            ) : requireTouchId ? (
              <span title="App-level Touch ID gate enabled (software SSH key)" className="rounded border border-aether-400/40 bg-aether-700/15 px-1.5 py-0.5 font-mono text-[9px] text-aether-200">
                👆 App ID
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setTab('remote')}
              title={status.signing?.sshReady ? `SSH commit signing active (${status.signing.keyProviderLabel})` : 'Click to enable SSH commit signing for GitHub Verified badges'}
              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                status.signing?.sshReady
                  ? 'border-verdigris-400/40 bg-verdigris-500/10 text-verdigris-300'
                  : 'border-void-500 bg-void-900 text-parchment-400 hover:border-brass-400 hover:text-brass-200'
              }`}
            >
              {status.signing?.sshReady ? '🔑 Signed' : '🔑 Sign'}
            </button>
            {status.remote ? (
              <span title={status.remote} className="rounded border border-verdigris-400/40 bg-verdigris-500/10 px-1.5 py-0.5 font-mono text-[9px] text-verdigris-300">🔒 remote</span>
            ) : (
              <button type="button" onClick={() => setTab('remote')} className="rounded border border-brass-500/40 bg-brass-600/20 px-1.5 py-0.5 font-mono text-[9px] text-brass-200 hover:border-brass-300">
                + Remote
              </button>
            )}
            <button type="button" className="btn-ghost px-1 py-0.5 text-xs" title="Refresh Git status" disabled={Boolean(busy)} onClick={() => onRefresh(true)}>⟳</button>
          </div>
        </div>
        {busy && <div className="mt-1 font-mono text-[10px] text-aether-300">{busy}</div>}
      </div>

      {/* Sub-tabs */}
      <div className="flex border-b border-void-600">
        {[
          ['changes', `Changes${files.length ? ` (${files.length})` : ''}`],
          ['log', 'Audit Log'],
          ['remote', `Setup${!status.remote || !status.signing?.sshReady || missingIdentity ? ' •' : ''}`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex-1 px-1.5 py-1.5 font-mono text-[10px] uppercase tracking-wider ${
              tab === id ? 'border-b-2 border-aether-400 text-aether-200' : 'text-parchment-400 hover:text-parchment-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* CHANGES TAB */}
      {tab === 'changes' && (
        <div className="flex min-h-0 flex-1 flex-col space-y-3 overflow-y-auto p-2.5">
          {missingIdentity && (
            <div className="rounded border border-ember-500/50 bg-rust-700/25 p-2 text-[11px] text-ember-300">
              Git author name/email not configured yet.{' '}
              <button type="button" className="underline" onClick={() => setTab('remote')}>Configure in Setup</button>
            </div>
          )}

          {/* Auto-commit + Auto-push cadence */}
          <div className="space-y-1.5 rounded border border-void-600 bg-void-950/50 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-parchment-400" title="Automatically commit dirty .md files on a timer for fine-grained drafting cadence">
                Timed auto-commit
              </span>
              <select
                className="rounded border border-void-500 bg-void-900 px-1.5 py-0.5 font-mono text-[11px] text-parchment-100"
                value={Number(meta?.autoCommitMinutes || 0)}
                onChange={(e) => onUpdateMeta?.({ autoCommitMinutes: Number(e.target.value) })}
              >
                <option value={0}>Off (manual)</option>
                <option value={5}>Every 5 min</option>
                <option value={10}>Every 10 min</option>
                <option value={15}>Every 15 min</option>
                <option value={30}>Every 30 min</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-parchment-300" title="Pushes immediately after each auto-commit so GitHub records server-side receive timestamps">
              <input
                type="checkbox"
                className="accent-aura-500"
                disabled={!status.remote}
                checked={Boolean(meta?.autoPush && status.remote)}
                onChange={(e) => onUpdateMeta?.({ autoPush: e.target.checked })}
              />
              <span>
                Auto-push to private remote{!status.remote ? ' (link remote first)' : ''}
              </span>
            </label>
            {!isHardwareKey && (
              <label className="flex items-center gap-2 text-[11px] text-parchment-200" title="App-level macOS Touch ID check before committing with a software SSH key">
                <input
                  type="checkbox"
                  className="accent-aura-500"
                  checked={requireTouchId}
                  onChange={(e) => onUpdateMeta?.({ requireTouchId: e.target.checked })}
                />
                <span>👆 Require App Touch ID gate (software key)</span>
              </label>
            )}
            <label className="flex items-center gap-2 text-[11px] text-parchment-300" title="Attach an independent RFC 3161 cryptographic timestamp (FreeTSA/DigiCert) to each commit as a Git Note (refs/notes/rfc3161)">
              <input
                type="checkbox"
                className="accent-aura-500"
                checked={enableRfc3161}
                onChange={(e) => onUpdateMeta?.({ enableRfc3161: e.target.checked })}
              />
              <span>⏱ RFC 3161 external timestamp (Git Note)</span>
            </label>
          </div>

          {/* Non-invasive session telemetry preview + server consistency */}
          <div className="space-y-1.5 rounded border border-void-600 bg-void-950/50 p-2">
            <label className="flex items-center gap-2 text-[11px] text-parchment-200">
              <input
                type="checkbox"
                className="accent-aura-500"
                checked={includeTelemetry}
                onChange={(e) => onUpdateMeta?.({ includeTelemetry: e.target.checked })}
              />
              Attach server-checked telemetry trailers
            </label>
            {includeTelemetry && (
              <label className="flex items-center gap-2 text-[10px] text-parchment-400" title="Refuse to commit if staged .md prose adds significantly more characters than typed/pasted/dropped in Docuwriter">
                <input
                  type="checkbox"
                  className="accent-aura-500"
                  checked={strictTelemetry}
                  onChange={(e) => onUpdateMeta?.({ strictTelemetry: e.target.checked })}
                />
                Block commit if external edits cause diff mismatch
              </label>
            )}
            {includeTelemetry && telemetry && (
              <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-parchment-400">
                <span title="Typing keystrokes since last commit">⌨ {(telemetry.keystrokes || 0).toLocaleString()}</span>
                <span title="Backspace/Delete revisions">⌫ {(telemetry.backspaces || 0).toLocaleString()}</span>
                <span title="Characters pasted from clipboard" className={(telemetry.pastedChars || 0) === 0 ? 'text-verdigris-300' : 'text-brass-300'}>
                  📋 {(telemetry.pastedChars || 0).toLocaleString()}
                </span>
                <span title="Characters dragged & dropped into editor" className={(telemetry.droppedChars || 0) === 0 ? 'text-verdigris-300' : 'text-brass-300'}>
                  ⤵ {(telemetry.droppedChars || 0).toLocaleString()}
                </span>
                <span title="Active drafting time (pauses when idle)">⏱ {activeMins}</span>
              </div>
            )}
          </div>

          {/* Changed files */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-1">
              <span className="font-mono text-[10px] uppercase tracking-widest text-brass-400">
                Working tree ({files.length})
              </span>
              {files.length > 0 && (
                <div className="flex gap-1">
                  <button type="button" className="btn-ghost px-1 py-0 text-[10px]" disabled={Boolean(busy)} onClick={handleStageAll}>Stage all</button>
                  {status.stagedCount > 0 && (
                    <button type="button" className="btn-ghost px-1 py-0 text-[10px]" disabled={Boolean(busy)} onClick={handleUnstageAll}>Unstage</button>
                  )}
                  <button type="button" className="btn-ghost px-1 py-0 text-[10px] text-aether-300" disabled={Boolean(busy)} onClick={inspectAllDiff}>All diffs</button>
                </div>
              )}
            </div>

            {files.length === 0 ? (
              <div className="rounded border border-verdigris-400/30 bg-verdigris-500/5 p-3 text-center text-parchment-300">
                <div className="font-mono text-[11px] text-verdigris-300">✓ Working tree clean</div>
                {status.lastCommit && (
                  <div className="mt-1 truncate text-[11px] text-parchment-400">
                    Latest: <span className="font-mono text-brass-300">{status.lastCommit.shortHash}</span> · {status.lastCommit.subject}
                  </div>
                )}
              </div>
            ) : (
              <ul className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                {files.map((f) => (
                  <li key={f.path} className="flex items-center justify-between gap-1 rounded border border-void-600 bg-void-900/70 px-2 py-1">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => handleToggleStage(f)}
                        title={f.staged && !f.unstaged ? 'Unstage file' : 'Stage file'}
                        className={`h-4 w-4 shrink-0 rounded border font-mono text-[10px] leading-none ${
                          f.staged && !f.unstaged
                            ? 'border-verdigris-400 bg-verdigris-500/25 text-verdigris-300'
                            : 'border-void-500 text-parchment-400 hover:border-aether-400 hover:text-aether-200'
                        }`}
                      >
                        {f.staged && !f.unstaged ? '✓' : '+'}
                      </button>
                      <span
                        className={`shrink-0 rounded px-1 font-mono text-[9px] font-semibold ${
                          f.untracked
                            ? 'bg-aether-700/40 text-aether-200'
                            : f.staged && !f.unstaged
                              ? 'bg-verdigris-500/25 text-verdigris-300'
                              : f.code === 'D'
                                ? 'bg-rust-700/50 text-ember-300'
                                : 'bg-brass-600/35 text-brass-200'
                        }`}
                      >
                        {f.untracked ? 'NEW' : f.staged && !f.unstaged ? 'STG' : f.code === 'D' ? 'DEL' : 'MOD'}
                      </span>
                      <button
                        type="button"
                        onClick={() => inspectFileDiff(f)}
                        title={`Inspect line-by-line diff of ${f.path}`}
                        className="truncate text-left font-mono text-[11px] text-parchment-200 hover:text-aether-200"
                      >
                        {f.path}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost shrink-0 px-1 py-0 font-mono text-[10px] text-aether-300"
                      onClick={() => inspectFileDiff(f)}
                    >
                      Diff
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Commit composer */}
          <div className="space-y-2 border-t border-void-600 pt-2.5">
            <div className="flex items-center justify-between">
              <label className="label mb-0">Commit message</label>
              <button type="button" className="btn-ghost px-1.5 py-0 font-mono text-[10px] text-brass-300" onClick={autoFillMessage}>
                ✦ Auto-fill summary
              </button>
            </div>
            <textarea
              className="input h-16 resize-y text-xs"
              placeholder="Describe what you drafted or revised (e.g. Chapter 3 rough draft, dialogue polish)…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <label className="flex items-center gap-2 text-[11px] text-parchment-300">
              <input
                type="checkbox"
                className="accent-aura-500"
                checked={stageAllOnCommit}
                onChange={(e) => setStageAllOnCommit(e.target.checked)}
              />
              Stage all changed files on commit ({files.length} total, {status.stagedCount} staged)
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className="btn-primary btn-sm flex-1"
                disabled={Boolean(busy) || !canCommit}
                onClick={() => handleCommit(false)}
              >
                {isHardwareKey ? '🛡️ Hardware Signed Commit' : requireTouchId ? '👆 Touch ID Commit' : status.signing?.sshReady ? '🔑 Signed Commit' : 'Commit'}
              </button>
              {status.remote && (
                <button
                  type="button"
                  className="btn-green btn-sm flex-1"
                  disabled={Boolean(busy) || !canCommit}
                  onClick={() => handleCommit(true)}
                >
                  {isHardwareKey ? '🛡️ Sign & Push' : requireTouchId ? '👆 Commit & Push' : 'Commit & Push'}
                </button>
              )}
            </div>
            {!isHardwareKey && requireTouchId && fallbackMode !== 'none' && canCommit && (
              <button
                type="button"
                className="btn-ghost w-full justify-center py-0.5 font-mono text-[10px] text-parchment-400 hover:text-brass-200"
                disabled={Boolean(busy)}
                onClick={() => setFallbackModal({ andPush: false, error: '' })}
              >
                Scanner unavailable? Use {fallbackMode === 'macos-passcode' ? 'macOS lock screen password' : 'backup password'}…
              </button>
            )}
            {status.remote && (
              <button
                type="button"
                className="btn btn-sm w-full"
                disabled={Boolean(busy)}
                onClick={handlePush}
              >
                ↑ Push to {status.remoteName || 'origin'}{status.ahead > 0 ? ` (${status.ahead} ahead)` : ''}
              </button>
            )}
          </div>
        </div>
      )}

      {/* AUDIT LOG TAB */}
      {tab === 'log' && (
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-widest text-brass-400">
              Line-by-Line Revision History
            </span>
            <button type="button" className="btn-ghost px-1 py-0 text-[10px]" onClick={loadLog}>⟳</button>
          </div>
          {loadingLog ? (
            <div className="py-6 text-center text-parchment-400">Loading commits…</div>
          ) : log.length === 0 ? (
            <div className="py-6 text-center text-parchment-400">No commits yet.</div>
          ) : (
            <ul className="space-y-1.5">
              {log.map((c) => (
                <li key={c.hash}>
                  <button
                    type="button"
                    onClick={() => inspectCommit(c)}
                    className="w-full rounded border border-void-600 bg-void-900/60 p-2 text-left transition hover:border-aether-400/50 hover:bg-void-850"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-mono text-[11px] font-semibold text-brass-300">{c.shortHash}</span>
                        {c.verified ? (
                          <span className="rounded bg-verdigris-500/20 px-1 py-0.5 font-mono text-[9px] text-verdigris-300">✓ Verified</span>
                        ) : c.signed ? (
                          <span className="rounded bg-aether-700/35 px-1 py-0.5 font-mono text-[9px] text-aether-200">🔑 Signed</span>
                        ) : null}
                        {c.presence === 'hardware-biometric' && (
                          <span title="Hardware-gated biometric key signature (Secretive Secure Enclave or FIDO2)" className="rounded bg-verdigris-500/20 px-1 py-0.5 font-mono text-[9px] text-verdigris-300">🛡️ Hardware Touch ID</span>
                        )}
                        {c.presence === 'app-touchid' && (
                          <span title="App-level Touch ID prompt with a software SSH key (not hardware-bound)" className="rounded bg-aether-700/25 px-1 py-0.5 font-mono text-[9px] text-aether-200">👆 App Touch ID</span>
                        )}
                        {c.presence === 'passcode' && (
                          <span className="rounded bg-brass-600/30 px-1 py-0.5 font-mono text-[9px] text-brass-200">🔐 Mac Passcode</span>
                        )}
                        {c.presence === 'backup-password' && (
                          <span className="rounded bg-brass-600/30 px-1 py-0.5 font-mono text-[9px] text-brass-200">🔐 Backup Pass</span>
                        )}
                        {c.rfc3161 ? (
                          <span title={`RFC 3161 TSA (${c.rfc3161.tsaUrl}): ${c.rfc3161.genTime}`} className="rounded bg-aura-700/35 px-1 py-0.5 font-mono text-[9px] text-aura-100">⏱ RFC 3161</span>
                        ) : (
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => handleStampCommit(e, c.hash)}
                            title="Attach an independent RFC 3161 external timestamp to this commit"
                            className="rounded border border-void-500 px-1 py-0.5 font-mono text-[9px] text-parchment-400 hover:border-aether-400 hover:text-aether-200"
                          >
                            + ⏱ Stamp
                          </span>
                        )}
                        {c.consistency === 'mismatch' && (
                          <span title="Staged .md prose added significantly more characters than typed/pasted/dropped in Docuwriter" className="rounded bg-rust-700/60 px-1 py-0.5 font-mono text-[9px] text-ember-300">⚠ Diff Mismatch</span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-parchment-400" title={fmtDate(c.date)}>{c.relativeDate}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-parchment-100">{c.subject}</div>
                    {c.telemetry?.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1 font-mono text-[9px] text-aether-300/90">
                        {c.telemetry.map((t) => (
                          <span key={t} className="rounded bg-void-950/80 px-1 py-0.5">{t.replace(/^Drafting-/, '')}</span>
                        ))}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-parchment-400">
                      <span>{c.author}</span>
                      {c.stat && <span className="text-verdigris-300/90">{c.stat}</span>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* SETUP TAB: Touch ID Presence, SSH Signing, Private Remote & Author Identity */}
      {tab === 'remote' && (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-2.5">
          {/* Physical Author Presence (macOS Touch ID) */}
          <section className="space-y-2 rounded border border-aura-400/35 bg-void-950/75 p-2.5">
            <div className="flex items-center justify-between">
              <div className="font-mono text-[10px] uppercase tracking-widest text-aura-200">
                👆 Touch ID Author Presence
              </div>
              <span className={`font-mono text-[9px] ${requireTouchId ? 'text-verdigris-300' : 'text-parchment-400'}`}>
                {requireTouchId ? 'REQUIRED' : 'OFF'}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-parchment-400">
              Prompts strictly for a fresh macOS fingerprint on every commit (no password button during normal commits) to affirm you are physically at your Mac.
            </p>
            <label className="flex items-center gap-2 text-[11px] text-parchment-200">
              <input
                type="checkbox"
                className="accent-aura-500"
                checked={requireTouchId}
                onChange={(e) => onUpdateMeta?.({ requireTouchId: e.target.checked })}
              />
              Require Touch ID on this manuscript
            </label>
            <div className="font-mono text-[10px] text-parchment-400">
              Emergency fallback:{' '}
              <span className="text-brass-200">
                {fallbackMode === 'macos-passcode'
                  ? 'macOS Lock Screen Password'
                  : fallbackMode === 'custom-password'
                    ? 'Custom Backup Password'
                    : 'Disabled'}
              </span>
            </div>
            {presence.available && (
              <button
                type="button"
                className="btn btn-sm w-full"
                disabled={Boolean(busy)}
                onClick={() => runAction('Waiting for Touch ID…', async () => {
                  await api.presenceTest({ useFallback: false });
                  notify('Touch ID verified cleanly!');
                })}
              >
                👆 Test Touch ID Prompt
              </button>
            )}
          </section>

          {/* SSH Commit Signing */}
          <section className="space-y-2 rounded border border-aether-400/35 bg-void-950/75 p-2.5">
            <div className="flex items-center justify-between">
              <div className="font-mono text-[10px] uppercase tracking-widest text-aether-300">
                🔑 SSH Commit Signing
              </div>
              <span className={`font-mono text-[9px] ${isHardwareKey ? 'text-verdigris-300' : status.signing?.sshReady ? 'text-brass-200' : 'text-parchment-400'}`}>
                {isHardwareKey ? 'HARDWARE' : status.signing?.sshReady ? 'SOFTWARE' : 'OFF'}
              </span>
            </div>
            {isHardwareKey ? (
              <div className="rounded border border-verdigris-400/40 bg-verdigris-500/10 p-2 text-[11px] text-verdigris-300">
                <strong>🛡️ Hardware-gated signing active ({status.signing.keyProviderLabel}).</strong> The biometric/hardware touch is cryptographically required to produce every signature — even outside Docuwriter{status.signing.keyProvider === 'secretive' ? ', as long as Require Authentication is turned on for the key in Secretive' : ''}.
              </div>
            ) : (
              <div className="rounded border border-brass-500/35 bg-brass-600/10 p-2 text-[11px] leading-relaxed text-brass-200">
                <strong>Gold standard:</strong> For cryptographically enforced Touch ID on every signature, install{' '}
                <a href="https://github.com/maxgoedjen/secretive" target="_blank" rel="noreferrer" className="underline text-aether-300">Secretive</a>{' '}
                (<code className="text-[10px]">brew install --cask secretive</code>) and select a Touch-ID-locked Secure Enclave key below (or a FIDO2 <code className="text-[10px]">sk-ssh</code> key). Software keys in <code className="text-[10px]">~/.ssh/</code> only prove Mac-account signing + app-level checks.
              </div>
            )}
            {status.signing?.sshReady && status.signing?.hardwareError && (
              <div className="rounded border border-ember-500/50 bg-rust-700/20 p-2 text-[11px] leading-relaxed text-ember-300">
                ⚠ {status.signing.hardwareError}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-parchment-400">
              Private keys stay strictly in Secure Enclave or <code className="text-aether-300">~/.ssh/</code>. Enabling signing also writes <code className="text-aether-300">./allowed_signers</code> into this manuscript repo so auditors can verify signatures immediately.
            </p>

            <SecretiveStatus
              secretive={secretive}
              keys={sshKeys}
              activeKeyPath={status.signing?.sshReady ? status.signing.keyPath : ''}
              onSwitch={handleSwitchToSecretive}
              busy={busy}
            />

            <div>
              <label className="label">Local Public Key (.pub — Secure Enclave or ~/.ssh/)</label>
              <div className="flex gap-1.5">
                <select
                  className="input min-w-0 flex-1 py-1 font-mono text-[11px]"
                  value={selectedKey}
                  onChange={(e) => setSelectedKey(e.target.value)}
                >
                  <option value="">— Select an SSH public key —</option>
                  {sshKeys.map((k) => (
                    <option key={k.pubPath} value={k.pubPath} disabled={!k.hasPrivate}>
                      {k.hardwareBacked ? '🛡️ ' : ''}{k.name} ({k.type}){!k.hasPrivate && k.source !== 'secretive' ? ' [no private key]' : ''}
                    </option>
                  ))}
                </select>
                <RescanKeysButton onRescan={handleRescanKeys} busy={busy} />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn btn-sm flex-1" disabled={Boolean(busy)} onClick={() => setKeygenOpen((v) => !v)}>
                ＋ New Software Key
              </button>
              {selectedKey && (
                <button type="button" className="btn btn-sm" onClick={copySelectedPubKey}>Copy .pub</button>
              )}
            </div>

            {keygenOpen && (
              <form onSubmit={handleGenerateKey} className="space-y-1.5 rounded border border-void-500 bg-void-900/90 p-2">
                <div className="font-mono text-[10px] text-brass-300">Passphrase-Protected Ed25519 Key (min 8 chars)</div>
                <input type="password" required className="input py-1 text-xs" placeholder="Key passphrase (8+ chars)" value={keygenPw} onChange={(e) => setKeygenPw(e.target.value)} />
                <input type="password" required className="input py-1 text-xs" placeholder="Confirm passphrase" value={keygenPw2} onChange={(e) => setKeygenPw2(e.target.value)} />
                <div className="flex justify-end gap-1">
                  <button type="button" className="btn btn-sm" onClick={() => setKeygenOpen(false)}>Cancel</button>
                  <button type="submit" className="btn-primary btn-sm" disabled={Boolean(busy)}>Generate</button>
                </div>
              </form>
            )}

            <label className="flex items-center gap-2 text-[11px] text-parchment-300">
              <input
                type="checkbox"
                className="accent-aura-500"
                checked={saveSigningDefault}
                onChange={(e) => setSaveSigningDefault(e.target.checked)}
              />
              Also set as default for all new manuscripts
            </label>

            <div className="flex gap-1.5">
              <button
                type="button"
                className="btn-primary btn-sm flex-1"
                disabled={Boolean(busy) || !selectedKey}
                onClick={() => handleApplySigning(true)}
              >
                {status.signing?.sshReady ? 'Update Key' : 'Enable SSH Signing'}
              </button>
              {status.signing?.sshReady && (
                <button type="button" className="btn btn-sm" disabled={Boolean(busy)} onClick={() => handleApplySigning(false)}>
                  Disable
                </button>
              )}
            </div>

            {status.signing?.repoAllowedSignersExists && (
              <div className="font-mono text-[10px] text-verdigris-300">
                ✓ ./allowed_signers present in repo for publisher verification
              </div>
            )}

            {selectedKey && status.gh?.authenticated && (
              <button
                type="button"
                className="btn-green btn-sm w-full"
                disabled={Boolean(busy)}
                onClick={handleRegisterGithubKey}
              >
                Register .pub as GitHub Signing Key
              </button>
            )}
          </section>

          {/* One-click Private GitHub Repo */}
          <section className="rounded border border-verdigris-400/35 bg-void-950/70 p-2.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-verdigris-300">
              🔒 Private GitHub Repository
            </div>
            {status.remote ? (
              <div className="mt-1.5 space-y-1">
                <p className="text-[11px] text-parchment-300">Linked remote ({status.remoteName || 'origin'}):</p>
                <div className="break-all rounded bg-void-900 px-2 py-1 font-mono text-[11px] text-aether-200">{status.remote}</div>
              </div>
            ) : (
              <form onSubmit={handleCreatePrivateGithub} className="mt-2 space-y-2">
                <p className="text-[11px] leading-relaxed text-parchment-400">
                  Creates a <strong className="text-verdigris-300">strictly private</strong> GitHub repository named after your manuscript and pushes your Markdown history.
                </p>
                {status.gh?.authenticated ? (
                  <div className="font-mono text-[10px] text-verdigris-300">GitHub CLI ready · signed in as @{status.gh.user}</div>
                ) : (
                  <div className="font-mono text-[10px] text-brass-300">
                    {status.gh?.available
                      ? 'GitHub CLI installed — run "gh auth login" in Terminal to enable one-click creation, or paste a remote URL below.'
                      : 'GitHub CLI (gh) not detected — paste any private remote URL below.'}
                  </div>
                )}
                <div>
                  <label className="label">Private repo slug</label>
                  <input className="input py-1 font-mono text-xs" value={repoName} onChange={(e) => setRepoName(e.target.value)} placeholder="my-novel" />
                </div>
                <div>
                  <label className="label">Description (optional)</label>
                  <input className="input py-1 text-xs" value={repoDesc} onChange={(e) => setRepoDesc(e.target.value)} />
                </div>
                <button
                  type="submit"
                  className="btn-green btn-sm w-full"
                  disabled={Boolean(busy) || !status.gh?.authenticated}
                >
                  🔒 Create Private Repo &amp; Push
                </button>
              </form>
            )}
          </section>

          {/* Manual Remote URL */}
          <form onSubmit={handleSaveRemote} className="space-y-2 rounded border border-void-600 bg-void-950/50 p-2.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-brass-400">Manual Remote URL</div>
            <input
              className="input py-1 font-mono text-xs"
              value={remoteUrl}
              onChange={(e) => setRemoteUrl(e.target.value)}
              placeholder="https://github.com/user/my-novel.git"
            />
            <button type="submit" className="btn btn-sm w-full" disabled={Boolean(busy) || !remoteUrl.trim()}>
              {status.remote ? 'Update origin URL' : 'Link origin URL'}
            </button>
          </form>

          {/* Per-Manuscript Author Identity */}
          <form onSubmit={handleSaveIdentity} className="space-y-2 rounded border border-void-600 bg-void-950/50 p-2.5">
            <div className="font-mono text-[10px] uppercase tracking-widest text-brass-400">Git Commit Author Identity</div>
            <p className="text-[11px] text-parchment-400">Stored in this manuscript&apos;s local <code className="text-aether-300">.git/config</code>.</p>
            <div>
              <label className="label">Author Name</label>
              <input className="input py-1 text-xs" value={idName} onChange={(e) => setIdName(e.target.value)} placeholder="Your Name or Pen Name" />
            </div>
            <div>
              <label className="label">Author Email</label>
              <input className="input py-1 font-mono text-xs" value={idEmail} onChange={(e) => setIdEmail(e.target.value)} placeholder="user@users.noreply.github.com" />
            </div>
            <button type="submit" className="btn btn-sm w-full" disabled={Boolean(busy)}>Save Local Identity</button>
          </form>
        </div>
      )}

      {fallbackModal && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/85 p-4 backdrop-blur-sm" onClick={() => setFallbackModal(null)}>
          <div className="panel hud w-full max-w-md space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="hud-title">Emergency Scanner Fallback</div>
            {fallbackModal.error && (
              <div className="rounded border border-ember-500/40 bg-rust-700/25 px-2.5 py-1.5 text-xs text-ember-300">
                Touch ID did not complete: {fallbackModal.error}
              </div>
            )}
            {fallbackMode === 'macos-passcode' ? (
              <>
                <p className="text-xs leading-relaxed text-parchment-300">
                  If your Touch ID sensor is unavailable, you can authorize this commit using your <strong className="text-brass-200">macOS lock screen password</strong> via Apple&apos;s native system prompt. The commit trailer will honestly record <code className="text-aether-300">macOS-Passcode (Touch-ID hardware fallback)</code>.
                </p>
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" className="btn btn-sm" onClick={() => setFallbackModal(null)}>Cancel</button>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    disabled={Boolean(busy)}
                    onClick={() => handleCommit(fallbackModal.andPush, { useFallback: true })}
                  >
                    🔐 Prompt macOS Lock Screen Password
                  </button>
                </div>
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCommit(fallbackModal.andPush, { useFallback: true, backupPassword: fallbackPw });
                }}
                className="space-y-3"
              >
                <p className="text-xs leading-relaxed text-parchment-300">
                  Enter your custom Docuwriter backup password to authorize this commit. The commit trailer will record <code className="text-aether-300">Backup-Password (Touch-ID hardware fallback)</code>.
                </p>
                <input
                  type="password"
                  autoFocus
                  required
                  className="input text-xs"
                  placeholder="Backup author password"
                  value={fallbackPw}
                  onChange={(e) => setFallbackPw(e.target.value)}
                />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-sm" onClick={() => setFallbackModal(null)}>Cancel</button>
                  <button type="submit" className="btn-primary btn-sm" disabled={Boolean(busy) || !fallbackPw}>
                    🔐 Unlock &amp; Commit
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body,
      )}

      {diffModal && (
        <DiffViewer
          title={diffModal.title}
          subtitle={diffModal.subtitle}
          diff={diffModal.diff}
          onClose={() => setDiffModal(null)}
        />
      )}
    </div>
  );
}
