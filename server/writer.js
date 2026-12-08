// Zoadra Docuwriter manuscript manager:
// Manuscripts, 7-stage folders, native auditable .md documents, snapshots, export, and compile.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { UNPACKED_APP_DIR } from './config.js';
import { parseMarkdownDoc, serializeMarkdownDoc, htmlToText, countWords, markdownToHtml } from './markdownDoc.js';
import { initRepo, repoStatus, isGitRepo, slugifyRepoName } from './git.js';

export const httpError = (status, message) => Object.assign(new Error(message), { status });

export const STAGES = [
  '1 Inspiration',
  '2 Research & Notes',
  '3 Outline',
  '4 First Draft',
  '5 Revision',
  '6 Editing & Polish',
  '7 Final Manuscript',
];

export const DOC_EXT = '.md';
const META_FILES = ['manuscript.json', 'project.json'];

const EXPORT_TYPES = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'manuscript-docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  pdf: 'application/pdf',
  md: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
};

const nowIso = () => new Date().toISOString();
const toPosix = (p) => p.split(path.sep).join('/');
const cleanName = (s) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/^\.+/, '').trim().slice(0, 120);

export class Writer {
  constructor(getCfg) {
    this.getCfg = getCfg;
  }

  get root() {
    const r = this.getCfg().manuscriptsDir;
    fs.mkdirSync(r, { recursive: true });
    return r;
  }

  _metaFile(dir) {
    for (const f of META_FILES) {
      const p = path.join(dir, f);
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  // ---------- paths ----------
  projectDir(project) {
    const name = cleanName(project);
    if (!name) throw httpError(400, 'No manuscript specified.');
    const dir = path.join(this.root, name);
    if (!this._metaFile(dir)) throw httpError(404, `No manuscript called “${name}”.`);
    return dir;
  }

  inProject(project, rel = '') {
    const dir = this.projectDir(project);
    const abs = path.resolve(dir, String(rel || '').replace(/^[/\\]+/, ''));
    const r = path.relative(dir, abs);
    if (r.startsWith('..') || path.isAbsolute(r) || r.split(/[/\\]/).some((seg) => seg.startsWith('.'))) {
      throw httpError(400, 'That path is outside the manuscript.');
    }
    return { dir, abs, rel: toPosix(r) };
  }

  // ---------- manuscripts ----------
  async listProjects() {
    const out = [];
    for (const name of fs.readdirSync(this.root).sort()) {
      const dir = path.join(this.root, name);
      const mf = this._metaFile(dir);
      if (!mf) continue;
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch { /* damaged */ }
      const stats = { docs: 0, words: 0, updated: meta.updated || '', stages: {} };
      this._walkDocs(dir, (_abs, rel, doc) => {
        stats.docs++;
        stats.words += doc.words || 0;
        const stage = rel.split('/')[0];
        stats.stages[stage] = (stats.stages[stage] || 0) + 1;
        if ((doc.updated || '') > stats.updated) stats.updated = doc.updated;
      });
      let gitSummary = { isRepo: isGitRepo(dir), clean: true, changedCount: 0, remote: '', totalCommits: 0 };
      if (gitSummary.isRepo) {
        try {
          const st = await repoStatus(dir);
          gitSummary = {
            isRepo: true,
            clean: st.clean,
            changedCount: st.files.length,
            remote: st.remote,
            branch: st.branch,
            ahead: st.ahead,
            totalCommits: st.totalCommits,
          };
        } catch { /* ignore */ }
      }
      out.push({ ...meta, name, repoSlug: meta.repoSlug || slugifyRepoName(name), ...stats, git: gitSummary });
    }
    return out.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  }

  async createProject({ name, description = '', author = '', initGit = true }) {
    const n = cleanName(name);
    if (!n) throw httpError(400, 'Give the manuscript a title.');
    const dir = path.join(this.root, n);
    if (fs.existsSync(dir)) throw httpError(409, `A manuscript called “${n}” already exists.`);
    fs.mkdirSync(dir, { recursive: true });
    for (const s of STAGES) fs.mkdirSync(path.join(dir, s));
    fs.mkdirSync(path.join(dir, 'Exports'));
    const cfg = this.getCfg();
    const resolvedAuthor = String(author || cfg.defaultAuthor || '').trim();
    const meta = {
      format: 'zoadra.manuscript',
      version: 1,
      name: n,
      repoSlug: slugifyRepoName(n),
      description,
      author: resolvedAuthor,
      created: nowIso(),
      updated: nowIso(),
      autoCommitMinutes: 0,
      autoPush: false,
      includeTelemetry: true,
      strictTelemetry: false,
      enableRfc3161: true,
      requireTouchId: Boolean(cfg.requireTouchId),
      submission: {
        lastName: resolvedAuthor ? resolvedAuthor.trim().split(/\s+/).pop() : '',
        shortTitle: n.toUpperCase(),
        genre: '',
        contact: resolvedAuthor ? `${resolvedAuthor}\n` : '',
        agent: '',
        sceneBreak: '#',
        endMark: 'The End',
      },
      settings: { pageSize: 'letter', font: 'serif', fontSize: 12, lineSpacing: 1.5, titlePage: true, pageNumbers: true },
      stages: STAGES,
    };
    fs.writeFileSync(path.join(dir, 'manuscript.json'), JSON.stringify(meta, null, 2));
    // Add a clean manuscript README so the private Git repository is immediately verifiable by editors/publishers.
    const readme = `# ${n}\n\n${resolvedAuthor ? `**Author:** ${resolvedAuthor}\n\n` : ''}${description ? `${description}\n\n` : ''}Manuscript prose repository managed with [Zoadra Docuwriter](https://github.com/zoadrazorro/zoadra-docuwriter).\nEvery chapter and scene is stored as plain Markdown (\`.md\`) for line-by-line revision auditing.\n\n## Verifying Signatures & External Timestamps\n\n\`\`\`bash\ngit config --local gpg.ssh.allowedSignersFile ./allowed_signers\ngit log --show-signature --notes=rfc3161 --stat\n\`\`\`\n`;
    fs.writeFileSync(path.join(dir, 'README.md'), readme, 'utf8');
    if (initGit) {
      await initRepo(dir, {
        name: n,
        authorName: cfg.gitAuthorName || resolvedAuthor,
        authorEmail: cfg.gitAuthorEmail,
        sshSigningEnabled: cfg.sshSigningEnabled,
        sshSigningKey: cfg.sshSigningKey,
      });
    }
    return meta;
  }

  updateProject(project, patch) {
    const dir = this.projectDir(project);
    const mf = this._metaFile(dir);
    const meta = JSON.parse(fs.readFileSync(mf, 'utf8'));
    for (const k of ['description', 'author', 'settings', 'submission', 'goal', 'autoCommitMinutes', 'autoPush', 'includeTelemetry', 'strictTelemetry', 'enableRfc3161', 'requireTouchId', 'repoSlug']) {
      if (patch[k] !== undefined) meta[k] = patch[k];
    }
    meta.updated = nowIso();
    fs.writeFileSync(mf, JSON.stringify(meta, null, 2));
    return meta;
  }

  // ---------- tree ----------
  _readDoc(abs) {
    try {
      const raw = fs.readFileSync(abs, 'utf8');
      const fallback = path.basename(abs, DOC_EXT);
      return parseMarkdownDoc(raw, fallback);
    } catch {
      return null;
    }
  }

  _walkDocs(dir, fn, base = dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'Exports') continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        this._walkDocs(abs, fn, base);
      } else if (e.name.endsWith(DOC_EXT)) {
        const rel = toPosix(path.relative(base, abs));
        if (rel === 'README.md') continue;
        const doc = this._readDoc(abs);
        if (doc) fn(abs, rel, doc);
      }
    }
  }

  tree(project) {
    const dir = this.projectDir(project);
    const meta = JSON.parse(fs.readFileSync(this._metaFile(dir), 'utf8'));
    let totalWords = 0;
    const build = (abs, depth) => {
      const node = { name: path.basename(abs), path: toPosix(path.relative(dir, abs)), folders: [], docs: [] };
      let entries = [];
      try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return node; }
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
        if (e.name.startsWith('.') || META_FILES.includes(e.name)) continue;
        if (depth === 0 && (e.name === 'Exports' || e.name === 'README.md')) continue;
        const child = path.join(abs, e.name);
        if (e.isDirectory()) {
          if (depth < 12) node.folders.push(build(child, depth + 1));
        } else if (e.name.endsWith(DOC_EXT)) {
          const d = this._readDoc(child);
          if (!d) continue;
          totalWords += d.words || 0;
          const text = htmlToText(d.html);
          node.docs.push({
            name: e.name,
            path: toPosix(path.relative(dir, child)),
            title: d.title || e.name.replace(/\.md$/, ''),
            updated: d.updated || '',
            words: d.words,
            status: d.status || '',
            label: d.label || '',
            synopsis: d.synopsis || '',
            order: d.order ?? null,
            preview: text.slice(0, 420),
          });
        }
      }
      node.docs.sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.title.localeCompare(b.title, undefined, { numeric: true }));
      return node;
    };
    const root = build(dir, 0);
    return { project: { ...meta, totalWords }, root };
  }

  // ---------- documents ----------
  getDoc(project, rel) {
    const { abs, rel: r } = this.inProject(project, rel);
    if (!fs.existsSync(abs)) throw httpError(404, 'Document not found.');
    const d = this._readDoc(abs);
    if (!d) throw httpError(400, 'That file is not a readable Markdown document.');
    return { ...d, path: r };
  }

  _uniquePath(dirAbs, base) {
    let name = `${base}${DOC_EXT}`;
    let n = 2;
    while (fs.existsSync(path.join(dirAbs, name))) name = `${base} ${n++}${DOC_EXT}`;
    return path.join(dirAbs, name);
  }

  createDoc(project, { folder = STAGES[0], title = 'Untitled', html = '', markdown = undefined, synopsis = '', settings }) {
    const { dir, abs: folderAbs } = this.inProject(project, folder);
    fs.mkdirSync(folderAbs, { recursive: true });
    const meta = JSON.parse(fs.readFileSync(this._metaFile(dir), 'utf8'));
    const t = cleanName(title) || 'Untitled';
    const abs = this._uniquePath(folderAbs, t);
    const bodyHtml = markdown !== undefined && !html ? markdownToHtml(markdown) : (html || '');
    const doc = {
      title: title || 'Untitled',
      created: nowIso(),
      updated: nowIso(),
      status: 'To do',
      label: '',
      synopsis,
      notes: '',
      target: 0,
      mode: 'rich',
      settings: settings || meta.settings || {},
      html: bodyHtml,
      words: countWords(bodyHtml),
    };
    fs.writeFileSync(abs, serializeMarkdownDoc(doc), 'utf8');
    const saved = this._readDoc(abs);
    return { ...saved, path: toPosix(path.relative(dir, abs)) };
  }

  saveDoc(project, rel, input) {
    const { dir, abs } = this.inProject(project, rel);
    if (!fs.existsSync(abs)) throw httpError(404, 'Document not found.');
    const prev = this._readDoc(abs) || {};
    const doc = { ...prev };
    for (const k of ['title', 'status', 'label', 'synopsis', 'notes', 'target', 'mode', 'settings', 'html', 'order', 'author']) {
      if (input[k] !== undefined) doc[k] = input[k];
    }
    if (input.markdown !== undefined && input.html === undefined) {
      doc.markdown = input.markdown;
      doc.html = markdownToHtml(input.markdown);
    }
    doc.updated = nowIso();
    doc.words = countWords(doc.html);
    if (input.snapshot || this._snapshotDue(dir, rel)) this._snapshot(dir, rel, prev, input.snapshotName);
    const serialized = serializeMarkdownDoc(doc);
    const tmp = `${abs}.tmp`;
    fs.writeFileSync(tmp, serialized, 'utf8');
    fs.renameSync(tmp, abs);
    const saved = this._readDoc(abs);
    return { ...saved, path: toPosix(path.relative(dir, abs)) };
  }

  _snapDir(dir, rel) { return path.join(dir, '.snapshots', rel); }

  _snapshotDue(dir, rel) {
    const sd = this._snapDir(dir, rel);
    if (!fs.existsSync(sd)) return true;
    const last = fs.readdirSync(sd).sort().pop();
    if (!last) return true;
    return Date.now() - fs.statSync(path.join(sd, last)).mtimeMs > 15 * 60 * 1000;
  }

  _snapshot(dir, rel, doc, name) {
    if (!doc || !doc.html) return;
    const sd = this._snapDir(dir, rel);
    fs.mkdirSync(sd, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fn = `${stamp}${name ? `__${cleanName(name).replace(/\s+/g, '_')}` : ''}.md`;
    fs.writeFileSync(path.join(sd, fn), serializeMarkdownDoc(doc), 'utf8');
  }

  snapshots(project, rel) {
    const { dir } = this.inProject(project, rel);
    const sd = this._snapDir(dir, rel);
    if (!fs.existsSync(sd)) return [];
    return fs.readdirSync(sd).filter((f) => f.endsWith('.md')).sort().reverse().map((f) => {
      const [stamp, label] = f.replace(/\.md$/, '').split('__');
      let words = 0;
      try { words = parseMarkdownDoc(fs.readFileSync(path.join(sd, f), 'utf8')).words || 0; } catch { /* ignore */ }
      return { id: f.replace(/\.md$/, ''), stamp, label: (label || '').replace(/_/g, ' '), words };
    });
  }

  snapshot(project, rel, id) {
    const { dir } = this.inProject(project, rel);
    if (!/^[\w\-.]+$/.test(id)) throw httpError(400, 'Bad snapshot id.');
    const f = path.join(this._snapDir(dir, rel), `${id}.md`);
    if (!fs.existsSync(f)) throw httpError(404, 'Snapshot not found.');
    return parseMarkdownDoc(fs.readFileSync(f, 'utf8'));
  }

  createFolder(project, parent, name) {
    const n = cleanName(name);
    if (!n) throw httpError(400, 'Give the folder a name.');
    const { abs, dir } = this.inProject(project, path.posix.join(parent || '', n));
    if (fs.existsSync(abs)) throw httpError(409, 'That folder already exists.');
    fs.mkdirSync(abs, { recursive: true });
    return { path: toPosix(path.relative(dir, abs)) };
  }

  move(project, from, toFolder, newName) {
    const src = this.inProject(project, from);
    if (!fs.existsSync(src.abs)) throw httpError(404, 'Nothing to move.');
    if (!src.rel || STAGES.includes(src.rel)) throw httpError(400, 'The seven stage folders stay where they are.');
    const isDoc = src.abs.endsWith(DOC_EXT);
    const folder = toFolder ?? path.posix.dirname(src.rel);
    const dest = this.inProject(project, folder === '.' ? '' : folder);
    const base = newName !== undefined ? cleanName(newName) : path.basename(src.abs, isDoc ? DOC_EXT : '');
    if (!base) throw httpError(400, 'Give it a name.');
    let target = path.join(dest.abs, base + (isDoc ? DOC_EXT : ''));
    if (path.resolve(target) === path.resolve(src.abs)) return { path: src.rel };
    if (!isDoc && path.resolve(target).startsWith(path.resolve(src.abs) + path.sep)) throw httpError(400, 'A folder cannot go inside itself.');
    if (fs.existsSync(target)) {
      if (!isDoc) throw httpError(409, 'A folder with that name is already there.');
      target = this._uniquePath(dest.abs, base);
    }
    fs.mkdirSync(dest.abs, { recursive: true });
    fs.renameSync(src.abs, target);
    if (isDoc && newName !== undefined) {
      const d = this._readDoc(target);
      if (d) {
        d.title = newName;
        fs.writeFileSync(target, serializeMarkdownDoc(d), 'utf8');
      }
    }
    const oldSnap = this._snapDir(src.dir, src.rel);
    if (isDoc && fs.existsSync(oldSnap)) {
      const newSnap = this._snapDir(src.dir, toPosix(path.relative(src.dir, target)));
      fs.mkdirSync(path.dirname(newSnap), { recursive: true });
      try { fs.renameSync(oldSnap, newSnap); } catch { /* keep old */ }
    }
    return { path: toPosix(path.relative(src.dir, target)) };
  }

  remove(project, rel) {
    const { dir, abs, rel: r } = this.inProject(project, rel);
    if (!r || STAGES.includes(r)) throw httpError(400, 'The seven stage folders cannot be deleted.');
    if (!fs.existsSync(abs)) throw httpError(404, 'Nothing to delete.');
    const trash = path.join(dir, '.trash', `${new Date().toISOString().replace(/[:.]/g, '-')}__${r.replace(/\//g, '__')}`);
    fs.mkdirSync(path.dirname(trash), { recursive: true });
    fs.renameSync(abs, trash);
    return { trashedTo: trash };
  }

  // ---------- python export ----------
  runPython(args, input) {
    const script = path.join(UNPACKED_APP_DIR, 'python', 'docexport.py');
    const py = this.getCfg().python;
    return new Promise((resolve, reject) => {
      let out = '';
      let err = '';
      let child;
      try {
        child = spawn(py, [script, ...args], { env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }, windowsHide: true });
      } catch (e) { reject(httpError(500, e.message)); return; }
      const timer = setTimeout(() => child.kill(), 120000);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(httpError(500, e.code === 'ENOENT' ? `Python was not found (tried “${py}”).` : e.message));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(out);
        else reject(httpError(500, (err || `Export exited with code ${code}`).trim().split('\n').slice(-3).join(' ')));
      });
      child.stdin.end(JSON.stringify(input));
    });
  }

  async export(project, rel, format, override = {}) {
    const fmt = String(format || '').toLowerCase();
    if (!EXPORT_TYPES[fmt]) throw httpError(400, 'Export as docx, odt, rtf, pdf, md or txt.');
    const { dir } = this.inProject(project, rel);
    const doc = { ...this.getDoc(project, rel), ...override };
    const meta = JSON.parse(fs.readFileSync(this._metaFile(dir), 'utf8'));
    const outDir = path.join(dir, 'Exports');
    fs.mkdirSync(outDir, { recursive: true });
    const submission = { ...(meta.submission || {}), ...(override.submission || {}) };
    const ext = fmt === 'manuscript-docx' ? 'docx' : fmt;
    const file = fmt === 'manuscript-docx'
      ? path.join(outDir, this._manuscriptFilename(doc.title, doc.author || meta.author, submission))
      : path.join(outDir, `${cleanName(doc.title) || 'Untitled'}.${ext}`);
    await this.runPython(['--format', fmt, '--out', file], {
      title: doc.title,
      author: doc.author || meta.author || '',
      html: doc.html,
      settings: { ...(meta.settings || {}), ...(doc.settings || {}) },
      submission,
      wikilinks: false,
    });
    return { file, type: EXPORT_TYPES[fmt], name: path.basename(file) };
  }

  _manuscriptFilename(title, author, submission = {}) {
    const rawLast = String(submission?.lastName || (author ? String(author).trim().split(/\s+/).pop() : '') || 'Author');
    const last = rawLast.replace(/[^a-zA-Z0-9]+/g, '') || 'Author';
    const titleSlug = String(submission?.shortTitle || title || 'MANUSCRIPT')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50) || 'MANUSCRIPT';
    const date = new Date().toISOString().slice(0, 10);
    return `${last}_${titleSlug}_${date}.docx`;
  }

  async compile(project, folder, format, opts = {}) {
    const { abs, dir } = this.inProject(project, folder);
    const meta = JSON.parse(fs.readFileSync(this._metaFile(dir), 'utf8'));
    const docs = [];
    this._walkDocs(abs, (_a, r, d) => docs.push({ r, d }), abs);
    docs.sort((x, y) => (x.d.order ?? 1e9) - (y.d.order ?? 1e9) || x.r.localeCompare(y.r, undefined, { numeric: true }));
    if (!docs.length) throw httpError(400, 'That folder has no Markdown documents to compile.');
    const fmt = String(format || 'docx').toLowerCase();
    if (!EXPORT_TYPES[fmt]) throw httpError(400, 'Unknown format.');
    const isMs = fmt === 'manuscript-docx';
    const html = docs
      .map(({ d }, i) => {
        const prefix = isMs ? '' : (i ? '<div data-page-break="true"></div>' : '');
        const heading = opts.headings === false ? '' : `<h1>${String(d.title).replace(/</g, '&lt;')}</h1>`;
        return `${prefix}${heading}${d.html || ''}`;
      })
      .join('');
    const title = opts.title || meta.name;
    const submission = { ...(meta.submission || {}), ...(opts.submission || {}) };
    const ext = isMs ? 'docx' : fmt;
    const file = isMs
      ? path.join(dir, 'Exports', this._manuscriptFilename(title, meta.author, submission))
      : path.join(dir, 'Exports', `${cleanName(title)} (compiled).${ext}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await this.runPython(['--format', fmt, '--out', file], {
      title,
      author: meta.author || '',
      html,
      settings: meta.settings || {},
      submission,
      wikilinks: false,
    });
    return { file, type: EXPORT_TYPES[fmt], name: path.basename(file), count: docs.length };
  }
}
