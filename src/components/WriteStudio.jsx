import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { api, downloadFrom } from '../api.js';
import { useApp } from '../store.jsx';
import WikiColumn from './WikiColumn.jsx';
import DocEditor from './DocEditor.jsx';
import ProjectBrowser from './ProjectBrowser.jsx';
import Inspector from './Inspector.jsx';
import GitPanel from './GitPanel.jsx';

const DEFAULT_STAGES = [
  '1 Inspiration',
  '2 Research & Notes',
  '3 Outline',
  '4 First Draft',
  '5 Revision',
  '6 Editing & Polish',
  '7 Final Manuscript',
];

function findFirstDoc(node) {
  if (!node) return null;
  if (node.docs?.length) return node.docs[0].path;
  for (const f of node.folders || []) {
    const hit = findFirstDoc(f);
    if (hit) return hit;
  }
  return null;
}

function listAllFolders(node, out = []) {
  if (!node) return out;
  if (node.path) {
    const count = countFolderDocs(node);
    out.push({ path: node.path, name: node.name, count });
  }
  for (const f of node.folders || []) listAllFolders(f, out);
  return out;
}

function countFolderDocs(node) {
  if (!node) return 0;
  return (node.docs?.length || 0) + (node.folders || []).reduce((a, f) => a + countFolderDocs(f), 0);
}

function previewManuscriptFilename(title, author, sub) {
  const rawLast = String(sub?.lastName || (author ? String(author).trim().split(/\s+/).pop() : '') || 'Author');
  const last = rawLast.replace(/[^a-zA-Z0-9]+/g, '') || 'Author';
  const slug = String(sub?.shortTitle || title || 'MANUSCRIPT')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50) || 'MANUSCRIPT';
  const date = new Date().toISOString().slice(0, 10);
  return `${last}_${slug}_${date}.docx`;
}

const EMPTY_TELEMETRY = {
  keystrokes: 0,
  backspaces: 0,
  pastedChars: 0,
  pasteEvents: 0,
  droppedChars: 0,
  dropEvents: 0,
  activeSeconds: 0,
  lastActivityAt: 0,
};

function readTelemetry(project) {
  try {
    const raw = localStorage.getItem(`zdoc.telemetry.${project}`);
    if (!raw) return { ...EMPTY_TELEMETRY };
    const p = JSON.parse(raw);
    return { ...EMPTY_TELEMETRY, ...(p && typeof p === 'object' ? p : {}) };
  } catch {
    return { ...EMPTY_TELEMETRY };
  }
}

export default function WriteStudio() {
  const { project: rawProject } = useParams();
  const project = decodeURIComponent(rawProject || '');
  const { wikiStatus, notify } = useApp();

  const [treeData, setTreeData] = useState(null);
  const [doc, setDoc] = useState(null);
  const [docKey, setDocKey] = useState('');
  const [folder, setFolder] = useState(DEFAULT_STAGES[0]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stats, setStats] = useState({ words: 0, chars: 0 });
  const [sessionBase, setSessionBase] = useState(null);
  const [context, setContext] = useState(null);
  const [reader, setReader] = useState(null);
  const [gitStatus, setGitStatus] = useState(null);
  const [telemetry, setTelemetry] = useState(() => readTelemetry(project));
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  // Layout state
  const [showLeft, setShowLeft] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [showRight, setShowRight] = useState(true);
  const [rightTab, setRightTab] = useState('browser'); // browser | inspector | git
  const [focusMode, setFocusMode] = useState(false);

  // Modals
  const [publishModal, setPublishModal] = useState(null); // { scope: 'folder' | 'doc', folder }
  const [wikiPubModal, setWikiPubModal] = useState(false);
  const [promptModal, setPromptModal] = useState(null); // { title, placeholder, value, submitLabel, onSubmit }
  const [exporting, setExporting] = useState('');
  const [inlineTitle, setInlineTitle] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);

  // Submission metadata form state
  const [subAuthor, setSubAuthor] = useState('');
  const [subLastName, setSubLastName] = useState('');
  const [subShortTitle, setSubShortTitle] = useState('');
  const [subGenre, setSubGenre] = useState('');
  const [subContact, setSubContact] = useState('');
  const [subAgent, setSubAgent] = useState('');
  const [subSceneBreak, setSubSceneBreak] = useState('#');
  const [subEndMark, setSubEndMark] = useState('The End');
  const [subHeadings, setSubHeadings] = useState(true);

  // Publish to external wiki modal fields
  const [wikiPubTitle, setWikiPubTitle] = useState('');
  const [wikiPubSummary, setWikiPubSummary] = useState('');
  const [wikiPubTags, setWikiPubTags] = useState('fiction, literature');

  const editorRef = useRef(null);
  const fileInputRef = useRef(null);
  const importTargetRef = useRef(DEFAULT_STAGES[0]);
  const pendingRef = useRef(null);
  const saveTimerRef = useRef(null);
  const docRef = useRef(null);
  docRef.current = doc;
  const sessionDeltaRef = useRef(0);

  // Reset telemetry loader when switching manuscripts
  useEffect(() => {
    setTelemetry(readTelemetry(project));
  }, [project]);

  const recordTelemetry = useCallback((ev) => {
    setTelemetry((cur) => {
      const now = Date.now();
      const gapMs = cur.lastActivityAt ? now - cur.lastActivityAt : 0;
      const addSec = cur.lastActivityAt && gapMs > 0 && gapMs <= 90000 ? Math.min(90, gapMs / 1000) : 1;
      const next = {
        ...cur,
        activeSeconds: cur.activeSeconds + addSec,
        lastActivityAt: now,
        keystrokes: cur.keystrokes + (ev.type === 'keystroke' ? 1 : 0),
        backspaces: cur.backspaces + (ev.type === 'backspace' ? 1 : 0),
        pastedChars: cur.pastedChars + (ev.type === 'paste' ? (ev.chars || 0) : 0),
        pasteEvents: cur.pasteEvents + (ev.type === 'paste' ? 1 : 0),
        droppedChars: cur.droppedChars + (ev.type === 'drop' ? (ev.chars || 0) : 0),
        dropEvents: cur.dropEvents + (ev.type === 'drop' ? 1 : 0),
      };
      try { localStorage.setItem(`zdoc.telemetry.${project}`, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [project]);

  const resetTelemetry = useCallback((newWordBaseline = null) => {
    const clean = { ...EMPTY_TELEMETRY };
    setTelemetry(clean);
    telemetryRef.current = clean;
    try { localStorage.setItem(`zdoc.telemetry.${project}`, JSON.stringify(clean)); } catch { /* ignore */ }
    if (newWordBaseline !== null) setSessionBase(newWordBaseline);
  }, [project]);

  const meta = treeData?.project || null;
  const stages = meta?.stages || DEFAULT_STAGES;

  const refreshGit = useCallback(async (includeGh = false) => {
    try {
      const st = await api.gitStatus(project, includeGh);
      setGitStatus((prev) => ({ ...st, gh: st.gh ?? prev?.gh ?? null }));
      return st;
    } catch {
      return null;
    }
  }, [project]);

  const loadTree = useCallback(async () => {
    const t = await api.tree(project);
    setTreeData(t);
    return t;
  }, [project]);

  // Flush any pending unsaved edits immediately to disk
  const flushSave = useCallback(async () => {
    clearTimeout(saveTimerRef.current);
    const p = pendingRef.current;
    const d = docRef.current;
    if (!p || !d) return;
    pendingRef.current = null;
    setSaving(true);
    try {
      const saved = await api.saveDoc(project, d.path, p);
      setDoc((cur) => (cur && cur.path === saved.path ? { ...cur, ...saved } : cur));
      setDirty(false);
      await loadTree();
      refreshGit(false);
    } catch (e) {
      pendingRef.current = { ...p, ...(pendingRef.current || {}) };
      notify(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }, [project, loadTree, refreshGit, notify]);

  const openDoc = useCallback(async (docPath) => {
    await flushSave();
    try {
      const d = await api.doc(project, docPath);
      setDoc(d);
      setDocKey(`${project}::${d.path}::${Date.now()}`);
      setInlineTitle(d.title || '');
      setEditingTitle(false);
      setDirty(false);
      setStats({ words: d.words || 0, chars: 0 });
      const dir = docPath.includes('/') ? docPath.slice(0, docPath.lastIndexOf('/')) : stages[0];
      if (dir) setFolder(dir);
    } catch (e) {
      notify(e.message, 'error');
    }
  }, [flushSave, project, stages, notify]);

  // Initial load of manuscript
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const t = await loadTree();
        if (!active) return;
        setSessionBase(t.project?.totalWords ?? 0);
        const first = findFirstDoc(t.root);
        if (first) {
          const d = await api.doc(project, first);
          if (!active) return;
          setDoc(d);
          setDocKey(`${project}::${d.path}::init`);
          setInlineTitle(d.title || '');
          const dir = first.includes('/') ? first.slice(0, first.lastIndexOf('/')) : (t.project?.stages?.[0] || DEFAULT_STAGES[0]);
          setFolder(dir);
        } else {
          setDoc(null);
          setFolder(t.project?.stages?.[0] || DEFAULT_STAGES[0]);
        }
        refreshGit(true);
      } catch (e) {
        if (active) notify(e.message, 'error');
      }
    })();
    return () => { active = false; };
  }, [project, loadTree, refreshGit, notify]);

  // Save before window close / tab unload
  useEffect(() => {
    const onUnload = () => {
      if (pendingRef.current && docRef.current) {
        api.saveDocBeacon(project, docRef.current.path, pendingRef.current);
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      onUnload();
    };
  }, [project]);

  // Keyboard shortcuts: Cmd/Ctrl+S save, Cmd/Ctrl+Shift+G Git tab
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flushSave();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setFocusMode(false);
        setShowRight(true);
        setRightTab('git');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flushSave]);

  // Timed Auto-Commit (and optional Auto-Push) loop when user configures autoCommitMinutes > 0
  useEffect(() => {
    const mins = Number(meta?.autoCommitMinutes || 0);
    if (!mins || mins < 1) return undefined;
    const id = setInterval(async () => {
      try {
        await flushSave();
        const st = await api.gitStatus(project, false);
        if (!st?.isRepo || st.clean) return;
        const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const wantTelemetry = meta?.includeTelemetry !== false;
        const payloadTelemetry = wantTelemetry
          ? { ...telemetryRef.current, wordDelta: sessionDeltaRef.current }
          : null;
        if (meta?.requireTouchId) {
          notify('Checkpoint due — tap Touch ID on your Mac to sign this commit.');
        }
        await api.gitCommit(project, {
          stageAll: true,
          message: `Auto-commit checkpoint (${stamp})`,
          telemetry: payloadTelemetry,
        });
        resetTelemetry(liveTotalWordsRef.current);
        let pushedNote = '';
        if (meta?.autoPush && st.remote) {
          try {
            await api.gitPush(project);
            pushedNote = ' & pushed to private remote';
          } catch {
            pushedNote = ' (committed locally; push will retry when online)';
          }
        }
        await refreshGit(false);
        notify(`Auto-committed ${st.files.length} changed file(s)${pushedNote}.`);
      } catch {
        // Silent retry next cycle so writing isn't disrupted
      }
    }, mins * 60 * 1000);
    return () => clearInterval(id);
  }, [meta?.autoCommitMinutes, meta?.autoPush, meta?.includeTelemetry, meta?.requireTouchId, project, flushSave, refreshGit, resetTelemetry, notify]);

  // Patch current document (debounced by default, or immediate)
  const patchDoc = useCallback(async (patch, immediate = false) => {
    if (!docRef.current) return;
    setDoc((cur) => (cur ? { ...cur, ...patch } : cur));
    pendingRef.current = { ...(pendingRef.current || {}), ...patch };
    setDirty(true);
    clearTimeout(saveTimerRef.current);
    if (immediate) {
      await flushSave();
    } else {
      saveTimerRef.current = setTimeout(() => { flushSave(); }, 950);
    }
  }, [flushSave]);

  const handleUpdateMeta = useCallback(async (patch) => {
    const updated = await api.updateProject(project, patch);
    setTreeData((cur) => (cur ? { ...cur, project: { ...cur.project, ...updated } } : cur));
    refreshGit(false);
    return updated;
  }, [project, refreshGit]);

  // Project tree actions (uses custom modal instead of window.prompt for Electron compatibility)
  const handleNewDoc = (targetFolder) => {
    setPromptModal({
      title: 'New Chapter or Scene (.md)',
      placeholder: 'e.g. Chapter 1 - Departure',
      value: 'Untitled Scene',
      submitLabel: 'Create .md Scene',
      onSubmit: async (title) => {
        await flushSave();
        const created = await api.createDoc(project, { folder: targetFolder, title });
        await loadTree();
        await openDoc(created.path);
        refreshGit(false);
        notify(`Created ${created.path}`);
      },
    });
  };

  const handleNewFolder = (parent) => {
    setPromptModal({
      title: 'New Subfolder',
      placeholder: 'e.g. Part One',
      value: '',
      submitLabel: 'Create Folder',
      onSubmit: async (name) => {
        const res = await api.createFolder(project, parent, name);
        await loadTree();
        setFolder(res.path);
      },
    });
  };

  const handleMove = async (from, toFolder) => {
    try {
      await flushSave();
      const res = await api.move(project, from, toFolder);
      await loadTree();
      if (docRef.current?.path === from) await openDoc(res.path);
      refreshGit(false);
      notify(`Moved to ${res.path}`);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const handleRename = (itemPath, currentName, isFolder) => {
    setPromptModal({
      title: `Rename ${isFolder ? 'Folder' : 'Scene'}`,
      placeholder: currentName,
      value: currentName,
      submitLabel: 'Rename',
      onSubmit: async (next) => {
        if (next === currentName) return;
        await flushSave();
        const res = await api.move(project, itemPath, undefined, next);
        await loadTree();
        if (!isFolder && docRef.current?.path === itemPath) await openDoc(res.path);
        if (isFolder && folder === itemPath) setFolder(res.path);
        refreshGit(false);
      },
    });
  };

  const handleDelete = async (itemPath, label) => {
    if (!window.confirm(`Move “${label}” to .trash?`)) return;
    try {
      await flushSave();
      await api.remove(project, itemPath);
      const t = await loadTree();
      if (docRef.current?.path === itemPath || docRef.current?.path?.startsWith(`${itemPath}/`)) {
        const next = findFirstDoc(t.root);
        if (next) await openDoc(next);
        else setDoc(null);
      }
      refreshGit(false);
      notify(`Moved “${label}” to .trash.`);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const handleReorder = async (node, idx, delta) => {
    const docs = [...(node.docs || [])];
    const swap = idx + delta;
    if (swap < 0 || swap >= docs.length) return;
    [docs[idx], docs[swap]] = [docs[swap], docs[idx]];
    try {
      await flushSave();
      await Promise.all(docs.map((d, i) => api.saveDoc(project, d.path, { order: i + 1 })));
      await loadTree();
      refreshGit(false);
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  const triggerImport = (targetFolder) => {
    importTargetRef.current = targetFolder;
    fileInputRef.current?.click();
  };

  const handleImportFiles = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    const targetFolder = importTargetRef.current || folder;
    let lastPath = null;
    try {
      for (const f of files) {
        const text = await f.text();
        const base = f.name.replace(/\.(md|markdown|txt|html|htm|json)$/i, '');
        if (/\.json$/i.test(f.name)) {
          const parsed = JSON.parse(text);
          const created = await api.createDoc(project, {
            folder: targetFolder,
            title: parsed.title || base,
            html: parsed.html || '',
            synopsis: parsed.synopsis || '',
          });
          lastPath = created.path;
        } else if (/\.(html|htm)$/i.test(f.name)) {
          const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(text);
          const created = await api.createDoc(project, {
            folder: targetFolder,
            title: base,
            html: bodyMatch ? bodyMatch[1] : text,
          });
          lastPath = created.path;
        } else {
          // .md, .markdown, .txt -> clean native .md
          const created = await api.createDoc(project, {
            folder: targetFolder,
            title: base,
            markdown: text,
          });
          lastPath = created.path;
        }
      }
      await loadTree();
      if (lastPath) await openDoc(lastPath);
      refreshGit(false);
      notify(`Imported ${files.length} file(s) as plain .md into ${targetFolder}.`);
    } catch (err) {
      notify(`Import failed: ${err.message}`, 'error');
    }
  };

  // Inline title rename commit
  const commitInlineTitle = async () => {
    setEditingTitle(false);
    const trimmed = inlineTitle.trim();
    if (!doc || !trimmed || trimmed === doc.title) {
      setInlineTitle(doc?.title || '');
      return;
    }
    try {
      await flushSave();
      const res = await api.move(project, doc.path, undefined, trimmed);
      await loadTree();
      await openDoc(res.path);
      refreshGit(false);
    } catch (e) {
      notify(e.message, 'error');
      setInlineTitle(doc.title);
    }
  };

  // Open Publish / Manuscript DOCX modal
  const openPublishModal = (scopeFolder = null) => {
    const folders = listAllFolders(treeData?.root);
    const finalStage = folders.find((f) => f.path === '7 Final Manuscript' && f.count > 0);
    const curFolder = folders.find((f) => f.path === (scopeFolder || folder) && f.count > 0);
    const firstNonEmpty = folders.find((f) => f.count > 0);
    const chosenFolder = scopeFolder || finalStage?.path || curFolder?.path || firstNonEmpty?.path || folder;

    const sub = meta?.submission || {};
    const auth = meta?.author || '';
    setSubAuthor(auth);
    setSubLastName(sub.lastName || (auth ? auth.trim().split(/\s+/).pop() : ''));
    setSubShortTitle(sub.shortTitle || (meta?.name || project).toUpperCase());
    setSubGenre(sub.genre || '');
    setSubContact(sub.contact || (auth ? `${auth}\n` : ''));
    setSubAgent(sub.agent || '');
    setSubSceneBreak(sub.sceneBreak || '#');
    setSubEndMark(sub.endMark || 'The End');
    setSubHeadings(true);

    setPublishModal({
      scope: scopeFolder ? 'folder' : (countFolderDocs(treeData?.root) > 1 || !doc ? 'folder' : 'doc'),
      folder: chosenFolder,
    });
  };

  const runExport = async (format) => {
    if (!publishModal) return;
    setExporting(format);
    try {
      await flushSave();
      const submission = {
        lastName: subLastName.trim(),
        shortTitle: subShortTitle.trim(),
        genre: subGenre.trim(),
        contact: subContact,
        agent: subAgent,
        sceneBreak: subSceneBreak,
        endMark: subEndMark,
      };
      // Persist author & submission settings into manuscript.json so they're remembered next time
      await handleUpdateMeta({ author: subAuthor.trim(), submission });

      let res;
      if (publishModal.scope === 'doc' && doc) {
        res = await downloadFrom('/api/write/export', {
          project,
          path: doc.path,
          format,
          override: { author: subAuthor.trim(), submission },
        });
      } else {
        res = await downloadFrom('/api/write/compile', {
          project,
          folder: publishModal.folder,
          format,
          title: meta?.name || project,
          headings: subHeadings,
          submission,
        });
      }
      notify(`Exported ${res.name} (saved to Exports/).`);
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setExporting('');
    }
  };

  const openWikiPublish = () => {
    setWikiPubTitle(doc?.title || meta?.name || '');
    setWikiPubSummary(doc?.synopsis || meta?.description || '');
    setWikiPubModal(true);
  };

  const handlePublishToWiki = async (e) => {
    e.preventDefault();
    if (!doc) return;
    try {
      await flushSave();
      const md = doc.markdown || '';
      const res = await api.wikiPublish({
        title: wikiPubTitle.trim(),
        category: 'Literature',
        summary: wikiPubSummary.trim(),
        tags: wikiPubTags.split(',').map((t) => t.trim()).filter(Boolean),
        body: md,
        infobox: meta?.author ? { Author: meta.author, Manuscript: meta.name } : { Manuscript: meta?.name || project },
      });
      setWikiPubModal(false);
      notify(`Published “${res.title || wikiPubTitle}” to your external wiki.`);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const allFolders = useMemo(() => listAllFolders(treeData?.root), [treeData]);
  const liveTotalWords = useMemo(() => {
    if (!meta) return stats.words;
    const prevDocWords = doc?.words || 0;
    return Math.max(0, (meta.totalWords || 0) - prevDocWords + (stats.words || 0));
  }, [meta, doc?.words, stats.words]);
  const liveTotalWordsRef = useRef(liveTotalWords);
  liveTotalWordsRef.current = liveTotalWords;
  const sessionDelta = sessionBase !== null ? liveTotalWords - sessionBase : 0;
  sessionDeltaRef.current = sessionDelta;
  const estPages = Math.max(1, Math.round((stats.words || 0) / 250));
  const changedCount = gitStatus?.files?.length || 0;

  const mode = doc?.mode || 'rich';
  const docSettings = doc?.settings || meta?.settings || {};

  const filePreview = previewManuscriptFilename(
    publishModal?.scope === 'doc' && doc ? doc.title : (meta?.name || project),
    subAuthor,
    { lastName: subLastName, shortTitle: subShortTitle },
  );
  const headerPreview = `${(subLastName || 'AUTHOR').toUpperCase()} / ${(subShortTitle || meta?.name || 'TITLE').toUpperCase()} / 1`;

  return (
    <div className="flex h-[calc(100vh-3.3rem)] min-h-[540px] flex-col gap-2">
      {/* Studio Toolbar */}
      <div className="panel flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/" className="btn-ghost px-1.5 py-1 text-xs" title="All Manuscripts">← Manuscripts</Link>
          <span className="text-void-500">/</span>
          <span className="truncate font-display text-sm font-semibold text-brass-100">{meta?.name || project}</span>
          {doc && (
            <>
              <span className="hidden text-void-500 sm:inline">/</span>
              {editingTitle ? (
                <input
                  className="input h-7 w-44 py-0 text-xs"
                  autoFocus
                  value={inlineTitle}
                  onChange={(e) => setInlineTitle(e.target.value)}
                  onBlur={commitInlineTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitInlineTitle();
                    if (e.key === 'Escape') { setEditingTitle(false); setInlineTitle(doc.title); }
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => { setInlineTitle(doc.title || ''); setEditingTitle(true); }}
                  title="Click to rename .md file"
                  className="hidden max-w-[14rem] truncate rounded px-1.5 py-0.5 text-xs text-aether-200 hover:bg-void-700 sm:inline"
                >
                  {doc.title}
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Rich / Document Mode toggle */}
          {doc && (
            <div className="flex overflow-hidden rounded border border-void-500 bg-void-950/80 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => patchDoc({ mode: 'rich' }, true)}
                className={`px-2 py-1 ${mode === 'rich' ? 'bg-aura-700/70 text-white' : 'text-parchment-400 hover:text-parchment-100'}`}
              >
                Rich
              </button>
              <button
                type="button"
                onClick={() => patchDoc({ mode: 'document' }, true)}
                className={`px-2 py-1 ${mode === 'document' ? 'bg-aura-700/70 text-white' : 'text-parchment-400 hover:text-parchment-100'}`}
              >
                Manuscript Page
              </button>
            </div>
          )}

          {/* Save status */}
          {doc && (
            <button
              type="button"
              onClick={flushSave}
              className={`rounded border px-2 py-1 font-mono text-[10px] ${
                saving
                  ? 'border-aether-400/50 text-aether-300'
                  : dirty
                    ? 'border-brass-500/60 bg-brass-700/20 text-brass-200 hover:border-brass-300'
                    : 'border-void-600 text-verdigris-300'
              }`}
              title="Save .md file now (Cmd/Ctrl+S)"
            >
              {saving ? 'Saving…' : dirty ? '● Save .md' : '✓ Saved'}
            </button>
          )}

          {/* Publish Manuscript DOCX */}
          <button type="button" className="btn-brass btn-sm" onClick={() => openPublishModal(null)} title="Publish Standard Novel Submission Manuscript DOCX or export">
            📄 Publish Manuscript
          </button>

          {/* Optional External Wiki publish */}
          {wikiStatus.connected && doc && (
            <button type="button" className="btn btn-sm hidden md:inline-flex" onClick={openWikiPublish} title="Publish current document to connected external wiki">
              ↗ Wiki
            </button>
          )}

          {/* Git quick toggle */}
          <button
            type="button"
            onClick={() => { setFocusMode(false); setShowRight(true); setRightTab('git'); }}
            title="Open Private Git Provenance Panel (Cmd/Ctrl+Shift+G)"
            className={`btn btn-sm font-mono text-[11px] ${
              rightTab === 'git' && showRight && !focusMode ? 'border-aether-400 text-aether-200' : ''
            }`}
          >
            ⎇ Git
            {changedCount > 0 && (
              <span className="rounded-full bg-brass-500/30 px-1.5 text-[10px] text-brass-200">{changedCount}</span>
            )}
          </button>

          {/* Column toggles */}
          <button
            type="button"
            className={`btn-ghost px-1.5 py-1 text-xs ${showLeft && !focusMode ? 'text-aether-300' : ''}`}
            title="Toggle external wiki reference column"
            onClick={() => { setFocusMode(false); setShowLeft((v) => !v); }}
          >
            ◧
          </button>
          <button
            type="button"
            className={`btn-ghost px-1.5 py-1 text-xs ${showRight && !focusMode ? 'text-aether-300' : ''}`}
            title="Toggle folders, inspector & Git column"
            onClick={() => { setFocusMode(false); setShowRight((v) => !v); }}
          >
            ◨
          </button>
          <button
            type="button"
            className={`btn-ghost px-1.5 py-1 text-xs ${focusMode ? 'text-aura-300' : ''}`}
            title="Focus mode"
            onClick={() => setFocusMode((v) => !v)}
          >
            ⛶
          </button>
          <button
            type="button"
            className="btn-ghost px-1.5 py-1 text-xs"
            title="Reveal manuscript Git folder in Finder"
            onClick={() => api.openFolder(`project:${project}`).catch((e) => notify(e.message, 'error'))}
          >
            📂
          </button>
        </div>
      </div>

      {/* 3-Column Workspace */}
      <div className="flex min-h-0 flex-1 gap-2">
        {/* LEFT COLUMN: External Wiki Hook */}
        {!focusMode && showLeft && (
          <aside className="panel flex w-72 shrink-0 flex-col overflow-hidden xl:w-80">
            <WikiColumn
              context={context}
              reader={reader}
              setReader={setReader}
              onInsertName={(title) => editorRef.current?.insertPlainText(title)}
            />
          </aside>
        )}

        {/* CENTER COLUMN: Writing Surface */}
        <section className="panel flex min-w-0 flex-1 flex-col overflow-hidden">
          {doc ? (
            <>
              <DocEditor
                ref={editorRef}
                docKey={docKey}
                html={doc.html}
                mode={mode}
                settings={docSettings}
                onChange={(html) => patchDoc({ html })}
                onWikiOpen={(title, extra) => {
                  setFocusMode(false);
                  setShowLeft(true);
                  setReader(extra?.search !== undefined ? { search: extra.search, at: Date.now() } : { title, at: Date.now() });
                }}
                onContext={setContext}
                onStats={setStats}
                onTelemetry={recordTelemetry}
              />
              {/* Bottom Word Count / Provenance Status Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-void-600 bg-void-950/75 px-3 py-1 font-mono text-[10px] text-parchment-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span>Scene: <strong className="text-parchment-200">{stats.words.toLocaleString()}</strong> words (~{estPages} MS pg)</span>
                  <span>Manuscript: <strong className="text-brass-200">{liveTotalWords.toLocaleString()}</strong> words</span>
                  {sessionDelta !== 0 && (
                    <span className={sessionDelta > 0 ? 'text-verdigris-300' : 'text-ember-300'}>
                      Session: {sessionDelta > 0 ? `+${sessionDelta.toLocaleString()}` : sessionDelta.toLocaleString()}w
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="hidden truncate sm:inline">{doc.path}</span>
                  {meta?.autoCommitMinutes > 0 && (
                    <span className="rounded bg-aura-800/40 px-1.5 py-0.5 text-aura-200">
                      Auto-commit {meta.autoCommitMinutes}m{meta?.autoPush ? ' + Push' : ''}
                    </span>
                  )}
                  {gitStatus?.signing?.sshReady && (
                    <span
                      className={`rounded px-1.5 py-0.5 ${gitStatus.signing.hardwareBacked ? 'bg-verdigris-500/20 text-verdigris-300' : 'bg-brass-600/20 text-brass-200'}`}
                      title={gitStatus.signing.hardwareBacked ? `Hardware-gated signing: ${gitStatus.signing.keyProviderLabel}` : 'Software SSH key signing'}
                    >
                      {gitStatus.signing.hardwareBacked ? '🛡️ Hardware Key' : '🔑 Software Key'}
                    </span>
                  )}
                  {meta?.requireTouchId && !gitStatus?.signing?.hardwareBacked && (
                    <span className="rounded bg-aether-700/20 px-1.5 py-0.5 text-aether-200" title="App-level Touch ID prompt enabled before commits">
                      👆 App Touch ID
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="font-display text-xl text-brass-200">{meta?.name || project}</div>
              <p className="mt-2 max-w-md font-serif text-base text-parchment-300">
                Create or open a plain <code className="font-mono text-xs text-aether-300">.md</code> scene in the 7-stage browser to begin writing.
              </p>
              <div className="mt-4 flex gap-2">
                <button type="button" className="btn-primary" onClick={() => handleNewDoc(folder)}>＋ New Scene (.md)</button>
                <button type="button" className="btn" onClick={() => triggerImport(folder)}>⇪ Import Prose</button>
              </div>
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Folders / Inspector / Private Git */}
        {!focusMode && showRight && (
          <aside className="panel flex w-72 shrink-0 flex-col overflow-hidden sm:w-80">
            <div className="flex border-b border-void-600">
              {[
                ['browser', 'Folders'],
                ['inspector', 'Inspector'],
                ['git', `Git${changedCount ? ` (${changedCount})` : ''}`],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRightTab(id)}
                  className={`flex-1 px-2 py-2 font-mono text-[10px] uppercase tracking-[0.18em] ${
                    rightTab === id ? 'border-b-2 border-aether-400 text-aether-200' : 'text-parchment-400 hover:text-parchment-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              {rightTab === 'browser' && (
                <ProjectBrowser
                  tree={treeData?.root}
                  stages={stages}
                  current={doc?.path}
                  folder={folder}
                  setFolder={setFolder}
                  gitFiles={gitStatus?.files || []}
                  onOpen={openDoc}
                  onNewDoc={handleNewDoc}
                  onNewFolder={handleNewFolder}
                  onMove={handleMove}
                  onRename={handleRename}
                  onDelete={handleDelete}
                  onCompile={(f) => openPublishModal(f)}
                  onImport={triggerImport}
                  onReorder={handleReorder}
                />
              )}
              {rightTab === 'inspector' && (
                <div className="h-full overflow-y-auto">
                  <Inspector
                    project={project}
                    doc={doc}
                    patch={patchDoc}
                    words={stats.words}
                    notify={notify}
                    onRestore={async (snap) => {
                      await patchDoc({ html: snap.html }, true);
                      setDocKey(`${project}::${doc.path}::restore::${Date.now()}`);
                      notify('Restored snapshot.');
                    }}
                  />
                </div>
              )}
              {rightTab === 'git' && (
                <GitPanel
                  project={project}
                  meta={meta}
                  status={gitStatus}
                  onRefresh={refreshGit}
                  onUpdateMeta={handleUpdateMeta}
                  flushSave={flushSave}
                  notify={notify}
                  sessionDelta={sessionDelta}
                  telemetry={telemetry}
                  onResetTelemetry={() => resetTelemetry(liveTotalWords)}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Hidden file importer */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.txt,.html,.htm,.json"
        className="hidden"
        onChange={handleImportFiles}
      />

      {/* PUBLISH MANUSCRIPT DOCX & EXPORT MODAL */}
      {publishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/85 p-3 sm:p-6" onClick={() => setPublishModal(null)}>
          <div className="panel hud flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between border-b border-void-600 pb-2">
              <div>
                <div className="hud-title">Publish Standard Novel Manuscript DOCX</div>
                <p className="mt-1 text-xs text-parchment-400">
                  US Letter (8.5&quot;×11&quot;) · 1&quot; margins · 12pt Times New Roman (black) · Double-spaced · 0.5&quot; first-line indents · Unnumbered Title Page · Running Header starting page 1.
                </p>
              </div>
              <button type="button" className="btn-ghost text-xs" onClick={() => setPublishModal(null)}>✕</button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 text-xs">
              {/* Source scope */}
              <div className="grid gap-3 rounded border border-void-600 bg-void-950/60 p-3 sm:grid-cols-2">
                <div>
                  <label className="label">Publish Scope</label>
                  <div className="flex gap-2">
                    <label className="flex items-center gap-1.5 text-parchment-200">
                      <input type="radio" name="pubScope" checked={publishModal.scope === 'folder'} onChange={() => setPublishModal((m) => ({ ...m, scope: 'folder' }))} />
                      Compile Stage / Folder
                    </label>
                    {doc && (
                      <label className="flex items-center gap-1.5 text-parchment-200">
                        <input type="radio" name="pubScope" checked={publishModal.scope === 'doc'} onChange={() => setPublishModal((m) => ({ ...m, scope: 'doc' }))} />
                        Current Scene Only
                      </label>
                    )}
                  </div>
                </div>
                {publishModal.scope === 'folder' && (
                  <div>
                    <label className="label">Folder to Compile</label>
                    <select
                      className="input py-1 text-xs"
                      value={publishModal.folder}
                      onChange={(e) => setPublishModal((m) => ({ ...m, folder: e.target.value }))}
                    >
                      {allFolders.map((f) => (
                        <option key={f.path} value={f.path}>{f.path} ({f.count} .md)</option>
                      ))}
                    </select>
                  </div>
                )}
                {publishModal.scope === 'folder' && (
                  <label className="col-span-full flex items-center gap-2 text-parchment-300">
                    <input type="checkbox" className="accent-aura-500" checked={subHeadings} onChange={(e) => setSubHeadings(e.target.checked)} />
                    Start each .md document as a new fresh-page Chapter heading using its title
                  </label>
                )}
              </div>

              {/* Submission title page & running header metadata */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Author / Pen Name (Title Page)</label>
                  <input className="input py-1 text-xs" value={subAuthor} onChange={(e) => setSubAuthor(e.target.value)} placeholder="Jane Doe" />
                </div>
                <div>
                  <label className="label">Running Header Last Name</label>
                  <input className="input py-1 text-xs" value={subLastName} onChange={(e) => setSubLastName(e.target.value)} placeholder="DOE" />
                </div>
                <div>
                  <label className="label">Running Header Short Title</label>
                  <input className="input py-1 text-xs" value={subShortTitle} onChange={(e) => setSubShortTitle(e.target.value)} placeholder="THE GLASS MERIDIAN" />
                </div>
                <div>
                  <label className="label">Genre / Category</label>
                  <input className="input py-1 text-xs" value={subGenre} onChange={(e) => setSubGenre(e.target.value)} placeholder="Science Fantasy Novel" />
                </div>
                <div>
                  <label className="label">Author Contact Details (Top-Left Title Page)</label>
                  <textarea className="input h-20 resize-y text-xs" value={subContact} onChange={(e) => setSubContact(e.target.value)} placeholder={"Jane Doe\n123 Main Street\nCity, ST 10001\njane@example.com"} />
                </div>
                <div>
                  <label className="label">Literary Agent Info (Optional)</label>
                  <textarea className="input h-20 resize-y text-xs" value={subAgent} onChange={(e) => setSubAgent(e.target.value)} placeholder={"Represented by:\nAgent Name\nAgency LLC"} />
                </div>
                <div>
                  <label className="label">Scene Break Marker</label>
                  <select className="input py-1 text-xs" value={subSceneBreak} onChange={(e) => setSubSceneBreak(e.target.value)}>
                    <option value="#"># (Standard single hash)</option>
                    <option value="* * *">* * * (Three spaced asterisks)</option>
                  </select>
                </div>
                <div>
                  <label className="label">Ending Marker</label>
                  <select className="input py-1 text-xs" value={subEndMark} onChange={(e) => setSubEndMark(e.target.value)}>
                    <option value="The End">The End (centered)</option>
                    <option value="END">END (centered)</option>
                  </select>
                </div>
              </div>

              {/* Live preview box */}
              <div className="rounded border border-brass-500/35 bg-void-950/75 p-3 font-mono text-[11px]">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-parchment-400">Filename: <span className="text-brass-200">{filePreview}</span></span>
                  <span className="text-parchment-400">Header: <span className="text-aether-200">{headerPreview}</span></span>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-void-600 pt-3">
              <button
                type="button"
                className="btn-brass w-full py-2 font-semibold"
                disabled={Boolean(exporting)}
                onClick={() => runExport('manuscript-docx')}
              >
                {exporting === 'manuscript-docx' ? 'Formatting Standard Manuscript DOCX…' : '📄 Publish Standard Manuscript DOCX'}
              </button>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-parchment-400">Other export formats:</span>
                <div className="flex flex-wrap gap-1">
                  {[['docx', 'DOCX'], ['pdf', 'PDF'], ['odt', 'ODT'], ['rtf', 'RTF'], ['md', 'Markdown'], ['txt', 'TXT']].map(([fmt, label]) => (
                    <button key={fmt} type="button" className="btn btn-sm" disabled={Boolean(exporting)} onClick={() => runExport(fmt)}>
                      {exporting === fmt ? '…' : label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* INPUT DIALOG MODAL (Electron-safe replacement for window.prompt) */}
      {promptModal && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/85 p-4 backdrop-blur-sm" onClick={() => setPromptModal(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const val = String(promptModal.value || '').trim();
              if (!val) return;
              const fn = promptModal.onSubmit;
              setPromptModal(null);
              try { await fn(val); } catch (err) { notify(err.message, 'error'); }
            }}
            className="panel hud w-full max-w-md space-y-3 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="hud-title">{promptModal.title}</div>
            <input
              className="input text-sm"
              autoFocus
              required
              placeholder={promptModal.placeholder}
              value={promptModal.value}
              onChange={(e) => setPromptModal((m) => (m ? { ...m, value: e.target.value } : m))}
              onFocus={(e) => e.target.select()}
            />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn btn-sm" onClick={() => setPromptModal(null)}>Cancel</button>
              <button type="submit" className="btn-primary btn-sm" disabled={!String(promptModal.value || '').trim()}>
                {promptModal.submitLabel || 'Save'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}

      {/* PUBLISH TO EXTERNAL WIKI MODAL */}
      {wikiPubModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/85 p-4" onClick={() => setWikiPubModal(false)}>
          <form onSubmit={handlePublishToWiki} className="panel hud w-full max-w-lg space-y-3 p-5" onClick={(e) => e.stopPropagation()}>
            <div className="hud-title">Publish Scene to External Wiki</div>
            <p className="text-xs text-parchment-400">
              Pushes the current Markdown scene to <code className="text-aether-300">{wikiStatus.url}</code> under the Literature section.
            </p>
            <div>
              <label className="label">Wiki Page Title</label>
              <input className="input text-sm" required value={wikiPubTitle} onChange={(e) => setWikiPubTitle(e.target.value)} />
            </div>
            <div>
              <label className="label">Summary</label>
              <input className="input text-sm" value={wikiPubSummary} onChange={(e) => setWikiPubSummary(e.target.value)} />
            </div>
            <div>
              <label className="label">Tags (comma-separated)</label>
              <input className="input text-xs" value={wikiPubTags} onChange={(e) => setWikiPubTags(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-sm" onClick={() => setWikiPubModal(false)}>Cancel</button>
              <button type="submit" className="btn-primary btn-sm">Publish to Wiki</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
