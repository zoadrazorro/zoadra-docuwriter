// Per-manuscript Git & GitHub provenance engine.
// Every manuscript folder is its own private Git repository with line-by-line auditable .md history,
// optional SSH commit signing (private key stays strictly in ~/.ssh/ — never inside any repo),
// and optional non-invasive drafting telemetry commit trailers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ALLOWED_SIGNERS_PATH, USER_CONFIG_DIR, expandHome } from './config.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });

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

// ---------- SSH Commit Signing (private key ALWAYS stays in ~/.ssh/ or Apple Secure Enclave via Secretive) ----------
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
          keys.push({
            name: source === 'secretive' ? `[Secure Enclave] ${name}` : name,
            pubPath,
            source,
            type: parts[0],
            comment: parts.slice(2).join(' '),
            hasPrivate,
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
  if (!/^(ssh-|sk-ssh-|ecdsa-)/.test(line)) {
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
  return { resolved, line, isSecretive };
}

export function ensureAllowedSigner(email, pubLine) {
  if (!email || !pubLine) return;
  const parts = pubLine.trim().split(/\s+/);
  if (parts.length < 2) return;
  const entry = `${email.trim()} namespaces="git" ${parts[0]} ${parts[1]}`;
  fs.mkdirSync(USER_CONFIG_DIR, { recursive: true });
  let lines = [];
  if (fs.existsSync(ALLOWED_SIGNERS_PATH)) {
    lines = fs.readFileSync(ALLOWED_SIGNERS_PATH, 'utf8').split('\n').filter((l) => l.trim());
  }
  if (!lines.includes(entry)) {
    lines.push(entry);
    fs.writeFileSync(ALLOWED_SIGNERS_PATH, `${lines.join('\n')}\n`, 'utf8');
  }
}

export async function generateSshSigningKey({ email = '', keyName = 'zoadra_docuwriter_ed25519' } = {}) {
  const clean = String(keyName || 'zoadra_docuwriter_ed25519').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!clean || clean.includes('..')) throw httpError(400, 'Invalid SSH key filename.');
  const sshDir = path.join(os.homedir(), '.ssh');
  fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  const privPath = path.join(sshDir, clean);
  const pubPath = `${privPath}.pub`;
  if (fs.existsSync(privPath) || fs.existsSync(pubPath)) {
    const line = fs.existsSync(pubPath) ? fs.readFileSync(pubPath, 'utf8').trim().split('\n')[0] : '';
    if (email && line) ensureAllowedSigner(email, line);
    return { created: false, pubPath, publicKeyLine: line, message: `Using existing SSH key at ${pubPath}.` };
  }
  const comment = String(email || 'zoadra-docuwriter-signing').trim();
  // Passphrase-free dedicated signing key stored strictly in ~/.ssh/ (0600) so GUI & timed auto-commits sign cleanly.
  await runCmd('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', comment, '-f', privPath], sshDir, 15000);
  try { fs.chmodSync(privPath, 0o600); } catch { /* ignore */ }
  const line = fs.readFileSync(pubPath, 'utf8').trim().split('\n')[0] || '';
  if (email && line) ensureAllowedSigner(email, line);
  return { created: true, pubPath, publicKeyLine: line, message: `Generated dedicated Ed25519 signing key in ~/.ssh/${clean} (private key stays strictly local).` };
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
  return {
    enabled,
    format: format || 'openpgp',
    keyPath,
    allowedSigners,
    sshReady: enabled && format === 'ssh' && Boolean(keyPath),
  };
}

export async function setRepoSigning(dir, { enabled = false, keyPath = '', email = '' } = {}) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  if (enabled) {
    const { resolved, line } = validatePublicKeyPath(keyPath);
    const id = await getGitIdentity(dir);
    const signerEmail = String(email || id.email || '').trim();
    if (signerEmail) ensureAllowedSigner(signerEmail, line);
    await git(dir, ['config', 'gpg.format', 'ssh']);
    await git(dir, ['config', 'user.signingkey', resolved]);
    await git(dir, ['config', 'commit.gpgsign', 'true']);
    await git(dir, ['config', 'gpg.ssh.allowedSignersFile', ALLOWED_SIGNERS_PATH]);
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
      // Fall back to unsigned init if the configured key was moved/deleted; user can fix in Remote & Signing tab.
    }
  }
  // Ensure we have an initial commit if the repository has no HEAD yet.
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
    await git(dir, [...args, 'commit', '-m', `Initialize manuscript: ${name}`], 30000, signEnv);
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
      signing: { enabled: false, format: 'ssh', keyPath: '', sshReady: false },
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
      const ab = (await git(dir, ['rev-list', '--left-right', '--count', `HEAD...@{upstream}`])).stdout.trim();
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
      lastCommit = { hash, shortHash, date, relativeDate, author, sigStatus, signed: sigStatus && sigStatus !== 'N', subject };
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

function formatTelemetryTrailers(telemetry) {
  if (!telemetry || typeof telemetry !== 'object') return '';
  const keys = Math.max(0, Math.round(Number(telemetry.keystrokes || 0)));
  const backspaces = Math.max(0, Math.round(Number(telemetry.backspaces || 0)));
  const pasted = Math.max(0, Math.round(Number(telemetry.pastedChars || 0)));
  const pasteEvents = Math.max(0, Math.round(Number(telemetry.pasteEvents || 0)));
  const secs = Math.max(0, Math.round(Number(telemetry.activeSeconds || 0)));
  const wordDelta = Number.isFinite(Number(telemetry.wordDelta)) ? Math.round(Number(telemetry.wordDelta)) : null;

  if (keys === 0 && backspaces === 0 && pasted === 0 && secs === 0 && !wordDelta) return '';

  const mins = secs < 60 && secs > 0 ? '<1' : String(Math.round(secs / 60));
  const lines = [
    `Drafting-Active-Minutes: ${mins}`,
    `Drafting-Keystrokes: ${keys}`,
    `Drafting-Backspaces: ${backspaces}`,
    `Drafting-Pasted-Chars: ${pasted}${pasteEvents ? ` (${pasteEvents} paste${pasteEvents === 1 ? '' : 's'})` : ''}`,
  ];
  if (wordDelta !== null) {
    lines.push(`Drafting-Word-Delta: ${wordDelta > 0 ? `+${wordDelta}` : String(wordDelta)}`);
  }
  return lines.join('\n');
}

export async function commitChanges(dir, {
  message = '',
  stageAll = false,
  files = [],
  authorName = '',
  authorEmail = '',
  telemetry = null,
  presenceTrailer = '',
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
  let msg = String(message || '').trim() || `Drafting checkpoint (${st.stagedCount} file${st.stagedCount === 1 ? '' : 's'})`;
  const trailerBlocks = [];
  if (presenceTrailer) trailerBlocks.push(String(presenceTrailer).trim());
  const telemetryStr = formatTelemetryTrailers(telemetry);
  if (telemetryStr) trailerBlocks.push(telemetryStr);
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
    await git(dir, [...prefix, 'commit', '-m', msg], 60000, signEnv);
  } catch (e) {
    const m = String(e.message || '');
    if (m.includes('ssh-keygen') || m.includes('signing') || m.includes('gpg')) {
      throw httpError(400, `SSH commit signing failed: ${m}. Check your signing key path in Remote & Signing (passphrase-protected keys must be loaded in ssh-agent, or generate a dedicated signing key).`);
    }
    throw e;
  }
  const next = await repoStatus(dir);
  return { ok: true, commit: next.lastCommit, status: next };
}

export async function commitLog(dir, limit = 40) {
  if (!isGitRepo(dir)) return [];
  try {
    const r = await git(dir, [
      'log',
      '-n', String(Math.min(200, Math.max(1, Number(limit) || 40))),
      '--shortstat',
      '--format=%x1e%H%x1f%h%x1f%aI%x1f%ar%x1f%an%x1f%ae%x1f%G?%x1f%s%x1f%b%x1d',
    ]);
    const entries = [];
    for (const chunk of r.stdout.split('\x1e')) {
      const trimmed = chunk.trim();
      if (!trimmed) continue;
      const [metaPart, statPart = ''] = trimmed.split('\x1d');
      const [hash, shortHash, date, relativeDate, author, email, sigStatus, subject, body = ''] = metaPart.split('\x1f');
      const statLine = (statPart.split('\n').find((l) => l.includes('changed')) || '').trim();
      // Extract compact drafting telemetry & presence trailers if present
      const bodyLines = body.split('\n').map((l) => l.trim());
      const telemetryLines = bodyLines.filter((l) => l.startsWith('Drafting-'));
      const presenceLine = bodyLines.find((l) => l.startsWith('Author-Presence:')) || '';
      const presence = presenceLine.includes('macOS-Touch-ID')
        ? 'touchid'
        : presenceLine.includes('macOS-Passcode')
          ? 'passcode'
          : presenceLine.includes('Backup-Password')
            ? 'backup-password'
            : '';
      entries.push({
        hash,
        shortHash,
        date,
        relativeDate,
        author,
        email,
        sigStatus: sigStatus || 'N',
        signed: Boolean(sigStatus && sigStatus !== 'N'),
        verified: sigStatus === 'G',
        presence,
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
  const r = await git(dir, ['show', '--show-signature', '--stat', '--patch', '--unified=3', hash]);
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
  const r = await git(dir, ['push', '-u', st.remoteName || 'origin', st.branch || 'main'], 60000);
  return { ok: true, output: (r.stdout + '\n' + r.stderr).trim(), status: await repoStatus(dir) };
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
  const next = await repoStatus(dir, { includeGh: true });
  return { ok: true, repo: slug, output: (r.stdout + '\n' + r.stderr).trim(), status: next };
}
