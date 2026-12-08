// Configuration for Zoadra Docuwriter.
// Personal paths and external wiki hook URLs live in ~/.zoadra-docuwriter/config.json
// (strictly outside this public repository).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const UNPACKED_APP_DIR = APP_DIR.includes('app.asar')
  ? APP_DIR.replace('app.asar', 'app.asar.unpacked')
  : APP_DIR;
export const USER_CONFIG_DIR = path.join(os.homedir(), '.zoadra-docuwriter');
export const USER_CONFIG_PATH = path.join(USER_CONFIG_DIR, 'config.json');
export const ALLOWED_SIGNERS_PATH = path.join(USER_CONFIG_DIR, 'allowed_signers');

export function expandHome(p) {
  if (!p) return p;
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(1));
  return p;
}

function detectPython(preferred) {
  const candidates = preferred ? [preferred] : process.platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python'];
  for (const c of candidates) {
    try {
      const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 5000 });
      if (r.status === 0) return c;
    } catch { /* try next */ }
  }
  return candidates[0];
}

export function readUserConfig() {
  if (!fs.existsSync(USER_CONFIG_PATH)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(USER_CONFIG_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeUserConfig(patch) {
  const cur = readUserConfig();
  const next = { ...cur };
  for (const k of [
    'manuscriptsDir', 'wikiUrl', 'wikiEnabled', 'defaultAuthor',
    'gitAuthorName', 'gitAuthorEmail', 'sshSigningEnabled', 'sshSigningKey',
    'requireTouchId', 'presenceFallbackMode', 'backupPasswordHash', 'presenceConfigured', 'python',
  ]) {
    if (patch[k] !== undefined) next[k] = patch[k];
  }
  fs.mkdirSync(USER_CONFIG_DIR, { recursive: true });
  fs.writeFileSync(USER_CONFIG_PATH, JSON.stringify(next, null, 2));
  return next;
}

export function loadConfig(argv = process.argv.slice(2)) {
  const file = readUserConfig();
  const arg = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const defaultManuscripts = path.join(os.homedir(), 'Documents', 'ZoadraDocuwriter', 'Manuscripts');
  const manuscriptsRaw = arg('manuscripts') || process.env.ZOADRA_MANUSCRIPTS_DIR || file.manuscriptsDir || defaultManuscripts;
  const manuscriptsDir = path.resolve(expandHome(manuscriptsRaw));
  fs.mkdirSync(manuscriptsDir, { recursive: true });

  const wikiUrlRaw = arg('wiki') ?? process.env.ZOADRA_WIKI_URL ?? file.wikiUrl ?? 'http://localhost:4747';
  const wikiEnabled = file.wikiEnabled !== undefined ? Boolean(file.wikiEnabled) : Boolean(String(wikiUrlRaw || '').trim());

  return {
    appDir: APP_DIR,
    userConfigPath: USER_CONFIG_PATH,
    manuscriptsDir,
    wikiUrl: String(wikiUrlRaw || '').trim().replace(/\/+$/, ''),
    wikiEnabled,
    defaultAuthor: String(file.defaultAuthor || '').trim(),
    gitAuthorName: String(file.gitAuthorName || '').trim(),
    gitAuthorEmail: String(file.gitAuthorEmail || '').trim(),
    sshSigningEnabled: Boolean(file.sshSigningEnabled),
    sshSigningKey: file.sshSigningKey ? path.resolve(expandHome(String(file.sshSigningKey).trim())) : '',
    requireTouchId: Boolean(file.requireTouchId),
    presenceFallbackMode: ['macos-passcode', 'custom-password', 'none'].includes(file.presenceFallbackMode)
      ? file.presenceFallbackMode
      : 'macos-passcode',
    backupPasswordHash: String(file.backupPasswordHash || ''),
    presenceConfigured: Boolean(file.presenceConfigured),
    allowedSignersPath: ALLOWED_SIGNERS_PATH,
    port: Number(arg('port') || process.env.PORT || file.port || 4848),
    host: arg('host') || (argv.includes('--lan') ? '0.0.0.0' : undefined) || process.env.HOST || file.host || '127.0.0.1',
    open: !argv.includes('--no-open') && file.openBrowser !== false,
    python: detectPython(arg('python') || process.env.ZOADRA_PYTHON || file.python),
  };
}
