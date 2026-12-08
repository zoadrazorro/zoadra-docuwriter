#!/usr/bin/env node
// Zoadra Docuwriter server:
// Serves the standalone writing studio, per-manuscript auditable .md Git repos,
// and an optional local HTTP proxy to an externally running reference wiki.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import express from 'express';
import { loadConfig, writeUserConfig, expandHome, APP_DIR } from './config.js';
import { Writer } from './writer.js';
import { registerWikiProxyRoutes } from './wikiProxy.js';
import {
  checkTouchIdStatus,
  hashBackupPassword,
  verifyAuthorPresence,
} from './touchid.js';
import {
  initRepo,
  repoStatus,
  fileDiff,
  stageFiles,
  unstageFiles,
  commitChanges,
  commitLog,
  showCommit,
  setRemote,
  pushRepo,
  createPrivateGithubRepo,
  setLocalIdentity,
  getSshKeyInventory,
  verifyLiveHardwareKey,
  generateSshSigningKey,
  registerGithubSigningKey,
  setRepoSigning,
  stampCommitRfc3161,
} from './git.js';

let cfg = loadConfig();
const getCfg = () => cfg;
const writer = new Writer(getCfg);

const app = express();

// ---- DNS-rebinding & cross-origin protection ----
// Restrict Host and mutating Origin headers strictly to loopback (plus LAN IPs only when bound with --lan).
function allowedHostnames() {
  const set = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
  if (cfg.host === '0.0.0.0' || cfg.host === '::') {
    for (const nets of Object.values(os.networkInterfaces())) {
      for (const n of nets || []) {
        if (n.family === 'IPv4' && !n.internal) set.add(n.address);
      }
    }
  } else if (cfg.host) {
    set.add(cfg.host);
  }
  return set;
}

function parseHostname(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    return end >= 0 ? raw.slice(0, end + 1) : '';
  }
  return raw.split(':')[0];
}

app.use((req, res, next) => {
  const allowed = allowedHostnames();
  const hostName = parseHostname(req.headers.host);
  if (!hostName || !allowed.has(hostName)) {
    res.status(403).json({ error: 'Forbidden: disallowed Host header (DNS-rebinding protection).' });
    return;
  }
  const origin = req.headers.origin;
  if (origin && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    try {
      const u = new URL(origin);
      const originHost = u.hostname.toLowerCase();
      const originPort = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
      const allowedPorts = new Set([cfg.port, 5175]);
      if (!allowed.has(originHost) || !allowedPorts.has(originPort)) {
        res.status(403).json({ error: 'Forbidden: cross-origin mutation blocked.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Forbidden: invalid Origin header.' });
      return;
    }
  }
  next();
});

app.use(express.json({ limit: '40mb' }));

const wrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  }
};

const q = (req, k) => String(req.query[k] ?? req.body?.[k] ?? '');

// ---- local app config (stored outside public repo in ~/.zoadra-docuwriter/config.json) ----
const publicConfigView = () => ({
  manuscriptsDir: cfg.manuscriptsDir,
  wikiUrl: cfg.wikiUrl,
  wikiEnabled: cfg.wikiEnabled,
  defaultAuthor: cfg.defaultAuthor,
  gitAuthorName: cfg.gitAuthorName,
  gitAuthorEmail: cfg.gitAuthorEmail,
  sshSigningEnabled: cfg.sshSigningEnabled,
  sshSigningKey: cfg.sshSigningKey,
  requireTouchId: cfg.requireTouchId,
  presenceFallbackMode: cfg.presenceFallbackMode,
  hasBackupPassword: Boolean(cfg.backupPasswordHash),
  presenceConfigured: cfg.presenceConfigured,
  userConfigPath: cfg.userConfigPath,
  port: cfg.port,
  python: cfg.python,
});

app.get('/api/config', wrap(() => publicConfigView()));

app.put('/api/config', wrap((req) => {
  const b = req.body || {};
  const patch = {};
  if (b.manuscriptsDir !== undefined && String(b.manuscriptsDir).trim()) {
    const resolved = path.resolve(expandHome(String(b.manuscriptsDir).trim()));
    fs.mkdirSync(resolved, { recursive: true });
    patch.manuscriptsDir = resolved;
  }
  if (b.wikiUrl !== undefined) patch.wikiUrl = String(b.wikiUrl).trim().replace(/\/+$/, '');
  if (b.wikiEnabled !== undefined) patch.wikiEnabled = Boolean(b.wikiEnabled);
  if (b.defaultAuthor !== undefined) patch.defaultAuthor = String(b.defaultAuthor).trim();
  if (b.gitAuthorName !== undefined) patch.gitAuthorName = String(b.gitAuthorName).trim();
  if (b.gitAuthorEmail !== undefined) patch.gitAuthorEmail = String(b.gitAuthorEmail).trim();
  if (b.sshSigningEnabled !== undefined) patch.sshSigningEnabled = Boolean(b.sshSigningEnabled);
  if (b.sshSigningKey !== undefined) {
    const raw = String(b.sshSigningKey).trim();
    patch.sshSigningKey = raw ? path.resolve(expandHome(raw)) : '';
  }
  if (b.requireTouchId !== undefined) patch.requireTouchId = Boolean(b.requireTouchId);
  if (b.presenceFallbackMode !== undefined && ['macos-passcode', 'custom-password', 'none'].includes(b.presenceFallbackMode)) {
    patch.presenceFallbackMode = b.presenceFallbackMode;
  }
  if (b.presenceConfigured !== undefined) patch.presenceConfigured = Boolean(b.presenceConfigured);
  if (b.backupPassword !== undefined && String(b.backupPassword) !== '') {
    patch.backupPasswordHash = hashBackupPassword(String(b.backupPassword));
  }
  if (b.clearBackupPassword === true) {
    patch.backupPasswordHash = '';
  }
  writeUserConfig(patch);
  cfg = { ...cfg, ...patch };
  return publicConfigView();
}));

app.get('/api/presence/status', wrap(async () => ({
  ...(await checkTouchIdStatus()),
  requireTouchId: cfg.requireTouchId,
  presenceFallbackMode: cfg.presenceFallbackMode,
  hasBackupPassword: Boolean(cfg.backupPasswordHash),
  presenceConfigured: cfg.presenceConfigured,
})));

app.post('/api/presence/test', wrap((req) => verifyAuthorPresence({
  requireTouchId: true,
  fallbackMode: req.body?.fallbackMode || cfg.presenceFallbackMode,
  useFallback: Boolean(req.body?.useFallback),
  backupPassword: req.body?.backupPassword || '',
  storedHash: cfg.backupPasswordHash,
  reason: 'Verify Touch ID setup for Zoadra Docuwriter',
})));

// ---- open folder on macOS/Windows/Linux ----
function openExternal(target) {
  const [cmd, args] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '""', target]]
    : process.platform === 'darwin'
      ? ['open', [target]]
      : ['xdg-open', [target]];
  try {
    const c = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' });
    c.on('error', () => {});
    c.unref();
  } catch { /* ignore */ }
}

app.post('/api/open-folder', wrap((req) => {
  const which = String(req.body?.which || 'manuscripts');
  let dir = null;
  if (which === 'manuscripts') dir = cfg.manuscriptsDir;
  else if (which.startsWith('project:')) dir = writer.projectDir(which.slice(8));
  if (!dir) { const e = new Error('Unknown folder.'); e.status = 400; throw e; }
  openExternal(dir);
  return { ok: true, dir };
}));

// ---- manuscript & document routes ----
app.get('/api/write/projects', wrap(() => writer.listProjects()));
app.post('/api/write/projects', wrap((req) => writer.createProject(req.body || {})));
app.put('/api/write/project', wrap((req) => writer.updateProject(q(req, 'project'), req.body || {})));
app.get('/api/write/tree', wrap((req) => writer.tree(q(req, 'project'))));
app.get('/api/write/doc', wrap((req) => writer.getDoc(q(req, 'project'), q(req, 'path'))));
app.post('/api/write/doc', wrap((req) => writer.createDoc(q(req, 'project'), req.body || {})));
app.put('/api/write/doc', wrap((req) => writer.saveDoc(q(req, 'project'), q(req, 'path'), req.body || {})));
app.post('/api/write/folder', wrap((req) => writer.createFolder(q(req, 'project'), req.body?.parent, req.body?.name)));
app.post('/api/write/move', wrap((req) => writer.move(q(req, 'project'), req.body?.from, req.body?.toFolder, req.body?.newName)));
app.delete('/api/write/item', wrap((req) => writer.remove(q(req, 'project'), q(req, 'path'))));
app.get('/api/write/snapshots', wrap((req) => writer.snapshots(q(req, 'project'), q(req, 'path'))));
app.get('/api/write/snapshot', wrap((req) => writer.snapshot(q(req, 'project'), q(req, 'path'), q(req, 'id'))));

const sendFileDownload = (res, r) => {
  res.setHeader('Content-Type', r.type);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`);
  res.setHeader('X-Saved-To', encodeURIComponent(r.file));
  res.sendFile(r.file);
};

app.post('/api/write/export', async (req, res) => {
  try {
    const b = req.body || {};
    sendFileDownload(res, await writer.export(b.project, b.path, b.format, b.override || {}));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

app.post('/api/write/compile', async (req, res) => {
  try {
    const b = req.body || {};
    sendFileDownload(res, await writer.compile(b.project, b.folder, b.format, b));
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// ---- per-manuscript Git provenance routes ----
app.get('/api/git/status', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return repoStatus(dir, { includeGh: req.query.gh === '1' });
}));

app.post('/api/git/init', wrap((req) => {
  const project = q(req, 'project');
  const dir = writer.projectDir(project);
  return initRepo(dir, {
    name: project,
    authorName: req.body?.authorName || cfg.gitAuthorName,
    authorEmail: req.body?.authorEmail || cfg.gitAuthorEmail,
    sshSigningEnabled: req.body?.sshSigningEnabled ?? cfg.sshSigningEnabled,
    sshSigningKey: req.body?.sshSigningKey || cfg.sshSigningKey,
  });
}));

app.get('/api/git/ssh-keys', wrap(async () => ({
  ...(await getSshKeyInventory()),
  defaultKey: cfg.sshSigningKey,
  defaultEnabled: cfg.sshSigningEnabled,
})));

app.post('/api/git/ssh-keygen', wrap(async (req) => {
  const res = await generateSshSigningKey({
    email: req.body?.email || cfg.gitAuthorEmail,
    keyName: req.body?.keyName || 'zoadra_docuwriter_ed25519',
    passphrase: req.body?.passphrase || '',
  });
  if (req.body?.saveAsDefault !== false) {
    writeUserConfig({ sshSigningKey: res.pubPath, sshSigningEnabled: true });
    cfg = { ...cfg, sshSigningKey: res.pubPath, sshSigningEnabled: true };
  }
  return { ...res, ...(await getSshKeyInventory()) };
}));

app.post('/api/git/timestamp', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return stampCommitRfc3161(dir, req.body?.hash || 'HEAD', req.body?.tsaUrl || '');
}));

app.post('/api/git/ssh-register-github', wrap((req) => registerGithubSigningKey(
  req.body?.pubPath || cfg.sshSigningKey,
  req.body?.title || 'Zoadra Docuwriter (Signing)',
)));

app.post('/api/git/signing', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return setRepoSigning(dir, {
    enabled: Boolean(req.body?.enabled),
    keyPath: req.body?.keyPath || cfg.sshSigningKey,
    email: req.body?.email || cfg.gitAuthorEmail,
  });
}));

app.post('/api/git/identity', wrap(async (req) => {
  const dir = writer.projectDir(q(req, 'project'));
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim();
  await setLocalIdentity(dir, name, email);
  return repoStatus(dir);
}));

app.get('/api/git/diff', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return fileDiff(dir, String(req.query.path || ''), req.query.staged === '1');
}));

app.post('/api/git/stage', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return stageFiles(dir, req.body?.paths || [], Boolean(req.body?.all));
}));

app.post('/api/git/unstage', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return unstageFiles(dir, req.body?.paths || [], Boolean(req.body?.all));
}));

app.post('/api/git/commit', wrap(async (req) => {
  const project = q(req, 'project');
  const dir = writer.projectDir(project);
  // Read manuscript meta to check Touch ID, strict telemetry, and RFC 3161 settings
  let projMeta = {};
  try {
    const mf = fs.existsSync(path.join(dir, 'manuscript.json')) ? path.join(dir, 'manuscript.json') : path.join(dir, 'project.json');
    projMeta = JSON.parse(fs.readFileSync(mf, 'utf8'));
  } catch { /* ignore */ }
  const preSt = await repoStatus(dir);
  const willStage = Boolean(req.body?.stageAll) || Boolean(req.body?.files?.length);
  if (preSt.files.length === 0 || (!willStage && preSt.stagedCount === 0)) {
    const e = new Error('Nothing staged to commit. Stage changes or enable "Stage all".');
    e.status = 400;
    throw e;
  }

  const mustVerify = projMeta.requireTouchId !== undefined ? Boolean(projMeta.requireTouchId) : Boolean(cfg.requireTouchId);
  const isHardwareKey = Boolean(preSt.signing?.sshReady && preSt.signing?.hardwareBacked);
  let presenceTrailer = '';

  if (preSt.signing?.sshReady && preSt.signing?.keyProvider === 'secretive') {
    // Anti-spoofing: re-confirm right before stamping that Secretive's live agent serves this exact key.
    // Throws a clear error if Secretive is closed or the .pub is not a real Secure Enclave key.
    await verifyLiveHardwareKey(preSt.signing.keyPath);
  }

  if (isHardwareKey) {
    // Hardware-gated key (Apple Secure Enclave via Secretive or FIDO2 sk-ssh):
    // The cryptographic signature itself requires physical biometric/hardware touch!
    presenceTrailer = `Author-Presence: Hardware-Biometric-Key (${preSt.signing.keyProviderLabel})`;
  } else if (mustVerify) {
    // Software key + app-level macOS Touch ID gate — label honestly as app-gated, not hardware-bound.
    const p = await verifyAuthorPresence({
      requireTouchId: true,
      fallbackMode: cfg.presenceFallbackMode,
      useFallback: Boolean(req.body?.useFallback),
      backupPassword: req.body?.backupPassword || '',
      storedHash: cfg.backupPasswordHash,
      reason: `Confirm physical author presence to sign commit for "${project}"`,
    });
    presenceTrailer = p.method === 'touchid'
      ? 'Author-Presence: App-Touch-ID-Gate (software-key; not hardware-bound)'
      : p.trailer;
  }

  const enableRfc3161 = req.body?.rfc3161 !== undefined
    ? Boolean(req.body.rfc3161)
    : (projMeta.enableRfc3161 !== false);

  return commitChanges(dir, {
    message: req.body?.message,
    stageAll: Boolean(req.body?.stageAll),
    files: req.body?.files || [],
    authorName: req.body?.authorName || '',
    authorEmail: req.body?.authorEmail || '',
    telemetry: req.body?.telemetry || null,
    strictTelemetry: Boolean(projMeta.strictTelemetry),
    presenceTrailer,
    rfc3161: enableRfc3161,
  });
}));

app.get('/api/git/log', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return commitLog(dir, req.query.limit);
}));

app.get('/api/git/commit', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return showCommit(dir, q(req, 'hash'));
}));

app.post('/api/git/remote', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return setRemote(dir, req.body?.url, req.body?.name || 'origin');
}));

app.post('/api/git/push', wrap((req) => {
  const dir = writer.projectDir(q(req, 'project'));
  return pushRepo(dir);
}));

app.post('/api/git/github-private', wrap((req) => {
  const project = q(req, 'project');
  const dir = writer.projectDir(project);
  return createPrivateGithubRepo(dir, {
    repoName: req.body?.repoName || project,
    description: req.body?.description || '',
    push: req.body?.push !== false,
  });
}));

// ---- optional external wiki proxy hooks ----
registerWikiProxyRoutes(app, getCfg, wrap);

// ---- built frontend ----
const dist = path.join(APP_DIR, 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('/', (_req, res) => res.type('text').send('Zoadra Docuwriter UI is not built yet. Run "npm run build" first.'));
}

export function startServer(opts = {}) {
  if (opts.port !== undefined) cfg = { ...cfg, port: Number(opts.port) };
  if (opts.host !== undefined) cfg = { ...cfg, host: String(opts.host) };
  if (opts.open !== undefined) cfg = { ...cfg, open: Boolean(opts.open) };

  const listenOn = (port) => new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.once('error', (err) => reject(err));
    server.listen(port, cfg.host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      cfg = { ...cfg, port: actualPort };
      const url = `http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${actualPort}`;
      resolve({ server, port: actualPort, url, close: () => new Promise((r) => server.close(() => r())) });
    });
  });

  return listenOn(cfg.port)
    .catch((err) => {
      if (err.code === 'EADDRINUSE' && opts.allowPortFallback) {
        return listenOn(0);
      }
      throw err;
    })
    .then((started) => {
      if (!opts.quiet) {
        console.log('');
        console.log('  ✒  ZOADRA DOCUWRITER');
        console.log(`     ${started.url}`);
        if (cfg.host === '0.0.0.0' || cfg.host === '::') {
          for (const nets of Object.values(os.networkInterfaces())) {
            for (const n of nets || []) {
              if (n.family === 'IPv4' && !n.internal) console.log(`     http://${n.address}:${started.port}  (LAN)`);
            }
          }
        }
        console.log(`     manuscripts  ${cfg.manuscriptsDir}`);
        console.log(`     wiki hook    ${cfg.wikiEnabled && cfg.wikiUrl ? cfg.wikiUrl : 'disabled (standalone mode)'}`);
        console.log(`     user config  ${cfg.userConfigPath}`);
        console.log('     Press Ctrl+C to stop.');
      }
      if (cfg.open && !opts.noOpen) openExternal(started.url);
      return started;
    });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
