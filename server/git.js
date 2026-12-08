// Per-manuscript Git & GitHub provenance engine.
// Every manuscript folder is its own private Git repository with:
//  - Line-by-line auditable pure-prose .md history
//  - Committed ./allowed_signers so third-party auditors can verify SSH signatures immediately
//  - Honest separation between hardware-gated keys (Secretive Secure Enclave / FIDO2 sk-ssh)
//    and software keys (passphrase-protected ~/.ssh/ keys)
//  - Server-side staged-diff consistency verification against editor telemetry
//  - Independent RFC 3161 cryptographic timestamps stored in Git Notes (refs/notes/rfc3161)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ALLOWED_SIGNERS_PATH, USER_CONFIG_DIR, expandHome } from './config.js';
import { requestRfc3161Timestamp, parseRfc3161Note } from './timestamp.js';

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

export function slugifyRepoName(title) {
  const s = String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return s || 'manuscript';
}

const EXTRA_PATHS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];
function buildEnv(extraEnv = {}) {
  const cur = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const p of EXTRA_PATHS) if (!cur.includes(p)) cur.push(p);
  return { ...process.env, PATH: cur.join(path.delimiter), GIT_TERMINAL_PROMPT: '0', ...extraEnv };
}

function runCmd(bin, args, cwd, timeout = 30000, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { cwd, timeout, maxBuffer: 12 * 1024 * 1024, env: buildEnv(extraEnv) }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || stdout || err.message || `${bin} failed`).trim();
        reject(Object.assign(new Error(msg), { code: err.code, stdout, stderr }));
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}

function runCmdBuffer(bin, args, cwd, timeout = 30000, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { cwd, timeout, encoding: 'buffer', maxBuffer: 12 * 1024 * 1024, env: buildEnv(extraEnv) }, (err, stdout, stderr) => {
      if (err) {
        const msg = (String(stderr || stdout || err.message || `${bin} failed`)).trim();
        reject(Object.assign(new Error(msg), { code: err.code }));
      } else {
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || ''));
      }
    });
  });
}

async function git(dir, args, timeout = 30000, extraEnv = {}) {
  return runCmd('git', args, dir, timeout, extraEnv);
}

const SECRETIVE_DIR = path.join(os.homedir(), 'Library', 'Containers', 'com.maxgoedjen.Secretive.SecretAgent', 'Data');
const SECRETIVE_PUBS = path.join(SECRETIVE_DIR, 'PublicKeys');
const SECRETIVE_SOCK = path.join(SECRETIVE_DIR, 'socket.ssh');

function signingEnvForKey(keyPath) {
  if (keyPath && keyPath.startsWith(SECRETIVE_DIR) && fs.existsSync(SECRETIVE_SOCK)) {
    return { SSH_AUTH_SOCK: SECRETIVE_SOCK };
  }
  return {};
}

export function classifySigningKey(keyPath = '', pubLine = '') {
  const resolved = keyPath ? path.resolve(expandHome(String(keyPath))) : '';
  const line = pubLine || (resolved && fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8').trim().split('\n')[0] || '' : '');
  const keyType = (line.split(/\s+/)[0] || '').trim();
  if (resolved && resolved.startsWith(SECRETIVE_DIR)) {
    return {
      tier: 'hardware-biometric',
      provider: 'secretive',
      label: 'Apple Secure Enclave (Secretive)',
      keyType,
      hardwareBacked: true,
    };
  }
  if (keyType.startsWith('sk-ssh-') || keyType.startsWith('sk-ecdsa-')) {
    return {
      tier: 'hardware-biometric',
      provider: 'fido2',
      label: 'FIDO2 Hardware Security Key',
      keyType,
      hardwareBacked: true,
    };
  }
  return {
    tier: 'software-key',
    provider: 'ssh-file',
    label: 'Software SSH Key (~/.ssh)',
    keyType,
    hardwareBacked: false,
  };
}

const MANUSCRIPT_GITIGNORE = `# Zoadra Docuwriter manuscript repository
# Keep the Git history clean and focused on auditable Markdown prose.
.snapshots/
.trash/
Exports/
.DS_Store
*.tmp
`;

export function isGitRepo(dir) {
  return fs.existsSync(path.join(dir, '.git'));
}

export async function ensureGitignore(dir) {
  const gi = path.join(dir, '.gitignore');
  if (!fs.existsSync(gi)) {
    fs.writeFileSync(gi, MANUSCRIPT_GITIGNORE, 'utf8');
  }
}

export async function getGitIdentity(dir) {
  const read = async (key) => {
    try {
      const r = await git(dir, ['config', '--get', key]);
      return r.stdout.trim();
    } catch {
      return '';
    }
  };
  return {
    name: await read('user.name'),
    email: await read('user.email'),
  };
}

export async function setLocalIdentity(dir, name, email) {
  if (name) await git(dir, ['config', 'user.name', name]);
  if (email) await git(dir, ['config', 'user.email', email]);
}

// ---------- SSH Commit Signing (private key ALWAYS stays in ~/.ssh/ or Apple Secure Enclave) ----------
export function listLocalSshPublicKeys() {
  const keys = [];
  const scanDir = (dirPath, source) => {
    if (!fs.existsSync(dirPath)) return;
    try {
      for (const name of fs.readdirSync(dirPath).sort()) {
        if (!name.endsWith('.pub')) continue;
        const pubPath = path.join(dirPath, name);
        try {
          const stat = fs.statSync(pubPath);
          if (!stat.isFile()) continue;
          const line = fs.readFileSync(pubPath, 'utf8').trim().split('\n')[0] || '';
          const parts = line.split(/\s+/);
          if (parts.length < 2) continue;
          const privPath = pubPath.slice(0, -4);
          const hasPrivate = source === 'secretive' ? fs.existsSync(SECRETIVE_SOCK) : fs.existsSync(privPath);
          const cls = classifySigningKey(pubPath, line);
          keys.push({
            name: source === 'secretive' ? `[Secure Enclave] ${name}` : name,
            pubPath,
            source,
            type: parts[0],
            comment: parts.slice(2).join(' '),
            hasPrivate,
            hardwareBacked: cls.hardwareBacked,
            tier: cls.tier,
            providerLabel: cls.label,
            publicKeyLine: line,
          });
        } catch { /* unreadable */ }
      }
    } catch { /* no access */ }
  };
  scanDir(SECRETIVE_PUBS, 'secretive');
  scanDir(path.join(os.homedir(), '.ssh'), 'ssh');
  return keys;
}

export function validatePublicKeyPath(pubPath) {
  const resolved = path.resolve(expandHome(String(pubPath || '').trim()));
  if (!resolved.endsWith('.pub')) {
    throw httpError(400, 'Select a public SSH key (.pub file inside ~/.ssh/ or Secretive), never a private key.');
  }
  if (!fs.existsSync(resolved)) {
    throw httpError(404, `SSH public key not found at ${resolved}.`);
  }
  const line = fs.readFileSync(resolved, 'utf8').trim().split('\n')[0] || '';
  if (!/^(ssh-|sk-ssh-|ecdsa-|sk-ecdsa-)/.test(line)) {
    throw httpError(400, 'That file does not look like a valid OpenSSH public key (.pub).');
  }
  const isSecretive = resolved.startsWith(SECRETIVE_DIR);
  if (isSecretive) {
    if (!fs.existsSync(SECRETIVE_SOCK)) {
      throw httpError(400, 'Secretive agent socket was not found. Open Secretive on your Mac first.');
    }
  } else {
    const privPath = resolved.slice(0, -4);
    if (!fs.existsSync(privPath)) {
      throw httpError(400, `Matching private key not found alongside ${path.basename(resolved)} in ${path.dirname(resolved)}.`);
    }
  }
  return { resolved, line, isSecretive, classification: classifySigningKey(resolved, line) };
}

function appendAllowedSignerLine(filePath, email, pubLine) {
  if (!email || !pubLine) return;
  const parts = pubLine.trim().split(/\s+/);
  if (parts.length < 2) return;
  const entry = `${email.trim()} namespaces="git" ${parts[0]} ${parts[1]}`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let lines = [];
  if (fs.existsSync(filePath)) {
    lines = fs.readFileSync(filePath, 'utf8').split('\n').filter((l) => l.trim());
  }
  if (!lines.includes(entry)) {
    lines.push(entry);
    fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
  }
}

export function ensureAllowedSigner(email, pubLine, repoDir = '') {
  appendAllowedSignerLine(ALLOWED_SIGNERS_PATH, email, pubLine);
  // Also commit ./allowed_signers directly inside the manuscript repository so any third-party auditor
  // who clones the repo can immediately run `git config --local gpg.ssh.allowedSignersFile ./allowed_signers`.
  if (repoDir && fs.existsSync(repoDir)) {
    appendAllowedSignerLine(path.join(repoDir, 'allowed_signers'), email, pubLine);
  }
}

export async function generateSshSigningKey({
  email = '',
  keyName = 'zoadra_docuwriter_ed25519',
  passphrase = '',
} = {}) {
  const clean = String(keyName || 'zoadra_docuwriter_ed25519').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!clean || clean.includes('..')) throw httpError(400, 'Invalid SSH key filename.');
  const pw = String(passphrase || '');
  if (pw.length < 8) {
    throw httpError(400, 'Software SSH signing keys require a passphrase of at least 8 characters. For passphrase-free hardware Touch ID signing, use Apple Secure Enclave via Secretive instead.');
  }
  const sshDir = path.join(os.homedir(), '.ssh');
  fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  const privPath = path.join(sshDir, clean);
  const pubPath = `${privPath}.pub`;
  if (fs.existsSync(privPath) || fs.existsSync(pubPath)) {
    throw httpError(409, `An SSH key already exists at ~/.ssh/${clean}. Select it from the list or choose a different key filename.`);
  }
  const comment = String(email || 'zoadra-docuwriter-signing').trim();
  await runCmd('ssh-keygen', ['-t', 'ed25519', '-N', pw, '-C', comment, '-f', privPath], sshDir, 15000);
  try { fs.chmodSync(privPath, 0o600); } catch { /* ignore */ }
  const line = fs.readFileSync(pubPath, 'utf8').trim().split('\n')[0] || '';
  if (email && line) ensureAllowedSigner(email, line);
  return {
    created: true,
    pubPath,
    publicKeyLine: line,
    message: `Generated passphrase-protected Ed25519 key in ~/.ssh/${clean}. Run "ssh-add --apple-use-keychain ~/.ssh/${clean}" in Terminal to store its passphrase in macOS Keychain, or use Secretive for hardware Touch ID signing.`,
  };
}

export async function registerGithubSigningKey(pubPath, title = 'Zoadra Docuwriter (Signing)') {
  const { resolved } = validatePublicKeyPath(pubPath);
  const gh = await checkGhStatus(os.homedir());
  if (!gh.available) throw httpError(400, 'GitHub CLI (gh) not found. Copy the public key into GitHub Settings → SSH and GPG keys → Signing Key.');
  if (!gh.authenticated) throw httpError(400, 'GitHub CLI not signed in. Run "gh auth login" or add the public key manually in GitHub Settings.');
  try {
    const r = await runCmd('gh', ['ssh-key', 'add', resolved, '--type', 'signing', '--title', String(title).slice(0, 80)], os.homedir(), 20000);
    return { ok: true, output: (r.stdout + '\n' + r.stderr).trim() };
  } catch (e) {
    const msg = String(e.message || '');
    if (msg.includes('admin:ssh_signing_key') || msg.includes('404')) {
      throw httpError(400, 'GitHub CLI needs the signing-key scope: run "gh auth refresh -h github.com -s admin:ssh_signing_key", OR click "Copy .pub" and paste it in GitHub → Settings → SSH and GPG keys → New SSH key (Key type: Signing Key).');
    }
    throw httpError(400, msg);
  }
}

async function ensureMacKeychainLoaded(dir) {
  if (process.platform !== 'darwin') return;
  try {
    await runCmd('ssh-add', ['--apple-load-keychain'], dir, 5000);
  } catch {
    // Best-effort: ignore if no keychain keys or no ssh-agent.
  }
}

export async function getRepoSigningStatus(dir) {
  const read = async (key) => {
    try {
      const r = await git(dir, ['config', '--get', key]);
      return r.stdout.trim();
    } catch {
      return '';
    }
  };
  const enabled = (await read('commit.gpgsign')).toLowerCase() === 'true';
  const format = await read('gpg.format');
  const keyPath = await read('user.signingkey');
  const allowedSigners = await read('gpg.ssh.allowedSignersFile');
  const cls = keyPath ? classifySigningKey(keyPath) : { tier: 'none', provider: '', label: '', keyType: '', hardwareBacked: false };
  return {
    enabled,
    format: format || 'openpgp',
    keyPath,
    allowedSigners,
    repoAllowedSignersExists: fs.existsSync(path.join(dir, 'allowed_signers')),
    sshReady: enabled && format === 'ssh' && Boolean(keyPath),
    hardwareBacked: cls.hardwareBacked,
    keyTier: cls.tier,
    keyProviderLabel: cls.label,
  };
}

export async function setRepoSigning(dir, { enabled = false, keyPath = '', email = '' } = {}) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  if (enabled) {
    const { resolved, line } = validatePublicKeyPath(keyPath);
    const id = await getGitIdentity(dir);
    const signerEmail = String(email || id.email || '').trim();
    if (signerEmail) ensureAllowedSigner(signerEmail, line, dir);
    await git(dir, ['config', 'gpg.format', 'ssh']);
    await git(dir, ['config', 'user.signingkey', resolved]);
    await git(dir, ['config', 'commit.gpgsign', 'true']);
    // Point directly to the repo's committed ./allowed_signers when present so verification matches what auditors run.
    const repoSigners = path.join(dir, 'allowed_signers');
    await git(dir, ['config', 'gpg.ssh.allowedSignersFile', fs.existsSync(repoSigners) ? repoSigners : ALLOWED_SIGNERS_PATH]);
  } else {
    await git(dir, ['config', 'commit.gpgsign', 'false']);
  }
  return repoStatus(dir);
}

export async function checkGhStatus(dir) {
  try {
    const r = await runCmd('gh', ['api', 'user', '--jq', '.login'], dir, 8000);
    const user = r.stdout.trim();
    return { available: true, authenticated: Boolean(user), user };
  } catch {
    try {
      await runCmd('gh', ['--version'], dir, 4000);
      return { available: true, authenticated: false, user: '' };
    } catch {
      return { available: false, authenticated: false, user: '' };
    }
  }
}

export async function initRepo(dir, {
  name = 'Manuscript',
  authorName = '',
  authorEmail = '',
  sshSigningEnabled = false,
  sshSigningKey = '',
} = {}) {
  await ensureGitignore(dir);
  if (!isGitRepo(dir)) {
    try {
      await git(dir, ['init', '-b', 'main']);
    } catch {
      await git(dir, ['init']);
      try { await git(dir, ['checkout', '-B', 'main']); } catch { /* ignore */ }
    }
  }
  if (authorName || authorEmail) {
    await setLocalIdentity(dir, authorName, authorEmail);
  }
  if (sshSigningEnabled && sshSigningKey) {
    try {
      await setRepoSigning(dir, { enabled: true, keyPath: sshSigningKey, email: authorEmail });
    } catch {
      // Fall back to unsigned init if the configured key was moved/deleted; user can fix in Setup tab.
    }
  }
  let hasHead = true;
  try {
    await git(dir, ['rev-parse', '--verify', 'HEAD']);
  } catch {
    hasHead = false;
  }
  if (!hasHead) {
    const signEnv = signingEnvForKey(sshSigningKey);
    if (sshSigningEnabled && sshSigningKey && !signEnv.SSH_AUTH_SOCK) await ensureMacKeychainLoaded(dir);
    const id = await getGitIdentity(dir);
    const args = [];
    if (!id.name) args.push('-c', 'user.name=Author');
    if (!id.email) args.push('-c', 'user.email=author@local');
    await git(dir, ['add', '-A']);
    await git(dir, [...args, 'commit', '-m', `Initialize manuscript: ${name}`], 60000, signEnv);
  }
  return repoStatus(dir);
}

function parsePorcelain(stdout) {
  const files = [];
  for (const line of stdout.split('\n')) {
    if (!line || line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    let filePath = line.slice(3);
    if (filePath.includes(' -> ')) filePath = filePath.split(' -> ').pop();
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      try { filePath = JSON.parse(filePath); } catch { filePath = filePath.slice(1, -1); }
    }
    const untracked = x === '?' && y === '?';
    const staged = !untracked && x !== ' ';
    const unstaged = untracked || y !== ' ';
    const code = untracked ? '?' : (y !== ' ' ? y : x);
    files.push({ path: filePath, x, y, code, staged, unstaged, untracked });
  }
  return files;
}

export async function repoStatus(dir, { includeGh = false } = {}) {
  const suggestedRepo = slugifyRepoName(path.basename(dir));
  if (!isGitRepo(dir)) {
    const gh = includeGh ? await checkGhStatus(dir) : null;
    return {
      isRepo: false,
      suggestedRepo,
      branch: '',
      remote: '',
      remoteName: '',
      files: [],
      stagedCount: 0,
      unstagedCount: 0,
      untrackedCount: 0,
      clean: true,
      ahead: 0,
      behind: 0,
      totalCommits: 0,
      lastCommit: null,
      identity: await getGitIdentity(dir),
      signing: { enabled: false, format: 'ssh', keyPath: '', sshReady: false, hardwareBacked: false, keyTier: 'none', keyProviderLabel: '' },
      gh,
    };
  }

  let branch = 'main';
  try {
    branch = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim() || 'main';
  } catch { /* unborn */ }

  let remote = '';
  let remoteName = '';
  try {
    remote = (await git(dir, ['remote', 'get-url', 'origin'])).stdout.trim();
    if (remote) remoteName = 'origin';
  } catch {
    try {
      const remotes = (await git(dir, ['remote'])).stdout.trim().split('\n').filter(Boolean);
      if (remotes.length) {
        remoteName = remotes[0];
        remote = (await git(dir, ['remote', 'get-url', remoteName])).stdout.trim();
      }
    } catch { /* no remote */ }
  }

  const por = (await git(dir, ['status', '--porcelain=v1', '-uall'])).stdout;
  const files = parsePorcelain(por);

  let ahead = 0;
  let behind = 0;
  if (remote) {
    try {
      const ab = (await git(dir, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])).stdout.trim();
      const [a, b] = ab.split(/\s+/).map(Number);
      if (Number.isFinite(a)) ahead = a;
      if (Number.isFinite(b)) behind = b;
    } catch { /* no upstream yet */ }
  }

  let totalCommits = 0;
  let lastCommit = null;
  try {
    totalCommits = Number((await git(dir, ['rev-list', '--count', 'HEAD'])).stdout.trim()) || 0;
    const lc = (await git(dir, ['log', '-1', '--format=%H%x1f%h%x1f%aI%x1f%ar%x1f%an%x1f%G?%x1f%s'])).stdout.trim();
    if (lc) {
      const [hash, shortHash, date, relativeDate, author, sigStatus, subject] = lc.split('\x1f');
      lastCommit = { hash, shortHash, date, relativeDate, author, sigStatus, signed: Boolean(sigStatus && sigStatus !== 'N'), subject };
    }
  } catch { /* unborn */ }

  const identity = await getGitIdentity(dir);
  const signing = await getRepoSigningStatus(dir);
  const gh = includeGh ? await checkGhStatus(dir) : null;

  return {
    isRepo: true,
    suggestedRepo,
    branch,
    remote,
    remoteName,
    files,
    stagedCount: files.filter((f) => f.staged).length,
    unstagedCount: files.filter((f) => f.unstaged && !f.untracked).length,
    untrackedCount: files.filter((f) => f.untracked).length,
    clean: files.length === 0,
    ahead,
    behind,
    totalCommits,
    lastCommit,
    identity,
    signing,
    gh,
  };
}

export async function fileDiff(dir, relPath = '', staged = false) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  if (relPath) {
    const por = (await git(dir, ['status', '--porcelain=v1', '--', relPath])).stdout.trim();
    if (por.startsWith('??')) {
      const abs = path.resolve(dir, relPath);
      if (abs.startsWith(path.resolve(dir) + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        const lines = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').split('\n');
        const body = lines.map((l) => `+${l}`).join('\n');
        return {
          path: relPath,
          untracked: true,
          diff: `--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${lines.length} @@\n${body}`,
        };
      }
    }
  }
  const args = ['diff', ...(staged ? ['--cached'] : []), '--unified=3', ...(relPath ? ['--', relPath] : [])];
  const r = await git(dir, args);
  return { path: relPath, staged, diff: r.stdout };
}

export async function stageFiles(dir, paths = [], all = false) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  if (all || !paths.length) {
    await git(dir, ['add', '-A']);
  } else {
    await git(dir, ['add', '--', ...paths]);
  }
  return repoStatus(dir);
}

export async function unstageFiles(dir, paths = [], all = false) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  try {
    if (all || !paths.length) await git(dir, ['reset', 'HEAD']);
    else await git(dir, ['reset', 'HEAD', '--', ...paths]);
  } catch {
    if (all || !paths.length) await git(dir, ['rm', '--cached', '-r', '.']);
    else await git(dir, ['rm', '--cached', '--', ...paths]);
  }
  return repoStatus(dir);
}

// ---------- Server-side staged-diff prose character measurement (cross-checks editor telemetry) ----------
const FM_FIELD_RE = /^(?:---|title:|status:|label:|synopsis:|notes:|target:|order:|mode:|author:|created:|updated:|words:|settings:|\s+\w+:)/;

export async function measureStagedProseDiff(dir) {
  try {
    const r = await git(dir, ['diff', '--cached', '--unified=0', '--', '*.md', ':!README.md']);
    let addedChars = 0;
    let deletedChars = 0;
    for (const line of r.stdout.split('\n')) {
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@') || line.startsWith('diff ')) continue;
      if (line.startsWith('+')) {
        const content = line.slice(1).replace(/<!--\s*(?:indent|pagebreak)\s*-->/gi, '').trim();
        if (!content || FM_FIELD_RE.test(content)) continue;
        addedChars += content.length;
      } else if (line.startsWith('-')) {
        const content = line.slice(1).replace(/<!--\s*(?:indent|pagebreak)\s*-->/gi, '').trim();
        if (!content || FM_FIELD_RE.test(content)) continue;
        deletedChars += content.length;
      }
    }
    return { addedChars, deletedChars, netChars: Math.max(0, addedChars - deletedChars) };
  } catch {
    return { addedChars: 0, deletedChars: 0, netChars: 0 };
  }
}

function buildTelemetryAndConsistency(telemetry, stagedStats, strictTelemetry = false) {
  const actualAdded = stagedStats?.addedChars || 0;
  const hasTelemetry = telemetry && typeof telemetry === 'object';
  const keys = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.keystrokes || 0))) : 0;
  const backspaces = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.backspaces || 0))) : 0;
  const pasted = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.pastedChars || 0))) : 0;
  const pasteEvents = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.pasteEvents || 0))) : 0;
  const dropped = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.droppedChars || 0))) : 0;
  const dropEvents = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.dropEvents || 0))) : 0;
  const secs = hasTelemetry ? Math.max(0, Math.round(Number(telemetry.activeSeconds || 0))) : 0;
  const wordDelta = hasTelemetry && Number.isFinite(Number(telemetry.wordDelta)) ? Math.round(Number(telemetry.wordDelta)) : null;

  // Server-side consistency check: compare actual staged prose additions against reported editor input.
  // Because line-based diffs re-emit a whole paragraph when one word changes inside it, we compare
  // against netChars (addedChars - deletedChars, floored at 0) AND also flag large whole-block injections.
  const reportedInput = keys + pasted + dropped;
  const netAdded = stagedStats?.netChars || 0;
  // Generous margin (1.25x + 80 chars) accounts for Markdown syntax overhead, smart punctuation, and short edits.
  const allowedNet = Math.round(reportedInput * 1.25) + 80;
  const mismatch = netAdded > allowedNet;
  const unaccounted = mismatch ? Math.max(0, netAdded - reportedInput) : 0;

  if (mismatch && strictTelemetry) {
    throw httpError(
      400,
      `Telemetry consistency mismatch blocked commit: staged Markdown adds ${netAdded} net prose chars, but only ${reportedInput} chars were typed/pasted/dropped in Docuwriter (+${unaccounted} unaccounted chars from external edits). Review changes or disable strict telemetry mode.`,
      { code: 'TELEMETRY_MISMATCH', netAdded, reportedInput, unaccounted },
    );
  }

  if (!hasTelemetry && actualAdded === 0) {
    return { trailerText: '', consistency: 'ok', unaccounted: 0 };
  }

  const mins = secs < 60 && secs > 0 ? '<1' : String(Math.round(secs / 60));
  const lines = [];
  if (hasTelemetry) {
    lines.push(
      `Drafting-Active-Minutes: ${mins}`,
      `Drafting-Keystrokes: ${keys}`,
      `Drafting-Backspaces: ${backspaces}`,
      `Drafting-Pasted-Chars: ${pasted}${pasteEvents ? ` (${pasteEvents} paste${pasteEvents === 1 ? '' : 's'})` : ''}`,
      `Drafting-Dropped-Chars: ${dropped}${dropEvents ? ` (${dropEvents} drop${dropEvents === 1 ? '' : 's'})` : ''}`,
    );
    if (wordDelta !== null) {
      lines.push(`Drafting-Word-Delta: ${wordDelta > 0 ? `+${wordDelta}` : String(wordDelta)}`);
    }
  }
  if (actualAdded > 0 || hasTelemetry) {
    lines.push(`Drafting-Actual-Added-Chars: ${actualAdded} (net +${netAdded})`);
    lines.push(
      mismatch
        ? `Drafting-Consistency: mismatch (+${unaccounted} unaccounted chars outside editor)`
        : 'Drafting-Consistency: ok',
    );
  }

  return {
    trailerText: lines.join('\n'),
    consistency: mismatch ? 'mismatch' : 'ok',
    unaccounted,
  };
}

// ---------- RFC 3161 Git Notes attachment ----------
export async function stampCommitRfc3161(dir, hash = 'HEAD', preferredTsa = '') {
  if (!isGitRepo(dir)) throw httpError(400, 'Not a Git repository.');
  const rev = (await git(dir, ['rev-parse', hash])).stdout.trim();
  const commitObjBytes = await runCmdBuffer('git', ['cat-file', 'commit', rev], dir, 15000);
  const res = await requestRfc3161Timestamp(commitObjBytes, preferredTsa);
  if (!res.ok) return { ok: false, hash: rev, error: res.error };
  await git(dir, ['notes', '--ref=rfc3161', 'add', '-f', '-m', res.noteText, rev]);
  return { ok: true, hash: rev, tsaUrl: res.tsaUrl, genTime: res.genTime, sha256: res.sha256 };
}

async function getRfc3161NoteMap(dir) {
  const map = new Map();
  try {
    const listed = (await git(dir, ['notes', '--ref=rfc3161', 'list'])).stdout.trim();
    if (!listed) return map;
    for (const line of listed.split('\n')) {
      const [noteBlob, commitHash] = line.trim().split(/\s+/);
      if (!noteBlob || !commitHash) continue;
      try {
        const body = (await git(dir, ['cat-file', 'blob', noteBlob])).stdout;
        const parsed = parseRfc3161Note(body);
        if (parsed) map.set(commitHash, parsed);
      } catch { /* ignore */ }
    }
  } catch { /* no rfc3161 notes yet */ }
  return map;
}

export async function commitChanges(dir, {
  message = '',
  stageAll = false,
  files = [],
  authorName = '',
  authorEmail = '',
  telemetry = null,
  strictTelemetry = false,
  presenceTrailer = '',
  rfc3161 = false,
  tsaUrl = '',
} = {}) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  if (stageAll) {
    await git(dir, ['add', '-A']);
  } else if (files && files.length) {
    await git(dir, ['add', '--', ...files]);
  }
  const st = await repoStatus(dir);
  if (st.stagedCount === 0) {
    throw httpError(400, 'Nothing staged to commit. Stage changes or enable "Stage all".');
  }

  // Server-side staged-diff check against editor telemetry
  const stagedStats = await measureStagedProseDiff(dir);
  const tel = buildTelemetryAndConsistency(telemetry, stagedStats, strictTelemetry);

  let msg = String(message || '').trim() || `Drafting checkpoint (${st.stagedCount} file${st.stagedCount === 1 ? '' : 's'})`;
  const trailerBlocks = [];
  if (presenceTrailer) trailerBlocks.push(String(presenceTrailer).trim());
  if (tel.trailerText) trailerBlocks.push(tel.trailerText);
  if (trailerBlocks.length) {
    msg = `${msg}\n\n${trailerBlocks.join('\n')}`;
  }
  const id = await getGitIdentity(dir);
  const name = authorName || id.name;
  const email = authorEmail || id.email;
  if (!name || !email) {
    throw httpError(400, 'Set your Git author name and email in the Git panel (or global git config) before committing.');
  }
  const prefix = [];
  if (authorName) prefix.push('-c', `user.name=${authorName}`);
  if (authorEmail) prefix.push('-c', `user.email=${authorEmail}`);
  const signEnv = signingEnvForKey(st.signing?.keyPath);
  if (st.signing?.sshReady && !signEnv.SSH_AUTH_SOCK) await ensureMacKeychainLoaded(dir);
  try {
    await git(dir, [...prefix, 'commit', '-m', msg], 90000, signEnv);
  } catch (e) {
    const m = String(e.message || '');
    if (m.includes('ssh-keygen') || m.includes('signing') || m.includes('gpg') || m.includes('agent')) {
      throw httpError(400, `SSH commit signing failed: ${m}. If using a passphrase-protected key, load it into macOS Keychain via "ssh-add --apple-use-keychain <key>", or switch to Secretive (Apple Secure Enclave).`);
    }
    throw e;
  }

  // Optional RFC 3161 external cryptographic timestamp (non-blocking if offline)
  let timestamp = null;
  if (rfc3161) {
    try {
      timestamp = await stampCommitRfc3161(dir, 'HEAD', tsaUrl);
    } catch (e) {
      timestamp = { ok: false, error: e.message };
    }
  }

  const next = await repoStatus(dir);
  return { ok: true, commit: next.lastCommit, consistency: tel.consistency, timestamp, status: next };
}

export async function commitLog(dir, limit = 40) {
  if (!isGitRepo(dir)) return [];
  try {
    const [r, tsaNotes, signStatus] = await Promise.all([
      git(dir, [
        'log',
        '-n', String(Math.min(200, Math.max(1, Number(limit) || 40))),
        '--shortstat',
        '--format=%x1e%H%x1f%h%x1f%aI%x1f%ar%x1f%an%x1f%ae%x1f%G?%x1f%s%x1f%b%x1d',
      ]),
      getRfc3161NoteMap(dir),
      getRepoSigningStatus(dir),
    ]);
    const entries = [];
    for (const chunk of r.stdout.split('\x1e')) {
      const trimmed = chunk.trim();
      if (!trimmed) continue;
      const [metaPart, statPart = ''] = trimmed.split('\x1d');
      const [hash, shortHash, date, relativeDate, author, email, sigStatus, subject, body = ''] = metaPart.split('\x1f');
      const statLine = (statPart.split('\n').find((l) => l.includes('changed')) || '').trim();
      const bodyLines = body.split('\n').map((l) => l.trim());
      const telemetryLines = bodyLines.filter((l) => l.startsWith('Drafting-'));
      const consistencyLine = bodyLines.find((l) => l.startsWith('Drafting-Consistency:')) || '';
      const consistency = consistencyLine.includes('mismatch') ? 'mismatch' : consistencyLine.includes('ok') ? 'ok' : '';
      const presenceLine = bodyLines.find((l) => l.startsWith('Author-Presence:')) || '';
      const verified = sigStatus === 'G';
      // Only treat hardware biometric presence as verified if the commit ALSO carries a verified cryptographic signature.
      let presence = '';
      if (presenceLine.includes('Hardware-Biometric-Key') && verified && signStatus.hardwareBacked) {
        presence = 'hardware-biometric';
      } else if (presenceLine.includes('App-Touch-ID-Gate') || presenceLine.includes('macOS-Touch-ID')) {
        presence = 'app-touchid';
      } else if (presenceLine.includes('macOS-Passcode')) {
        presence = 'passcode';
      } else if (presenceLine.includes('Backup-Password')) {
        presence = 'backup-password';
      }
      const rfc3161 = tsaNotes.get(hash) || null;
      entries.push({
        hash,
        shortHash,
        date,
        relativeDate,
        author,
        email,
        sigStatus: sigStatus || 'N',
        signed: Boolean(sigStatus && sigStatus !== 'N'),
        verified,
        presence,
        consistency,
        rfc3161,
        subject,
        telemetry: telemetryLines,
        stat: statLine,
      });
    }
    return entries;
  } catch {
    return [];
  }
}

export async function showCommit(dir, hash) {
  if (!isGitRepo(dir)) throw httpError(400, 'Not a Git repository.');
  if (!/^[a-f0-9]{6,40}$/i.test(String(hash || ''))) throw httpError(400, 'Invalid commit hash.');
  const r = await git(dir, ['show', '--show-signature', '--notes=rfc3161', '--stat', '--patch', '--unified=3', hash]);
  return { hash, diff: r.stdout };
}

export async function setRemote(dir, url, name = 'origin') {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) throw httpError(400, 'Enter a remote Git repository URL.');
  if (!/^(https?:\/\/|git@|ssh:\/\/|file:\/\/)/i.test(cleanUrl)) {
    throw httpError(400, 'Remote URL must start with https://, git@, ssh://, or file://.');
  }
  const rName = String(name || 'origin').replace(/[^a-zA-Z0-9_-]/g, '') || 'origin';
  try {
    await git(dir, ['remote', 'get-url', rName]);
    await git(dir, ['remote', 'set-url', rName, cleanUrl]);
  } catch {
    await git(dir, ['remote', 'add', rName, cleanUrl]);
  }
  return repoStatus(dir);
}

export async function pushRepo(dir) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  const st = await repoStatus(dir);
  if (!st.remote) throw httpError(400, 'No Git remote configured. Create a private GitHub repo or add a remote URL first.');
  const remoteName = st.remoteName || 'origin';
  const r = await git(dir, ['push', '-u', remoteName, st.branch || 'main'], 60000);
  // Also push RFC 3161 timestamp Git Notes if any exist.
  let notesOut = '';
  try {
    await git(dir, ['rev-parse', '--verify', 'refs/notes/rfc3161']);
    const nr = await git(dir, ['push', remoteName, 'refs/notes/rfc3161'], 60000);
    notesOut = (nr.stdout + '\n' + nr.stderr).trim();
  } catch { /* no rfc3161 notes yet */ }
  return { ok: true, output: [r.stdout, r.stderr, notesOut].filter(Boolean).join('\n').trim(), status: await repoStatus(dir) };
}

export async function createPrivateGithubRepo(dir, { repoName = '', description = '', push = true } = {}) {
  if (!isGitRepo(dir)) {
    await initRepo(dir, { name: path.basename(dir) });
  }
  const gh = await checkGhStatus(dir);
  if (!gh.available) throw httpError(400, 'GitHub CLI (gh) was not found on this machine. Add a private remote URL manually instead.');
  if (!gh.authenticated) throw httpError(400, 'GitHub CLI is not signed in. Run "gh auth login" in your terminal, or paste a private remote URL manually.');
  const slug = slugifyRepoName(repoName || path.basename(dir));
  const st = await repoStatus(dir);
  if (st.remote) {
    throw httpError(409, `A Git remote (${st.remote}) is already linked to this manuscript.`);
  }
  // SAFETY INVARIANT: Always create manuscript repos as --private.
  const args = ['repo', 'create', slug, '--private', '--source=.', '--remote=origin'];
  if (description) args.push('--description', String(description).slice(0, 200));
  if (push && st.totalCommits > 0) args.push('--push');
  const r = await runCmd('gh', args, dir, 60000);
  if (push) {
    try {
      await git(dir, ['rev-parse', '--verify', 'refs/notes/rfc3161']);
      await git(dir, ['push', 'origin', 'refs/notes/rfc3161'], 60000);
    } catch { /* no notes yet */ }
  }
  const next = await repoStatus(dir, { includeGh: true });
  return { ok: true, repo: slug, output: (r.stdout + '\n' + r.stderr).trim(), status: next };
}
