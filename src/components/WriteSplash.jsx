import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../store.jsx';
import SecretiveStatus, { RescanKeysButton } from './SecretiveStatus.jsx';

const slugPreview = (title) => String(title || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80) || 'manuscript';

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
};

export default function WriteSplash() {
  const nav = useNavigate();
  const { config, saveConfig, wikiStatus, refreshWiki, notify } = useApp();
  const [projects, setProjects] = useState(null);
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // New manuscript form
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genre, setGenre] = useState('');
  const [description, setDescription] = useState('');
  const [initGit, setInitGit] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Local settings form (~/.zoadra-docuwriter/config.json)
  const [cfgRoot, setCfgRoot] = useState('');
  const [cfgWikiUrl, setCfgWikiUrl] = useState('');
  const [cfgWikiEnabled, setCfgWikiEnabled] = useState(true);
  const [cfgDefaultAuthor, setCfgDefaultAuthor] = useState('');
  const [cfgGitName, setCfgGitName] = useState('');
  const [cfgGitEmail, setCfgGitEmail] = useState('');
  const [cfgSshEnabled, setCfgSshEnabled] = useState(false);
  const [cfgSshKey, setCfgSshKey] = useState('');
  const [cfgRequireTouchId, setCfgRequireTouchId] = useState(false);
  const [cfgFallbackMode, setCfgFallbackMode] = useState('macos-passcode');
  const [cfgBackupPw, setCfgBackupPw] = useState('');
  const [sshKeys, setSshKeys] = useState([]);
  const [secretive, setSecretive] = useState(null);
  const [rescanning, setRescanning] = useState(false);

  const load = useCallback(async () => {
    try {
      setProjects(await api.projects());
    } catch (e) {
      notify(e.message, 'error');
      setProjects([]);
    }
  }, [notify]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!config) return;
    setCfgRoot(config.manuscriptsDir || '');
    setCfgWikiUrl(config.wikiUrl || 'http://localhost:4747');
    setCfgWikiEnabled(config.wikiEnabled ?? true);
    setCfgDefaultAuthor(config.defaultAuthor || '');
    setCfgGitName(config.gitAuthorName || '');
    setCfgGitEmail(config.gitAuthorEmail || '');
    setCfgSshEnabled(Boolean(config.sshSigningEnabled));
    setCfgSshKey(config.sshSigningKey || '');
    setCfgRequireTouchId(Boolean(config.requireTouchId));
    setCfgFallbackMode(config.presenceFallbackMode || 'macos-passcode');
    setAuthor((cur) => cur || config.defaultAuthor || '');
  }, [config]);

  const loadSshKeys = useCallback(async () => {
    const r = await api.gitSshKeys();
    setSshKeys(r.keys || []);
    setSecretive(r.secretive || null);
    return r;
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    loadSshKeys().catch(() => {});
  }, [settingsOpen, loadSshKeys]);

  const rescanKeys = async () => {
    setRescanning(true);
    try {
      const r = await loadSshKeys();
      const sec = r.secretive || {};
      notify(sec.agentRunning
        ? `Secretive connected — ${sec.keyCount} Secure Enclave key${sec.keyCount === 1 ? '' : 's'} detected.`
        : sec.installed ? 'Secretive is installed but not running. Open Secretive and rescan.' : `Found ${(r.keys || []).length} signing key(s).`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setRescanning(false);
    }
  };

  const switchToSecretive = (pubPath) => {
    setCfgSshKey(pubPath);
    setCfgSshEnabled(true);
    notify('Secretive key selected. Click Save Local Settings to make it the default for new manuscripts.');
  };

  const slug = useMemo(() => slugPreview(title), [title]);

  const create = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      const m = await api.createProject({
        name: title.trim(),
        author: author.trim(),
        description: description.trim(),
        initGit,
      });
      if (genre.trim()) {
        await api.updateProject(m.name, {
          submission: { ...(m.submission || {}), genre: genre.trim() },
        });
      }
      notify(`Created manuscript “${m.name}”${initGit ? ' with private Git repository' : ''}.`);
      nav(`/m/${encodeURIComponent(m.name)}`);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await saveConfig({
        manuscriptsDir: cfgRoot.trim(),
        wikiUrl: cfgWikiUrl.trim(),
        wikiEnabled: cfgWikiEnabled,
        defaultAuthor: cfgDefaultAuthor.trim(),
        gitAuthorName: cfgGitName.trim(),
        gitAuthorEmail: cfgGitEmail.trim(),
        sshSigningEnabled: cfgSshEnabled,
        sshSigningKey: cfgSshKey.trim(),
        requireTouchId: cfgRequireTouchId,
        presenceFallbackMode: cfgFallbackMode,
        presenceConfigured: true,
        ...(cfgBackupPw ? { backupPassword: cfgBackupPw } : {}),
      });
      setCfgBackupPw('');
      setSettingsOpen(false);
      await load();
      notify('Local configuration saved outside the repository.');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const totalWords = useMemo(() => (projects || []).reduce((a, p) => a + (p.words || 0), 0), [projects]);

  return (
    <div className="mx-auto max-w-6xl py-4">
      {/* Hero Banner */}
      <section className="panel panel-grunge hud mb-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="hud-title mb-2">Manuscript Studio &amp; Authorship Ledger</div>
            <h1 className="font-display text-2xl font-bold tracking-wide text-brass-100 sm:text-3xl">
              Your Manuscripts
            </h1>
            <p className="mt-2 font-serif text-lg leading-relaxed text-parchment-300">
              Every manuscript lives in its own private Git repository as plain <code className="font-mono text-xs text-aether-300">.md</code> chapters and scenes for line-by-line publisher auditing — with one-click Standard Novel Manuscript DOCX export and an optional live hook to your local reference wiki.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => setCreating((v) => !v)}>
              ＋ New Manuscript
            </button>
            <button type="button" className="btn" onClick={() => setSettingsOpen((v) => !v)}>
              ⚙ Local Settings
            </button>
            <button type="button" className="btn" onClick={() => api.openFolder('manuscripts').catch((e) => notify(e.message, 'error'))}>
              📂 Manuscripts Folder
            </button>
          </div>
        </div>

        {/* Quick stats strip */}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-void-600/80 pt-3 font-mono text-[11px] text-parchment-400">
          <span><strong className="text-brass-200">{projects ? projects.length : '…'}</strong> manuscripts</span>
          <span><strong className="text-brass-200">{totalWords.toLocaleString()}</strong> total words</span>
          <span className="truncate">
            Storage: <span className="text-aether-300">{config?.manuscriptsDir || '…'}</span>
          </span>
          <span className={wikiStatus.connected ? 'text-verdigris-300' : 'text-parchment-400'}>
            {wikiStatus.connected
              ? `● External wiki hooked (${wikiStatus.pageCount.toLocaleString()} pages at ${wikiStatus.url})`
              : '○ Standalone mode (no external wiki connected)'}
          </span>
        </div>
      </section>

      {/* Local Settings Drawer */}
      {settingsOpen && (
        <form onSubmit={saveSettings} className="panel mb-6 space-y-4 p-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="hud-title">Local Machine Settings</div>
              <p className="mt-1 text-xs text-parchment-400">
                Saved to <code className="text-aether-300">{config?.userConfigPath || '~/.zoadra-docuwriter/config.json'}</code> — completely outside the public tool repo and outside your manuscript repos.
              </p>
            </div>
            <button type="button" className="btn-ghost text-xs" onClick={() => setSettingsOpen(false)}>✕ Close</button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Manuscripts Root Directory</label>
              <input className="input font-mono text-xs" value={cfgRoot} onChange={(e) => setCfgRoot(e.target.value)} placeholder="~/Documents/ZoadraDocuwriter/Manuscripts" />
              <p className="mt-1 text-[11px] text-parchment-400">Each manuscript gets its own private Git repo subfolder here.</p>
            </div>
            <div>
              <label className="label">External Local Wiki URL</label>
              <div className="flex gap-2">
                <input className="input font-mono text-xs" value={cfgWikiUrl} onChange={(e) => setCfgWikiUrl(e.target.value)} placeholder="http://localhost:4747" />
                <button type="button" className="btn btn-sm shrink-0" onClick={() => refreshWiki().then((s) => notify(s?.connected ? `Connected (${s.pageCount} pages)` : 'Wiki not reachable'))}>
                  Test
                </button>
              </div>
              <label className="mt-1.5 flex items-center gap-2 text-xs text-parchment-300">
                <input type="checkbox" className="accent-aura-500" checked={cfgWikiEnabled} onChange={(e) => setCfgWikiEnabled(e.target.checked)} />
                Enable left-column external wiki hook when running locally
              </label>
            </div>
            <div>
              <label className="label">Default Author / Pen Name</label>
              <input className="input text-xs" value={cfgDefaultAuthor} onChange={(e) => setCfgDefaultAuthor(e.target.value)} placeholder="Pre-filled on new manuscripts & DOCX title pages" />
            </div>
            <div>
              <label className="label">Default Git Author Name</label>
              <input className="input text-xs" value={cfgGitName} onChange={(e) => setCfgGitName(e.target.value)} placeholder="Your Name or Pen Name" />
            </div>
            <div>
              <label className="label">Default Git Author Email</label>
              <input className="input font-mono text-xs" value={cfgGitEmail} onChange={(e) => setCfgGitEmail(e.target.value)} placeholder="id+user@users.noreply.github.com" />
            </div>
            <div className="md:col-span-2 rounded border border-aether-400/30 bg-void-950/60 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-aether-200">
                  <input type="checkbox" className="accent-aura-500" checked={cfgSshEnabled} onChange={(e) => setCfgSshEnabled(e.target.checked)} />
                  Sign new manuscript commits with SSH key (GitHub Verified badge)
                </label>
                <a
                  href="https://github.com/maxgoedjen/secretive"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm text-[11px]"
                  title="Recommended for hardware-enforced Touch ID on every signature"
                >
                  🛡️ Recommended: Secretive Secure Enclave ↗
                </a>
              </div>
              <SecretiveStatus
                secretive={secretive}
                keys={sshKeys}
                activeKeyPath={cfgSshKey}
                onSwitch={switchToSecretive}
                busy={rescanning}
              />
              <div className="flex gap-2">
                <select
                  className="input min-w-0 flex-1 font-mono text-xs"
                  value={cfgSshKey}
                  onChange={(e) => setCfgSshKey(e.target.value)}
                >
                  <option value="">— Choose a public SSH key (.pub — Secure Enclave or ~/.ssh/) —</option>
                  {sshKeys.map((k) => (
                    <option key={k.pubPath} value={k.pubPath} disabled={!k.hasPrivate}>
                      {k.hardwareBacked ? '🛡️ ' : ''}{k.name} ({k.type}){!k.hasPrivate && k.source !== 'secretive' ? ' [no private key]' : ''}
                    </option>
                  ))}
                </select>
                <RescanKeysButton onRescan={rescanKeys} busy={rescanning} />
              </div>
              <p className="text-[11px] text-parchment-400">
                For cryptographic hardware-enforced Touch ID on every signature, choose a Touch-ID-locked Secure Enclave key in Secretive (or a FIDO2 <code className="text-aether-300">sk-ssh</code> key). Passphrase-protected software keys can also be generated inside each manuscript&apos;s <strong>Git → Setup</strong> tab.
              </p>
            </div>
            <div className="md:col-span-2 rounded border border-aura-400/30 bg-void-950/60 p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-aura-200">
                <input type="checkbox" className="accent-aura-500" checked={cfgRequireTouchId} onChange={(e) => setCfgRequireTouchId(e.target.checked)} />
                👆 Require macOS Touch ID fingerprint on every commit (new manuscripts default)
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className="label">Emergency Fallback (if scanner fails)</label>
                  <select className="input text-xs" value={cfgFallbackMode} onChange={(e) => setCfgFallbackMode(e.target.value)}>
                    <option value="macos-passcode">macOS Lock Screen Password (Recommended)</option>
                    <option value="custom-password">Custom Docuwriter Backup Password</option>
                    <option value="none">None (Touch ID strictly required)</option>
                  </select>
                </div>
                {cfgFallbackMode === 'custom-password' && (
                  <div>
                    <label className="label">
                      {config?.hasBackupPassword ? 'Replace Backup Password (optional)' : 'Set Backup Password (8+ chars)'}
                    </label>
                    <input
                      type="password"
                      className="input text-xs"
                      value={cfgBackupPw}
                      onChange={(e) => setCfgBackupPw(e.target.value)}
                      placeholder={config?.hasBackupPassword ? 'Leave blank to keep existing' : 'Enter backup password'}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setSettingsOpen(false)}>Cancel</button>
            <button type="submit" className="btn-primary btn-sm">Save Local Settings</button>
          </div>
        </form>
      )}

      {/* Create New Manuscript Form */}
      {creating && (
        <form onSubmit={create} className="panel hud mb-6 space-y-4 p-5">
          <div className="flex items-center justify-between">
            <div className="hud-title flex-1">Start a New Manuscript</div>
            <button type="button" className="btn-ghost text-xs" onClick={() => setCreating(false)}>✕ Close</button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Manuscript Title *</label>
              <input
                className="input"
                autoFocus
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. The Glass Meridian"
              />
              <div className="mt-1 font-mono text-[11px] text-parchment-400">
                Auto private repo name: <span className="text-aether-300">{slug}</span>
              </div>
            </div>
            <div>
              <label className="label">Author / Pen Name</label>
              <input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Used on Manuscript DOCX title page & header" />
            </div>
            <div>
              <label className="label">Genre / Category (optional)</label>
              <input className="input" value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="e.g. Science Fantasy Novel" />
            </div>
            <div>
              <label className="label">Logline / Description (optional)</label>
              <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One-sentence premise…" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-parchment-200">
            <input type="checkbox" className="accent-aura-500" checked={initGit} onChange={(e) => setInitGit(e.target.checked)} />
            Initialize a private Git repository automatically (plain <code className="text-aether-300">.md</code> scenes, <code className="text-aether-300">main</code> branch, <code className="text-aether-300">.gitignore</code>)
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setCreating(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={submitting || !title.trim()}>
              {submitting ? 'Creating…' : 'Create Manuscript'}
            </button>
          </div>
        </form>
      )}

      {/* Manuscripts Grid */}
      {projects === null ? (
        <div className="py-16 text-center font-mono text-xs text-parchment-400">Loading manuscripts…</div>
      ) : projects.length === 0 ? (
        <div className="panel p-10 text-center">
          <div className="font-display text-xl text-brass-200">No Manuscripts Yet</div>
          <p className="mx-auto mt-2 max-w-md font-serif text-base text-parchment-300">
            Create your first manuscript to generate its 7-stage drafting folder tree and standalone private Markdown Git repository.
          </p>
          <button type="button" className="btn-primary mt-4" onClick={() => setCreating(true)}>
            ＋ Create Your First Manuscript
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const stageNames = Array.isArray(p.stages)
              ? p.stages
              : [
                '1 Inspiration', '2 Research & Notes', '3 Outline', '4 First Draft',
                '5 Revision', '6 Editing & Polish', '7 Final Manuscript',
              ];
            const stageCounts = p.stages && !Array.isArray(p.stages) ? p.stages : {};
            const git = p.git || {};
            return (
              <Link key={p.name} to={`/m/${encodeURIComponent(p.name)}`} className="card flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold leading-snug text-brass-100">{p.name}</h2>
                    <span className="shrink-0 font-mono text-[11px] text-aether-300">{(p.words || 0).toLocaleString()}w</span>
                  </div>
                  {p.author && <div className="mt-0.5 text-xs text-brass-300/90">by {p.author}</div>}
                  {p.description && <p className="mt-2 line-clamp-2 font-serif text-[15px] leading-snug text-parchment-300">{p.description}</p>}
                </div>

                <div className="space-y-2.5">
                  {/* 7-stage progress ticks */}
                  <div className="grid grid-cols-7 gap-1" title="Scenes across the 7 drafting stages">
                    {stageNames.map((s) => {
                      const count = stageCounts[s] || 0;
                      return (
                        <div key={s} title={`${s}: ${count} file(s)`} className="space-y-0.5 text-center">
                          <div className={`h-1.5 rounded-full ${count > 0 ? 'bg-gradient-to-r from-aura-500 to-aether-400' : 'bg-void-700'}`} />
                          <div className="font-mono text-[9px] text-parchment-400">{s.split(' ')[0]}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Git provenance footer */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-void-600/80 pt-2 font-mono text-[10px]">
                    <div className="flex items-center gap-1.5">
                      {git.isRepo ? (
                        <>
                          <span className={git.clean ? 'text-verdigris-300' : 'text-brass-300'}>
                            {git.clean ? '✓ clean' : `● ${git.changedCount} changed`}
                          </span>
                          <span className="text-void-500">·</span>
                          <span className="text-parchment-400">{git.totalCommits || 0} commits</span>
                        </>
                      ) : (
                        <span className="text-parchment-400">Git not initialized</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {git.remote ? (
                        <span className="rounded bg-verdigris-500/15 px-1.5 py-0.5 text-[9px] text-verdigris-300">🔒 private remote</span>
                      ) : git.isRepo ? (
                        <span className="rounded bg-void-700/80 px-1.5 py-0.5 text-[9px] text-parchment-400">local repo</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-between font-mono text-[10px] text-parchment-400">
                    <span>{p.docs || 0} .md file{p.docs === 1 ? '' : 's'}</span>
                    <span>{fmtDate(p.updated)}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
