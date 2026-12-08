// Per-manuscript Git & GitHub provenance engine.
// Every manuscript folder is its own private Git repository with line-by-line auditable .md history.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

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

function runCmd(bin, args, cwd, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { cwd, timeout, maxBuffer: 12 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || stdout || err.message || `${bin} failed`).trim();
        reject(Object.assign(new Error(msg), { code: err.code, stdout, stderr }));
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}

async function git(dir, args, timeout = 30000) {
  return runCmd('git', args, dir, timeout);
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

export async function initRepo(dir, { name = 'Manuscript', authorName = '', authorEmail = '' } = {}) {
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
  // Ensure we have an initial commit if the repository has no HEAD yet.
  let hasHead = true;
  try {
    await git(dir, ['rev-parse', '--verify', 'HEAD']);
  } catch {
    hasHead = false;
  }
  if (!hasHead) {
    const id = await getGitIdentity(dir);
    const args = [];
    if (!id.name) args.push('-c', 'user.name=Author');
    if (!id.email) args.push('-c', 'user.email=author@local');
    await git(dir, ['add', '-A']);
    await git(dir, [...args, 'commit', '-m', `Initialize manuscript: ${name}`]);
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
    const lc = (await git(dir, ['log', '-1', '--format=%H%x1f%h%x1f%aI%x1f%ar%x1f%an%x1f%s'])).stdout.trim();
    if (lc) {
      const [hash, shortHash, date, relativeDate, author, subject] = lc.split('\x1f');
      lastCommit = { hash, shortHash, date, relativeDate, author, subject };
    }
  } catch { /* unborn */ }

  const identity = await getGitIdentity(dir);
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
    gh,
  };
}

export async function fileDiff(dir, relPath = '', staged = false) {
  if (!isGitRepo(dir)) throw httpError(400, 'Initialize Git for this manuscript first.');
  if (relPath) {
    // Check if untracked so we still render a real line-by-line addition diff.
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

export async function commitChanges(dir, { message = '', stageAll = false, files = [], authorName = '', authorEmail = '' } = {}) {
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
  const msg = String(message || '').trim() || `Drafting checkpoint (${st.stagedCount} file${st.stagedCount === 1 ? '' : 's'})`;
  const id = await getGitIdentity(dir);
  const name = authorName || id.name;
  const email = authorEmail || id.email;
  if (!name || !email) {
    throw httpError(400, 'Set your Git author name and email in the Git panel (or global git config) before committing.');
  }
  const prefix = [];
  if (authorName) prefix.push('-c', `user.name=${authorName}`);
  if (authorEmail) prefix.push('-c', `user.email=${authorEmail}`);
  await git(dir, [...prefix, 'commit', '-m', msg]);
  const next = await repoStatus(dir);
  return { ok: true, commit: next.lastCommit, status: next };
}

export async function commitLog(dir, limit = 40) {
  if (!isGitRepo(dir)) return [];
  try {
    const r = await git(dir, ['log', `-n`, String(Math.min(200, Math.max(1, Number(limit) || 40))), '--shortstat', '--format=%x1e%H%x1f%h%x1f%aI%x1f%ar%x1f%an%x1f%ae%x1f%s']);
    const entries = [];
    for (const chunk of r.stdout.split('\x1e')) {
      const trimmed = chunk.trim();
      if (!trimmed) continue;
      const lines = trimmed.split('\n');
      const [hash, shortHash, date, relativeDate, author, email, subject] = lines[0].split('\x1f');
      const statLine = (lines.slice(1).find((l) => l.includes('changed')) || '').trim();
      entries.push({ hash, shortHash, date, relativeDate, author, email, subject, stat: statLine });
    }
    return entries;
  } catch {
    return [];
  }
}

export async function showCommit(dir, hash) {
  if (!isGitRepo(dir)) throw httpError(400, 'Not a Git repository.');
  if (!/^[a-f0-9]{6,40}$/i.test(String(hash || ''))) throw httpError(400, 'Invalid commit hash.');
  const r = await git(dir, ['show', '--stat', '--patch', '--unified=3', hash]);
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
